// 盤後重點：把 recap/日期.json 的數字照固定句型寫成句子。畫面在 ui/recapView.js，數字怎麼挑的在 fetcher/recap.py。
// 規則：只說資料裡有的數字，不說漲跌的原因，不給買賣建議。要改說法改這裡就好，以前的每一天都會一起換。
import { has, lots } from './format.js';
import { deadlines } from './market.js';
import { soon, period } from './agenda.js';
import { term } from './i18n.js';

export const DAY = /^\d{4}-\d\d-\d\d$/;
export const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
export const weekday = d => '日 一 二 三 四 五 六'.split(' ')[new Date(`${d}T00:00:00Z`).getUTCDay()];
const abs = (v, nd = 2) => Math.abs(v).toFixed(nd).replace(/\.?0+$/, '') || '0';
const move = (v, nd) => (v > 0 ? `漲 ${abs(v, nd)}%` : v < 0 ? `跌 ${abs(v, nd)}%` : '平盤');
const nth = (rank, most) => `近 ${rank[1]} 個交易日${rank[0] === 1 ? `最${most}` : `第 ${rank[0]} ${most}`}`;
const yi = v => `${lots(v)} 億`;

/** 網址指定的日期有資料就用，沒有就用最新的。回傳 { date, prev, next, asked }，都沒有就是 null */
export function pickDay(days, asked) {
  if (!days.length) return null;
  const at = Math.max(0, days.findIndex(d => d.date === asked));
  return { date: days[at].date, next: days[at - 1]?.date || null, prev: days[at + 1]?.date || null, asked: !asked || days[at].date === asked };
}

const tagText = {
  max_up: t => `是它近 ${t.n} 個交易日最大漲幅`, max_down: t => `是它近 ${t.n} 個交易日最大跌幅`,
  limit_up: t => `連 ${t.n} 天漲停`, limit_down: t => `連 ${t.n} 天跌停`,
  volume: t => `成交量是前 20 個交易日平均的 ${abs(t.x, 1)} 倍`,
  high: t => `收盤創近 ${t.n} 個交易日新高`, low: t => `收盤創近 ${t.n} 個交易日新低`,
};
const tagShort = {
  max_up: t => `${t.n} 日最大漲幅`, max_down: t => `${t.n} 日最大跌幅`, limit_up: t => `連 ${t.n} 天漲停`, limit_down: t => `連 ${t.n} 天跌停`,
  volume: t => `量 ${abs(t.x, 1)} 倍`, high: t => `${t.n} 日新高`, low: t => `${t.n} 日新低`,
};
/** 不尋常的標籤：短的放在列表上，長的滑過去看 */
export const tagList = r => r.tags.map(t => ({ short: tagShort[t.k](t), long: tagText[t.k](t), good: /up|high/.test(t.k) ? 1 : /down|low/.test(t.k) ? -1 : 0 }));

const chipText = {
  margin_up: r => ['融資大增', `+${lots(r.lots)} 張`], margin_down: r => ['融資大減', `${lots(r.lots)} 張`], short_up: r => ['融券大增', `+${lots(r.lots)} 張`],
  insti_buy: r => ['法人大買', `+${lots(r.lots)} 張`], insti_sell: r => ['法人大賣', `${lots(r.lots)} 張`],
};
/** 籌碼異常的一列。每一項都是那檔股票自己近 n 天最大的一次 */
export function chipLine(r) {
  const [name, value] = chipText[r.k](r), insti = r.k.startsWith('insti');
  return { name, value, more: has(r.x) ? (insti ? `佔成交量 ${abs(r.x, 1)}%` : `比前一天${r.x > 0 ? '多' : '少'} ${abs(r.x, 1)}%`) : '', note: `近 ${r.n} 個交易日最多` };
}

// ---------- 開頭 ----------
/** 第一段：大盤漲跌、家數。一句一個字串 */
export function lead(p) {
  const m = p.market, x = m.index, out = [];
  if (x) {
    const pts = v => lots(Math.abs(v));
    let s = `加權指數${x.chg > 0 ? '漲' : x.chg < 0 ? '跌' : '平盤'}${x.chg ? ` ${pts(x.chg)} 點（${abs(x.pct)}%）` : ''}，收 ${lots(x.close)} 點`;
    if (has(x.tsmc) && Math.abs(x.pct) >= 0.3) {
      if (x.tsmc * x.chg > 0 && Math.abs(x.tsmc) > Math.abs(x.chg)) s += `，台積電一檔就${x.tsmc > 0 ? '拉高' : '拉低'}約 ${pts(x.tsmc)} 點，其他股票合計是${x.chg > 0 ? '跌' : '漲'}的`;
      else if (x.tsmc * x.chg > 0 && Math.abs(x.tsmc / x.chg) >= 0.3) s += `，其中台積電一檔約佔 ${pts(x.tsmc)} 點`;
      else if (x.tsmc * x.chg < 0 && Math.abs(x.tsmc) >= 50) s += `，台積電反過來${x.tsmc > 0 ? '拉高' : '拉低'}約 ${pts(x.tsmc)} 點`;
    }
    out.push(`${s}。`);
  }
  const rank = m.avg > 0 ? m.rank.avg_up : m.rank.avg_down;
  out.push(`上漲 ${lots(m.up)} 家、下跌 ${lots(m.down)} 家，平均每檔${move(m.avg)}${rank && rank[0] <= 5 ? `，是${nth(rank, `大${m.avg > 0 ? '漲' : '跌'}幅`)}` : ''}。`);
  if (p.quiet) out.push(`大盤的各項數字都在近 ${m.n} 個交易日的平常範圍內。`);
  return out;
}

