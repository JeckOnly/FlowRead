import { test, expect, getStorage, setStorage, cardLocator, waitAnnotated } from './helpers.js';

test('切换设置分区保留词本草稿，后退、刷新与未知链接正确定位', async ({ context, extId }) => {
  const page = await context.newPage();
  const options = `chrome-extension://${extId}/options.html`;
  await page.goto(options);
  await expect(page.locator('main section:visible')).toHaveId('display');
  await page.locator('nav a[href="#lists"]').click();
  await page.fill('#learningList', 'breeze');
  await page.locator('nav a[href="#level-section"]').click();
  await page.click('#quizStart');
  await expect(page.locator('#quizGrid input')).toHaveCount(40);
  await page.goBack();
  await expect(page.locator('nav [aria-current]')).toHaveAttribute('href', '#lists');
  await expect(page.locator('#learningList')).toHaveValue('breeze');
  await page.goForward();
  await expect(page.locator('#quiz')).toBeVisible();
  await page.reload();
  await expect(page.locator('main section:visible')).toHaveId('level-section');
  await page.goto(options + '#unknown');
  await expect(page.locator('nav [aria-current]')).toHaveAttribute('href', '#display');
});

test('弹窗切换词汇量和位置同步到设置页，总开关、词本入口可用', async ({ context, extId, sw }) => {
  const settings = await context.newPage();
  const root = `chrome-extension://${extId}/`;
  await settings.goto(root + 'options.html');
  await expect(settings.locator('#glossScaleValue')).toHaveText('100%');
  const popup = await context.newPage();
  await popup.goto(root + 'popup.html?url=https://www.reuters.com/');
  await popup.selectOption('#preset', '6000');
  await expect(popup.locator('#levelName')).toHaveText('六级');
  await expect(settings.locator('#levelNum')).toHaveValue('6000');
  await popup.getByText('词下方', { exact: true }).click();
  await expect(settings.locator('#glossPreview ruby').first()).toHaveCSS('ruby-position', 'under');
  await popup.locator('#siteOn + span').click();
  await expect.poll(() => getStorage(sw, ['disabledSites'])).toEqual({ disabledSites: ['www.reuters.com'] });
  await popup.locator('#enabled + span').click();
  await expect(popup.locator('#body')).toHaveJSProperty('inert', true);
  await expect(settings.locator('#enabled')).not.toBeChecked();
  const opened = context.waitForEvent('page');
  await popup.click('#counts');
  const lists = await opened;
  await expect(lists).toHaveURL(root + 'options.html#lists');
  await expect(lists.locator('#learningList')).toBeVisible();
});

test('词卡中未配置 AI 的链接直达模型设置', async ({ context, mock }) => {
  const page = await context.newPage();
  await page.goto(mock.page('article.html'));
  await waitAnnotated(page, '#p1');
  await page.locator('#p1 ik-a[data-l="tariff"]').first().click();
  const card = cardLocator(page);
  await card.getByRole('button', { name: 'AI 语境解释' }).click();
  const opened = context.waitForEvent('page');
  await card.getByText('打开 FlowRead 设置').click();
  const settings = await opened;
  await expect(settings.locator('nav [aria-current]')).toHaveAttribute('href', '#ai');
  await expect(settings.locator('#apiKey')).toBeVisible();
});

test('五种界面语言的授权弹窗与窄屏设置页完整显示', async ({ context, extId, sw }) => {
  const page = await context.newPage();
  const root = `chrome-extension://${extId}/`;
  for (const uiLanguage of ['zh_CN', 'zh_TW', 'en', 'ja', 'ko']) {
    await setStorage(sw, { uiLanguage });
    await page.setViewportSize({ width: 320, height: 600 });
    await page.goto(root + 'popup.html?url=https://example.org/');
    await expect(page.locator('#grantBtn')).toBeVisible();
    await expect(page.locator('#autoPrivacy')).toContainText('AI');
    await expect(page.locator('#autoAI')).toHaveAttribute('aria-describedby', /autoPrivacy/);
    await expect(page.locator('#levelName')).not.toBeEmpty();
    await expect(page.locator('.mode-sample')).toHaveCount(4);
    expect(await page.evaluate(() => document.body.scrollWidth), uiLanguage).toBeLessThanOrEqual(320);
    expect(await page.evaluate(() => document.body.offsetHeight), uiLanguage).toBeLessThanOrEqual(600);

    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(root + 'options.html');
    await expect(page.locator('#uiLanguage')).toHaveValue(uiLanguage);
    await expect(page.locator('nav a')).toHaveCount(7);
    for (const link of await page.locator('nav a').all()) {
      await link.click();
      await expect(link).toHaveAttribute('aria-current', 'page');
      await expect(page.locator('main section:visible')).toHaveCount(1);
      if (await link.getAttribute('href') === '#about') {
        const policy = page.locator('#privacy');
        await expect(policy.locator('article')).toHaveCount(2);
        const lang = uiLanguage.startsWith('zh') ? 'zh-CN' : 'en';
        await expect(policy.locator('details[open]')).toHaveAttribute('lang', lang);
        await expect(policy.locator('article:visible')).toContainText('ChatGPT');
      }
      expect(await page.evaluate(() => document.body.scrollWidth), uiLanguage).toBeLessThanOrEqual(360);
    }
  }
});

test('离线打开内置政策，能切换中英文并返回 AI 设置', async ({ context, extId }) => {
  const page = await context.newPage();
  await context.setOffline(true);
  await page.goto(`chrome-extension://${extId}/options.html#ai`);
  await page.locator('#ai a[data-i18n="privacy_policy"]').click();
  await expect(page.locator('nav [aria-current]')).toHaveAttribute('href', '#about');
  await expect(page.locator('#privacy article[lang="zh-CN"]')).toContainText('选中文字及上下文');
  await page.locator('#privacy details[lang="en"] summary').click();
  await expect(page.locator('#privacy article[lang="en"]')).toBeVisible();
  await expect(page.locator('#about a[href^="http"]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('#privacy article:visible')).toContainText('词本同步');
  await page.goBack();
  await expect(page.locator('#ai')).toBeVisible();
});
