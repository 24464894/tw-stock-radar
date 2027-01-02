// 行事曆頁的兩塊：總經公布日、新股上市。計算在 agenda.js，外框在 marketView.js 的 renderCalendar。
import * as A from '../agenda.js';
import { pct } from '../format.js';
import { term } from '../i18n.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { download, toast } from './widgets.js';

const md = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const week = d => '日 一 二 三 四 五 六'.split(' ')[new Date(`${d}T00:00:00Z`).getUTCDay()];
const ROWS = 8, state = { area: 'all', all: false, ipo: '' };

/** 「最晚 2/3」「16:00」：沒有確定日期的要看得出來 */
export const when = r => (r.by ? '最晚這天' : r.t || '時間未定');

// ---------- 總經公布日 ----------
export function macroCard(doc, day) {
  const rows = A.macroDays(doc, day, { area: state.area }), some = state.all ? rows : rows.slice(0, ROWS), by = Map.groupBy ? Map.groupBy(some, r => r.d) : some.reduce((m, r) => m.set(r.d, [...(m.get(r.d) || []), r]), new Map());
  return `<div class="card ag" data-hook="cal-macro" data-n="${rows.length}"><header class="row"><h3>總經數據公布日</h3>${rows.length ? '<button class="btn sm" data-a="ics" data-hook="cal-ics">加進手機行事曆</button>' : ''}</header>
    <p class="muted small">都是台灣時間。這裡只有日期，數字點「看數字」到官方網站看。</p>
    <div class="seg" role="group" aria-label="哪裡的數據">${A.AREAS.map(([k, t]) => `<button data-a="area" data-v="${k}" data-hook="cal-area-${k}" class="${k === state.area ? 'active' : ''}" aria-pressed="${k === state.area}">${t}</button>`).join('')}</div>
    ${[...by].map(([d, list]) => `<div class="cal-day"><time>${md(d)}<small>週${week(d)}</small></time><ul>${list.map(r => `<li data-hook="cal-macro-row" data-id="${r.id}" data-d="${r.d}"><div><b>${r.name}</b>${r.top ? ' <span class="tag warn">重要</span>' : ''}<small>${r.p ? `${A.period(r.p)}的數字。` : ''}${r.why}</small></div><span>${when(r)}<a href="${esc(r.more)}" target="_blank" rel="noopener">看數字</a></span></li>`).join('')}</ul></div>`).join('') || `<p class="muted">${doc?.rows ? '沒有排定的日期。' : '下一次每日更新後就會出現。'}</p>`}
    ${rows.length > ROWS ? `<button class="btn sm" data-a="all" data-hook="cal-macro-all">${state.all ? '收起來' : `全部 ${rows.length} 個`}</button>` : ''}
    ${doc?.rows ? `<p class="muted small" data-hook="cal-macro-credit">${A.runsOut(doc, day) ? `<b class="warn-text">目前只排到 ${esc(doc.until)}。</b>` : ''}日期來自行政院主計總處的預告統計資料發布時間表和中央銀行（<a href="https://data.gov.tw/license" target="_blank" rel="noopener">政府資料開放授權條款-第1版</a>），還有美國勞工統計局 (BLS)、經濟分析局 (BEA) 和聯準會。官方可能改期，以官方網站為準。</p>` : ''}</div>`;
}