// ---------- 三件事 ----------
const PICK = {
  diverge(p) {
    const m = p.market, up = m.index.pct > 0;
    return { short: up ? '跌的股票比較多' : '漲的股票比較多', title: up ? '指數漲，跌的股票卻比較多' : '指數跌，漲的股票卻比較多',
      text: `指數照公司市值加權，大公司的影響比較大；把每檔看成一樣重，今天平均${move(m.avg)}。` };
  },
  value_high: (p, k) => value(p, k, '高'), value_low: (p, k) => value(p, k, '低'),
  streak(p, k) {
    const up = k.n > 0, n = Math.abs(k.n);
    return { short: `連${up ? '漲' : '跌'} ${n} 天`, title: `平均股價連${up ? '漲' : '跌'} ${n} 天`, text: `用每檔股票的平均漲跌來看，已經連續 ${n} 個交易日${up ? '上漲' : '下跌'}，今天平均${move(p.market.avg)}。` };
  },
  streak_end(p, k) {
    const up = k.n > 0, n = Math.abs(k.n);
    return { short: `連${up ? '漲' : '跌'} ${n} 天後轉${up ? '跌' : '漲'}`, title: `連${up ? '漲' : '跌'} ${n} 天後轉${up ? '跌' : '漲'}`, text: `用每檔股票的平均漲跌來看，前面連${up ? '漲' : '跌'} ${n} 個交易日，今天平均${move(p.market.avg)}。` };
  },
  limit_up: (p, k) => ({ short: `${p.market.limit_up} 檔漲停`, title: `${p.market.limit_up} 檔漲停`, text: `家數是${nth(k.rank, '多')}，跌停有 ${p.market.limit_down} 檔。` }),
  limit_down: (p, k) => ({ short: `${p.market.limit_down} 檔跌停`, title: `${p.market.limit_down} 檔跌停`, text: `家數是${nth(k.rank, '多')}，漲停有 ${p.market.limit_up} 檔。` }),
  new_hi: (p, k) => ({ short: `${p.market.hi} 檔創 60 日新高`, title: `${p.market.hi} 檔碰到 60 日新高`, text: `家數是${nth(k.rank, '多')}，碰到 60 日新低的有 ${p.market.lo} 檔。` }),
  new_lo: (p, k) => ({ short: `${p.market.lo} 檔創 60 日新低`, title: `${p.market.lo} 檔碰到 60 日新低`, text: `家數是${nth(k.rank, '多')}，碰到 60 日新高的有 ${p.market.hi} 檔。` }),
  margin_up: (p, k) => margin(p, k, '增加'), margin_down: (p, k) => margin(p, k, '減少'),
  sector(p, k) {
    const s = p.sectors.in.find(x => x.name === k.name);
    return { short: `${term(s.name)}成交變熱`, title: `${term(s.name)}佔個股成交值 ${abs(s.share, 1)}%`, link: { ind: s.name },
      text: `前 20 個交易日平均是 ${abs(s.was, 1)}%${s.rank[0] <= 10 ? `，今天是${nth(s.rank, '高')}` : ''}。${s.n} 檔裡有 ${s.up} 檔上漲，成交值最大的是${s.top.name}，${move(s.top.pct)}。` };
  },
  stock(p, k) {
    const r = p.unusual.find(x => x.code === k.code), t = r.tags.map(x => tagText[x.k](x));
    return { short: `${r.name}${move(r.pct, 1)}`, title: `${r.name}${move(r.pct)}，收 ${r.close} 元`, code: r.code, text: `${t.join('，')}。成交值約 ${yi(r.value)}。` };
  },
};
function value(p, k, most) {
  const m = p.market, d = m.value20 ? Math.round((m.value / m.value20 - 1) * 100) : null;
  return { short: most === '高' ? '成交放大' : '成交縮小', title: `成交值約 ${yi(m.value)}，${nth(k.rank, most)}`, text: d === null ? '' : `前 20 個交易日平均約 ${yi(m.value20)}，今天${d >= 0 ? '多' : '少'}了 ${Math.abs(d)}%。` };
}
const margin = (p, k, w) => ({ short: `融資${w}`, title: `個股融資${w} ${lots(Math.abs(p.chips.margin.chg))} 張`, text: `一天${w}的張數是${nth(k.rank, '多')}（上市加上櫃，不含 ETF）。` });

