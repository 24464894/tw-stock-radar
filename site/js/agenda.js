// 行事曆上的新股上市和總經公布日。資料由 fetcher/ipo.py、fetcher/macro.py 每晚整理，畫面在 ui/agendaView.js。
// 只有日期和官方寫的承銷價，不說該不該抽、該不該買。
const DAY = 864e5, at = iso => Date.parse(`${iso}T00:00:00Z`);
const plus = (iso, n) => new Date(at(iso) + n * DAY).toISOString().slice(0, 10);

// ---------- 總經公布日 ----------
/** 每一項：area 是哪裡的；top 是大盤常常跟著動的，「我的今天」和盤後重點只放這些；more 是官方公布數字的地方 */
export const MACRO = {
  tw_cpi: { area: 'tw', top: true, name: '台灣消費者物價 (CPI)', why: '物價漲多快，央行要不要升息會看', more: 'https://www.stat.gov.tw/cl.aspx?n=2663' },
  tw_trade: { area: 'tw', top: true, name: '台灣進出口', why: '出口好不好，電子業佔最多', more: 'https://www.mof.gov.tw/htmlList/103' },
  tw_orders: { area: 'tw', top: true, name: '台灣外銷訂單', why: '客戶下了多少單，通常比出口早一到三個月', more: 'https://www.stat.gov.tw/Point.aspx?sid=t.6&n=3584&sms=11480' },
  tw_ip: { area: 'tw', name: '台灣工業生產', why: '工廠做了多少東西', more: 'https://www.stat.gov.tw/Point.aspx?sid=t.5&n=3585&sms=11480' },
  tw_jobs: { area: 'tw', name: '台灣失業率', why: '找不到工作的人有多少', more: 'https://www.stat.gov.tw/cl.aspx?n=2700' },
  tw_light: { area: 'tw', top: true, name: '台灣景氣燈號', why: '國發會用紅燈到藍燈表示景氣熱還是冷', more: 'https://index.ndc.gov.tw' },
  tw_money: { area: 'tw', name: '台灣貨幣總計數 (M1B、M2)', why: '市場上的錢變多還是變少', more: 'https://www.cbc.gov.tw/tw/lp-302-1.html' },
  tw_pmi: { area: 'tw', name: '台灣採購經理人指數 (PMI)', why: '工廠的採購主管覺得景氣變好還是變差', more: 'https://index.ndc.gov.tw/n/zh_tw/PMI' },
  tw_gdp_adv: { area: 'tw', top: true, name: '台灣經濟成長率 (GDP) 概估', why: '這一季經濟長大多少，最早的版本', more: 'https://www.stat.gov.tw/Point.aspx?sid=t.1&n=3580&sms=11480' },
  tw_gdp: { area: 'tw', name: '台灣經濟成長率 (GDP) 和全年預測', why: '比概估完整，也會更新全年的預測', more: 'https://www.stat.gov.tw/Point.aspx?sid=t.1&n=3580&sms=11480' },
  tw_cbc: { area: 'tw', top: true, name: '台灣央行理監事會議', why: '決定利率，會後開記者會', more: 'https://www.cbc.gov.tw/tw/lp-302-1.html' },
  us_jobs: { area: 'us', top: true, name: '美國非農就業', why: '新增多少工作、失業率多少', more: 'https://www.bls.gov/ces/' },
  us_cpi: { area: 'us', top: true, name: '美國消費者物價 (CPI)', why: '物價漲多快，影響聯準會升息還是降息', more: 'https://www.bls.gov/cpi/' },
  us_ppi: { area: 'us', name: '美國生產者物價 (PPI)', why: '工廠賣出去的價格', more: 'https://www.bls.gov/ppi/' },
  us_pce: { area: 'us', top: true, name: '美國個人消費物價 (PCE)', why: '聯準會看物價最重視的數字', more: 'https://www.bea.gov/data/income-saving/personal-income' },
  us_gdp: { area: 'us', name: '美國經濟成長率 (GDP)', why: '每一季會公布三次，越後面越準', more: 'https://www.bea.gov/data/gdp/gross-domestic-product' },
  us_fomc: { area: 'us', top: true, name: '美國聯準會 (Fed) 利率決議', why: '決定美國利率，全球股市都會看', more: 'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm' },
};
export const AREAS = [['all', '全部'], ['tw', '台灣'], ['us', '美國']];

