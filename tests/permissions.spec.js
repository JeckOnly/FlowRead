import fs from 'node:fs';
import { test, expect, setStorage, getStorage, waitRegistered, annotatedWords, cardLocator, GOOD_KEY } from './helpers.js';
import { DEFAULT_MATCHES, patternToRegExp, matchesAny } from '../extension/lib/sites.js';

const manifest = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'));

test.describe('首次访问未授权网站', () => {
  // 仅在此测试的临时浏览器中通过调试管道触发真实的工具栏操作。
  test.use({ extraBrowserArgs: ['--enable-unsafe-extension-debugging'] });

  test('点击图标才获得当前网址，未配置 AI 也能看到单站授权入口', async ({ context, sw, extId }) => {
    const options = await context.newPage();
    await options.goto(`chrome-extension://${extId}/options.html`);
    const page = await context.newPage();
    const url = 'https://unlisted.example/story';
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<p>English text</p>' }));
    await page.goto(url);
    await page.bringToFront();
    const readUrl = () => sw.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].url);
    expect(await readUrl()).toBeUndefined();

    const browser = await context.browser().newBrowserCDPSession();
    const { targetInfos } = await browser.send('Target.getTargets', { filter: [{ type: 'tab' }] });
    const tab = targetInfos.find((t) => t.url === url);
    await browser.send('Extensions.triggerAction', { id: extId, targetId: tab.targetId });
    await expect.poll(readUrl).toBe(url);
    await expect.poll(() => options.evaluate(() => {
      const [popup] = chrome.extension.getViews({ type: 'popup' });
      const doc = popup?.document;
      if (!doc?.getElementById('grantBtn')?.checkVisibility()) return null;
      return doc.getElementById('grantHost').textContent;
    })).toBe('unlisted.example');
    expect(await sw.evaluate(() => chrome.permissions.contains({ origins: ['https://unlisted.example/*'] }))).toBe(false);
  });
});

