import { apiRoute } from './lib/api-profiles.js';
import { DEFAULTS, PRESETS, getSettings, sliderToLevel, levelToSlider } from './lib/settings.js';
import { initI18n, applyI18n, t, tNodes, presetName } from './lib/i18n.js';
import { DEFAULT_MATCHES, matchesAny, originPattern } from './lib/sites.js';
import { formatLevel, setRange, updateModeSamples } from './lib/ui.js';

const $ = (id) => document.getElementById(id);
await initI18n();
applyI18n();
let S = await getSettings();
const hostEl = $('host');
const grantHostEl = $('grantHost');
$('grantText').replaceChildren(tNodes('not_default_site', grantHostEl));
let host = '';
let tabUrl = '';
let tabId = 0;
let covered = false; // 当前网站是否已能运行（默认网站或已授权）

try {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // 测试用：popup.html?url=… 可指定"当前网页"
  tabUrl = new URLSearchParams(location.search).get('url') || tab.url;
  tabId = tab.id;
  const u = new URL(tabUrl);
  if (/^https?:$/.test(u.protocol)) host = u.hostname;
} catch { /* 非网页标签 */ }

async function checkCovered() {
  if (!host) return false;
  if (matchesAny(tabUrl, DEFAULT_MATCHES)) return true;
  const all = await chrome.runtime.sendMessage({ type: 'allSitesStatus' }).catch(() => null);
  if (all?.data?.on) return true;
  const { enabledSites = [], devConfig } = await chrome.storage.local.get(['enabledSites', 'devConfig']);
  const pats = [...enabledSites, ...(devConfig?.extraSites || [])];
  return matchesAny(tabUrl, pats) && await chrome.permissions.contains({ origins: [originPattern(tabUrl)] });
}
covered = await checkCovered();

for (const p of PRESETS) $('preset').add(new Option(`${presetName(p.value)} (${p.value})`, p.value));
const custom = new Option(t('custom'), 'custom');
custom.disabled = true;
$('preset').add(custom);
updateModeSamples(S.glossLanguage);

function renderLevel() {
  const label = presetName(S.level);
  $('levelVal').textContent = formatLevel(S.level);
  $('levelName').textContent = label;
  $('level').setAttribute('aria-valuetext', `${S.level} · ${label}`);
  $('preset').value = PRESETS.some((p) => p.value === S.level) ? String(S.level) : 'custom';
}

function render() {
  $('enabled').checked = S.enabled;
  $('body').inert = !S.enabled;
  hostEl.title = host;
  hostEl.textContent = host;
  $('siteLabel').textContent = t('site_enabled_on', host);
  $('siteUnavailable').hidden = !!host;
  $('siteRow').hidden = !covered;
  $('grantRow').hidden = !host || covered;
  grantHostEl.textContent = host;
  $('siteOn').checked = !!host && covered && !S.disabledSites.includes(host);
  $('siteOn').disabled = !covered;
  setRange($('level'), levelToSlider(S.level));
  renderLevel();
  for (const r of document.querySelectorAll('input[name=mode]')) r.checked = r.value === S.displayMode;
  const counts = [S.knownWords, S.learningWords].map((words) => {
    const number = document.createElement('b');
    number.textContent = words.length;
    return number;
  });
  $('counts').replaceChildren(tNodes('counts', ...counts));
}

async function renderAI() {
  const dot = $('aiDot');
  const text = $('aiText');
  dot.className = 'dot';
  if (S.aiProvider === 'chatgpt') {
    const res = await chrome.runtime.sendMessage({ type: 'chatgptStatus' });
    const st = res?.data || {};
    if (st.signedIn && st.planEnabled) {
      dot.classList.add('ok');
      const selection = (model, effort) => effort ? `${model} · ${t('effort_' + effort)}` : model;
      const explain = selection(S.chatgptModel, S.chatgptExplainEffort);
      const annotate = selection(S.chatgptAnnotateModel || S.chatgptModel, S.chatgptAnnotateEffort);
      text.textContent = explain === annotate
        ? t('ai_using_plan') + (explain ? ` · ${explain}` : '')
        : `${t('ai_using_plan')}\n${t('explain_model')} · ${explain || t('ai_no_model')}\n${t('annotate_model')} · ${annotate}`;
    } else if (st.signedIn) {
      dot.classList.add('warn');
      text.textContent = t('ai_plan_not_granted');
    } else {
      dot.classList.add('warn');
      text.textContent = t('ai_signed_out');
    }
  } else {
    const annotate = apiRoute(S, 'apiAnnotate')[0];
    const explain = apiRoute(S, 'apiExplain')[0];
    dot.classList.add(annotate ? 'ok' : 'warn');
    text.textContent = !annotate && !explain ? t('ai_unconfigured') :
      `${t('api_annotation')} · ${annotate?.model || t('ai_no_model')}\n${t('api_explanation')} · ${explain?.model || t('ai_no_model')}`;
  }
  const configured = dot.classList.contains('ok');
  $('autoAI').checked = S.autoAI;
  $('autoAI').disabled = !configured && !S.autoAI;
  $('autoRow').title = configured ? t('auto_title_on') : t('auto_title_off');
}
$('autoAI').addEventListener('change', (e) => save({ autoAI: e.target.checked }));

const save = (patch) => { Object.assign(S, patch); render(); return chrome.storage.local.set(patch); };

$('enabled').addEventListener('change', (e) => save({ enabled: e.target.checked }));
async function grantSites(origins, request) {
  $('grantErr').textContent = '';
  try {
    // 必须在点击事件里直接发起授权请求
    const ok = await chrome.permissions.request({ origins });
    if (!ok) { $('grantErr').textContent = t('grant_denied'); return; }
    const res = await chrome.runtime.sendMessage({ ...request, tabId });
    if (!res?.ok) throw new Error(res?.error?.message || t('enable_failed'));
    covered = true;
    S = await getSettings();
    render();
  } catch (e) {
    $('grantErr').textContent = e.message || t('enable_failed');
  }
}
$('grantAllBtn').addEventListener('click', () => grantSites(['https://*/*', 'http://*/*'], { type: 'enableAllSites' }));
$('grantBtn').addEventListener('click', () => grantSites([originPattern(tabUrl)], { type: 'enableSite', url: tabUrl }));
$('siteOn').addEventListener('change', (e) => {
  const set = new Set(S.disabledSites);
  e.target.checked ? set.delete(host) : set.add(host);
  save({ disabledSites: [...set] });
});
let levelTimer = 0;
$('level').addEventListener('input', (e) => {
  S.level = sliderToLevel(Number(e.target.value));
  setRange(e.target, e.target.value);
  renderLevel();
  clearTimeout(levelTimer);
  levelTimer = setTimeout(() => save({ level: S.level }), 150);
});
$('level').addEventListener('change', () => {
  clearTimeout(levelTimer);
  save({ level: S.level });
});
$('preset').addEventListener('change', (e) => { if (e.target.value !== 'custom') save({ level: Number(e.target.value) }); });
for (const r of document.querySelectorAll('input[name=mode]')) r.addEventListener('change', () => save({ displayMode: r.value }));
$('counts').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'openOptions', hash: 'lists' });
  window.close();
});
$('openOptions').addEventListener('click', () => { chrome.runtime.openOptionsPage(); window.close(); });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local' || !['level', 'knownWords', 'learningWords'].some((key) => key in changes)) return;
  for (const key of ['level', 'knownWords', 'learningWords']) {
    if (key in changes) S[key] = changes[key].newValue ?? DEFAULTS[key];
  }
  render();
});
render();
renderAI();
