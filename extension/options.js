import { mergeLists, validWords } from './lib/vocabulary-sync.js';
import { initApiOptions } from './lib/api-options.js';
import {
  CHATGPT_EFFORTS, DEFAULTS, GLOSS_COLORS, PRESETS, LEVEL_MIN, LEVEL_MAX, getSettings, sliderToLevel, levelToSlider, normalizeWordList,
} from './lib/settings.js';
import { DEFAULT_SITES } from './lib/sites.js';
import { initI18n, applyI18n, t, tNodes, presetName, UI_LANGUAGES } from './lib/i18n.js';
import { formatLevel, setRange, updateModeSamples } from './lib/ui.js';

const $ = (id) => document.getElementById(id);
await initI18n();
applyI18n();

// 保留各分区的表单状态，支持扩展内的直达链接和浏览器前进、后退。
const links = document.querySelectorAll('nav a');
function showSection() {
  const target = $(location.hash.slice(1));
  const active = target?.closest('main > section') || $('display');
  for (const link of links) {
    const section = $(link.hash.slice(1));
    section.hidden = section !== active;
    if (section === active) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (target && target !== active && active.contains(target)) target.scrollIntoView();
  else window.scrollTo(0, 0);
}
window.addEventListener('hashchange', showSection);
showSection();
let S = await getSettings();

// ---------------- 界面语言 ----------------

{
  const { uiLanguage = 'auto' } = await chrome.storage.local.get('uiLanguage');
  const sel = $('uiLanguage');
  sel.replaceChildren(new Option(t('ui_lang_auto'), 'auto'), ...UI_LANGUAGES.map(([v, label]) => new Option(label, v)));
  sel.value = uiLanguage;
  sel.addEventListener('change', async () => {
    await chrome.storage.local.set({ uiLanguage: sel.value });
    location.reload();
  });
}

// 含元素的句子：计数、链接嵌在译文里
const knownCountEl = $('knownCount');
const learningCountEl = $('learningCount');
$('knownLabel').replaceChildren(tNodes('known_label', knownCountEl));
$('learningLabel').replaceChildren(tNodes('learning_label', learningCountEl));
{
  const a = document.createElement('a');
  a.href = 'https://github.com/skywind3000/ECDICT';
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = 'ECDICT';
  $('aboutText').replaceChildren(tNodes('about_text', a));
}

async function call(type, extra = {}) {
  const res = await chrome.runtime.sendMessage({ type, ...extra });
  if (!res?.ok) throw Object.assign(new Error(res?.error?.message || t('error_generic')), res?.error || {});
  return res.data;
}
function setStatus(el, text, kind = '') {
  el.textContent = text;
  el.className = `status ${kind}`;
}
const save = (patch) => { Object.assign(S, patch); return chrome.storage.local.set(patch); };

// ---------------- 总开关 ----------------

$('enabled').checked = S.enabled;
$('enabled').addEventListener('change', (e) => save({ enabled: e.target.checked }));

// ---------------- 支持的网站 ----------------

$('defaultSites').replaceChildren(...DEFAULT_SITES.map(([name, pats]) => {
  const c = document.createElement('span');
  c.className = 'chip word-chip';
  c.textContent = name === 'Google 新闻' ? t('site_google_news') : name;
  c.title = pats.join('\n');
  return c;
}));
async function renderExtraSites() {
  const { enabledSites = [] } = await chrome.storage.local.get('enabledSites');
  $('extraEmpty').hidden = enabledSites.length > 0;
  $('extraSites').replaceChildren(...enabledSites.map((p) => {
    const c = document.createElement('span');
    c.className = 'chip word-chip';
    c.textContent = p.replace(/^https?:\/\//, '').replace(/\/\*$/, '') + ' ';
    const x = document.createElement('button');
    x.className = 'btn link small';
    x.textContent = t('remove');
    x.setAttribute('aria-label', t('remove_aria', p));
    x.addEventListener('click', () => call('disableSite', { pattern: p }).then(renderExtraSites));
    c.append(x);
    return c;
  }));
}
renderExtraSites();

// 在所有网站启用：开关的 change 事件就是用户手势，可以直接发起授权请求
async function renderAllSites() {
  const r = await call('allSitesStatus').catch(() => ({ on: false }));
  $('allSites').checked = r.on;
}
$('allSites').addEventListener('change', async (e) => {
  $('allSitesErr').textContent = '';
  if (e.target.checked) {
    const ok = await chrome.permissions.request({ origins: ['https://*/*', 'http://*/*'] }).catch(() => false);
    if (!ok) { $('allSitesErr').textContent = t('grant_denied'); e.target.checked = false; return; }
    await call('enableAllSites', {}).catch((err) => { $('allSitesErr').textContent = err.message; });
  } else {
    await call('disableAllSites');
  }
  renderAllSites();
});
renderAllSites();

// ---------------- 词汇水平 ----------------

for (const p of PRESETS) {
  const b = document.createElement('button');
  b.className = 'chip';
  b.type = 'button';
  b.dataset.value = p.value;
  b.textContent = `${presetName(p.value)} ${p.value}`;
  b.addEventListener('click', () => setLevel(p.value, true));
  $('presets').append(b);
}

let nearTimer = 0;
function renderLevel() {
  $('levelVal').textContent = formatLevel(S.level);
  $('level').setAttribute('aria-valuetext', String(S.level));
  $('levelName').textContent = presetName(S.level);
  setRange($('level'), levelToSlider(S.level));
  $('levelNum').value = S.level;
  for (const b of $('presets').children) b.classList.toggle('on', Number(b.dataset.value) === S.level);
  clearTimeout(nearTimer);
  nearTimer = setTimeout(renderNear, 120);
}

async function renderNear() {
  try {
    const words = await call('nearWords', { level: S.level, count: 12 });
    $('near').replaceChildren(...words.map((w) => {
      const s = document.createElement('span');
      s.className = `chip word-chip ${w.known ? '' : 'unknown'}`;
      s.title = t('rank', w.r);
      s.append(w.w);
      const em = document.createElement('em');
      em.textContent = w.g;
      s.append(em);
      return s;
    }));
  } catch { /* 词典加载失败时忽略 */ }
}

let saveTimer = 0;
function setLevel(v, immediate) {
  S.level = Math.max(LEVEL_MIN, Math.min(LEVEL_MAX, Math.round(v)));
  renderLevel();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => save({ level: S.level }), immediate ? 0 : 200);
}
$('level').addEventListener('input', (e) => setLevel(sliderToLevel(Number(e.target.value))));
$('levelNum').addEventListener('change', (e) => setLevel(Number(e.target.value) || 4500, true));
renderLevel();

// 小测
let quizItems = [];
$('quizStart').addEventListener('click', async () => {
  quizItems = await call('quiz');
  $('quizGrid').replaceChildren(...quizItems.map((q, i) => {
    const l = document.createElement('label');
    l.title = q.g;
    const c = document.createElement('input');
    c.type = 'checkbox';
    c.dataset.i = i;
    l.append(c, q.w);
    return l;
  }));
  $('quiz').hidden = false;
  $('quizStart').hidden = true;
  setStatus($('quizResult'), '');
});
$('quizCancel').addEventListener('click', () => { $('quiz').hidden = true; $('quizStart').hidden = false; });
$('quizDone').addEventListener('click', async () => {
  const answers = quizItems.map((q, i) => ({ band: q.band, known: $('quizGrid').querySelector(`input[data-i="${i}"]`).checked }));
  const { level } = await call('quizEstimate', { answers });
  setLevel(level, true);
  setStatus($('quizResult'), t('quiz_result', level, presetName(level)), 'ok');
  $('quizStart').hidden = false;
  $('quizStart').textContent = t('quiz_again');
});

// ---------------- 显示方式 ----------------

const preview = $('glossPreview');
const samples = [
  { word: 'tariffs', ipa: 'ˈtɛrəfs', zh: '关税', ja: '関税', ko: '관세' },
  { word: 'levied', ipa: 'ˈlɛvid', zh: '征收', ja: '徴収', ko: '부과' },
];
function renderPreview() {
  updateModeSamples(S.glossLanguage);
  preview.dataset.ikMode = S.displayMode;
  const inline = S.displayMode === 'paren';
  $('glossControls').hidden = S.displayMode === 'underline';
  for (const r of document.querySelectorAll('input[name=mode]')) r.checked = r.value === S.displayMode;
  preview.querySelectorAll('ik-a').forEach((a, i) => {
    const sample = samples[i];
    a.replaceChildren(sample.word);
    if (S.displayMode === 'underline') return;
    const gloss = document.createElement(inline ? 'ik-g' : 'rt');
    if (inline) gloss.append('（');
    if (S.showPhonetic) {
      const ipa = document.createElement('ik-ipa');
      ipa.textContent = `/${sample.ipa}/`;
      gloss.append(ipa, ' ');
    }
    gloss.append(sample[S.glossLanguage]);
    if (inline) {
      gloss.append('）');
      a.append(gloss);
    } else {
      const ruby = document.createElement('ruby');
      ruby.append(sample.word, gloss);
      a.replaceChildren(ruby);
    }
  });
}
for (const r of document.querySelectorAll('input[name=mode]')) {
  r.addEventListener('change', () => save({ displayMode: r.value }));
}
renderPreview();

// ---------------- 释义语言（日语 / 韩语释义包按需从 GitHub 下载） ----------------

{
  const sel = $('glossLanguage');
  sel.replaceChildren(new Option(t('gloss_zh'), 'zh'), new Option('日本語', 'ja'), new Option('한국어', 'ko'));
  sel.value = S.glossLanguage;
  const mb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

  async function renderPacks(note) {
    const st = await call('packStatus').catch(() => ({}));
    const cur = S.glossLanguage;
    const anyPack = Object.values(st).some(Boolean);
    $('packUpdate').hidden = !st[cur];
    $('packDelete').hidden = !anyPack;
    if (note) setStatus($('packStatus'), note.text, note.kind);
    else if (st[cur]) setStatus($('packStatus'), t('pack_ready', t(`gloss_${cur}`), st[cur].entries.toLocaleString(), mb(st[cur].size), st[cur].version), 'ok');
    else setStatus($('packStatus'), '');
  }

  async function fetchPack(lang) {
    sel.disabled = true;
    $('packUpdate').disabled = true;
    setStatus($('packStatus'), t('pack_downloading', t(`gloss_${lang}`)));
    try {
      await call('downloadPack', { lang });
      return true;
    } catch (e) {
      await renderPacks({ text: t('pack_failed', e.message), kind: 'err' });
      return false;
    } finally {
      sel.disabled = false;
      $('packUpdate').disabled = false;
    }
  }

  sel.addEventListener('change', async () => {
    const want = sel.value;
    if (want !== 'zh' && !(await fetchPack(want))) { sel.value = S.glossLanguage; return; }
    await save({ glossLanguage: want });
    await renderPacks();
    renderNear();
  });
  $('packUpdate').addEventListener('click', async () => {
    if (await fetchPack(S.glossLanguage)) await renderPacks();
  });
  $('packDelete').addEventListener('click', async () => {
    for (const lang of ['ja', 'ko']) await call('deletePack', { lang });
    sel.value = 'zh';
    await save({ glossLanguage: 'zh' });
    await renderPacks({ text: t('pack_deleted'), kind: 'ok' });
    renderNear();
  });
  renderPacks();
}

// ---------------- 注释样式 ----------------

for (const c of GLOSS_COLORS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'swatch';
  b.setAttribute('role', 'radio');
  b.dataset.color = c.value;
  b.title = t(`color_${c.value.slice(1)}`);
  b.setAttribute('aria-label', b.title);
  b.style.background = c.value;
  b.addEventListener('click', () => save({ glossColor: c.value }));
  $('swatches').append(b);
}
const styleKeys = ['glossScale', 'glossOpacity', 'glossColor', 'underlineColor'];
function renderStyle() {
  const opacity = S.glossOpacity ?? (S.displayMode === 'paren' ? 100 : 95);
  setRange($('glossScale'), S.glossScale);
  setRange($('glossOpacity'), opacity);
  $('glossScaleValue').value = `${S.glossScale}%`;
  $('glossOpacityValue').value = `${opacity}%`;
  const c = S.glossColor.toLowerCase();
  for (const b of $('swatches').children) b.setAttribute('aria-checked', String(b.dataset.color === c));
  $('glossColor').value = c;
  $('glossHex').textContent = c;
  $('underlineColor').value = S.underlineColor || '#c9641e';
  $('autoUnderline').disabled = !S.underlineColor;
  preview.style.setProperty('--ik-gloss-color', c);
  preview.style.setProperty('--ik-gloss-scale', S.glossScale / 100);
  preview.style.setProperty('--ik-gloss-opacity', opacity / 100);
  preview.style.setProperty('--ik-underline-color', S.underlineColor);
}
for (const key of styleKeys) {
  const input = $(key);
  const value = () => input.type === 'range' ? input.valueAsNumber : input.value;
  input.addEventListener('input', () => {
    S[key] = value();
    renderStyle();
  });
  input.addEventListener('change', () => save({ [key]: value() }));
}
$('autoUnderline').addEventListener('click', () => save({ underlineColor: DEFAULTS.underlineColor }));
$('resetStyle').addEventListener('click', () => {
  const keys = ['displayMode', ...styleKeys];
  save(Object.fromEntries(keys.map((key) => [key, DEFAULTS[key]])));
});
renderStyle();

// ---------------- 音标与发音 ----------------

$('showPhonetic').checked = S.showPhonetic;
$('autoSpeak').checked = S.autoSpeak;
$('showPhonetic').addEventListener('change', (e) => save({ showPhonetic: e.target.checked }));
$('autoSpeak').addEventListener('change', (e) => save({ autoSpeak: e.target.checked }));

function renderRate() {
  setRange($('speechRate'), S.speechRate);
  $('rateVal').textContent = `${Number(S.speechRate).toFixed(2)}×`;
}
renderRate();
$('speechRate').addEventListener('input', (e) => { S.speechRate = Number(e.target.value); renderRate(); });
$('speechRate').addEventListener('change', () => save({ speechRate: S.speechRate }));

function renderVoices() {
  const voices = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang))
    .sort((a, b) => (a.lang === 'en-US' ? 0 : 1) - (b.lang === 'en-US' ? 0 : 1) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
  const sel = $('speechVoice');
  sel.replaceChildren(new Option(t('voice_auto'), ''), ...voices.map((v) => new Option(`${v.name} (${v.lang})`, v.name)));
  if (S.speechVoice && !voices.some((v) => v.name === S.speechVoice)) sel.add(new Option(t('voice_unavailable', S.speechVoice), S.speechVoice));
  sel.value = S.speechVoice;
  $('voiceNote').textContent = voices.length
    ? t('voice_count', voices.length)
    : t('voice_none');
}
renderVoices();
speechSynthesis.addEventListener('voiceschanged', renderVoices);
$('speechVoice').addEventListener('change', (e) => save({ speechVoice: e.target.value }));
$('tryVoice').addEventListener('click', () => {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance('The tariffs were levied on steel.');
  u.lang = 'en-US';
  u.rate = S.speechRate;
  const v = speechSynthesis.getVoices().find((x) => x.name === S.speechVoice);
  if (v) { u.voice = v; u.lang = v.lang; }
  speechSynthesis.speak(u);
});
call('lookup', { tokens: ['tariff'] }).then((r) => {
  if (r.tariff?.us) $('phonPreview').textContent = t('ipa_example', r.tariff.us);
}).catch(() => {});