test.describe('网站权限', () => {
  test('manifest 不再申请 <all_urls>；默认只在指定新闻和视频网站运行', () => {
    const all = [...manifest.host_permissions, ...manifest.permissions];
    expect(manifest.permissions).toContain('activeTab');
    expect(manifest.permissions).not.toContain('tabs');
    expect(all).not.toContain('<all_urls>');
    expect(all.some((p) => /^\*:\/\/\*\/\*$|^https?:\/\/\*\/\*$/.test(p))).toBe(false);
    expect(manifest.content_scripts[0].matches).toEqual(DEFAULT_MATCHES);
    for (const p of DEFAULT_MATCHES) expect(manifest.host_permissions).toContain(p);
    for (const url of [
      'https://edition.cnn.com/2026/10/10/world/x', 'https://www.nbcnews.com/politics/x', 'https://www.cnbc.com/2026/10/10/x.html',
      'https://www.reuters.com/world/x/', 'https://www.bbc.com/news/articles/x', 'https://www.bbc.co.uk/news/x',
      'https://news.google.com/home', 'https://www.wsj.com/articles/x', 'https://www.youtube.com/watch?v=x', 'https://m.youtube.com/watch?v=x',
      'https://www.nytimes.com/2026/10/10/x.html', 'https://abcnews.go.com/x',
    ]) expect(matchesAny(url, DEFAULT_MATCHES), url).toBe(true);
    for (const url of ['https://www.google.com/search?q=x', 'https://example.com/', 'https://cnn.com.evil.example/x', 'https://notcnn.com/']) {
      expect(matchesAny(url, DEFAULT_MATCHES), url).toBe(false);
    }
    expect(manifest.optional_host_permissions).toEqual(['https://*/*', 'http://*/*']);
    expect(patternToRegExp('*://*.cnn.com/*').test('https://cnn.com/')).toBe(true);
  });

  test('未启用的网站不运行；启用后注册脚本并立即注入当前页；移除后停止', async ({ context, mock, sw, extId }) => {
    await sw.evaluate(async () => {
      const { devConfig } = await chrome.storage.local.get('devConfig');
      await chrome.storage.local.set({ devConfig: { ...devConfig, extraSites: [] } });
    });
    await waitRegistered(sw, false);

    const page = await context.newPage();
    await page.goto(mock.page('article.html'));
    await page.waitForTimeout(1500);
    expect(await page.locator('ik-a').count()).toBe(0);

    // 127.0.0.1 已有回调所需的主机权限，真实的 permissions.request 会直接通过。
    const opt = await context.newPage();
    await opt.goto(`chrome-extension://${extId}/options.html#sites`);
    await expect(opt.locator('#defaultSites')).toContainText('YouTube');
    await expect(opt.locator('#extraEmpty')).toBeVisible();
    const popup = await context.newPage();
    // 用标签页打开弹窗时，让它查询文章所在的标签页。
    await popup.addInitScript((url) => {
      const query = chrome.tabs.query.bind(chrome.tabs);
      chrome.tabs.query = () => query({ url });
    }, page.url());
    await popup.goto(`chrome-extension://${extId}/popup.html`);
    await popup.getByRole('button', { name: '只在此网站启用' }).click();
    await expect(popup.locator('#siteOn')).toBeChecked();
    await expect(popup.locator('#host')).toHaveText('127.0.0.1');
    await page.bringToFront();
    await page.waitForSelector('#p1 ik-a');
    await waitRegistered(sw, true);
    expect((await getStorage(sw, ['enabledSites'])).enabledSites).toEqual(['http://127.0.0.1/*']);

    // 新打开的页面由注册的脚本注入
    const page2 = await context.newPage();
    await page2.goto(mock.page('nyt-like.html'));
    await page2.waitForSelector('#n1 ik-a');

    // 设置页移除
    await opt.bringToFront();
    await expect(opt.locator('#extraSites')).toContainText('127.0.0.1');
    await opt.getByRole('button', { name: '移除 http://127.0.0.1/*' }).click();
    await expect(opt.locator('#extraEmpty')).toBeVisible();
    await waitRegistered(sw, false);
    const page3 = await context.newPage();
    await page3.goto(mock.page('article.html'));
    await page3.waitForTimeout(1500);
    expect(await page3.locator('ik-a').count()).toBe(0);
  });

  test('弹窗：默认网站显示开关；其他网站显示「在此网站启用」', async ({ context, extId }) => {
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extId}/popup.html?url=${encodeURIComponent('https://www.bbc.com/news/articles/abc')}`);
    await expect(popup.locator('#siteRow')).toBeVisible();
    await expect(popup.locator('#host')).toHaveText('www.bbc.com');
    await expect(popup.locator('#siteOn')).toBeChecked();
    await expect(popup.locator('#grantRow')).toBeHidden();

    await popup.goto(`chrome-extension://${extId}/popup.html?url=${encodeURIComponent('https://blog.example.org/post')}`);
    await expect(popup.locator('#grantRow')).toBeVisible();
    await expect(popup.locator('#grantHost')).toHaveText('blog.example.org');
    await expect(popup.getByRole('button', { name: '在所有网站启用' })).toBeVisible();
    await expect(popup.getByRole('button', { name: '只在此网站启用' })).toBeVisible();
    await expect(popup.locator('#siteRow')).toBeHidden();

    await popup.evaluate(() => {
      chrome.permissions.request = async ({ origins }) => {
        window.requestedOrigins = origins;
        return false;
      };
    });
    await popup.locator('#grantBtn').click();
    expect(await popup.evaluate(() => window.requestedOrigins)).toEqual(['https://blog.example.org/*']);
    await expect(popup.locator('#grantErr')).toHaveText('没有获得授权');
    await expect(popup.locator('#grantBtn')).toBeEnabled();

    await popup.goto(`chrome-extension://${extId}/popup.html?url=chrome://settings/`);
    await expect(popup.locator('#siteUnavailable')).toBeVisible();
    await expect(popup.locator('#grantRow')).toBeHidden();
    await expect(popup.locator('#siteRow')).toBeHidden();
  });

  test('在所有网站启用：一次授权后注册覆盖所有网站的脚本（排除默认网站），关闭后撤销', async ({ context, mock, sw, extId }) => {
    // 去掉测试用的 127.0.0.1 单站注册，只靠「所有网站」
    await sw.evaluate(async () => {
      const { devConfig } = await chrome.storage.local.get('devConfig');
      await chrome.storage.local.set({ devConfig: { ...devConfig, extraSites: [] } });
    });
    await expect.poll(() => sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)).toBe(0);
    // Chrome 的授权弹窗无法自动点击：在后台把「是否已授权所有网站」桩为已授权，其余流程都是真实的
    await sw.evaluate(() => {
      const orig = chrome.permissions.contains.bind(chrome.permissions);
      globalThis.__allGranted = true;
      chrome.permissions.contains = async (p) => (globalThis.__allGranted && p.origins?.some((o) => o === 'https://*/*' || o === 'http://*/*')) ? true : orig(p);
    });

    const opt = await context.newPage();
    await opt.goto(`chrome-extension://${extId}/options.html#sites`);
    await expect(opt.locator('#allSites')).not.toBeChecked();
    const res = await opt.evaluate(() => chrome.runtime.sendMessage({ type: 'enableAllSites' }));
    expect(res.ok).toBe(true);
    const regs = await sw.evaluate(() => chrome.scripting.getRegisteredContentScripts());
    expect(regs).toHaveLength(1);
    expect(regs[0].id).toBe('inkling-all-sites');
    expect(regs[0].matches.sort()).toEqual(['http://*/*', 'https://*/*']);
    expect(regs[0].excludeMatches).toContain('*://*.bbc.com/*');
    await opt.reload();
    await expect(opt.locator('#allSites')).toBeChecked();

    // 非默认网站（测试页在 127.0.0.1）直接生效
    const page = await context.newPage();
    await page.goto(mock.page('article.html'));
    await page.waitForSelector('#p1 ik-a');
    // 弹窗：已授权所有网站时，任意网站都显示普通开关
    const popup = await context.newPage();
    await popup.goto(`chrome-extension://${extId}/popup.html?url=${encodeURIComponent('https://blog.example.org/post')}`);
    await expect(popup.locator('#siteRow')).toBeVisible();
    await expect(popup.locator('#grantRow')).toBeHidden();

    // 关闭：撤销授权、注销脚本
    await sw.evaluate(() => { globalThis.__allGranted = false; });
    await opt.bringToFront();
    await opt.locator('#allSites + span').click();
    await expect(opt.locator('#allSites')).not.toBeChecked();
    await expect.poll(() => sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length)).toBe(0);
    expect((await sw.evaluate(() => chrome.storage.local.get('allSites'))).allSites).toBe(false);
    const page2 = await context.newPage();
    await page2.goto(mock.page('article.html'));
    await page2.waitForTimeout(1500);
    expect(await page2.locator('ik-a').count()).toBe(0);
  });

  test('自定义 API 地址未授权时给出明确提示', async ({ context, extId }) => {
    const opt = await context.newPage();
    await opt.goto(`chrome-extension://${extId}/options.html`);
    const res = await opt.evaluate((key) => chrome.runtime.sendMessage({
      type: 'listModels', provider: 'apikey', apiBase: 'http://localhost:18080/v1', apiKey: key,
    }), GOOD_KEY);
    expect(res.ok).toBe(false);
    expect(res.error.message).toContain('还没有授权访问 localhost:18080');
  });
});

