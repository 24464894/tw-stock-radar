// 會員：登入、註冊、忘記密碼、改名、改密碼、登出、刪除、雲端同步、管理後台。會員伺服器是假的 (cloud.mjs)。
import { test, expect, open, go, hook, stored, signIn, USER, ADMIN, isEnglish } from './helpers.mjs';

test('密碼錯會說，對了就進去，登出回到登入 @phone', async ({ page }) => {
  page.cloud.addUser(USER.email, USER.password);
  await open(page, '#/account');
  const f = hook(page, 'form-login');
  await f.locator('[name=email]').fill(USER.email);
  await f.locator('[name=password]').fill('wrong-password');
  await f.locator('[name=password]').press('Enter');
  await expect(hook(f, 'msg-err')).toBeVisible();
  await signIn(page, USER, { add: false });
  await page.reload();
  await expect(hook(page, 'account-email')).toHaveText(USER.email);
  await hook(page, 'sign-out').click();
  await expect(hook(page, 'form-login')).toBeVisible();
});

test('註冊、兩次密碼不同、忘記密碼', async ({ page }) => {
  await open(page, '#/account');
  await hook(page, 'account-tab-signup').click();
  const f = hook(page, 'form-signup');
  await f.locator('[name=email]').fill('new@example.com');
  await f.locator('[name=password]').fill('password-1');
  await f.locator('[name=password2]').fill('password-2');
  await f.locator('[name=password2]').press('Enter');
  await expect(hook(f, 'msg-err')).toBeVisible();
  expect(page.cloud.users).toHaveLength(0);
  await f.locator('[name=password2]').fill('password-1');
  await f.locator('[name=password2]').press('Enter');
  await expect(hook(page, 'account-email')).toHaveText('new@example.com');
  await hook(page, 'sign-out').click();
  await hook(page, 'account-tab-forgot').click();
  const g = hook(page, 'form-forgot');
  await g.locator('[name=email]').fill('new@example.com');
  await g.locator('[name=email]').press('Enter');
  await expect(hook(g, 'msg-ok')).toBeVisible();
  expect(page.cloud.sent('POST', '/auth/v1/recover')[0].email).toBe('new@example.com');
});

test('改名、改密碼、刪除帳號', async ({ page }) => {
  await signIn(page);
  await hook(page, 'form-name').locator('[name=name]').fill('小明');
  await hook(page, 'form-name').locator('[name=name]').press('Enter');
  await expect.poll(() => page.cloud.table('profiles')[0].display_name).toBe('小明');
  await expect(hook(page, 'account-link')).toContainText('小明');
  const p = hook(page, 'form-newpass');
  await p.locator('[name=password]').fill('new-password-1'); await p.locator('[name=password2]').fill('new-password-1');
  await p.locator('[name=password2]').press('Enter');
  await expect.poll(() => page.cloud.users[0].password).toBe('new-password-1');
  const d = hook(page, 'form-delete');
  await d.locator('[name=confirm]').fill('不是'); await d.locator('[name=confirm]').press('Enter');
  await expect(hook(d, 'msg-err')).toBeVisible();
  expect(page.cloud.table('profiles')).toHaveLength(1);
  await d.locator('[name=confirm]').fill(isEnglish() ? 'delete' : '刪除'); await d.locator('[name=confirm]').press('Enter');
  await expect.poll(() => page.cloud.table('profiles').length).toBe(0);
});

test('第一次登入把這台裝置的東西帶進帳號，之後改的也存雲端', async ({ page }) => {
  const shapes = { v: 1, shapes: [{ id: 'a', t: 'hline', pts: [{ d: '2026-11-02', p: 290 }], c: '#e76624', w: 2 }] };
  await open(page, '#/', { store: { 'tw-stock-radar.watchlist': ['2330', '6488'], 'tw-stock-radar.saved-screens': [{ id: 'local-1', name: '便宜', market: 'all', conds: [{ field: 'pe', op: '<', value: 10 }] }], 'tw-stock-radar.doc.drawings/2330': shapes } });
  const uid = await signIn(page), T = page.cloud;
  await expect.poll(() => T.table('user_docs').length).toBe(1);
  expect(T.table('watchlists')).toMatchObject([{ user_id: uid, codes: ['2330', '6488'] }]);
  expect(T.table('saved_screens')).toMatchObject([{ name: '便宜', market: 'all', conds: [{ field: 'pe', op: '<', value: 10 }] }]);
  expect(T.table('user_docs')).toMatchObject([{ user_id: uid, kind: 'drawings', key: '2330', data: shapes }]);
  expect(await stored(page, 'tw-stock-radar.doc.drawings/2330')).toBeNull();
  await go(page, '#/chart/1103');
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-code', '1103');
  await hook(page, 'watch-add').click();
  await expect.poll(() => T.table('watchlists')[0].codes).toEqual(['2330', '6488', '1103']);
  await go(page, '#/chart/2330');
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-shapes', '1');
  page.answer = true;
  await hook(page, 'draw-clear').click();
  await expect.poll(() => T.table('user_docs').length).toBe(0);
});

