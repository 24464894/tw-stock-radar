// 試不同數字的結果怎麼看：排名次、跟旁邊的數字比、跟另一段時間比，說出哪些可能只是運氣。
// 這裡只指出問題，不說哪一組好。門檻改這裡，畫面上的說明會跟著變。
import { numPct as pct } from '../format.js';
import { sayAll } from './tune.js';

export const FEW = [30, 10];          // 挑選段、驗證段的交易少於這麼多筆，就當作可能是運氣
const SHORT = 250;                    // 驗證段短於這麼多個交易日，要特別提醒
const TOP = 5;

/** 拿什麼來排 */
export const BY = { ret: '報酬', ratio: '報酬 ÷ 最大回落' };
const score = (p, by) => (by === 'ratio' ? p.ret / Math.max(1, Math.abs(p.dd)) : p.ret);
const median = list => { const s = [...list].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** 名次：比它高的有幾個，再加 1 */
const places = list => list.map(v => list.filter(x => x > v + 1e-9).length + 1);

/** 兩串名次的關係 (Spearman)：1 完全一樣，0 沒有關係。太少組或全部同分是 null */
export function agree(x, y) {
  if (x.length < 8) return null;
  const mid = list => list.map(v => { const more = list.filter(k => k > v).length, same = list.filter(k => k === v).length; return more + (same + 1) / 2; });
  const a = mid(x), b = mid(y), m = (x.length + 1) / 2, s = (p, q) => p.reduce((t, v, i) => t + (v - m) * (q[i] - m), 0), d = Math.sqrt(s(a, a) * s(b, b));
  return d ? s(a, b) / d : null;
}

/**
 * 每一組加上名次和要注意的地方，照挑選段的名次排好。by 是 BY 的鑰匙。
 * 回傳 { list: [{ …row, rank: [挑選段, 驗證段], near 旁邊幾組挑選段報酬的中位數, flags }], failed 跑不起來的, agree, same 每一組結果都一樣 }
 * flags：loss 換一段就賠、drop 名次掉到後半、lonely 跟旁邊差很多、few 交易太少
 */
export function judge(rows, by = 'ret') {
  const ok = rows.filter(r => r.a.error === undefined && r.b.error === undefined), A = ok.map(r => score(r.a, by)), B = ok.map(r => score(r.b, by)), ra = places(A), rb = places(B);
  const list = ok.map((r, i) => {
    const beside = ok.filter(x => x !== r && x.at.every((k, d) => Math.abs(k - r.at[d]) <= 1)), near = beside.length ? median(beside.map(x => x.a.ret)) : null;
    const flags = [];
    if (r.a.ret > 0 && r.b.ret <= 0) flags.push('loss');
    else if (ra[i] <= ok.length / 2 && rb[i] > ok.length / 2) flags.push('drop');
    if (near !== null && r.a.ret > 0 && r.a.ret - near > Math.max(3, r.a.ret / 2)) flags.push('lonely');
    if (r.a.n < FEW[0] || r.b.n < FEW[1]) flags.push('few');
    return { ...r, rank: [ra[i], rb[i]], near, flags };
  }).sort((x, y) => x.rank[0] - y.rank[0]);
  const flat = l => l.every(v => Math.abs(v - l[0]) < 1e-9);
  return { list, failed: rows.length - ok.length, agree: agree(A, B), same: flat(ok.map(r => r.a.ret)) && flat(ok.map(r => r.b.ret)) };
}

export const FLAG = { loss: '驗證段賠錢', drop: '驗證段掉到後半', lonely: '跟旁邊的數字差很多', few: '交易太少' };

/** 「先看這裡」要列的話。knobs 是這次換的數字，r 是 tuner.js 的結果，j 是 judge() 的結果 */
export function findings(knobs, r, j) {
  const { list } = j, n = list.length, [top] = list, [, late] = r.parts;
  const foot = '看過驗證段再回頭改範圍重試，驗證段就不算驗證了。過去的結果不保證未來，這裡也不是在推薦哪一組。';
  if (!list.some(x => x.a.n + x.b.n > 0)) return ['每一組都沒有任何交易。可能是條件太嚴，或天數太長。', foot];
  if (j.same) return ['每一組的結果都一樣，代表換這些數字沒有影響到買賣，不用為它傷腦筋。', foot];
  const out = [], first = `挑選段第 1 名是 ${sayAll(knobs, top.v)}，報酬 ${pct(top.a.ret)}。到了驗證段是 ${pct(top.b.ret)}，${n} 組裡排第 ${top.rank[1]}。`;
  if (top.a.ret <= 0) out.push(`連挑選段第 1 名（${sayAll(knobs, top.v)}）都沒有賺錢，問題不在數字，換數字救不了這套規則。`);
  else out.push(first + (top.flags.includes('loss') ? '換一段時間就賠錢，前面的好成績很可能只是湊巧。' : top.flags.includes('drop') ? '換一段時間就掉到後半，前面的好成績可能只是湊巧。' : '換一段時間還在前半，只代表多過了一關，不代表以後也會這樣。'));
  if (top.flags.includes('lonely')) out.push(`它旁邊的數字在挑選段大約只有 ${pct(top.near)}，差很多。數字改一點點成績就變樣，通常是湊巧。`);
  const loose = j.agree !== null && j.agree < 0.2;
  if (loose) out.push('兩段的名次幾乎沒有關係：挑選段排前面的，驗證段不一定好。這次照過去的成績挑數字，跟隨便選差不多。');
  const best = list.slice(0, TOP).filter(x => x.a.ret > 0), lost = best.filter(x => x.b.ret <= 0).length;
  if (!loose && n > TOP && best.length === TOP && lost > 1) out.push(`挑選段前 ${TOP} 名，有 ${lost} 組在驗證段賠錢。`);
  const few = list.filter(x => x.flags.includes('few')).length;
  if (few) out.push(`${few === n ? '每一組的交易都太少' : `有 ${few} 組的交易太少`}（挑選段不到 ${FEW[0]} 筆，或驗證段不到 ${FEW[1]} 筆），輸贏很可能只是運氣。`);
  if (late.days < SHORT) out.push(`驗證段只有 ${late.days} 個交易日，太短了。只看得出明顯不行的，看不出真的有用的。${r.settings?.universe === 'single' && !r.finmind ? '接上你的 FinMind token，就能用多年資料試這一檔。' : ''}`);
  if (r.late) out.push(`${r.late.market === 'TPEx' ? '上櫃' : '上市'}股票的歷史從 ${r.late.date} 才開始，所以兩段裡的股票不一樣多，不能直接比。`);
  if (j.failed) out.push(`有 ${j.failed} 組跑不起來，沒有列出來。`);
  out.push(`一共試了 ${n} 組。試得越多，總會有幾組剛好特別好看。`, foot);
  return out;
}
