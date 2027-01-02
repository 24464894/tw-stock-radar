// 交流區：曬單、留言、檢舉、封鎖、站長處理。會員、貼文和買賣都是編的，連的是假的會員伺服器。
import { test, expect, open, go, hook, stock, daily, signIn, USER, ADMIN, isEnglish } from './helpers.mjs';
import { addPost, addComment } from './communityCloud.mjs';
import { chinese } from './chinese.mjs';

const HOLD = 'tw-stock-radar.doc.holdings/main', PAPER = 'tw-stock-radar.doc.paper/main';
const box = page => hook(page, 'dialog'), ok = page => hook(page, 'dialog-ok').click(), gone = page => expect(box(page)).toHaveCount(0);
const D = page => page.cloud.community, post = (page, i = 0) => hook(page, 'cm-post').nth(i);
const other = (page, name = '小華') => page.cloud.addUser(`${name}@example.com`, 'x', { name });
const fits = async page => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), '整頁不能左右捲動').toBeLessThanOrEqual(0);
const holdings = () => { const day = daily('2330').bars.at(-10); return { day, rows: [[day[0], '2330', 'b', 3000, day[4], 0, 0]] }; };
/** 登入前就記在這台裝置，登入後會帶進帳號 */
async function member(page, { name = '小明', docs = {}, ...more } = {}) {
  await page.addInitScript(d => { if (origin === 'null' || sessionStorage.getItem('docs')) return; sessionStorage.setItem('docs', '1'); for (const [k, v] of Object.entries(d)) localStorage.setItem(k, JSON.stringify(v)); }, docs);
  const id = await signIn(page, USER, more); page.cloud.t.profiles.find(p => p.id === id).display_name = name;
  return id;
}

test('沒登入只能看，按曬單會請你登入 @phone', async ({ page }) => {
  const id = addPost(page.cloud, other(page), { p_body: '<img src=x onerror=alert(1)> 看好\n第二行' });
  await open(page, '#/community');
  await expect(post(page)).toHaveAttribute('data-code', '2330');
  await expect(hook(post(page), 'cm-ret')).toHaveText('+8.35%');
  await expect(hook(post(page), 'cm-body')).toHaveText('<img src=x onerror=alert(1)> 看好\n第二行', { useInnerText: true });
  expect(await post(page).locator('img[src=x]').count(), '別人寫的標籤不能變成網頁').toBe(0);
  for (const h of ['cm-money', 'cm-report', 'cm-block', 'cm-delete', 'cm-remove']) await expect(hook(post(page), h)).toHaveCount(0);
  await fits(page);
  await hook(page, 'cm-new').click();
  await expect(hook(page, 'cm-need')).toBeVisible(); await expect(box(page)).toHaveCount(0);
  await hook(post(page), 'cm-open').click();
  await expect.poll(() => page.url()).toContain(`#/community/post/${id}`);
  await expect(hook(page, 'cm-form')).toHaveCount(0);
  await hook(hook(page, 'cm-talk'), 'cm-login').click();
  await expect(hook(page, 'form-login')).toBeVisible();
  expect(page.cloud.calls.some(c => /community_(post|comment|report|block|delete)/.test(c.path))).toBe(false);
});