// ---------------- 词表 ----------------

async function renderSyncUsage() {
  const meter = $('syncMeter');
  const area = chrome.storage.sync;
  const limit = area.QUOTA_BYTES;
  const [used, { vocabularyIssue }] = await Promise.all([
    area.getBytesInUse(null).catch(() => null), chrome.storage.local.get('vocabularyIssue'),
  ]);
  const issue = used === null ? 'failed' : vocabularyIssue;
  if (used !== null) {
    meter.max = limit;
    meter.value = used;
    meter.classList.toggle('near-limit', used >= limit * 0.9 || issue === 'full');
    $('syncUsage').textContent = (used / 1024).toFixed(2) + ' / ' + (limit / 1024) + ' KB';
    $('syncUsage').title = used + ' / ' + limit + ' B';
  }
  $('syncWarning').hidden = !issue;
  $('syncIssue').textContent = issue ? t('sync_' + issue) : '';
}
renderSyncUsage();
$('syncRetry').addEventListener('click', async () => {
  $('syncRetry').disabled = true;
  try {
    await call('retryVocabularySync');
    await renderSyncUsage();
  } finally {
    $('syncRetry').disabled = false;
  }
});

let editingLists = false, listsChanged = false;
for (const input of [$('knownList'), $('learningList')]) {
  input.addEventListener('input', () => { editingLists = true; });
}
function renderLists() {
  editingLists = listsChanged = false;
  $('knownList').value = S.knownWords.join('\n');
  $('learningList').value = S.learningWords.join('\n');
  knownCountEl.textContent = S.knownWords.length;
  learningCountEl.textContent = S.learningWords.length;
}
renderLists();
$('saveLists').addEventListener('click', async () => {
  if (listsChanged && !confirm(t('sync_conflict'))) return;
  const learningWords = normalizeWordList($('learningList').value);
  const learnSet = new Set(learningWords);
  // 同一个词不能同时在两本里：以生词本为准
  const knownWords = normalizeWordList($('knownList').value).filter((w) => !learnSet.has(w));
  await save({ knownWords, learningWords });
  renderLists();
  setStatus($('listStatus'), t('saved'), 'ok');
  setTimeout(() => setStatus($('listStatus'), ''), 2000);
});
// 固定扩展 ID 后可从原版的 JSON 合并词表。只接受词表字段，不导入其他设置。
$('importLists').addEventListener('click', () => $('wordFile').click());
$('wordFile').addEventListener('change', async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  event.target.value = '';
  try {
    if (file.size > chrome.storage.local.QUOTA_BYTES) throw new Error();
    const data = JSON.parse(await file.text());
    if (data?.app !== 'FlowRead' || !validWords(data.knownWords) || !validWords(data.learningWords)) throw new Error();
    if (editingLists) return setStatus($('listStatus'), t('sync_draft'), 'warn');
    if (!confirm(t('import_confirm', data.knownWords.length, data.learningWords.length))) return;
    const current = { knownWords: S.knownWords, learningWords: S.learningWords };
    const merged = mergeLists(current, { knownWords: data.knownWords, learningWords: data.learningWords });
    await chrome.storage.local.set(merged);
    setStatus($('listStatus'), t('saved'), 'ok');
  } catch {
    setStatus($('listStatus'), t('import_failed'), 'err');
  }
});
$('exportLists').addEventListener('click', () => {
  const data = { app: 'FlowRead', exportedAt: new Date().toISOString(), knownWords: S.knownWords, learningWords: S.learningWords };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `flowread-words-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// ---------------- 大模型 ----------------

let chatgptPlanReady = false;
function renderFallback() {
  const available = S.aiProvider === 'apikey' && chatgptPlanReady && !!(S.chatgptModel || S.chatgptAnnotateModel);
  $('apiFallbackRow').hidden = !available;
  $('apiChatgptFallback').disabled = !available;
  $('apiChatgptFallback').checked = available && S.apiChatgptFallback;
  if (chatgptPlanReady) $('cgUsing').textContent = t(S.aiProvider === 'chatgpt' ? 'ai_using_plan' : 'api_plan_ready');
}
$('apiChatgptFallback').addEventListener('change', (e) => {
  if (!e.target.disabled) save({ apiChatgptFallback: e.target.checked });
});

function renderProvider() {
  renderFallback();
  for (const r of document.querySelectorAll('input[name=provider]')) r.checked = r.value === S.aiProvider;
  $('pcard-apikey').classList.toggle('active', S.aiProvider === 'apikey');
  $('pcard-chatgpt').classList.toggle('active', S.aiProvider === 'chatgpt');
}
for (const r of document.querySelectorAll('input[name=provider]')) {
  r.addEventListener('change', () => { save({ aiProvider: r.value }); renderProvider(); });
}
renderProvider();

// A. API Key
const apiOptions = initApiOptions(S, save, call, setStatus);

// B. ChatGPT
const cgModels = [
  { key: 'chatgptModel', select: $('cgModel'), effortKey: 'chatgptExplainEffort', effort: $('cgExplainEffort'), test: $('cgTest') },
  { key: 'chatgptAnnotateModel', select: $('cgAnnotateModel'), effortKey: 'chatgptAnnotateEffort', effort: $('cgAnnotateEffort'), test: $('cgAnnotateTest') },
];
let cgCatalog = [];
// 每个模型和档位单独写入，避免两行或多个设置页同时测试时互相覆盖。
const testedEffortPrefix = 'chatgptTestedEffort:';
const testedEffortKey = (model, effort) => `${testedEffortPrefix}${model}:${effort}`;
let testedEfforts = {};

function renderEffort({ select, effortKey, effort }) {
  const model = cgCatalog.find((m) => m.id === select.value);
  effort.disabled = !model;
  if (!model) { effort.replaceChildren(); return; }
  const label = model.defaultEffort ? t('effort_default_value', t('effort_' + model.defaultEffort)) : t('effort_default');
  const options = CHATGPT_EFFORTS.map((v) => {
    const name = t('effort_' + v);
    if (model.apiEfforts?.includes(v)) return new Option(t('effort_api_supported', name), v);
    const tested = testedEfforts[testedEffortKey(model.id, v)];
    return new Option(tested ? t('effort_tested', name) : name, v);
  });
  effort.replaceChildren(new Option(label, ''), ...options);
  effort.value = CHATGPT_EFFORTS.includes(S[effortKey]) ? S[effortKey] : '';
}
async function renderChatGPT() {
  const st = await call('chatgptStatus');
  chatgptPlanReady = st.signedIn && st.planEnabled;
  renderFallback();
  $('cgSignedOut').hidden = st.signedIn;
  $('cgSignedIn').hidden = !st.signedIn;
  $('cgLoginOther').hidden = !st.hasClient;
  $('cgLogin').title = st.hasClient && st.lastEmail ? t('last_login', st.lastEmail) : '';
  $('cgError').hidden = !st.error;
  $('cgError').textContent = st.error;
  if (st.signedIn) {
    if (!st.planEnabled) $('cgUsing').textContent = t('ai_plan_not_granted');
    $('cgUsing').className = st.planEnabled ? 'ok' : 'warn';
    $('cgAccount').textContent = [st.name, st.email].filter(Boolean).join(' · ');
  }
  if (!st.planEnabled) {
    cgCatalog = [];
    for (const { select, effort, test } of cgModels) {
      select.replaceChildren();
      effort.replaceChildren();
      select.disabled = effort.disabled = test.disabled = true;
    }
    $('cgFetchModels').disabled = true;
  } else if (!$('cgModel').options.length) {
    loadChatGPTModels();
  }
}
async function loadChatGPTModels() {
  $('cgFetchModels').disabled = true;
  try {
    const models = await call('listModels', { provider: 'chatgpt' });
    const keys = models.flatMap(({ id }) => CHATGPT_EFFORTS.map((v) => testedEffortKey(id, v)));
    testedEfforts = await chrome.storage.local.get(keys);
    cgCatalog = models;
    const patch = {};
    for (const row of cgModels) {
      const { key, select, test } = row;
      select.replaceChildren(...models.map((m) => new Option(m.name, m.id)));
      select.disabled = test.disabled = !models.length;
      if (!models.length) { renderEffort(row); continue; }
      // 旧版只保存了一个模型，首次载入时给注释单独保存一份。
      const preferred = S[key] || S.chatgptModel;
      select.value = models.some((m) => m.id === preferred) ? preferred : models[0].id;
      if (select.value !== S[key]) patch[key] = select.value;
      renderEffort(row);
    }
    if (Object.keys(patch).length) await save(patch);
    setStatus($('cgStatus'), models.length ? '' : t('no_chatgpt_model'), 'warn');
  } catch (e) {
    setStatus($('cgStatus'), e.message, 'err');
  } finally {
    $('cgFetchModels').disabled = false;
  }
}
for (const row of cgModels) {
  const { key, select, effortKey, effort, test } = row;
  select.addEventListener('change', () => {
    setStatus($('cgStatus'), '');
    renderEffort(row);
    save({ [key]: select.value });
  });
  effort.addEventListener('change', () => {
    setStatus($('cgStatus'), '');
    save({ [effortKey]: effort.value });
  });
  test.addEventListener('click', async () => {
    const model = select.value;
    const level = effort.value;
    const selection = level ? `${model} · ${t('effort_' + level)}` : model;
    const listed = cgCatalog.find((m) => m.id === model)?.apiEfforts?.includes(level);
    setStatus($('cgStatus'), t('testing'));
    try {
      const r = await call('testConnection', { provider: 'chatgpt', model, effort: level });
      if (level && !listed) {
        await chrome.storage.local.set({ [testedEffortKey(model, level)]: true });
      }
      setStatus($('cgStatus'), `${selection} · ${t('test_ok', r.ms, r.reply)}`, 'ok');
    } catch (e) {
      setStatus($('cgStatus'), `${selection} · ${e.message}`, 'err');
      if (e.needLogin) renderChatGPT();
    }
  });
}
$('cgFetchModels').addEventListener('click', loadChatGPTModels);
$('cgLogin').addEventListener('click', () => call('chatgptLogin', { newAccount: false }).catch((e) => setStatus($('cgStatus'), e.message, 'err')));
$('cgLoginOther').addEventListener('click', () => call('chatgptLogin', { newAccount: true }).catch((e) => setStatus($('cgStatus'), e.message, 'err')));
$('cgLogout').addEventListener('click', async () => {
  $('cgLogout').disabled = true;
  try {
    const r = await call('chatgptLogout');
    await renderChatGPT();
    setStatus($('cgStatus'), r.message, r.revoked ? 'ok' : 'warn');
  } finally {
    $('cgLogout').disabled = false;
  }
});
renderChatGPT();

// AI 优化注释
$('autoAI').checked = S.autoAI;
$('autoAI').addEventListener('change', (e) => save({ autoAI: e.target.checked }));

// ---------------- 外部变化同步 ----------------

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' || (area === 'local' && 'vocabularyIssue' in changes)) renderSyncUsage();
  if (area !== 'local') return;
  for (const [k, { newValue }] of Object.entries(changes)) if (k in S) S[k] = newValue ?? DEFAULTS[k];
  if ('chatgptAuth' in changes || 'chatgptLastError' in changes) renderChatGPT();
  if ('aiProvider' in changes) renderProvider();
  if ('apiChatgptFallback' in changes || 'chatgptModel' in changes || 'chatgptAnnotateModel' in changes) renderFallback();
  if (['apiProfiles', 'apiAnnotate', 'apiExplain', 'aiProvider', 'autoAI'].some((k) => k in changes)) apiOptions.render();
  const testedKeys = Object.keys(changes).filter((k) => k.startsWith(testedEffortPrefix));
  for (const k of testedKeys) testedEfforts[k] = changes[k].newValue;
  for (const row of cgModels) {
    const { key, select, effortKey } = row;
    if (key in changes && S[key]) select.value = S[key];
    if (cgCatalog.length && (key in changes || effortKey in changes || testedKeys.length)) renderEffort(row);
  }
  if ('knownWords' in changes || 'learningWords' in changes) {
    if (editingLists) {
      listsChanged = true;
      setStatus($('listStatus'), t('sync_changed'), 'warn');
    } else renderLists();
  }
  if ('level' in changes) renderLevel();
  if ('enabled' in changes) $('enabled').checked = S.enabled;
  if ('autoAI' in changes) $('autoAI').checked = S.autoAI;
  if ('displayMode' in changes || 'glossLanguage' in changes || 'showPhonetic' in changes) renderPreview();
  if ('displayMode' in changes || styleKeys.some((key) => key in changes)) renderStyle();
  if ('enabledSites' in changes) renderExtraSites();
  if ('showPhonetic' in changes) $('showPhonetic').checked = S.showPhonetic;
  if ('autoSpeak' in changes) $('autoSpeak').checked = S.autoSpeak;
  if ('speechRate' in changes) renderRate();
  if ('speechVoice' in changes) $('speechVoice').value = S.speechVoice;
});