test.describe('YouTube 字幕', () => {
  test('字幕里的生词被注释（浅色释义），点击出词卡且不触发播放器点击；字幕不做 AI 优化', async ({ context, mock, sw }) => {
    await setStorage(sw, { apiBase: `${mock.base}/v1`, apiKey: GOOD_KEY, apiModel: 'mock-chat-1', autoAI: true });
    const page = await context.newPage();
    await page.goto(mock.page('youtube-like.html'));
    await page.waitForSelector('#cw0 ik-a');
    expect(await annotatedWords(page, '#cw0')).toEqual(expect.arrayContaining(['tariffs', 'exacerbate']));
    expect(await page.$eval('#cw0 rt', (el) => getComputedStyle(el).color)).toBe('rgb(255, 212, 121)');

    // 字幕换行后很快被注释
    await page.waitForSelector('#cw1 ik-a', { timeout: 4000 });
    expect(await annotatedWords(page, '#cw1')).toEqual(expect.arrayContaining(['protracted', 'rattled']));
    await page.locator('#cw1 ik-a[data-w="protracted"]').click();
    await expect(cardLocator(page).locator('.word')).toHaveText('protracted');
    expect(await page.evaluate(() => window.playerClicks)).toBe(0);

    // 被行数截断的标题只加下划线，不撑高行距
    await page.waitForSelector('#clamped ik-a');
    expect(await page.locator('#clamped ik-a').count()).toBeGreaterThan(1);
    expect(await page.locator('#clamped rt').count()).toBe(0);
    expect(await page.$eval('#clamped', (el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(40);

    // 标题照常走 AI 优化，字幕不请求
    await expect(page.locator('#title')).toHaveAttribute('data-ik-ai', 'done');
    const bodies = (await mock.log()).filter((e) => e.path === '/v1/chat/completions').map((e) => e.body);
    expect(bodies.some((b) => b.includes('How tariffs exacerbate inflation'))).toBe(true);
    expect(bodies.some((b) => b.includes('rattled markets') || b.includes('could exacerbate inflation'))).toBe(false);
  });
});