test('曬我的持股：預設只公開報酬率，勾了才有價格和股數 @phone', async ({ page }) => {
  const { day, rows } = holdings(), now = stock('2330').close, ret = Math.round((now / day[4] - 1) * 1e4) / 100;
  await member(page, { docs: { [HOLD]: { v: 1, discount: 60, rows } } });
  await go(page, '#/holdings');
  await hook(page, 'hd-share').click();
  const see = hook(page, 'cm-preview');
  await expect(see).toHaveAttribute('data-ret', String(ret));
  expect(page.url(), '股票代號不留在網址').not.toContain('2330');
  await expect(hook(see, 'cm-money')).toHaveCount(0);
  await hook(page, 'cm-text').fill('站上均線就買');
  await expect(hook(see, 'cm-body')).toHaveText('站上均線就買');
  const over = () => box(page).evaluate(e => [Math.round(e.getBoundingClientRect().left), Math.round(innerWidth - e.getBoundingClientRect().right), e.scrollWidth - e.clientWidth]);
  const [l, r, s] = await over(); expect(Math.min(l, r)).toBeGreaterThanOrEqual(0); expect(s, '對話框不能左右捲動').toBeLessThanOrEqual(0);
  await ok(page); await gone(page);
  await expect(post(page)).toHaveAttribute('data-ret', String(ret));
  await expect(hook(post(page), 'cm-money')).toHaveCount(0);
  const sent = page.cloud.sent('POST', '/rest/v1/rpc/community_post');
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ p_code: '2330', p_source: 'holdings', p_state: 'open', p_day: '2026-12-23', p_ret: ret, p_cost: null, p_price: null, p_qty: null, p_body: '站上均線就買' });
  // 第二篇兩個都勾
  await hook(page, 'cm-new').click();
  await hook(page, 'cm-pick').selectOption('0');
  await hook(page, 'cm-show-price').check(); await hook(page, 'cm-show-qty').check();
  await expect(hook(see, 'cm-money')).toContainText(day[4].toFixed(2));
  await ok(page); await gone(page);
  await expect(hook(post(page), 'cm-money')).toContainText(now.toFixed(2));
  expect(page.cloud.sent('POST', '/rest/v1/rpc/community_post')[1]).toMatchObject({ p_cost: day[4], p_price: now, p_qty: 3000 });
  await fits(page);
});

test('曬模擬交易：寫明不是真的買賣', async ({ page }) => {
  const bars = daily('2330').bars, at = Date.parse(`${bars.at(-4)[0]}T20:00:00+08:00`);
  await member(page, { docs: { [PAPER]: { v: 1, cash: 1000000, discount: 60, at: at - 3600e3, divs: [], orders: [{ id: 'p1', code: '2330', side: 'buy', type: 'open', qty: 2000, at, st: 'wait' }] } } });
  await go(page, '#/paper/manual');
  await hook(page, 'paper-share').click();
  await expect(hook(page, 'cm-preview')).toHaveAttribute('data-source', 'paper');
  await ok(page); await gone(page);
  await expect(post(page)).toHaveAttribute('data-source', 'paper');
  await expect(hook(post(page), 'cm-from')).toContainText(isEnglish() ? 'not a real trade' : '不是真的買賣');
  await hook(page, 'cm-new').click();
  await hook(page, 'cm-src-holdings').click();
  await expect(hook(page, 'cm-none')).toBeVisible();
  await ok(page); await expect(box(page), '沒有選就不能貼').toBeVisible();
  await hook(page, 'cm-none').locator('a').click();
  await gone(page); await expect(hook(page, 'page-holdings')).toBeVisible();
});

test('自己填：價格不對會說，填好看得到預覽，資料庫擋下來會說原因 @phone', async ({ page }) => {
  const bars = daily('2317').bars, a = bars.at(-20), z = bars.at(-5);
  await member(page);
  await go(page, '#/community');
  await hook(page, 'cm-new').click();
  await hook(page, 'cm-src-manual').click();
  await hook(page, 'cm-state-closed').click();
  const f = (k, v) => box(page).locator(`[name=${k}]`).fill(String(v));
  await f('code', '2317'); await f('d0', a[0]); await f('px0', a[2] * 2); await f('d1', z[0]); await f('px1', z[4]);
  await expect(hook(page, 'cm-bad')).toContainText(String(a[2]));
  await expect(hook(page, 'cm-preview')).toHaveCount(0);
  await f('px0', a[4]);
  await expect(hook(page, 'cm-preview')).toHaveAttribute('data-code', '2317');
  const ret = Number(await hook(page, 'cm-preview').getAttribute('data-ret')), gross = (z[4] / a[4] - 1) * 100;
  expect(ret).toBeLessThan(gross); expect(ret).toBeGreaterThan(gross - 1);
  await hook(page, 'cm-text').fill('加LINE 看更多');
  await ok(page);
  await expect(box(page).locator('[role=alert]').last()).toContainText(isEnglish() ? 'Contact details' : '聯絡方式');
  await hook(page, 'cm-text').fill('停利');
  await ok(page); await gone(page);
  await expect(post(page)).toHaveAttribute('data-ret', String(ret));
});

