// 只读扩展包内的数据。用当前版本的索引定位文件，不再读取旧版下载缓存。
const loaded = new Map();

async function readPack(lang) {
  const index = await fetch(chrome.runtime.getURL('glosspacks/index.json'));
  if (!index.ok) throw new Error('Missing gloss pack index');
  const { file, entries } = (await index.json()).packs[lang];
  const response = await fetch(chrome.runtime.getURL('glosspacks/' + file));
  if (!response.ok) throw new Error('Missing gloss pack: ' + lang);

  const map = new Map();
  for (const line of (await response.text()).split('\n')) {
    if (!line || line.startsWith('#')) continue;
    const [word, g, tr] = line.split('\t');
    if (word && g) map.set(word, { g, tr: tr ? tr.split('\\n') : [g] });
  }
  if (map.size !== entries) throw new Error('Incomplete gloss pack: ' + lang);
  return map;
}

// 并发查词时共享同一次加载，失败后允许重试。
export function packMap(lang) {
  if (lang !== 'ja' && lang !== 'ko') return null;
  if (!loaded.has(lang)) {
    loaded.set(lang, readPack(lang).catch((error) => {
      loaded.delete(lang);
      throw error;
    }));
  }
  return loaded.get(lang);
}
