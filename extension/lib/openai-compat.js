// API Key 方式：OpenAI 兼容的 Chat Completions 接口
import { t } from './i18n.js';
import { readSSE, AIError, readErrorBody } from './sse.js';
import { apiURL, thinkingBody } from './api-profiles.js';

export function normalizeBase(base) {
  return String(base || '').trim().replace(/\/+$/, '');
}

export function retryDelay(value) {
  if (!value?.trim()) return undefined;
  const ms = /^\d+(\.\d+)?$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

function detailText(msg, key) {
  // 部分服务在鉴权失败时回显请求密钥，不能把它带到网页词卡。
  return String(msg || '').replaceAll(key, '***').slice(0, 240);
}

async function request({ apiBase, apiKey }, path, init) {
  const base = normalizeBase(apiBase);
  const u = apiURL(base);
  if (!u) throw new AIError(t('bad_base'), { code: 'bad_base' });
  if (!apiKey) throw new AIError(t('no_api_key'), { code: 'no_api_key' });
  const pattern = `${u.protocol}//${u.hostname}/*`;
  if (chrome.permissions && !(await chrome.permissions.contains({ origins: [pattern] }).catch(() => false))) {
    throw new AIError(t('need_host', u.host), { code: 'need_host_permission' });
  }
  let res;
  try {
    res = await fetch(base + path, {
      ...init, redirect: 'error',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    });
  } catch (e) {
    if (init.signal.aborted) throw init.signal.reason;
    throw new AIError(t('cannot_connect', u.host));
  }
  if (!res.ok) {
    const { msg } = await readErrorBody(res);
    const detail = msg ? t('server_said', detailText(msg, apiKey)) : '';
    const s = res.status;
    if (s === 401) throw new AIError(t('http_401', detail), { code: 'invalid_api_key' });
    if (s === 403) throw new AIError(t('http_403', detail));
    if (s === 404) throw new AIError(t('http_404', detail));
    if (s === 429) throw new AIError(t('http_429', detail), { status: s, retryAfter: retryDelay(res.headers.get('Retry-After')) });
    if (s >= 500) throw new AIError(t('http_5xx', s, detail));
    throw new AIError(t('http_failed', s, detail));
  }
  return res;
}

export async function listModels(profile) {
  const res = await request(profile, '/models', { method: 'GET', signal: AbortSignal.timeout(25000) });
  const j = await res.json().catch(() => null);
  const list = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : null;
  if (!list) throw new AIError(t('models_unrecognized'));
  return list.map((m) => ({ id: m.id || m.slug || m.name, name: m.id || m.display_name || m.name }))
    .filter((m) => typeof m.id === 'string' && m.id)
    .sort((a, b) => a.id.localeCompare(b.id));
}

function checkResponse(j, apiKey) {
  if (j?.error) {
    const msg = detailText(j.error.message || JSON.stringify(j.error), apiKey);
    if (Number(j.error.code) === 429) throw new AIError(t('http_429', ''), { status: 429 });
    throw new AIError(t('model_error', msg));
  }
  const choice = j?.choices?.[0];
  if (choice?.finish_reason && choice.finish_reason !== 'stop') throw new AIError(t('api_incomplete'));
  return choice;
}

async function readReply(res, apiKey, onDelta) {
  let text = '';
  if (!res.headers.get('content-type')?.includes('text/event-stream')) {
    const choice = checkResponse(await res.json(), apiKey);
    text = choice?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new AIError(t('empty_reply'));
    onDelta?.(text);
    return text;
  }
  let complete = false;
  for await (const { data } of readSSE(res)) {
    if (data.trim() === '[DONE]') { complete = true; break; }
    if (!data.trim()) continue;
    const choice = checkResponse(JSON.parse(data), apiKey);
    if (choice?.finish_reason === 'stop') complete = true;
    const delta = choice?.delta?.content ?? choice?.message?.content;
    if (typeof delta === 'string' && delta) { text += delta; onDelta?.(delta); }
  }
  if (!text.trim()) throw new AIError(t('empty_reply'));
  if (!complete) throw new AIError(t('api_incomplete'));
  return text;
}

export async function chat(opts) {
  const { model, apiKey, system, user, onDelta, signal, temperature = 0.3 } = opts;
  if (!model) throw new AIError(t('no_model'), { code: 'no_model' });
  const timeout = new AbortController();
  const combined = signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal;
  let timer = setTimeout(() => timeout.abort(), 25000);
  try {
    const res = await request(opts, '/chat/completions', {
      method: 'POST',
      signal: combined,
      body: JSON.stringify({
        model, stream: true, temperature, ...thinkingBody(opts),
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      }),
    });
    clearTimeout(timer);
    timer = setTimeout(() => timeout.abort(), 60000);
    return await readReply(res, apiKey, onDelta);
  } catch (err) {
    signal?.throwIfAborted();
    if (timeout.signal.aborted) throw new AIError(t('api_timeout'));
    if (err instanceof AIError) throw err;
    throw new AIError(t('api_incomplete'));
  } finally {
    clearTimeout(timer);
    timeout.abort(); // 提前收到 [DONE] 或格式错误时也释放读取中的响应
  }
}