test('留言、刪留言、刪貼文 @phone', async ({ page }) => {
  const them = other(page), id = addPost(page.cloud, them);
  addComment(page.cloud, them, id, '第一則');
  await member(page);
  await go(page, `#/community/post/${id}`);
  await expect(hook(page, 'cm-comment')).toHaveCount(1);
  await page.locator('.cm-form textarea').fill('看 https://x.y');
  await hook(page, 'cm-send').click();
  await expect(hook(page, 'cm-refused')).toBeVisible();
  await expect(page.locator('.cm-form textarea'), '被擋下來，打的字還在').toHaveValue('看 https://x.y');
  await page.locator('.cm-form textarea').fill('<b>同意</b>');
  await hook(page, 'cm-send').click();
  await expect(hook(page, 'cm-comment')).toHaveCount(2);
  await expect(hook(page, 'cm-comment').nth(1)).toContainText('<b>同意</b>');
  await fits(page);
  await expect(hook(hook(page, 'cm-comment').first(), 'cm-delete')).toHaveCount(0);      // 別人的刪不掉
  await hook(hook(page, 'cm-comment').nth(1), 'cm-delete').click(); await ok(page);
  await expect(hook(page, 'cm-comment')).toHaveCount(1);
  const mine = addPost(page.cloud, page.cloud.users.at(-1).id, { p_code: '2317' });
  await go(page, `#/community/post/${mine}`);
  await expect(post(page)).toHaveAttribute('data-code', '2317');
  await hook(post(page), 'cm-delete').click(); await ok(page);
  await expect(hook(page, 'community')).toHaveAttribute('data-tab', 'all');
  await expect(hook(page, 'cm-post')).toHaveCount(1);
});

test('檢舉和封鎖，封鎖可以解除', async ({ page }) => {
  const a = other(page), b = other(page, '阿德');
  const id = addPost(page.cloud, a); addPost(page.cloud, b, { p_code: '2317' });
  await member(page);
  await go(page, '#/community');
  await expect(hook(page, 'cm-post')).toHaveCount(2);
  const his = hook(page, 'cm-post', `[data-id="${id}"]`);
  await hook(his, 'cm-report').click();
  await box(page).locator('textarea').fill('一直拉人'); await ok(page); await gone(page);
  await expect.poll(() => D(page).reports.map(r => r.id)).toEqual([id]); expect(D(page).reports[0].reason).toContain('一直拉人');
  await hook(his, 'cm-block').click(); await ok(page);
  await expect(hook(page, 'cm-post')).toHaveCount(1);
  await hook(page, 'cm-tab-mine').click();
  await hook(hook(page, 'cm-blocked'), 'cm-unblock').click();
  await expect(hook(page, 'cm-blocked')).toHaveCount(0);
  await hook(page, 'cm-tab-all').click();
  await expect(hook(page, 'cm-post')).toHaveCount(2);
});

test('站長：看檢舉、下架、恢復、禁止發言 @phone', async ({ page }) => {
  const a = other(page), id = addPost(page.cloud, a, { p_body: '有問題的內容' }), cm = addComment(page.cloud, a, id, '亂講');
  D(page).reports.push(...['x', 'y', 'z'].map(by => ({ id, by, reason: '拉群組' })), { id: cm, by: 'x', reason: '罵人' });
  D(page).posts[0].status = 'hidden';
  await signIn(page, ADMIN, { role: 'admin' });
  await go(page, '#/admin');
  await expect(hook(page, 'admin-community')).toContainText('2');
  await hook(page, 'admin-community').click();
  const one = kind => hook(page, 'cm-case', `[data-kind="${kind}"]`);
  await expect(one('post')).toHaveAttribute('data-status', 'hidden'); await expect(one('comment')).toHaveAttribute('data-status', 'public');
  await fits(page);
  await hook(one('comment'), 'cm-case-restore').click();
  await expect(one('comment')).toHaveCount(0);
  await hook(one('post'), 'cm-case-remove').click(); await box(page).locator('[name=t]').fill('違規'); await ok(page);
  await expect(one('post')).toHaveAttribute('data-status', 'removed');
  expect(D(page).posts[0]).toMatchObject({ status: 'removed', removed_reason: '違規' });
  await hook(one('post'), 'cm-case-restore').click();
  await expect(hook(page, 'cm-clean')).toBeVisible();
  await hook(page, 'cm-tab-all').click();
  await hook(post(page), 'cm-ban').click(); await box(page).locator('[name=t]').fill('詐騙'); await ok(page);
  await expect(hook(page, 'cm-empty')).toBeVisible();
  await hook(page, 'cm-tab-review').click();
  await hook(hook(page, 'cm-banned'), 'cm-unban').click();
  await expect(hook(page, 'cm-banned')).toHaveCount(0);
});

