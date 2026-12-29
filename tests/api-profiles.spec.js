import { test, expect, mockAPI, setStorage, getStorage, waitAnnotated, cardLocator, GOOD_KEY } from './helpers.js';
import { API_PRESETS, apiRoute, thinkingBody } from '../extension/lib/api-profiles.js';
import { retryDelay } from '../extension/lib/openai-compat.js';

const main = 'mock-chat-1';
const backup = 'mock-chat-2';
const order = (...ids) => ids.map((id) => ({ id, thinking: 'default' }));
function profiles(mock) {
  const first = mockAPI(mock).apiProfiles[0];
  return {
    apiProfiles: [
      { ...first, limit: 1 },
      { id: 'alt', name: '备用接口', apiBase: mock.base + '/backup/v1', apiKey: 'sk-test-backup', model: backup, limit: 2 },
      { ...first, id: 'unused', name: '未选择', model: 'mock-chat-3' },
    ],
    apiAnnotate: order('main', 'alt'),
    apiExplain: order('main', 'alt'),
  };
}
async function options(context, extId) {
  const page = await context.newPage();
  await page.goto('chrome-extension://' + extId + '/options.html#ai');
  await expect(page.locator('.api-tabs [aria-selected=true]')).toBeVisible();
  return page;
}
async function calls(mock) {
  return (await mock.log()).filter((e) => e.path.endsWith('/chat/completions'))
    .map((e) => ({ path: e.path, auth: e.auth, ...JSON.parse(e.body) }));
}
const models = async (mock) => (await calls(mock)).map((e) => e.model);
const annotate = (page, text) => page.evaluate((text) => chrome.runtime.sendMessage({
  type: 'annotate', paras: [{ text, cands: ['tariffs'] }],
}), text);
const explain = (page) => page.evaluate(() => new Promise((resolve) => {
  const port = chrome.runtime.connect({ name: 'explain' });
  const events = [];
  port.onMessage.addListener((event) => {
    events.push(event.type);
    if (['error', 'done'].includes(event.type)) { port.disconnect(); resolve(events); }
  });
  port.postMessage({ text: 'tariffs', context: 'manual' });
}));
async function cardOnPage(context, mock) {
  const page = await context.newPage();
  await page.goto(mock.page('article.html'));
  await waitAnnotated(page, '#p1');
  await page.locator('#p1 ik-a[data-l="tariff"]').first().click();
  const card = cardLocator(page);
  await card.locator('.act-ai').click();
  return { page, card, box: card.locator('.ai') };
}

test('预设思考参数、兼容接口和 Retry-After 两种格式', () => {
  for (const p of API_PRESETS) {
    expect(thinkingBody({ ...p, thinking: 'default' })).toEqual({});
    for (const thinking of ['enabled', 'disabled']) {
      expect(thinkingBody({ ...p, thinking })).toEqual(p.model.startsWith('Qwen/')
        ? { enable_thinking: thinking === 'enabled' } : { thinking: { type: thinking } });
      expect(thinkingBody({ ...p, model: 'unknown', thinking })).toEqual({});
      expect(thinkingBody({ ...p, apiBase: 'https://example.com/v1', thinking })).toEqual({});
    }
  }
  const s = { apiProfiles: [{ ...API_PRESETS[0], id: 'a' }], apiExplain: order('missing', 'a', 'a') };
  expect(apiRoute(s, 'apiExplain')).toHaveLength(1);
  expect(retryDelay('12')).toBe(12000);
  expect(retryDelay('n/a')).toBeUndefined();
  expect(retryDelay(new Date(Date.now() + 90000).toUTCString())).toBeGreaterThan(88000);
});