/** 資料是哪一期的：「12 月」「第 4 季」 */
export function period(p) {
  if (!p) return '';
  const [, , q, m] = p.match(/^(\d{4})(?:Q(\d)|-(\d\d))$/) || [];
  return q ? `第 ${q} 季` : m ? `${Number(m)} 月` : '';
}
/** from 那天起、to 那天以前的公布日，照時間排。{ d, t, id, p, by, left 還有幾天, ...MACRO 那一項 } */
export function macroDays(doc, from, { area = 'all', to = '9999', top = false } = {}) {
  return (doc?.rows || []).filter(r => MACRO[r.id] && r.d >= from && r.d <= to).map(r => ({ ...r, ...MACRO[r.id], left: Math.round((at(r.d) - at(from)) / DAY) }))
    .filter(r => (area === 'all' || r.area === area) && (!top || r.top));
}
/** 接下來 days 天裡，大盤常常跟著動的那幾個 */
export const soon = (doc, day, days = 7) => macroDays(doc, day, { to: plus(day, days), top: true });
/** 排到哪一天。快沒有了就要說，不要讓人以為之後都沒有事 */
export const runsOut = (doc, day) => Boolean(doc?.until) && doc.until < plus(day, 60);

// ---------- 存成行事曆檔 (.ics)，手機和電腦的行事曆都能匯入 ----------
const fold = s => { const out = []; let line = '', n = 0; for (const c of s) { const w = new TextEncoder().encode(c).length; if (n + w > 73) { out.push(line); line = ' '; n = 1; } line += c; n += w; } return [...out, line].join('\r\n'); };
const text = s => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');
const utc = (d, t, plusMin = 0) => new Date(Date.parse(`${d}T${t}:00+08:00`) + plusMin * 6e4).toISOString().replace(/[-:]|\.\d+/g, '');
/** rows 是 macroDays 的結果。半夜公布的前一天晚上提醒，其他的一小時前提醒；沒有時間的是整天 */
export function toICS(rows, now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]|\.\d+/g, ''), day = d => d.replaceAll('-', '');
  const one = r => {
    const title = `${r.name}${r.p ? ` ${period(r.p)}` : ''}${r.by ? '（最晚這天）' : ''}`, timed = r.t && !r.by;
    return ['BEGIN:VEVENT', `UID:${r.id}-${r.p || r.d}@tradeniu`, `DTSTAMP:${stamp}`, ...(timed ? [`DTSTART:${utc(r.d, r.t)}`, `DTEND:${utc(r.d, r.t, 30)}`] : [`DTSTART;VALUE=DATE:${day(r.d)}`, `DTEND;VALUE=DATE:${day(plus(r.d, 1))}`]),
      `SUMMARY:${text(title)}`, `DESCRIPTION:${text(`${r.why}\n${r.more}`)}`, 'TRANSP:TRANSPARENT',
      ...(timed ? ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${text(title)}`, `TRIGGER:-PT${Number(r.t.slice(0, 2)) < 8 ? 6 : 1}H`, 'END:VALARM'] : []), 'END:VEVENT'];
  };
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TradeNiu//calendar//ZH', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${text('尋牛：總經公布日')}`, ...rows.flatMap(one), 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n';
}

// ---------- 新股上市 ----------
export const STEPS = ['已申請', '審議會通過', '董事會通過', '已核准'];
/** 走到這一步的日期 */
const since = e => [e.apply, e.review, e.pass, e.contract][e.step - 1] || e.apply;
/**
 * 分成三堆：next 已經排定掛牌日、listed 最近掛牌（附上現在比承銷價）、waiting 還沒有日期的（走得越後面越前面）。
 * only 給代號的話只留那些（上櫃轉上市的公司，自選裡可能有）。
 */
export function ipo(doc, day, byCode, only = null) {
  const w = only && new Set(only), all = (doc?.list || []).filter(e => !w || w.has(e.code));
  const price = e => { const x = byCode.get(e.code), ok = x && e.list && e.list <= day && x.date >= e.list && e.price; return { ...e, trading: Boolean(x), close: ok ? x.close : null, gain: ok ? (x.close / e.price - 1) * 100 : null }; };
  return {
    next: all.filter(e => e.list && e.list > day).sort((a, b) => (a.list < b.list ? -1 : 1)).map(price),
    listed: all.filter(e => e.list && e.list <= day).sort((a, b) => (a.list > b.list ? -1 : 1)).map(price),
    waiting: all.filter(e => !e.list).map(e => ({ ...e, since: since(e), trading: byCode.has(e.code) })).sort((a, b) => b.step - a.step || (a.since > b.since ? -1 : 1)),
    emerging: w ? [] : doc?.emerging || [],
  };
}