test('站長在管理後台隱藏會員：貼文和留言一起不見，取消就回來', async ({ page }) => {
  const a = other(page), b = other(page, '阿德'), id = addPost(page.cloud, a, { p_body: '要藏的' }), keep = addPost(page.cloud, b, { p_code: '2317', p_body: '留著的' });
  addComment(page.cloud, a, keep, '要藏的留言'); D(page).reports.push({ id, by: 'x', reason: '廣告' });
  await signIn(page, ADMIN, { role: 'admin' });
  await go(page, '#/admin'); await expect(hook(page, 'admin-community')).toContainText('1');
  await hook(page, 'user-row', `[data-id="${a}"]`).locator('[data-hook="user-hide"]').click();
  await expect(hook(page, 'user-row', `[data-id="${a}"]`)).toHaveCount(0);
  await go(page, '#/community');
  await expect(hook(page, 'cm-post')).toHaveCount(1); await expect(hook(page, 'cm-post')).toContainText('留著的');
  await go(page, '#/community/review'); await expect(hook(page, 'cm-clean')).toBeVisible();
  await go(page, `#/community/post/${id}`); await expect(hook(post(page), 'cm-gone')).toHaveAttribute('data-status', 'author');   // 站長打得開，會寫別人看不到
  await go(page, '#/admin'); await hook(page, 'admin-show-hidden').check();
  await hook(page, 'user-row', `[data-id="${a}"]`).locator('[data-hook="user-unhide"]').click();
  await expect(hook(page, 'user-row', `[data-id="${a}"]`).locator('[data-hook="user-hide"]')).toBeVisible();
  await go(page, '#/community'); await expect(hook(page, 'cm-post')).toHaveCount(2);
});

test('美股的持股和模擬交易不能曬，台股的照常', async ({ page }) => {
  const h = holdings(), at = Date.parse('2026-12-20T18:00:00+08:00'), us = { v: 1, cash: 10000, fee: 0.25, at: Date.parse('2026-12-21T22:00:00Z'), orders: [{ id: 'u1', code: 'NVDA', side: 'buy', type: 'open', qty: 2, at: Date.parse('2026-12-21T22:00:00Z'), st: 'wait' }], divs: [] };
  await member(page, { docs: { [HOLD]: { v: 1, discount: 60, rows: [...h.rows, [h.day[0], 'NVDA', 'b', 2, 180, 0, 0]] }, [PAPER]: { v: 1, cash: 300000, discount: 60, at, orders: [], divs: [], us } } });
  await go(page, '#/holdings');
  await expect(hook(page, 'hd-pos')).toHaveCount(2); await expect(hook(page, 'hd-share')).toHaveCount(1);
  await hook(page, 'hd-share').click();
  await expect(box(page).locator('[name=pick] option:not([value=""])')).toHaveCount(1);
  await hook(page, 'dialog-cancel').click(); await gone(page);
  await go(page, '#/paper/manual'); await hook(page, 'paper-market-us').click();
  await expect(hook(page, 'paper-pos')).toHaveCount(1); await expect(hook(page, 'paper-share')).toHaveCount(0);
});