test('旧配置不启用，新增保存与测试分离，编辑换域清空密钥', async ({ context, extId, mock, sw }) => {
  await setStorage(sw, { apiBase: mock.base + '/v1', apiKey: GOOD_KEY, apiModel: main });
  const page = await options(context, extId);
  await expect(page.locator('#apiProfiles')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#apiKey')).toHaveValue('');
  expect((await annotate(page, 'legacy tariffs')).error.code).toBe('no_api_key');
  await page.selectOption('#apiPreset', 'glm-4.7-flash');
  await expect(page.locator('#apiBase')).toHaveValue(API_PRESETS[0].apiBase);
  await expect(page.locator('#apiModel')).toHaveValue('glm-4.7-flash');
  await page.fill('#apiKey', 'sk-dummy');
  await page.selectOption('#apiPreset', 'deepseek-flash');
  await expect(page.locator('#apiKey')).toHaveValue('');
  await page.fill('#apiBase', mock.base + '/v1');
  await page.fill('#apiKey', GOOD_KEY);
  await page.selectOption('#apiModel', '');
  await page.fill('#apiModelCustom', main);
  await page.fill('#apiLimit', '0');
  await page.click('#saveApi');
  await expect(page.locator('#apiEditor')).toBeVisible();
  await page.fill('#apiLimit', '3');
  await page.click('#saveApi');
  await expect(page.locator('#apiList')).toContainText(main);
  expect((await annotate(page, 'unassigned tariffs')).error.code).toBe('no_model');
  expect(await explain(page)).toEqual(['error']);
  expect(await calls(mock)).toHaveLength(0);
  await page.reload();
  await page.click('#apiProfiles');
  await page.getByRole('button', { name: '编辑' }).click();
  await expect(page.locator('#apiLimit')).toHaveValue('3');
  await expect(page.locator('#apiKey')).toHaveAttribute('type', 'password');
  await page.fill('#apiBase', 'https://example.org/v1');
  await expect(page.locator('#apiKey')).toHaveValue('');
  await page.click('#apiCancel');
  await expect(page.locator('#apiList')).not.toContainText(GOOD_KEY);
  await setStorage(sw, profiles(mock));
  await expect(page.locator('#apiList .api-row')).toHaveCount(3);
  await page.locator('#apiList .api-row').first().getByText('编辑').click();
  await mock.control({ chat: { [main]: { status: 503 } } });
  await page.click('#testApi');
  await expect(page.locator('#apiStatus')).toContainText('503');
  await expect(page.locator('#apiStatus')).not.toContainText(GOOD_KEY);
  expect(await models(mock)).toEqual([main]);
  await page.fill('#apiName', '修改名称');
  await page.click('#saveApi');
  await expect(page.locator('#apiList')).toContainText('修改名称');
  expect((await getStorage(sw, 'apiProfiles')).apiProfiles[0].id).toBe('main');
});

test('预填智谱模型后下拉菜单仍列出全部 13 个模型，测试和保存使用所选 ID', async ({ context, extId, sw, mock }) => {
  const page = await options(context, extId);
  const preset = 'glm-4.7-flash';
  const catalog = [preset, ...Array.from({ length: 12 }, (_, i) => 'mock-chat-' + i)];
  await mock.control({ apiModels: catalog.map((id) => ({ id })) });
  await page.selectOption('#apiPreset', preset);
  await page.fill('#apiBase', mock.base + '/v1');
  await page.fill('#apiKey', GOOD_KEY);
  await page.click('#fetchModels');
  await expect(page.locator('#apiStatus')).toContainText('获取到 13 个模型');
  const select = page.locator('select#apiModel');
  await expect(select).toHaveValue(preset);
  await expect(select.locator('option')).toHaveText([...catalog.sort((a, b) => a.localeCompare(b)), '手动输入模型 ID']);
  await expect(page.locator('#apiModelCustom')).toBeHidden();
  await select.selectOption(backup);
  await page.click('#testApi');
  await expect(page.locator('#apiStatus')).toContainText('连接成功');
  expect(await models(mock)).toEqual([backup]);
  await page.click('#saveApi');
  await expect(page.locator('#apiList')).toContainText(backup);
  expect((await getStorage(sw, 'apiProfiles')).apiProfiles[0].model).toBe(backup);
  await page.getByRole('button', { name: '编辑' }).click();
  await expect(select).toHaveValue(backup);
  await mock.control({ apiModels: [{ id: main }] });
  await page.click('#fetchModels');
  await expect(select.locator('option')).toHaveText([backup + '（列表外）', main, '手动输入模型 ID']);
  await expect(select).toHaveValue(backup);
  await page.fill('#apiKey', 'new-key');
  await expect(select.locator('option')).toHaveText([backup, '手动输入模型 ID']);
});

test('模型列表为空时可手填并保存自定义模型，切换预设不会沿用手填值', async ({ context, extId, sw, mock }) => {
  const page = await options(context, extId);
  await page.setViewportSize({ width: 360, height: 780 });
  await mock.control({ apiModels: [] });
  await page.fill('#apiBase', mock.base + '/v1');
  await page.fill('#apiKey', GOOD_KEY);
  await page.click('#fetchModels');
  await expect(page.locator('#apiStatus')).toContainText('接口未返回模型');
  await page.fill('#apiModelCustom', 'manual-model');
  await page.click('#saveApi');
  await expect(page.locator('#apiList')).toContainText('manual-model');
  expect((await getStorage(sw, 'apiProfiles')).apiProfiles[0].model).toBe('manual-model');
  await page.getByRole('button', { name: '编辑' }).click();
  await page.selectOption('#apiPreset', 'deepseek-flash');
  await expect(page.locator('#apiModel')).toHaveValue('deepseek-flash');
  await expect(page.locator('#apiModelCustom')).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
});

test('拖动、键盘排序、思考与删除分别保存，五种语言窄屏无溢出', async ({ context, sw, extId }) => {
  const apiProfiles = API_PRESETS.map((p, i) => ({ ...p, apiKey: 'dummy', id: String(i) }));
  await setStorage(sw, { apiProfiles, apiAnnotate: order('0', '1'), apiExplain: order('0', '1') });
  const page = await options(context, extId);
  const grips = page.locator('#apiRoute .api-grip');
  await grips.first().dragTo(grips.last());
  await expect(page.locator('#apiRoute b').first()).toHaveText(apiProfiles[1].name);
  await page.locator('#apiRoute select').last().selectOption('disabled');
  await expect.poll(async () => (await getStorage(sw, 'apiAnnotate')).apiAnnotate).toEqual([
    ...order('1'), { id: '0', thinking: 'disabled' },
  ]);
  const { apiAnnotateVersion: version } = await getStorage(sw, 'apiAnnotateVersion');
  expect(version).toBeTruthy();
  await page.click('#apiExplain');
  await page.locator('#apiRoute select').first().selectOption('enabled');
  await page.getByRole('button', { name: '下移 智谱 GLM' }).press('Enter');
  await expect(page.locator('#apiRoute b').first()).toHaveText(apiProfiles[1].name);
  await page.getByRole('button', { name: '移除 豆包 Seed' }).click();
  await expect(page.locator('#apiRoute .api-row')).toHaveCount(1);
  expect(await getStorage(sw, ['apiExplain', 'apiAnnotateVersion'])).toEqual({
    apiExplain: [{ id: '0', thinking: 'enabled' }], apiAnnotateVersion: version,
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await page.emulateMedia({ colorScheme: 'dark' });
  for (const uiLanguage of ['en', 'zh_TW', 'ja', 'ko', 'zh_CN']) {
    await setStorage(sw, { uiLanguage });
    await page.reload();
    await expect(page.locator('#apiRoute select').last()).toHaveValue('disabled');
    for (const tab of ['apiAnnotate', 'apiExplain', 'apiProfiles', 'apiNew']) {
      await page.click('#' + tab);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), uiLanguage + '/' + tab).toBeLessThanOrEqual(360);
    }
  }
  await page.click('#apiCancel');
  const dialog = page.waitForEvent('dialog');
  const del = page.locator('#apiList .api-delete').first().click();
  const confirm = await dialog;
  expect(confirm.message()).toContain('AI 注释 / AI 解释');
  await confirm.accept();
  await del;
  await expect(page.locator('#apiList .api-row')).toHaveCount(3);
  expect(await getStorage(sw, ['apiAnnotate', 'apiExplain'])).toEqual({ apiAnnotate: order('1'), apiExplain: [] });
});

test('跨标签页共享并发，排队不切换，手动解释优先，调高上限立即放行', async ({ context, extId, sw, mock }) => {
  const s = profiles(mock);
  await setStorage(sw, s);
  const a = await options(context, extId);
  const b = await options(context, extId);
  await mock.control({ chat: { [main]: { delay: 1200, reply: '{"items":[]}' } } });
  const first = annotate(a, 'first');
  await expect.poll(() => models(mock)).toEqual([main]);
  const second = annotate(b, 'second');
  const manual = explain(a);
  await a.waitForTimeout(220);
  expect(await models(mock)).toEqual([main]);
  await expect.poll(async () => (await calls(mock))[1]?.messages[1].content).toContain('manual');
  expect(await models(mock)).toEqual([main, main]);
  s.apiProfiles[0].limit = 2;
  await setStorage(sw, { apiProfiles: s.apiProfiles });
  await expect.poll(() => models(mock), { timeout: 950 }).toEqual([main, main, main]);
  expect((await first).ok && (await second).ok).toBe(true);
  expect(await manual).toEqual(['delta', 'done']);
});

test('429 只暂停受限配置，队列和新请求使用各自备用，等待期后自动恢复', async ({ context, extId, sw, mock }) => {
  await setStorage(sw, { ...profiles(mock), apiExplain: order('main', 'unused') });
  const page = await options(context, extId);
  await mock.control({ chat: { [main]: { delay: 400, status: 429, retry: '3' }, [backup]: { reply: '{"items":[]}' } } });
  const first = annotate(page, 'first');
  await expect.poll(() => models(mock)).toEqual([main]);
  const waiting = annotate(page, 'second');
  expect((await first).ok && (await waiting).ok).toBe(true);
  await expect(page.locator('.api-cooldown:visible')).toHaveCount(1);
  await mock.control({ chat: {} });
  expect((await explain(page)).at(-1)).toBe('done');
  expect(await models(mock)).toEqual([main, backup, backup, 'mock-chat-3']);
  await expect(page.locator('.api-cooldown:visible')).toHaveCount(0);
  expect((await annotate(page, 'tariffs third')).ok).toBe(true);
  expect((await models(mock)).at(-1)).toBe(main);
  const log = await calls(mock);
  expect(log[0].auth).toBe('Bearer ' + GOOD_KEY);
  expect(log[1]).toMatchObject({ path: '/backup/v1/chat/completions', auth: 'Bearer sk-test-backup' });
});

test('注释数组与旧对象兼容，混合返回时共用校验和去重', async ({ context, extId, sw, mock }) => {
  await setStorage(sw, profiles(mock));
  const page = await options(context, extId);
  const legacy = { p: 1, text: 'tariffs', gloss: '关税', level: 'B2', kind: 'word' };
  const items = [
    legacy,
    { p: 1, text: 'brace', gloss: '支架', level: 'B2', kind: 'word' },
    [1, 'brace', '准备应对。', 'c1', 'sense'],
    [1, 'markets', '缺少字段', 'B2'],
    [1, 'markets', '多余字段', 'B2', 'word', 'extra'],
    [2, 'markets', '段号越界', 'B2', 'word'],
  ];
  await mock.control({ chat: { [main]: { reply: JSON.stringify({ items }) } } });
  expect(await annotate(page, 'markets brace for tariffs')).toEqual({ ok: true, data: [{ items: [
    { text: 'tariffs', gloss: '关税', level: 'B2', kind: 'word' },
    { text: 'brace', gloss: '准备应对', level: 'C1', kind: 'sense' },
  ] }] });
  expect(await models(mock)).toEqual([main]);
});

test('网络中断、空回复、错误 JSON 切换，合法空列表成功，缓存区分真实接口', async ({ context, extId, sw, mock }) => {
  await setStorage(sw, profiles(mock));
  const page = await options(context, extId);
  for (const [i, mode] of [{ disconnect: true }, { reply: '' }, { reply: 'not JSON' },
    { reply: '{"words":[]}' }, { reply: '{"items":[{}]}' }, { reply: '{"items":[[1,"tariffs","税"]]}' }, { status: 401 }].entries()) {
    await mock.control({ chat: { [main]: mode, [backup]: { reply: '{"items":[]}' } } });
    const res = await annotate(page, 'tariffs ' + i);
    expect(res).toEqual({ ok: true, data: [{ items: [] }] });
    expect((await models(mock)).slice(i * 2)).toEqual([main, backup]);
  }
  await mock.control({ chat: {} });
  expect((await annotate(page, 'tariffs 0')).data[0].items[0].text).toBe('tariffs');
  await setStorage(sw, { apiAnnotate: order('alt', 'main') });
  expect((await annotate(page, 'tariffs 0')).data).toEqual([{ items: [] }]);
  expect((await models(mock)).length).toBe(15);
});

test('解释流中断先清空并重新生成，关闭词卡后取消且不再切换', async ({ context, sw, mock }) => {
  await setStorage(sw, profiles(mock));
  await mock.control({ chat: { [main]: { partial: 600 }, [backup]: { delay: 600 } } });
  const { page, card, box } = await cardOnPage(context, mock);
  await expect(box).toContainText('未完成的旧回答');
  await expect(card.locator('.act-ai')).toContainText('正在切换');
  await expect(box).toHaveText('');
  await expect(box).toHaveAttribute('data-state', 'done');
  await expect(box).toContainText('本句含义');
  await expect(box).not.toContainText('未完成的旧回答');
  await card.locator('.act-ai').click();
  await expect(box).toContainText('未完成的旧回答');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(900);
  expect(await models(mock)).toEqual([main, backup, main]);
});

test('全部失败保留词典并可重试，不泄露密钥，不使用库中未分配的配置', async ({ context, sw, mock }) => {
  await setStorage(sw, { ...profiles(mock), autoAI: true });
  await mock.control({ chat: { [main]: { status: 503 }, [backup]: { status: 401 } } });
  const { page, card, box } = await cardOnPage(context, mock);
  await expect(box).toHaveAttribute('data-state', 'error');
  await expect(box).toContainText('401');
  await expect(box).not.toContainText('sk-test');
  const isAnnotation = (e) => e.messages[0].content.includes('"items"');
  await expect.poll(async () => (await calls(mock)).filter(isAnnotation).map((r) => r.model)).toContain(backup);
  await expect(page.locator('#p1')).not.toHaveAttribute('data-ik-ai', 'loading');
  await expect(page.locator('#p1 ik-a[data-l="tariff"]').first()).toBeVisible();
  expect((await calls(mock)).filter((r) => !isAnnotation(r)).map((r) => r.model)).toEqual([main, backup]);
  expect(await models(mock)).not.toContain('mock-chat-3');
  await mock.control({ chat: {} });
  await card.locator('.act-ai').click();
  await expect(box).toHaveAttribute('data-state', 'done');
});

test('只改解释不刷新文章，注释重排取消旧请求并使用新首选，弹窗显示两个首选', async ({ context, extId, sw, mock }) => {
  await setStorage(sw, { ...profiles(mock), autoAI: true });
  await mock.control({ chat: { [main]: { delay: 2000, reply: '{"items":[]}' } } });
  const page = await options(context, extId);
  const article = await context.newPage();
  await article.goto(mock.page('article.html'));
  await expect.poll(() => models(mock)).toEqual([main]);
  await page.click('#apiExplain');
  await page.getByRole('button', { name: '移除 备用接口' }).click();
  await page.click('#apiAnnotate');
  await page.getByRole('button', { name: '下移 Mock' }).click();
  await expect(article.locator('#p1')).toHaveAttribute('data-ik-ai', 'done');
  await expect(article.locator('#p1 ik-a[data-ai="1"]').first()).toBeVisible();
  const before = await models(mock);
  expect(before.filter((m) => m === main)).toHaveLength(1);
  expect(before).toContain(backup);
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 320, height: 720 });
  await popup.goto('chrome-extension://' + extId + '/popup.html');
  await expect(popup.locator('#aiText')).toContainText('AI 注释 · ' + backup);
  await expect(popup.locator('#aiText')).toContainText('AI 解释 · ' + main);
  await page.click('#apiExplain');
  await page.selectOption('#apiAdd', 'alt');
  await article.waitForTimeout(2200);
  expect(await models(mock)).toEqual(before);
  await expect(article.locator('#p1 ik-a[data-ai="1"]').first()).toBeVisible();
});

