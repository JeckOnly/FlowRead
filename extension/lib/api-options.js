import { t } from './i18n.js';
import { API_PRESETS, MAX_API_LIMIT, apiRoute, apiURL, thinkingParam } from './api-profiles.js';

const $ = (id) => document.getElementById(id);
const tasks = ['apiAnnotate', 'apiExplain'];
const labels = { apiAnnotate: 'api_annotation', apiExplain: 'api_explanation', apiProfiles: 'api_library' };
const custom = { apiBase: 'https://api.openai.com/v1', model: '', name: '', limit: 2 };

function element(tag, className, text = '') {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

function button(text, action, label, style = '') {
  const btn = element('button', 'btn ' + style, text);
  btn.type = 'button';
  if (label) {
    btn.title = label;
    btn.setAttribute('aria-label', label);
  }
  btn.addEventListener('click', action);
  return btn;
}

// 拖动时只预览插入位置，松开后一次性保存。键盘可直接用上下移动按钮。
function dragHandle(row, index, move) {
  const grip = element('span', 'api-grip', '⠿');
  grip.title = t('api_drag');
  grip.onpointerdown = (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    const rows = [...row.parentElement.children];
    let target = index;
    grip.setPointerCapture(event.pointerId);
    row.classList.add('dragging');
    grip.onpointermove = (e) => {
      target = rows.findIndex((r) => e.clientY < r.getBoundingClientRect().bottom);
      if (target < 0) target = rows.length - 1;
      rows.forEach((r, i) => {
        r.classList.toggle('insert-before', i === target && i < index);
        r.classList.toggle('insert-after', i === target && i > index);
      });
    };
    grip.onlostpointercapture = () => {
      rows.forEach((r) => r.classList.remove('dragging', 'insert-before', 'insert-after'));
      grip.onpointermove = grip.onpointerup = grip.onlostpointercapture = null;
    };
    grip.onpointerup = () => { if (target !== index) move(target); };
  };
  return grip;
}

export function initApiOptions(S, save, call, setStatus) {
  const tabs = [...document.querySelectorAll('.api-tabs button')];
  const editor = $('apiEditor');
  const status = (text = '', kind) => setStatus($('apiStatus'), text, kind);
  let tab = S.apiProfiles.length ? 'apiAnnotate' : 'apiProfiles';
  let editing, origin, revision = 0;
  let timer;

  // 倒计时只更新限流标签，避免打断拖动和表单输入。
  async function cooldowns() {
    clearTimeout(timer);
    const tags = [...document.querySelectorAll('.api-cooldown')];
    if (!tags.length) return;
    const times = await chrome.storage.session.get(tags.map((tag) => tag.dataset.key));
    function tick() {
      let active = false;
      for (const tag of tags) {
        const seconds = Math.ceil(((times[tag.dataset.key] || 0) - Date.now()) / 1000);
        tag.hidden = seconds <= 0;
        if (!tag.hidden) {
          tag.textContent = t('api_limited', seconds);
          active = true;
        }
      }
      if (active && tags[0].isConnected) timer = setTimeout(tick, 1000);
    }
    clearTimeout(timer);
    tick();
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && Object.keys(changes).some((k) => k.startsWith('apiCooldown:'))) cooldowns();
  });

  // 只把注释相关改动通知已打开的文章，修改名称、并发或解释顺序不重刷页面。
  function persist(patch) {
    const route = (s) => apiRoute(s, 'apiAnnotate').map((p) => [p.id, p.apiBase, p.apiKey, p.model, p.thinking]);
    if (JSON.stringify(route(S)) !== JSON.stringify(route({ ...S, ...patch }))) {
      patch.apiAnnotateVersion = crypto.randomUUID();
    }
    return save(patch);
  }

  function uses(id) {
    return tasks.filter((k) => S[k].some((p) => p.id === id)).map((k) => t(labels[k])).join(' / ');
  }

  function remove(p) {
    const impact = uses(p.id);
    if (!confirm(t('api_delete_confirm', p.name) + (impact ? '\n' + t('api_affected', impact) : ''))) return;
    const patch = { apiProfiles: S.apiProfiles.filter((x) => x.id !== p.id) };
    for (const k of tasks) if (S[k].some((x) => x.id === p.id)) patch[k] = S[k].filter((x) => x.id !== p.id);
    persist(patch);
    status();
  }

  function summary(p, badge) {
    const info = element('div', 'api-info');
    const head = element('div', 'api-title');
    const limited = element('span', 'api-cooldown');
    limited.dataset.key = 'apiCooldown:' + p.id;
    limited.hidden = true;
    head.append(element('b', '', p.name));
    if (badge) head.append(element('span', 'api-badge', badge));
    head.append(limited);
    info.append(head, element('div', 'small muted', p.model + ' · ' + apiURL(p.apiBase)?.host));
    return info;
  }

  function libraryRow(p) {
    const row = element('div', 'api-row');
    const info = summary(p);
    const used = uses(p.id);
    info.append(element('div', 'small muted', [t('api_limit') + ' ' + p.limit, used].filter(Boolean).join(' · ')));
    const actions = element('div', 'api-actions');
    actions.append(button(t('api_edit'), () => edit(p)), button(t('api_delete'), () => remove(p), '', 'api-delete'));
    row.append(info, actions);
    return row;
  }

  function renderOrder() {
    const key = tab;
    const route = apiRoute(S, key);
    const entries = route.map(({ id, thinking }) => ({ id, thinking }));
    const available = S.apiProfiles.filter((p) => !entries.some((item) => item.id === p.id));
    $('apiAdd').replaceChildren(new Option(t('api_add'), ''), ...available.map((p) => new Option(p.name + ' · ' + p.model, p.id)));
    $('apiAdd').hidden = !available.length;
    $('apiRoute').replaceChildren(...route.map((p, i) => {
      const row = element('div', 'api-row');
      const move = async (to) => {
        entries.splice(to, 0, ...entries.splice(i, 1));
        await persist({ [key]: entries });
        $('apiRoute').children[to]?.focus({ preventScroll: true });
      };
      row.tabIndex = -1;
      row.append(dragHandle(row, i, move), summary(p, i ? t('api_backup', i) : t('api_primary')));
      const actions = element('div', 'api-actions');
      if (thinkingParam(p)) {
        const label = element('label', 'api-thinking', t('api_thinking'));
        const sel = element('select', '');
        sel.setAttribute('aria-label', p.name + ' · ' + t('api_thinking'));
        sel.append(new Option(t('effort_default'), 'default'), new Option(t('api_off'), 'disabled'), new Option(t('api_on'), 'enabled'));
        sel.value = p.thinking;
        sel.onchange = () => {
          entries[i].thinking = sel.value;
          persist({ [key]: entries });
        };
        label.append(sel);
        actions.append(label);
      }
      const up = button('↑', () => move(i - 1), t('api_up', p.name));
      const down = button('↓', () => move(i + 1), t('api_down', p.name));
      up.disabled = i === 0;
      down.disabled = i === route.length - 1;
      actions.append(up, down, button('×', () => persist({ [key]: entries.filter((x) => x.id !== p.id) }),
        t('remove_aria', p.name), 'api-delete'));
      row.append(actions);
      return row;
    }));
    if (!route.length) $('apiRoute').append(element('div', 'api-empty muted', t('api_no_route', t(labels[key]))));
  }

  function render() {
    const library = tab === 'apiProfiles';
    for (const btn of tabs) {
      btn.setAttribute('aria-selected', String(btn.id === tab));
      btn.tabIndex = btn.id === tab ? 0 : -1;
    }
    $('apiLibrary').hidden = !library;
    $('apiOrder').hidden = library;
    $('autoAI').disabled = S.aiProvider === 'apikey' && !S.autoAI && !apiRoute(S, 'apiAnnotate').length;
    $('apiRoute').replaceChildren();
    $('apiList').replaceChildren();
    if (library) {
      if (!S.apiProfiles.length && editor.hidden) edit(custom);
      $('apiSaved').hidden = !editor.hidden;
      $('apiCancel').hidden = !S.apiProfiles.length;
      if (editor.hidden) $('apiList').replaceChildren(...S.apiProfiles.map(libraryRow));
    } else {
      $('apiOrder').setAttribute('aria-labelledby', tab);
      renderOrder();
    }
    cooldowns();
  }

  function mask(show = false) {
    $('apiKey').type = show ? 'text' : 'password';
    $('toggleKey').textContent = t(show ? 'hide' : 'show');
  }
  function invalidate() {
    revision++;
    status();
    for (const btn of editor.querySelectorAll('button')) btn.disabled = false;
  }
  function closeEditor() {
    editor.hidden = true;
    editing = null;
    $('apiKey').value = '';
    mask();
    invalidate();
  }
  function selectTab(key) {
    tab = key;
    mask();
    invalidate();
    render();
    $(key).focus();
  }
  tabs.forEach((btn, index) => {
    btn.onclick = () => selectTab(btn.id);
    btn.onkeydown = (e) => {
      const next = { ArrowLeft: index + 2, ArrowRight: index + 1, Home: 0, End: 2 }[e.key];
      if (next !== undefined) { e.preventDefault(); selectTab(tabs[next % tabs.length].id); }
    };
  });
  $('apiAdd').onchange = (e) => {
    if (e.target.value) persist({ [tab]: [...S[tab], { id: e.target.value, thinking: 'default' }] });
  };
  $('apiManage').onclick = () => selectTab('apiProfiles');
  $('apiNew').onclick = () => edit(custom);
  $('apiCancel').onclick = () => { closeEditor(); render(); };
  $('toggleKey').onclick = () => mask($('apiKey').type === 'password');
  $('apiLimit').max = MAX_API_LIMIT;
  $('apiPreset').append(new Option('OpenAI / ' + t('custom'), ''), ...API_PRESETS.map((p) => new Option(p.name, p.model)));

  const modelSelect = $('apiModel');
  const manualModel = $('apiModelCustom');
  // 原生下拉框始终列出全部模型。已有的预设值不能用作筛选条件。
  function showModels(selected, models = []) {
    const choices = new Map(models.map((m) => [m.id, m.name || m.id]));
    const options = [];
    if (selected && !choices.has(selected)) {
      options.push(new Option(models.length ? t('api_unlisted_model', selected) : selected, selected));
    }
    for (const [id, name] of choices) options.push(new Option(name, id));
    modelSelect.replaceChildren(...options, new Option(t('api_manual_model'), ''));
    modelSelect.value = selected || models[0]?.id || '';
    manualModel.hidden = !!modelSelect.value;
    return choices.size;
  }
  modelSelect.onchange = () => {
    manualModel.hidden = !!modelSelect.value;
    if (!manualModel.hidden) {
      manualModel.focus();
      manualModel.select();
    }
  };

  function fill(p) {
    $('apiBase').value = p.apiBase;
    $('apiName').value = p.name;
    $('apiLimit').value = p.limit;
    manualModel.value = p.model;
    showModels(p.model);
    origin = apiURL(p.apiBase)?.origin;
  }
  function edit(p) {
    closeEditor();
    editing = p;
    $('apiPreset').value = API_PRESETS.find((x) => x.apiBase === p.apiBase)?.model || '';
    fill(p);
    $('apiKey').value = p.apiKey || '';
    $('apiSaved').hidden = true;
    editor.hidden = false;
    if (p.id && uses(p.id)) status(t('api_affected', uses(p.id)));
  }
  $('apiPreset').onchange = (e) => {
    const p = API_PRESETS.find((x) => x.model === e.target.value) || custom;
    if (apiURL(p.apiBase).origin !== origin) $('apiKey').value = '';
    mask();
    fill(p);
  };
  editor.oninput = (e) => {
    invalidate();
    if (e.target === $('apiBase')) {
      const next = apiURL(e.target.value.trim())?.origin;
      if (origin !== next) { $('apiKey').value = ''; mask(); }
      origin = next;
    }
    // 可用模型依赖接口及密钥，切换后丢弃上一个账号的列表，保留当前值。
    if (e.target === $('apiBase') || e.target === $('apiKey')) showModels(modelSelect.value);
  };

  async function perform(action, btn) {
    const apiBase = $('apiBase').value.trim().replace(/\/+$/, '');
    const url = apiURL(apiBase);
    const apiKey = $('apiKey').value.trim();
    const model = modelSelect.value || manualModel.value.trim();
    const limit = $('apiLimit').valueAsNumber;
    if (!url) return status(t('bad_base'), 'err');
    if (!apiKey) return status(t('no_api_key'), 'err');
    if (action !== 'listModels' && !model) return status(t('no_model'), 'err');
    if (!$('apiLimit').reportValidity()) return;
    const name = $('apiName').value.trim() || model;
    const id = editing.id;
    const current = ++revision;
    btn.disabled = true;
    try {
      // 在用户点击时同步发起域名授权。等待期间修改了表单就放弃旧操作。
      const granted = await chrome.permissions.request({ origins: [url.protocol + '//' + url.hostname + '/*'] }).catch(() => false);
      if (revision !== current) return;
      if (!granted) return status(t('need_api_access', url.host), 'err');
      const p = { name, apiBase, apiKey, model, limit };
      if (action === 'save') {
        const profiles = [...S.apiProfiles];
        if (id) {
          const index = profiles.findIndex((x) => x.id === id);
          if (index < 0 || JSON.stringify(profiles[index]) !== JSON.stringify(editing)) return status(t('api_conflict'), 'err');
          profiles[index] = { ...p, id };
        } else profiles.push({ ...p, id: crypto.randomUUID() });
        await persist({ apiProfiles: profiles });
        if (current !== revision) return;
        closeEditor();
        render();
        status(t('saved'), 'ok');
        return;
      }
      status(t(action === 'listModels' ? 'fetching_models' : 'testing'));
      if (id && editing.apiBase === apiBase && editing.apiKey === apiKey) {
        p.id = id;
        p.limit = editing.limit; // 未保存的并发上限不能覆盖已启用的队列设置
      }
      const data = await call(action, { ...p, provider: 'apikey' });
      if (current !== revision) return;
      if (action === 'listModels') {
        const count = showModels(model, data);
        if (count) status(t('got_models', count), 'ok');
        else status(t('api_empty_models'), 'warn');
        modelSelect.focus();
      } else status(t('test_ok', data.ms, data.reply), 'ok');
    } catch (err) {
      if (current === revision) status(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  }
  editor.onsubmit = (e) => { e.preventDefault(); perform('save', $('saveApi')); };
  $('fetchModels').onclick = (e) => perform('listModels', e.currentTarget);
  $('testApi').onclick = (e) => perform('testConnection', e.currentTarget);
  render();
  return { render };
}