test('一般會員看不到處理檢舉；被禁止、剛註冊的不能貼，會說原因', async ({ page }) => {
  const id = await member(page);
  await go(page, '#/community/review');
  await expect(hook(page, 'cm-tab-review')).toHaveCount(0); await expect(hook(page, 'cm-case')).toHaveCount(0);
  expect(page.cloud.calls.some(c => c.path.includes('admin_community'))).toBe(false);
  await go(page, '#/community'); await expect(hook(page, 'cm-empty')).toBeVisible();
  page.cloud.newMember = true;
  await hook(page, 'cm-new').click(); await expect(hook(page, 'cm-cannot')).toBeVisible(); await ok(page); await gone(page);
  page.cloud.newMember = false; D(page).bans.push({ id, reason: '洗版' });
  await hook(page, 'cm-new').click(); await expect(hook(page, 'cm-cannot')).toContainText('洗版');
});

test('只看一檔、看更早的、自己的貼文', async ({ page }) => {
  const a = other(page);
  for (let i = 0; i < 23; i++) addPost(page.cloud, a, { p_code: i % 2 ? '2317' : '2330', p_ret: i });
  await open(page, '#/community');
  await expect(hook(page, 'cm-post')).toHaveCount(20);
  await expect(hook(post(page), 'logo')).toHaveCount(1);
  await hook(page, 'cm-more').click();
  await expect(hook(page, 'cm-post')).toHaveCount(23); await expect(hook(page, 'cm-more')).toHaveCount(0);
  await open(page, '#/chart/2317'); await hook(page, 'open-community').first().click();
  await expect(hook(page, 'cm-one')).toHaveAttribute('data-code', '2317');
  await expect(hook(page, 'cm-post')).toHaveCount(11);
  await hook(page, 'cm-all').click(); await expect(hook(page, 'cm-post')).toHaveCount(20);
  const me = await member(page), id = addPost(page.cloud, me);
  D(page).posts.find(x => x.id === id).status = 'hidden';
  await go(page, '#/community/mine');
  await expect(hook(page, 'cm-post')).toHaveCount(1); await expect(hook(post(page), 'cm-gone')).toBeVisible();
});

test('站長還沒跑資料庫設定：說還沒開放，其他頁照常 @phone', async ({ page }) => {
  page.cloud.noCommunity = true;
  await open(page, '#/community');
  await expect(hook(page, 'cm-error')).toHaveAttribute('data-missing', '1');
  await signIn(page, ADMIN, { role: 'admin' });
  await go(page, '#/admin'); await expect(hook(page, 'admin-community')).toBeVisible();
  await go(page, '#/community'); await hook(page, 'cm-new').click();
  await expect(hook(page, 'toast')).toBeVisible(); await expect(box(page)).toHaveCount(0);
});

test('帳號頁寫了刪除會連貼文一起刪', async ({ page }) => {
  await member(page);
  await expect(hook(page, 'form-delete')).toContainText(isEnglish() ? 'community posts and comments' : '交流區的貼文和留言');
});

test('英文版：有貼文、對話框、處理檢舉時也沒有中文 @phone', async ({ page }) => {
  test.skip(!isEnglish(), '在英文版的那一輪測就好');
  const a = page.cloud.addUser('a@example.com', 'x'), id = addPost(page.cloud, a, { p_body: 'ok', p_cost: 100, p_price: 108.35, p_qty: 2000 });
  addPost(page.cloud, a, { p_code: '2317', p_source: 'paper', p_state: 'closed', p_ret: -3 }); addComment(page.cloud, a, id, 'hi');
  D(page).reports.push({ id, by: 'x', reason: 'spam' }); D(page).posts[1].status = 'hidden';
  await signIn(page, ADMIN, { role: 'admin' });
  const none = async at => { await expect(hook(page, 'cm-main')).not.toBeEmpty(); expect((await chinese(page)).filter(s => !/^(測試.*|測)$/.test(s)), at).toEqual([]); await fits(page); };
  for (const [h, ready] of [['#/community', 'cm-post'], [`#/community/post/${id}`, 'cm-comment'], ['#/community/mine', 'cm-empty'], ['#/community/review', 'cm-case']]) { await go(page, h); await expect(hook(page, ready).first()).toBeVisible(); await none(h); }
  await go(page, '#/community'); await hook(page, 'cm-new').click(); await expect(hook(page, 'cm-none')).toBeVisible(); await none('對話框');
  await hook(page, 'cm-src-manual').click(); await hook(page, 'cm-state-closed').click(); await none('自己填');
});