test('同一预设按功能发送实际思考参数，注释缓存随思考模式区分', async ({ context, extId, sw }) => {
  const page = await options(context, extId);
  // 在测试页加载实际请求模块，模拟传输层。不会请求厂商域名或真实权限。
  const data = await page.evaluate(async () => {
    const { annotate, explain } = await import('./lib/ai.js');
    const { API_PRESETS } = await import('./lib/api-profiles.js');
    const requests = [];
    const original = window.fetch;
    const contains = chrome.permissions.contains;
    try {
      window.fetch = async (url, opts) => {
        const body = JSON.parse(opts.body);
        requests.push({ url, body });
        const content = body.messages[0].content.includes('"items"') ? '{"items":[]}' : '解释成功';
        return Response.json({ choices: [{ message: { content } }] });
      };
      chrome.permissions.contains = async () => true;
      const apiProfiles = [{ ...API_PRESETS[0], id: 'zhipu', apiKey: 'fake' }];
      const route = (thinking) => [{ id: 'zhipu', thinking }];
      await chrome.storage.local.set({ apiProfiles, apiAnnotate: route('disabled'), apiExplain: route('enabled') });
      const input = { paras: [{ text: 'tariffs and steel' }] };
      await annotate(input);
      await explain({ text: 'steel' }, () => {});
      await annotate(input);
      await chrome.storage.local.set({ apiAnnotate: route('enabled') });
      await annotate(input);
      await chrome.storage.local.set({ apiAnnotate: route('disabled') });
      await annotate(input);
      return requests;
    } finally {
      window.fetch = original;
      chrome.permissions.contains = contains;
    }
  });
  expect(data.map((e) => e.body.thinking.type)).toEqual(['disabled', 'enabled', 'enabled']);
  expect(data.every((e) => e.url === API_PRESETS[0].apiBase + '/chat/completions')).toBe(true);
  expect((await getStorage(sw, 'apiExplain')).apiExplain[0].thinking).toBe('enabled');
});

