import test from 'node:test';
import assert from 'node:assert/strict';
import { toBars, toInsti, toMargin, toUs, mergeDoc, getLong, getUs, isOn, setOn, retry, connect, disconnect, needsToken, LimitError, TokenError } from '../../site/js/longHistory.js';
import { cleanToken, getToken, isAddress, lendToken, tokenState } from '../../site/js/finmindToken.js';
import { finmindOwn } from '../../site/js/usOwn.js';

const TOKEN = 'fake-token-for-tests-0123456789';

const px = (date, close, spread, extra = {}) => ({ date, open: close, max: close + 1, min: close - 1, close, spread, Trading_Volume: 12_600, ...extra });

test('股價：沒成交略過、開盤 0 用收盤補、除權息當天漲跌是 null', () => {
  const b = toBars([px('2020-01-02', 100, 1), px('2020-01-03', 0, 0), px('2020-01-06', 95, 0), px('2020-01-07', 95, 0), px('2020-01-08', 96, 1, { open: 0, min: 0 })]);
  assert.deepEqual(b.map(x => x[0]), ['2020-01-02', '2020-01-06', '2020-01-07', '2020-01-08']);
  assert.deepEqual(b[0], ['2020-01-02', 100, 101, 99, 100, 13, 1]);
  assert.deepEqual(b.map(x => x[6]), [1, null, 0, 1]);
  assert.deepEqual(b[3].slice(1, 5), [96, 97, 96, 96]);
});

test('三大法人：合併外資自營、自營避險，換算成張', () => {
  const row = (name, buy, sell) => ({ date: '2026-12-24', name, buy, sell });
  assert.deepEqual(toInsti([row('Foreign_Investor', 9000, 1000), row('Foreign_Dealer_Self', 0, 0), row('Investment_Trust', 1000, 3000), row('Dealer_self', 2000, 0), row('Dealer_Hedging', 0, 1000), row('別的', 9e9, 0)]),
    [['2026-12-24', 8, -2, 1, 7]]);
});

test('合併：同一天以本站為準、缺的日子補上、對不起來就不接', () => {
  const long = { bars: toBars([px('2020-01-02', 10, 0), px('2026-11-05', 50, 1), px('2026-11-06', 51, 1), px('2026-11-09', 52, 1)]),
    insti: [['2026-11-06', 1, 1, 1, 3]], margin: toMargin([{ date: '2026-11-05', MarginPurchaseTodayBalance: 5, MarginPurchaseYesterdayBalance: 4, ShortSaleTodayBalance: 1, ShortSaleYesterdayBalance: 0 }]) };
  const doc = { code: 'X', bars: [['2026-11-05', 50, 50, 50, 50, 99], ['2026-11-09', 52, 52, 52, 52, 98, 7]], insti: [], margin: [['2026-11-05', 5, null, 1, null], ['2026-11-09', 6, 5, 1, 1]] };
  const m = mergeDoc(doc, long);
  assert.deepEqual(m.bars.map(b => [b[0], b[5], b[6]]), [['2020-01-02', 13, 0], ['2026-11-05', 99, 1], ['2026-11-06', 13, 1], ['2026-11-09', 98, 7]]);
  assert.deepEqual(m.margin, [['2026-11-05', 5, 4, 1, 0], ['2026-11-09', 6, 5, 1, 1]]);
  assert.equal(m.insti.length, 1);
  assert.equal(m.long, true);
  assert.equal(m.own, doc);           // 匯出檔案只能用本站這一份
  assert.equal(doc.bars.length, 2);   // 不改到原本的資料
  assert.throws(() => mergeDoc({ ...doc, bars: doc.bars.map(b => [b[0], 1, 1, 1, 1, 1]) }, long), /對不上/);
});

test('沒有 token：關著，而且一次都不連出去', async t => {
  let asked = 0; t.mock.method(globalThis, 'fetch', async () => { asked++; throw new Error('不該連出去'); });
  assert.equal(await isOn(), false);
  for (const go of [getLong('2330'), getUs('AAPL')]) await assert.rejects(go, err => err instanceof TokenError && needsToken(err));
  assert.equal(await finmindOwn('AAPL'), null);
  assert.equal(asked, 0);
});

