// 在 service worker 中按配置 ID 排队。所有网页和两个功能共享同一份额度。
import { apiLimit } from './api-profiles.js';
import { AIError } from './sse.js';
import { t } from './i18n.js';

const queues = new Map();
const cooldownKey = (id) => 'apiCooldown:' + id;

function getQueue(profile) {
  let q = queues.get(profile.id);
  if (!q) {
    const key = cooldownKey(profile.id);
    q = { key, active: 0, limit: apiLimit(profile.limit), waiting: [], until: 0, failures: 0 };
    // MV3 后台休眠后仍能恢复本次浏览器会话内的限流状态。
    q.ready = chrome.storage.session.get(key).then((data) => { q.until = data[key] || 0; });
    queues.set(profile.id, q);
  }
  return q;
}

function drain(q) {
  while (q.waiting.length && (q.active < q.limit || q.until > Date.now())) {
    const job = q.waiting.shift();
    job.signal?.removeEventListener('abort', job.cancel);
    if (q.until > Date.now()) {
      job.reject(new AIError(t('http_429', ''), { status: 429 }));
    } else {
      q.active++;
      job.resolve();
    }
  }
}

function acquire(q, priority, signal) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const job = { priority, resolve, reject, signal };
    job.cancel = () => {
      const index = q.waiting.indexOf(job);
      if (index >= 0) q.waiting.splice(index, 1);
      reject(signal.reason);
    };
    signal?.addEventListener('abort', job.cancel, { once: true });
    const before = priority ? q.waiting.findIndex((item) => !item.priority) : -1;
    if (before < 0) q.waiting.push(job);
    else q.waiting.splice(before, 0, job);
    drain(q);
  });
}

export async function scheduled(profile, priority, signal, run) {
  const q = getQueue(profile);
  await q.ready;
  await acquire(q, priority, signal);
  try {
    signal?.throwIfAborted();
    const result = await run();
    q.failures = 0;
    return result;
  } catch (error) {
    if (error.status === 429 && queues.get(profile.id) === q) {
      const backoff = 15000 * 2 ** Math.min(q.failures++, 4);
      q.until = Math.max(q.until, Date.now() + (error.retryAfter ?? backoff));
      await chrome.storage.session.set({ [q.key]: q.until });
    }
    throw error;
  } finally {
    q.active--;
    drain(q);
  }
}

// 运行中的请求仍计入并发；降低上限不抢占。地址或密钥变化时解除旧接口的限流。
export function updateQueues({ oldValue = [], newValue = [] }) {
  for (const old of oldValue) {
    const next = newValue.find((p) => p.id === old.id);
    const q = queues.get(old.id);
    if (!next || next.apiBase !== old.apiBase || next.apiKey !== old.apiKey) {
      queues.delete(old.id);
      chrome.storage.session.remove(cooldownKey(old.id));
    } else if (q && next.limit !== old.limit) {
      q.limit = apiLimit(next.limit);
      drain(q);
    }
  }
}