test('超时和段落编号无效都触发切换，备用满额继续排队，第三项不接收请求', async ({ context, extId, sw, mock }) => {
  const s = profiles(mock);
  s.apiProfiles[1].limit = 1;
  await setStorage(sw, { ...s, apiAnnotate: order('main', 'alt', 'unused'), apiExplain: order('alt') });
  const page = await options(context, extId);
  // 缩短等待响应头的计时，不修改连接或排队逻辑。
  await sw.evaluate(() => {
    const original = self.setTimeout;
    self.setTimeout = (fn, ms, ...args) => original(fn, ms === 25000 ? 350 : ms, ...args);
  });
  await mock.control({ chat: { [main]: { delay: 1200 }, [backup]: { partial: 1300 } } });
  const occupying = explain(page);
  await expect.poll(() => models(mock)).toEqual([backup]);
  const pending = annotate(page, 'timeout');
  await expect.poll(() => models(mock)).toEqual([backup, main]);
  await mock.control({ chat: { [main]: { reply: '{"items":[{"p":2,"text":"tariffs","gloss":"税"}]}' } } });
  await page.waitForTimeout(500);
  expect(await models(mock)).toEqual([backup, main]);
  expect((await occupying).at(-1)).toBe('error');
  expect((await pending).ok).toBe(true);
  expect((await annotate(page, 'tariffs invalid paragraph')).data[0].items[0].gloss).toBe('语境·tariffs');
  expect(await models(mock)).toEqual([backup, main, backup, main, backup]);
});