test('接上 token：整理貼上的文字，先查一次確認，錯的不存', async t => {
  assert.equal(cleanToken(`  Bearer ${TOKEN}\n`), TOKEN); assert.equal(cleanToken(`"${TOKEN}"`), TOKEN);
  // 從 FinMind 的 API 說明頁複製到網址是最常見的錯，要說清楚，不能拿去問 FinMind
  for (const url of ['https://api.finmindtrade.com/api/v4/data?', 'api.finmindtrade.com/api/v4/data']) { assert.ok(isAddress(url)); await assert.rejects(connect(url, true), err => err instanceof TokenError && err.message.includes('網址')); }
  assert.ok(!isAddress(TOKEN));
  for (const bad of ['', 'abc', '有中文的 token 不會是真的', `${TOKEN} ${TOKEN}`]) assert.equal(cleanToken(bad), null);
  const urls = []; let reply = () => { throw new TypeError('Failed to fetch'); };        // token 不對時，瀏覽器看到的就是這樣
  t.mock.method(globalThis, 'fetch', async (url, opt) => { urls.push([new URL(url), opt]); return reply(); });
  await assert.rejects(connect(TOKEN, true), err => err instanceof TokenError && !err.message.includes(TOKEN));
  assert.equal(getToken(), null);
  reply = () => ({ ok: false, status: 400, json: async () => ({ status: 400, msg: 'Token is illegal.' }) });
  await assert.rejects(connect(TOKEN, true), TokenError); assert.equal(getToken(), null);
  reply = () => ({ ok: true, status: 200, json: async () => ({ status: 200, data: [] }) });
  await connect(TOKEN, true);
  assert.equal(getToken(), TOKEN); assert.equal(tokenState(), 'tab'); assert.equal(await isOn(), true);      // 這裡沒有 localStorage，只留在記憶體
  const [url, opt] = urls.at(-1);
  assert.equal(url.host, 'api.finmindtrade.com'); assert.equal(url.searchParams.get('token'), TOKEN);
  assert.equal(opt.referrerPolicy, 'no-referrer'); assert.equal(opt.cache, 'no-store'); assert.equal(opt.headers, undefined);      // 加標頭會被跨網域規則擋下
  await setOn(false); assert.equal(await isOn(), false);
  await disconnect(); assert.equal(getToken(), null);
});

test('用到一半 token 被換掉：說要換 token，先停，不一直用錯的查', async t => {
  lendToken(TOKEN); t.after(() => { lendToken(null); retry(); });
  let asked = 0; t.mock.method(globalThis, 'fetch', async () => { asked++; throw new TypeError('Failed to fetch'); });
  await assert.rejects(getLong('2330'), err => needsToken(err) && !err.message.includes(TOKEN));
  const first = asked; assert.ok(first <= 3);
  await assert.rejects(getLong('2317'), needsToken); await assert.rejects(getUs('AAPL'), needsToken);
  assert.equal(asked, first);
});

test('美股：格式、代號換成 FinMind 的寫法、查不了的代號', async t => {
  assert.deepEqual(toUs([{ date: '2020-08-31', Adj_Close: 124.96, Close: 129.04, High: 131, Low: 126, Open: 127.58, Volume: 225702700 }, { date: '2020-09-01', Close: 0 }]), [['2020-08-31', 127.58, 131, 126, 129.04, 225702700, 124.96]]);
  lendToken(TOKEN); t.after(() => lendToken(null));
  const asked = []; t.mock.method(globalThis, 'fetch', async url => { asked.push(new URL(url).searchParams.get('data_id')); return { ok: true, status: 200, json: async () => ({ status: 200, data: [{ date: '2026-12-21', Open: 10, High: 12, Low: 9, Close: 11, Volume: 5 }, { date: '2026-12-22', Open: 11, High: 13, Low: 10, Close: 12, Volume: 6 }] }) }; });
  await setOn(true);
  const own = await finmindOwn('BRK.B');
  assert.deepEqual(asked, ['BRK-B']); assert.deepEqual(own.bars.map(b => b[6]), [null, 1]); assert.equal(own.kind, 'finmind');
  await assert.rejects(finmindOwn('ABC+'), /ABC\+/); assert.equal(asked.length, 1);
});

test('次數用完就先停，不一直查；按再試一次才查', async t => {
  lendToken(TOKEN); t.after(() => lendToken(null));
  let asked = 0, status = 402;
  t.mock.method(globalThis, 'fetch', async () => { asked++; return { ok: status === 200, status, json: async () => ({ status, data: [px('2020-01-02', 10, 0)] }) }; });
  await assert.rejects(getLong('2330'), LimitError);
  const first = asked;
  await assert.rejects(getLong('2317'), LimitError);
  assert.equal(asked, first);
  status = 200; retry();
  assert.equal((await getLong('2317')).bars.length, 1);
  status = 403;
  await assert.rejects(getLong('6488'), LimitError);          // 網路位址被 FinMind 擋下
  const blocked = asked;
  await assert.rejects(getLong('6488'), LimitError);
  assert.equal(asked, blocked); retry();
});
