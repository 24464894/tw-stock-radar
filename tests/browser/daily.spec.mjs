// 每晚自選日報的開關，和信裡的連結打開的頁面。信的內容和寄信在 tests/test_daily_mail.py。
import { test, expect, open, go, hook, signIn, isEnglish } from './helpers.mjs';

test('每晚自選日報：預設關著，打開後兩頁都一樣 @phone', async ({ page }) => {
  await signIn(page);
  await go(page, '#/today');
  const today = hook(page, 'today').locator('[data-hook="daily-switch"]');
  await expect(today).not.toBeChecked();
  expect(page.cloud.sent('POST', '/rest/v1/rpc/mail_daily_set')).toEqual([]);
  await hook(page, 'today').locator('[data-hook="daily-card"] label').click();
  await expect(today).toBeChecked();
  expect(page.cloud.sent('POST', '/rest/v1/rpc/mail_daily_set')).toEqual([{ p_on: true }]);
  await go(page, '#/alerts');
  const alerts = page.locator('#view-alerts');
  await expect(alerts.locator('[data-hook="daily-switch"]')).toBeChecked();
  await expect(alerts.locator('[data-hook="mail-switch"]'), '警示寄信是另一個開關').not.toBeChecked();
  await alerts.locator('[data-hook="daily-card"] label').click();
  await expect(alerts.locator('[data-hook="daily-switch"]')).not.toBeChecked();
  expect(page.cloud.sent('POST', '/rest/v1/rpc/mail_daily_set')).toEqual([{ p_on: true }, { p_on: false }]);
});

test('自選日報信裡的連結：按了才算，合在一封的可以兩種都停', async ({ page }) => {
  const t = n => `${n}0000000-0000-4000-8000-000000000000`, sent = name => page.cloud.sent('POST', `/rest/v1/rpc/${name}`), state = s => expect(hook(page, 'mail-page')).toHaveAttribute('data-state', s);
  await open(page, `#/daily-on?t=${t(1)}`);
  await expect(hook(page, 'mail-page-go')).toBeVisible(); expect(sent('mail_daily_confirm')).toEqual([]);
  await hook(page, 'mail-page-go').click(); await state('done');
  expect(sent('mail_daily_confirm')).toEqual([{ p_token: t(1) }]);
  await go(page, `#/daily-off?t=${t(2)}`); await hook(page, 'mail-page-go').click(); await state('bad');
  expect(sent('mail_daily_off')).toEqual([{ p_token: t(2) }]); expect(sent('mail_off'), '警示信不受影響').toEqual([]);
  await go(page, `#/mail-off?t=${t(1)}&d=${t(3)}`); await expect(hook(page, 'mail-page')).toContainText(isEnglish() ? 'both' : '警示信和自選日報');
  await hook(page, 'mail-page-go').click(); await state('done');
  expect(sent('mail_off')).toEqual([{ p_token: t(1) }]); expect(sent('mail_daily_off').at(-1)).toEqual({ p_token: t(3) });
});
