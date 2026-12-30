import { test, expect, mockAPI, setStorage, getStorage, waitAnnotated, cardLocator } from './helpers.js';

async function chooseGloss(opt, lang) {
  await opt.locator('#glossLanguage').selectOption(lang);
}

test.describe('内置日语和韩语释义包', () => {
  test('断网后首次切换日语和韩语，词卡、缺词提示和已打开的页面随之更新', async ({ context, mock, extId, sw }) => {
    const opt = await context.newPage();
    await opt.goto(`chrome-extension://${extId}/options.html`);
    await expect(opt.locator('#glossLanguage')).toHaveValue('zh');
    await expect(opt.locator('#packUpdate, #packDelete')).toHaveCount(0);
    const page = await context.newPage();
    await page.goto(mock.page('article.html'));
    await waitAnnotated(page, '#p1');
    const tariff = page.locator('#p1 ik-a[data-l="tariff"]').first();
    await context.setOffline(true);

    await chooseGloss(opt, 'ja');
    await expect(tariff.locator('rt')).toHaveText('関税');
    await expect(page.locator('#p1 ik-a[data-l="stagnation"] rt')).toHaveText('停滞');
    await tariff.click();
    await expect(cardLocator(page).locator('.defs')).toContainText('関税');
    await expect(cardLocator(page).locator('.note.src')).toContainText('维基词典');
    await page.keyboard.press('Escape');

    await chooseGloss(opt, 'ko');
    await expect(tariff.locator('rt')).toHaveText('관세');
    const missing = page.locator('#p1 ik-a[data-l="retaliate"]');
    await expect(missing).toHaveCount(1);
    await expect(missing.locator('rt')).toHaveCount(0);
    await missing.click();
    await expect(cardLocator(page).locator('.note')).toContainText('韩语释义');
    await page.keyboard.press('Escape');
    await opt.reload();
    await expect(opt.locator('#glossLanguage')).toHaveValue('ko');

    await chooseGloss(opt, 'zh');
    await expect(tariff.locator('rt')).toHaveText('关税');
    await chooseGloss(opt, 'ja');
    await expect(tariff.locator('rt')).toHaveText('関税');
    expect((await getStorage(sw, ['glossLanguage'])).glossLanguage).toBe('ja');
  });

  test('释义语言为日语时，AI 解释用日语输出（含日语栏目名）', async ({ context, mock, extId, sw }) => {
    await setStorage(sw, mockAPI(mock));
    const opt = await context.newPage();
    await opt.goto(`chrome-extension://${extId}/options.html`);
    await chooseGloss(opt, 'ja');
    await expect.poll(async () => (await getStorage(sw, ['glossLanguage'])).glossLanguage).toBe('ja');
    const page = await context.newPage();
    await page.goto(mock.page('article.html'));
    await waitAnnotated(page, '#p1');
    await page.locator('#p1 ik-a[data-l="tariff"]').first().click();
    await cardLocator(page).getByRole('button', { name: 'AI 语境解释' }).click();
    await expect(cardLocator(page).locator('.ai')).toHaveAttribute('data-state', 'done');
    const sys = JSON.parse((await mock.log()).filter((e) => e.path === '/v1/chat/completions').pop().body).messages[0].content;
    expect(sys).toContain('用日本語');
    expect(sys).toContain('この文での意味');
    expect(sys).toContain('日语母语读者');
  });
});