test.describe('API Key 回退到 ChatGPT', () => {
  const planCalls = async (mock) => (await mock.log()).filter((r) => r.path === '/v1/responses');
  const failures = { [main]: { status: 503 }, [backup]: { status: 401 } };
  async function setup(context, extId, sw, mock) {
    await setStorage(sw, profiles(mock));
    const page = await options(context, extId);
    await expect(page.locator('#apiFallbackRow')).toBeHidden();
    await page.click('#cgLogin');
    await expect(page.locator('#cgModel')).toHaveValue('gpt-mock-pro', { timeout: 15000 });
    await expect(page.locator('input[value=chatgpt]')).toBeChecked();
    await expect(page.locator('#apiFallbackRow')).toBeHidden();
    await page.check('input[value=apikey]');
    await expect(page.locator('#apiFallbackRow')).toBeVisible();
    await expect(page.locator('#apiChatgptFallback')).not.toBeChecked();
    return page;
  }
  const toggle = (page) => page.click('label[for=apiChatgptFallback]');

  test('默认关闭，开启后仅在两个接口都失败时使用套餐，直连模式无双重请求', async ({ context, extId, sw, mock }) => {
    const page = await setup(context, extId, sw, mock);
    await mock.control({ chat: failures });
    expect((await explain(page)).at(-1)).toBe('error');
    await toggle(page);
    await expect.poll(async () => (await getStorage(sw, 'apiChatgptFallback')).apiChatgptFallback).toBe(true);
    await page.reload();
    await expect(page.locator('#apiChatgptFallback')).toBeChecked();
    await mock.control({ chat: { [main]: { status: 503 } } });
    expect((await explain(page)).at(-1)).toBe('done');
    await mock.control({ chat: {} });
    expect((await explain(page)).at(-1)).toBe('done');
    expect(await models(mock)).toEqual([main, backup, main, backup, main]);
    expect(await planCalls(mock)).toHaveLength(0);
    await page.check('input[value=chatgpt]');
    await expect(page.locator('#apiFallbackRow')).toBeHidden();
    await mock.control({ responsesError: 'usage_limit' });
    expect((await explain(page)).at(-1)).toBe('error');
    expect(await planCalls(mock)).toHaveLength(1);
    expect(await models(mock)).toHaveLength(5);
    await page.check('input[value=apikey]');
    await expect(page.locator('#apiChatgptFallback')).toBeChecked();
    await page.click('#cgLogout');
    await expect(page.locator('#apiFallbackRow')).toBeHidden();
    expect((await getStorage(sw, 'apiChatgptFallback')).apiChatgptFallback).toBeFalsy();
  });

  test('注释和解释分别沿用账号模型、思考等级与缓存，解释重新生成', async ({ context, extId, sw, mock }) => {
    const page = await setup(context, extId, sw, mock);
    await page.selectOption('#cgAnnotateModel', 'gpt-mock-mini');
    await page.selectOption('#cgAnnotateEffort', 'low');
    await page.selectOption('#cgExplainEffort', 'high');
    await toggle(page);
    await mock.control({ chat: { [main]: { reply: 'bad json' }, [backup]: { status: 429, retry: '60' } } });
    const text = 'new tariffs today';
    expect((await annotate(page, text)).data[0].items[0].text).toBe('tariffs');
    expect(await models(mock)).toEqual([main, backup]);
    expect((await annotate(page, text)).ok).toBe(true);
    expect(await planCalls(mock)).toHaveLength(1);
    await mock.control({ chat: { [main]: { reply: '{"items":[]}' } } });
    expect((await annotate(page, text)).data).toEqual([{ items: [] }]);
    await mock.control({ chat: { [main]: { partial: 600 } } });
    const { box } = await cardOnPage(context, mock);
    await expect(box).toContainText('未完成的旧回答');
    await expect(box).toHaveAttribute('data-state', 'done');
    await expect(box).not.toContainText('未完成的旧回答');
    await expect(box).toContainText('本句含义');
    const plan = await planCalls(mock);
    expect(plan).toHaveLength(2);
    expect(JSON.parse(plan[0].body)).toMatchObject({ model: 'gpt-mock-mini', reasoning: { effort: 'low' } });
    expect(JSON.parse(plan[1].body)).toMatchObject({ model: 'gpt-mock-pro', reasoning: { effort: 'high' } });
    expect(plan[1].auth).not.toContain(GOOD_KEY);
    expect((await getStorage(sw, 'aiProvider')).aiProvider).toBe('apikey');
  });

  test('空列表、连接测试、取消和中途关闭开关均不使用账号', async ({ context, extId, sw, mock }) => {
    const page = await setup(context, extId, sw, mock);
    await toggle(page);
    await mock.control({ chat: failures });
    await page.click('#apiProfiles');
    await page.locator('#apiList .api-row').first().getByText('编辑').click();
    await page.click('#testApi');
    await expect(page.locator('#apiStatus')).toContainText('503');
    await setStorage(sw, { apiAnnotate: [], apiExplain: [] });
    expect((await annotate(page, 'none')).error.code).toBe('no_model');
    expect(await explain(page)).toEqual(['error']);
    await setStorage(sw, { apiExplain: order('main') });
    await mock.control({ chat: { [main]: { partial: 900 } } });
    const card = await cardOnPage(context, mock);
    await expect(card.box).toContainText('未完成的旧回答');
    await card.page.keyboard.press('Escape');
    const pending = explain(page);
    await expect.poll(() => models(mock)).toEqual([main, main, main]);
    await toggle(page);
    expect((await pending).at(-1)).toBe('error');
    expect(await planCalls(mock)).toHaveLength(0);
  });

  test('缺少套餐权限或账号失效时即使保存了开关也不回退', async ({ context, extId, sw, mock }) => {
    await setStorage(sw, { ...profiles(mock), apiChatgptFallback: true, chatgptModel: 'gpt-mock-pro' });
    await mock.control({ omitPlanScope: true, chat: failures });
    const page = await options(context, extId);
    expect((await explain(page)).at(-1)).toBe('error');
    await page.click('#cgLogin');
    await expect(page.locator('#cgSignedIn')).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#apiFallbackRow')).toBeHidden();
    expect((await annotate(page, 'no plan')).ok).toBe(false);
    expect(await planCalls(mock)).toHaveLength(0);
    expect(await models(mock)).toEqual([main, backup, main, backup]);
  });
});