test('管理後台：列表、搜尋、設管理員、停用、刪除；一般會員看不到', async ({ page }) => {
  const other = page.cloud.addUser('other@example.com', 'x'.repeat(10));
  await signIn(page, ADMIN, { role: 'admin' });
  await expect(hook(page, 'admin-link')).toBeVisible();
  await go(page, '#/admin');
  await expect(hook(page, 'user-row')).toHaveCount(2);
  await hook(page, 'admin-find').fill('other');
  await expect(hook(page, 'user-row')).toHaveCount(1);
  const row = hook(page, 'user-row', `[data-id="${other}"]`), who = () => page.cloud.table('profiles').find(p => p.id === other);
  await hook(row, 'user-role').click(); await expect.poll(() => who().role).toBe('admin');
  await hook(row, 'user-disable').click(); await expect.poll(() => who().disabled).toBe(true);
  await hook(row, 'user-delete').click(); await expect.poll(() => who()).toBeUndefined();
  await expect(hook(page, 'user-row')).toHaveCount(0);
});

test('管理後台：勾選好幾個一次隱藏，公開的東西也不見；可以取消', async ({ page }) => {
  const ids = [1, 2, 3].map(n => page.cloud.addUser(`t${n}@example.com`, 'x'.repeat(10), { name: `測試 ${n}` })), T = page.cloud;
  const share = (id, user_id, name) => T.table('shared').push({ id, strategy_id: `s-${id}`, user_id, name, description: '', source: '買進: 收盤 > 1\n賣出: 收盤 < 1', settings: {}, version: 1, status: 'public', updated_at: '2026-12-23T04:00:00+00:00' });
  await signIn(page, ADMIN, { role: 'admin' });
  share('aaaaaaaa-0000-4000-8000-000000000001', ids[0], '要藏的'); share('aaaaaaaa-0000-4000-8000-000000000002', ids[2], '留著的');
  await go(page, '#/admin');
  await expect(hook(page, 'user-row')).toHaveCount(4);
  await expect(hook(page, 'user-pick')).toHaveCount(3);                       // 自己不能隱藏
  await expect(hook(page, 'admin-hide')).toBeDisabled();
  await hook(page, 'admin-pick-all').check();
  await expect(hook(page, 'admin-hide')).toContainText('3');
  await hook(page, 'user-row', `[data-id="${ids[2]}"]`).locator('[data-pick]').uncheck();
  await hook(page, 'admin-hide').click();
  await expect(hook(page, 'user-row')).toHaveCount(2);
  expect(T.table('profiles').filter(p => p.hidden).map(p => p.id)).toEqual(ids.slice(0, 2));
  await go(page, '#/strategy/public');
  await expect(hook(page, 'shared-card')).toHaveCount(1); await expect(hook(page, 'shared-card')).toContainText('留著的');
  await expect(hook(page, 'shared-card').locator('small bdi')).toHaveText('匿名會員');   // 名字裡有反向字元也不會弄亂旁邊的日期
  await go(page, '#/strategy/public/aaaaaaaa-0000-4000-8000-000000000001');
  await expect(hook(page, 'shared-hidden')).toBeVisible();                    // 管理員打得開，但有寫別人看不到
  await go(page, '#/admin');
  await hook(page, 'admin-show-hidden').check();
  await expect(hook(page, 'user-row')).toHaveCount(4);
  await hook(page, 'user-row', `[data-id="${ids[0]}"]`).locator('[data-hook="user-unhide"]').click();
  await expect.poll(() => T.table('profiles').filter(p => p.hidden).map(p => p.id)).toEqual([ids[1]]);
  await go(page, '#/strategy/public');
  await expect(hook(page, 'shared-card')).toHaveCount(2);
});

test('資料庫還沒跑隱藏會員的 SQL：後台照常，只是沒有隱藏', async ({ page }) => {
  await signIn(page, ADMIN, { role: 'admin' });
  page.cloud.addUser('old@example.com', 'x'.repeat(10)); page.cloud.table('profiles').forEach(p => { delete p.hidden; });
  await go(page, '#/admin');
  await expect(hook(page, 'user-row')).toHaveCount(2);
  await expect(hook(page, 'admin-hide-off')).toBeVisible(); await expect(hook(page, 'user-pick')).toHaveCount(0); await expect(hook(page, 'user-disable')).toHaveCount(1);
});

test('一般會員打開管理後台沒有資料', async ({ page }) => {
  await signIn(page);
  await expect(hook(page, 'admin-link')).toBeHidden();
  await go(page, '#/admin');
  await expect(hook(page, 'user-row')).toHaveCount(0);
  expect(page.cloud.sent('POST', '/rest/v1/rpc/admin_list_users')).toEqual([]);
});

test('連不上會員伺服器時，看盤照常', async ({ page }) => {
  await page.route(/supabase\.co\//, r => r.abort());
  await open(page, '#/chart/2330');
  await expect(hook(page, 'chart-cell')).toHaveAttribute('data-bars', '130');
  await expect(hook(page, 'watch-row').first()).toBeVisible();
  expect(String(await stored(page, 'tw-stock-radar.last-symbol'))).toBe('2330');
});