export const picks = p => p.picks.map(k => ({ k: k.k, ...PICK[k.k](p, k) }));
/** 頁面大標：大盤加上最值得講的那件事 */
export function headline(p) {
  // 大量漲跌停、指數和多數股票相反，比產業或個股更像標題
  const m = p.market, all = picks(p), first = all.find(x => /^(limit_|diverge)/.test(x.k)) || all[0];
  const head = m.index ? `指數${move(m.index.pct)}` : m.up + m.down && m.avg !== null ? `平均每檔${move(m.avg)}` : '盤後重點';
  return first ? `${head}，${first.short}` : head;
}

// ---------- 接下來 ----------
/** 之後七天的事，照日期排。每項 { date, text, code?, name?, kind }。macro 是總經公布日，只放重要的 */
export function ahead(p, macro = null) {
  const a = p.ahead;
  if (!a) return null;
  const ex = a.exdiv.map(e => ({ date: e.date, kind: `除${term(e.type)}`, code: e.code, name: e.name, text: e.cash ? `現金 ${abs(e.cash, 4)} 元${e.close ? `，約 ${abs(e.cash / e.close * 100)}%` : ''}` : '' }));
  const agm = a.agm.map(e => ({ date: e.date, kind: e.type === '臨時會' ? '股東臨時會' : '股東會', code: e.code, name: e.name, text: e.elect ? '改選董監' : '' }));
  const due = deadlines(p.date, 7).filter(d => d.date > p.date).map(d => ({ date: d.date, kind: '公布期限', text: `${d.what}（${d.who}）` }));
  const data = soon(macro, p.date).filter(r => r.d > p.date).map(r => ({ date: r.d, kind: '總經數據', text: `${r.name}${r.p ? ` ${period(r.p)}` : ''}${r.by ? '，最晚這天' : r.t ? `，台灣時間 ${r.t}` : ''}` }));
  const list = [...data, ...due, ...ex, ...agm].map((e, i) => [e, i]).sort((x, y) => (x[0].date < y[0].date ? -1 : x[0].date > y[0].date ? 1 : x[1] - y[1])).map(x => x[0]);
  return { list, until: a.until, moreEx: a.exdiv_n - ex.length, moreAgm: a.agm_n - agm.length, disposalNew: a.disposal_new, disposalEnd: a.disposal_end };
}

const MISSING = {
  margin: '融資融券：這一天的官方檔案還沒公布或沒有存到，所以沒有放。', insti: '上櫃三大法人：這一天的官方檔案沒有存到，所以沒有放。',
  index: '加權指數：官方免費檔案只給當月，本站從 2026 年 12 月開始有。', ahead: '公告和接下來的日期：這一天是事後補做的，當時的內容沒有留下來。',
};
export const missing = p => p.missing.filter(k => MISSING[k]).map(k => MISSING[k]);

// ---------- 短影片重點 ----------
/** 可以直接複製的純文字。日期、來源、估算和免責都在裡面 */
export function copyText(p, macro = null) {
  const out = [`${md(p.date)} 台股盤後重點`, '', `開場：${lead(p).join('')}`];
  picks(p).forEach((x, i) => out.push(`${i + 1}. ${x.title}。${x.text}`));
  const a = ahead(p, macro), data = a ? a.list.filter(e => e.kind === '總經數據').slice(0, 2) : [];
  if (a) {
    if (data.length) out.push(`接下來要公布的數據：${data.map(e => `${md(e.date)} ${e.text}`).join('；')}。`);
    const say = [...a.list.filter(e => e.kind === '公布期限').slice(0, 1), ...a.list.filter(e => e.kind.startsWith('除') && e.text).slice(0, 2)];
    if (say.length) out.push(`接下來：${say.map(e => `${md(e.date)} ${e.name ? `${e.name}${e.kind}，${e.text}` : `是${e.text}的公布期限`}`).join('；')}。`);
  }
  const est = p.market.index && has(p.market.index.tsmc) ? '成交值和台積電點數是估算' : '成交值是估算';
  out.push('', `資料：證交所、櫃買中心 ${p.date} 盤後公開資料，尋牛 TradeNiu 整理。${est}。${data.length ? '總經公布日：主計總處、中央銀行和美國官方的時間表。' : ''}只整理數字，不構成投資建議。`);
  return out.join('\n');
}