// ---------- 新股上市 ----------
const TABS = [['next', '排定掛牌'], ['waiting', '排隊中'], ['listed', '最近掛牌'], ['emerging', '新到興櫃']];
const MARKET = { TWSE: '上市', TPEx: '上櫃' };
const who = e => { const s = `${logo(e.code, e.name, 'sm')}<b>${esc(e.code)}</b> ${esc(e.name)}`; return e.trading ? `<a href="#/chart/${esc(e.code)}" data-hook="ipo-chart">${s}</a>` : `<span class="ag-who">${s}</span>`; };
const kind = e => `<span class="tag">${e.move ? '上櫃轉上市' : e.board === 'innov' ? '創新板' : MARKET[e.m]}</span>`;
const LINE = {
  next: e => `<span>${md(e.list)} 週${week(e.list)}<small>${e.price ? `承銷價 ${e.price} 元` : e.move ? '沒有承銷價' : '承銷價未公布'}</small></span>`,
  listed: e => `<span>${e.gain === null ? '' : `<em class="${cls(e.gain)}">${pct(e.gain)}</em>`}<small>${md(e.list)} 掛牌${e.price ? `，承銷價 ${e.price} 元` : ''}</small></span>`,
  waiting: e => `<span>${A.STEPS[e.step - 1]}<small>${md(e.since)}${e.uw ? `，${esc(term(e.uw))}主辦` : ''}</small></span>`,
};
const NOTE = {
  next: '官方檔案上已經有掛牌日期的公司。有些公司要到快掛牌才會有日期，沒看到的先看「排隊中」。', waiting: '申請了、還沒有掛牌日期的公司。走到「已核准」，就剩排日期和賣新股。',
  listed: '最近 90 天掛牌的公司。百分比是最新收盤價比承銷價，沒有算掛牌以後的除權息。', emerging: '最近 90 天登錄興櫃的公司。很多公司會先到興櫃，再申請上市或上櫃。',
};
export function ipoCard(doc, day, byCode, only) {
  const x = A.ipo(doc, day, byCode, only), tab = state.ipo || (x.next.length || !x.waiting.length ? 'next' : 'waiting'), list = x[tab], some = list.slice(0, 30);
  return `<div class="card ag" data-hook="cal-ipo" data-n="${x.next.length + x.waiting.length + x.listed.length}"><h3>新股上市 (IPO)</h3>
    <div class="seg" role="group" aria-label="新股分類">${TABS.map(([k, t]) => `<button data-a="ipo" data-v="${k}" data-hook="cal-ipo-${k}" class="${k === tab ? 'active' : ''}" aria-pressed="${k === tab}">${t}<small>${x[k].length}</small></button>`).join('')}</div>
    <p class="muted small">${NOTE[tab]}</p>
    ${some.length ? `<ul class="plain">${some.map(e => (tab === 'emerging' ? `<li data-hook="cal-ipo-row" data-code="${esc(e.code)}"><span class="ag-who">${logo(e.code, e.name, 'sm')}<b>${esc(e.code)}</b> ${esc(e.name)}</span><span>${md(e.date)}<small>${term(e.ind)}</small></span></li>` : `<li data-hook="cal-ipo-row" data-code="${esc(e.code)}">${who(e)}${kind(e)}${LINE[tab](e)}</li>`)).join('')}</ul>` : `<p class="muted">${!doc ? '下一次每日更新後就會出現。' : only ? '自選裡沒有這一類的公司。' : '目前沒有。'}</p>`}
    ${list.length > some.length ? `<p class="muted small">只列前 ${some.length} 家，共 ${list.length} 家。</p>` : ''}
    <p class="muted small" data-hook="cal-ipo-credit">資料：證交所、櫃買中心、金管會證期局，政府資料開放授權條款-第1版。公開申購（抽籤）的日期不在開放資料裡，請看<a href="https://www.twse.com.tw/zh/page/announcement/publicForm.html" target="_blank" rel="noopener" data-hook="ipo-draw">證交所的公開申購公告</a>。</p></div>`;
}

/** 這兩塊自己的按鈕。按完叫 draw() 重畫整頁 */
export function bindAgenda(root, doc, day, draw) {
  root.querySelectorAll('.ag').forEach(card => {
    card.onclick = e => {
      const b = e.target.closest('button'), { a, v } = b?.dataset || {};
      if (!a) return;
      if (a === 'ics') {
        const rows = A.macroDays(doc, day, { area: state.area });
        download('tradeniu-calendar.ics', new Blob([A.toICS(rows)], { type: 'text/calendar;charset=utf-8' }));
        toast(`存好了，共 ${rows.length} 個日期。打開這個檔案，就會加進行事曆，公布前會提醒`);
        return;
      }
      if (a === 'area') { state.area = v; state.all = false; } else if (a === 'ipo') state.ipo = v; else if (a === 'all') state.all = !state.all;
      draw();
      root.querySelector(`[data-a="${a}"]${v ? `[data-v="${v}"]` : ''}`)?.focus();
    };
  });
}

/** 「我的今天」和別的頁面用的一行 */
export const macroLine = r => `<li data-hook="macro-soon" data-id="${r.id}"><time>${md(r.d)}<small> 週${week(r.d)}</small></time><b>${r.name}</b><p>${r.p ? `${A.period(r.p)}的數字，` : ''}${r.by ? '最晚這天公布' : r.t ? `台灣時間 ${r.t}` : '時間未定'}</p></li>`;
