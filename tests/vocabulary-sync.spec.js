import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test, expect, setStorage, getStorage } from './helpers.js';
import { mergeLists } from '../extension/lib/vocabulary-sync.js';

const synced = (sw) => sw.evaluate(() => chrome.storage.sync.get(null));
async function options(context, extId) {
  const page = await context.newPage();
  await page.goto('chrome-extension://' + extId + '/options.html#lists');
  await expect(page.locator('#syncUsage')).toContainText('/ 100 KB');
  return page;
}

test('公钥固定扩展 ID，只同步词表和水平，保留原 JSON 格式并可迁移旧版', async ({ context, extId, sw }) => {
  const key = await sw.evaluate(() => chrome.runtime.getManifest().key);
  const expected = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex')
    .slice(0, 32).replace(/./g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
  expect(extId).toBe(expected);
  const page = await options(context, extId);
  expect(await synced(sw)).toEqual({});
  await setStorage(sw, {
    level: 6000, apiProfiles: [{ apiKey: 'not-for-sync' }], chatgptAuth: { token: 'sensitive' },
    glossColor: '#ff0000', autoAI: true, disabledSites: ['example.org'],
  });
  await page.fill('#knownList', 'Pear\nbanana');
  await page.fill('#learningList', 'banana');
  await page.click('#saveLists');
  await expect.poll(async () => (await synced(sw)).wordPart0).toEqual(['pear', 'banana']);
  const data = await synced(sw);
  expect(Object.keys(data).sort()).toEqual(['level', 'wordIndex', 'wordPart0']);
  expect(data.level).toBe(6000);
  expect(data.wordIndex.known).toBe(1);
  await expect(page.locator('#syncMeter')).toHaveJSProperty('value', await sw.evaluate(() => chrome.storage.sync.getBytesInUse(null)));
  const download = page.waitForEvent('download');
  await page.click('#exportLists');
  const saved = await download;
  expect(saved.suggestedFilename()).toMatch(/^flowread-words-.*\.json$/);
  const json = JSON.parse(await readFile(await saved.path(), 'utf8'));
  expect(json).toEqual({ app: 'FlowRead', exportedAt: expect.any(String), knownWords: ['pear'], learningWords: ['banana'] });
  page.once('dialog', (d) => d.accept());
  await page.locator('#wordFile').setInputFiles({ name: 'old.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...json, knownWords: ['orange'], learningWords: ['pear'], level: 12000, enabled: false })) });
  await expect(page.locator('#learningList')).toHaveValue('pear\nbanana');
  await expect(page.locator('#knownList')).toHaveValue('orange');
  expect(await getStorage(sw, ['level', 'enabled'])).toEqual({ level: 6000 });
});

test('无需压缩，按实际字节分片，超限时保留本地与原同步数据，缩小后清理分片', async ({ context, extId, sw }) => {
  const page = await options(context, extId);
  const words = Array.from({ length: 3000 }, (_, i) => 'one’s example ' + i);
  await setStorage(sw, { knownWords: words, learningWords: ['small'] });
  await expect.poll(async () => (await synced(sw)).wordIndex?.parts || 0).toBeGreaterThan(1);
  const first = await synced(sw);
  const chunks = Array.from({ length: first.wordIndex.parts }, (_, i) => first['wordPart' + i]);
  expect(chunks.flat()).toEqual([...words, 'small']);
  const sizes = await sw.evaluate(async () => {
    const s = chrome.storage.sync;
    return Promise.all(Object.keys(await s.get(null)).map((k) => s.getBytesInUse(k)));
  });
  expect(Math.max(...sizes)).toBeLessThanOrEqual(8192);
  const tooMany = [...words, ...words.map((w) => w + ' longer')];
  await setStorage(sw, { knownWords: tooMany });
  await expect(page.locator('#syncIssue')).toContainText('超过同步容量');
  expect(await synced(sw)).toEqual(first);
  expect((await getStorage(sw, 'knownWords')).knownWords).toEqual(tooMany);
  await setStorage(sw, { knownWords: [], learningWords: [] });
  await expect(page.locator('#syncWarning')).toBeHidden();
  await expect.poll(async () => Object.keys(await synced(sw))).toEqual(['wordIndex']);
  expect((await synced(sw)).wordIndex.parts).toBe(0);
});

test('分批收到其他设备的数据，完整后更新弹窗和设置，保留词本草稿', async ({ context, extId, sw }) => {
  const page = await options(context, extId);
  const popup = await context.newPage();
  await popup.goto('chrome-extension://' + extId + '/popup.html');
  await setStorage(sw, { knownWords: ['old'], level: 3500 });
  await expect.poll(async () => (await synced(sw)).level).toBe(3500);
  await expect(page.locator('#knownList')).toHaveValue('old');
  const incoming = await page.evaluate(async () => {
    const { packLists } = await import('./lib/vocabulary-sync.js');
    return packLists({ knownWords: ['new'], learningWords: ['word'] });
  });
  await sw.evaluate((wordIndex) => chrome.storage.sync.set({ level: 8000, wordIndex }), incoming.wordIndex);
  await expect(page.locator('#syncIssue')).toContainText('等待完整');
  await expect(page.locator('#knownList')).toHaveValue('old');
  await expect(page.locator('#levelNum')).toHaveValue('8000');
  await expect(popup.locator('#preset')).toHaveValue('8000');
  await page.fill('#knownList', 'draft');
  await sw.evaluate((data) => chrome.storage.sync.set(data), incoming);
  await expect(page.locator('#listStatus')).toContainText('草稿已保留');
  await expect(page.locator('#knownList')).toHaveValue('draft');
  await expect(page.locator('#syncWarning')).toBeHidden();
  expect(await getStorage(sw, ['knownWords', 'learningWords'])).toEqual({ knownWords: ['new'], learningWords: ['word'] });
  await page.reload();
  await expect(page.locator('#knownList')).toHaveValue('new');
  await expect(page.locator('#learningList')).toHaveValue('word');
});

test('首次合并生词优先，后续合并保留双方新增、删除及移入另一本的词', () => {
  const a = { knownWords: ['a', 'b'], learningWords: ['c'] };
  const b = { knownWords: ['d'], learningWords: ['a'] };
  expect(mergeLists(a, b)).toEqual({ knownWords: ['d', 'b'], learningWords: ['a', 'c'] });
  const base = { knownWords: ['a', 'remove'], learningWords: ['c'] };
  expect(mergeLists(a, b, base)).toEqual({ knownWords: ['d', 'b'], learningWords: ['a'] });
});

test('新设备先读取已有同步词表，临时写入失败后可重试，其他设置保持本地', async ({ context, extId, sw }) => {
  const page = await options(context, extId);
  await page.evaluate(async () => {
    const { packLists } = await import('./lib/vocabulary-sync.js');
    const data = await packLists({ knownWords: ['existing'], learningWords: ['read'] });
    await chrome.storage.sync.set({ ...data, level: 6500, enabled: false });
  });
  await expect(page.locator('#knownList')).toHaveValue('existing');
  await expect(page.locator('#learningList')).toHaveValue('read');
  await expect(page.locator('#levelNum')).toHaveValue('6500');
  await expect(page.locator('#enabled')).toBeChecked();
  await sw.evaluate(() => {
    const original = chrome.storage.sync.set.bind(chrome.storage.sync);
    chrome.storage.sync.set = async () => {
      chrome.storage.sync.set = original;
      throw new Error('MAX_WRITE_OPERATIONS_PER_HOUR');
    };
  });
  await setStorage(sw, { knownWords: ['added'] });
  await expect(page.locator('#syncIssue')).toContainText('稍后重试');
  expect((await synced(sw)).wordPart0).toEqual(['existing', 'read']);
  expect((await getStorage(sw, 'knownWords')).knownWords).toEqual(['added']);
  await page.click('#syncRetry');
  await expect(page.locator('#syncWarning')).toBeHidden();
  expect((await synced(sw)).wordPart0).toEqual(['added', 'read']);
});
