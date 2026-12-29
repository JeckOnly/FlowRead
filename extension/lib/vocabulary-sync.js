// 设置页、弹窗和词卡继续读写 local。只有后台在 local 和 sync 之间搬运词表和水平。
import { LEVEL_MIN, LEVEL_MAX } from './settings.js';

const keys = ['level', 'knownWords', 'learningWords'];
const encoder = new TextEncoder();
const bytes = (v) => encoder.encode(JSON.stringify(v)).length;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const validLevel = (n) => Number.isInteger(n) && n >= LEVEL_MIN && n <= LEVEL_MAX;
export const validWords = (a) => Array.isArray(a) && a.every((w) =>
  typeof w === 'string' && w.trim() && !/[\x00-\x1f\x7f]/.test(w));
const partKey = (i) => 'wordPart' + i;
const isPart = (key) => /^wordPart\d+$/.test(key);
const lists = ({ knownWords = [], learningWords = [] }) => ({ knownWords, learningWords });

// 两台设备各有修改时，用上次同步结果区分新增和删除。相同词冲突保留本机修改。
export function mergeLists(local, remote, base) {
  if (!remote || same(remote, base) || same(local, remote)) return local;
  if (base && same(local, base)) return remote;
  const states = (data) => {
    const map = new Map();
    for (const k of ['knownWords', 'learningWords']) for (const w of data[k]) map.set(w, k);
    return map;
  };
  const before = states(base || lists({}));
  const here = states(local);
  const result = states(remote);
  for (const w of new Set([...before.keys(), ...here.keys()])) {
    if (before.get(w) === here.get(w)) continue;
    if (!base && result.get(w) === 'learningWords') continue;
    if (here.has(w)) result.set(w, here.get(w));
    else result.delete(w);
  }
  const merged = lists({});
  for (const [word, k] of result) merged[k].push(word);
  return merged;
}

// Chrome 可能分批送达不同的 key。校验完整内容后再替换本地两本词表。
async function fingerprint(data) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode(JSON.stringify(data)));
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function packLists(data) {
  const { QUOTA_BYTES, QUOTA_BYTES_PER_ITEM } = chrome.storage.sync;
  if (data.knownWords.length + data.learningWords.length > QUOTA_BYTES / 3) return null;
  const out = {};
  let count = 0, chunk = [], size = 2; // JSON 数组的方括号
  for (const word of [...data.knownWords, ...data.learningWords]) {
    const n = bytes(word);
    if (size + n + (chunk.length ? 1 : 0) + partKey(count).length > QUOTA_BYTES_PER_ITEM) {
      if (!chunk.length) return null;
      out[partKey(count++)] = chunk;
      chunk = [];
      size = 2;
      if (size + n + partKey(count).length > QUOTA_BYTES_PER_ITEM) return null;
    }
    size += n + (chunk.length ? 1 : 0);
    chunk.push(word);
  }
  if (chunk.length) out[partKey(count++)] = chunk;
  out.wordIndex = { parts: count, known: data.knownWords.length, hash: await fingerprint(data) };
  return out;
}

export async function unpackLists(store) {
  const index = store.wordIndex;
  if (!index) return undefined;
  const { parts, known, hash } = index;
  if (!Number.isInteger(parts) || parts < 0 || parts > chrome.storage.sync.MAX_ITEMS) return null;
  const all = [];
  for (let i = 0; i < parts; i++) {
    const part = store[partKey(i)];
    if (!validWords(part)) return null;
    all.push(...part);
  }
  if (!Number.isInteger(known) || known < 0 || known > all.length || new Set(all).size !== all.length) return null;
  const data = { knownWords: all.slice(0, known), learningWords: all.slice(known) };
  return await fingerprint(data) === hash ? data : null;
}

async function reconcile() {
  const { local, sync } = chrome.storage;
  const [device, store] = await Promise.all([
    local.get([...keys, 'vocabularyBase', 'vocabularyIssue']), sync.get(null),
  ]);
  const base = { ...device.vocabularyBase };
  const patch = {}, upload = {};
  let issue = '';
  // 新安装时不把默认值写入空的同步区，等待已有数据到达。
  const level = validLevel(device.level) && (device.level !== base.level || !validLevel(store.level))
    ? device.level : store.level;
  if (validLevel(level)) {
    if (level !== store.level) upload.level = level;
    if (level !== device.level) patch.level = level;
    base.level = level;
  }

  const remote = await unpackLists(store);
  const here = lists(device);
  let obsolete = [];
  if (remote === null || (!remote && Object.keys(store).some(isPart))) {
    issue = 'incomplete';
  } else if (remote || device.knownWords || device.learningWords) {
    const merged = mergeLists(here, remote, base.words);
    if (!same(merged, remote)) {
      const packed = await packLists(merged);
      if (packed) {
        obsolete = Object.keys(store).filter((k) => isPart(k) && !(k in packed));
        const next = { ...store, ...upload, ...packed };
        for (const key of obsolete) delete next[key];
        const size = Object.entries(next).reduce((sum, [k, v]) => sum + k.length + bytes(v), 0);
        if (size <= sync.QUOTA_BYTES) {
          for (const [k, v] of Object.entries(packed)) if (!same(store[k], v)) upload[k] = v;
        } else issue = 'full';
      } else issue = 'full';
    }
    if (!issue) {
      if (!same(here, merged)) Object.assign(patch, merged);
      base.words = merged;
    }
  }
  // 只写实际变化的 key。先成功提交完整的新词表，再清理多余分片。
  if (Object.keys(upload).length) await sync.set(upload);
  if (!issue && obsolete.length) await sync.remove(obsolete);
  // 异步读写期间用户可能再次改词，交给已排队的下一轮处理。
  const latest = await local.get(keys);
  if (keys.some((k) => !same(device[k], latest[k]))) return;
  if (!same(base, device.vocabularyBase || {})) patch.vocabularyBase = base;
  if (issue !== (device.vocabularyIssue || '')) patch.vocabularyIssue = issue;
  if (Object.keys(patch).length) await local.set(patch);
}

let pending = Promise.resolve();
let timer;
export function syncVocabulary() {
  clearTimeout(timer);
  pending = pending.then(reconcile).catch((e) => {
    const full = /QUOTA_BYTES/.test(e.message);
    return chrome.storage.local.set({ vocabularyIssue: full ? 'full' : 'failed' });
  });
  return pending;
}

export function startVocabularySync() {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && !keys.some((k) => k in changes)) return;
    if (area !== 'sync' && area !== 'local') return;
    clearTimeout(timer);
    timer = setTimeout(syncVocabulary, 400);
  });
  chrome.runtime.onInstalled.addListener(syncVocabulary);
  chrome.runtime.onStartup.addListener(syncVocabulary);
}
