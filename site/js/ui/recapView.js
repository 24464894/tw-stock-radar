// 盤後重點頁：大盤一段話、三件事、可以複製的短影片重點，下面是明細。句子都來自 recap.js。
import * as recap from '../recap.js';
import { pct, lots, has } from '../format.js';
import { term } from '../i18n.js';
import { esc, cls } from './html.js';
import { logo } from './logo.js';
import { subnav } from './marketView.js';
import { toast } from './widgets.js';
import { cardsDialog } from './cardsView.js';

const stockLink = r => `<a href="#/chart/${esc(r.code)}">${logo(r.code, r.name, 'sm')}<b>${esc(r.name)}</b> <small>${esc(r.code)}</small></a>`;
const change = r => `<span class="rc-pct ${cls(r.pct)}">${pct(r.pct)}</span>`;
const card = (title, sub, body, hook = '') => (body ? `<section class="card"${hook ? ` data-hook="${hook}"` : ''}><h3>${title}</h3>${sub ? `<p class="muted small">${sub}</p>` : ''}${body}</section>` : '');

export async function renderRecap(root, { snapshot, days, load, date, loadStock, sources, macro }) {
  const token = root.token = {}, alive = () => root.token === token;
  root.innerHTML = `<div class="wrap">${subnav('recap')}<p class="muted">讀取中…</p></div>`;
  const all = await days(), at = recap.pickDay(all, date);
  if (!alive()) return;
  if (!at) { root.innerHTML = `<div class="wrap">${subnav('recap')}<div class="card"><h3>還沒有盤後重點</h3><p class="muted">下一次每日更新後就會出現。</p></div></div>`; return; }
  let p, mac;
  try { [p, mac] = await Promise.all([load(at.date), macro()]); } catch (err) {
    if (alive()) root.innerHTML = `<div class="wrap">${subnav('recap')}<div class="card" data-hook="recap-error"><h3>${esc(recap.md(at.date))} 的重點沒有載入</h3><p class="muted">請重新整理再試一次。${esc(err.message)}</p></div></div>`;
    return;
  }
  if (!alive()) return;
  document.title = `${recap.md(p.date)} 盤後重點 · 尋牛 TradeNiu`;
  const late = !date && snapshot.date > p.date, text = recap.copyText(p, mac);
  root.innerHTML = `<div class="wrap rc" data-hook="recap" data-date="${esc(p.date)}">${subnav('recap')}
    <div class="rc-nav">
      <a class="btn ${at.prev ? '' : 'off'}" ${at.prev ? `href="#/recap/${esc(at.prev)}"` : 'aria-disabled="true"'} data-hook="recap-prev" aria-label="前一個交易日">‹</a>
      <select data-hook="recap-day" aria-label="選日期">${all.map(d => `<option value="${esc(d.date)}" ${d.date === p.date ? 'selected' : ''}>${esc(d.date)}（${recap.weekday(d.date)}）</option>`).join('')}</select>
      <a class="btn ${at.next ? '' : 'off'}" ${at.next ? `href="#/recap/${esc(at.next)}"` : 'aria-disabled="true"'} data-hook="recap-next" aria-label="後一個交易日">›</a>
      ${late ? `<span class="warn-text" data-hook="recap-late">${esc(recap.md(snapshot.date))} 的重點還沒整理好，先看這一天的。</span>` : ''}${at.asked ? '' : '<span class="warn-text">那一天沒有重點，先看最新的。</span>'}
    </div>
    ${top(p)}
    <div class="rc-main">
      <div>
        <ol class="rc-picks">${recap.picks(p).map(x => `<li data-hook="recap-pick" data-k="${x.k}"><div><h3>${x.code ? `<a href="#/chart/${esc(x.code)}">${esc(x.title)}</a>` : esc(x.title)}</h3><p>${esc(x.text)}</p>${news(p, x.code)}</div></li>`).join('')}</ol>
        ${unusual(p)}
        ${chips(p)}
        ${card('公司公告', `上面提到的公司，從 ${esc(recap.md(p.prev || p.date))} 收盤後到更新時發的重大訊息標題，照原文。`, p.news?.length ? `<ul class="rc-news">${p.news.map(n => `<li><time>${esc(recap.md(n.date))} ${esc(n.time)}</time><a href="#/fund/${esc(n.code)}"><b>${esc(n.name)}</b></a><span lang="zh-Hant">${esc(n.title)}</span></li>`).join('')}</ul>` : '', 'recap-news')}
      </div>
      <div>
        <section class="card rc-copy"><header class="row"><h3>短影片重點</h3><span class="rc-acts"><button class="btn" data-hook="recap-cards">影片小卡</button><button class="btn primary" data-hook="recap-copy">複製</button></span></header><pre data-hook="recap-text">${esc(text)}</pre></section>
        ${movers(p)}
        ${sectors(p)}
        ${holders(p)}
        ${revenue(p)}
        ${ahead(p, mac)}
      </div>
    </div>
    <div class="note rc-note"><p>每一項都是跟它自己最近 ${p.market.n} 個交易日比，只算普通股，不含 ETF。大盤成交值含 ETF，用收盤價乘成交量估算，會跟官方數字有一點差。上市股票的三大法人沒有免費開放資料，所以只有上櫃。</p>
      ${recap.missing(p).map(t => `<p data-hook="recap-missing">${esc(t)}</p>`).join('')}<p>這一頁只整理公開數字，不解釋漲跌原因，也不是買賣建議。</p></div></div>`;
  root.querySelector('[data-hook="recap-day"]').onchange = e => { location.hash = `#/recap/${e.target.value}`; };
  root.querySelector('[data-hook="recap-cards"]').onclick = () => cardsDialog(p, { sources, loadStock });
  root.querySelector('[data-hook="recap-copy"]').onclick = async () => {
    try { await navigator.clipboard.writeText(text); toast('已複製，可以直接貼上'); } catch {
      getSelection().selectAllChildren(root.querySelector('[data-hook="recap-text"]')); toast('瀏覽器不讓網頁複製，文字已經選好，請按複製', true);
    }
  };
}

function top(p) {
  const m = p.market, t = m.up + m.down + m.flat || 1, w = v => `${v / t * 100}%`;
  return `<section class="hero rc-hero"><div class="hero-text"><div class="eyebrow">${esc(recap.md(p.date))}（${recap.weekday(p.date)}）盤後</div><h1 data-hook="recap-title">${esc(recap.headline(p))}</h1>${recap.lead(p).map(s => `<p>${esc(s)}</p>`).join('')}</div>
    <div class="breadth"><div class="b-bar"><i class="up" style="width:${w(m.up)}"></i><i class="flat" style="width:${w(m.flat)}"></i><i class="down" style="width:${w(m.down)}"></i></div>
      <div class="b-legend"><span class="up" data-hook="recap-up" data-n="${m.up}">上漲 ${lots(m.up)}</span><span class="muted">平盤 ${lots(m.flat)}</span><span class="down" data-hook="recap-down" data-n="${m.down}">下跌 ${lots(m.down)}</span></div>
      <div class="b-split"><div><em>漲停</em><span class="up">${m.limit_up}</span></div><div><em>跌停</em><span class="down">${m.limit_down}</span></div>
        <div title="收盤價在 20 日均線以上的股票比例"><em>站上月線</em><span>${has(m.above20) ? `${m.above20.toFixed(0)}%` : '—'}</span></div><div title="收盤價乘成交量估算，含 ETF"><em>成交值</em><span>${lots(m.value)} 億</span></div></div></div></section>`;
}
/** 重點裡的股票有公告就放在下面。標題是公司寫的，當成純文字 */
function news(p, code) {
  const n = code && p.news?.find(x => x.code === code);
  return n ? `<p class="rc-quote">公司 ${esc(recap.md(n.date))} ${esc(n.time)} 公告：「<span lang="zh-Hant">${esc(n.title)}</span>」</p>` : '';
}
function unusual(p) {
  const dis = new Set(p.disposal || []);
  return card('跟平常最不一樣的股票', '成交值 3 億以上，跟它自己最近的漲跌和成交量比。', p.unusual.length ? `<ul class="rc-list">${p.unusual.map(r => `<li data-hook="recap-unusual" data-code="${esc(r.code)}">${stockLink(r)}${change(r)}<div class="rc-tags">${recap.tagList(r).map(t => `<span class="tag ${t.good > 0 ? 'up' : t.good < 0 ? 'down' : ''}" title="${esc(t.long)}">${esc(t.short)}</span>`).join('')}${dis.has(r.code) ? '<span class="tag warn" title="交易所改成分盤撮合，買賣比較慢">處置中</span>' : ''}<small>${lots(r.value)} 億</small></div></li>`).join('')}</ul>` : '<p class="muted">今天沒有特別不一樣的股票。</p>');
}
function chips(p) {
  const c = p.chips, sum = [];
  if (c.margin) sum.push(`個股融資 <b class="${cls(c.margin.chg)}">${c.margin.chg > 0 ? '+' : ''}${lots(c.margin.chg)}</b> 張`);
  if (c.insti) sum.push(`上櫃三大法人 <b class="${cls(c.insti.total)}">${c.insti.total > 0 ? '+' : ''}${lots(c.insti.total)}</b> 張`);
  if (!sum.length) return '';
  return card('籌碼異常', '下面每一檔，都是它自己這段期間增減最多的一天。', `<p class="rc-sum">${sum.join('，')}</p>${c.rows.length ? `<ul class="rc-list">${c.rows.map(r => { const l = recap.chipLine(r); return `<li data-hook="recap-chip" data-code="${esc(r.code)}">${stockLink(r)}${change(r)}<div class="rc-tags"><span class="tag">${l.name}</span><b>${l.value}</b><small title="${esc(l.note)}">${l.more}</small></div></li>`; }).join('')}</ul>` : '<p class="muted">今天沒有特別異常的股票。</p>'}`, 'recap-chips');
}
function sectors(p) {
  const all = [...p.sectors.in, ...p.sectors.out], max = Math.max(...all.map(s => Math.abs(s.chg)), 0.1);
  const row = s => `<li><b>${esc(term(s.name))}</b><span class="rc-bar"><i class="${s.chg > 0 ? 'pos' : 'neg'}" style="width:${Math.abs(s.chg) / max * 100}%"></i></span><span>${s.was.toFixed(1)}% → <b>${s.share.toFixed(1)}%</b></span><small>平均 <span class="${cls(s.avg)}">${pct(s.avg)}</span></small></li>`;
  return card('資金往哪些產業移動', '佔個股成交值的比重，前 20 個交易日平均 → 今天。只代表成交多寡，不代表買超。', all.length ? `<h4>比重增加</h4><ul class="rc-sec">${p.sectors.in.map(row).join('')}</ul><h4>比重減少</h4><ul class="rc-sec">${p.sectors.out.map(row).join('')}</ul>` : '', 'recap-sectors');
}
function movers(p) {
  const list = (t, rows) => (rows.length ? `<div><h4>${t}</h4><ul class="plain">${rows.map(r => `<li>${stockLink(r)}${r.limit ? `<span class="tag ${r.limit > 0 ? 'up' : 'down'}">${r.limit > 0 ? '漲停' : '跌停'}</span>` : ''}${change(r)}</li>`).join('')}</ul></div>` : '');
  return card('漲跌最多', '成交值 3 億以上。', `<div class="rc-two">${list('漲', p.gainers)}${list('跌', p.losers)}</div><h4>市值前十大</h4><div class="rc-big">${p.big.map(r => `<a class="chip-btn" href="#/chart/${esc(r.code)}">${esc(r.name)} <small class="${cls(r.pct)}">${pct(r.pct)}</small></a>`).join('')}</div>`, 'recap-movers');
}
function holders(p) {
  const h = p.holders;
  if (!h || !(h.up.length + h.down.length)) return '';
  const list = (t, rows) => (rows.length ? `<div><h4>${t}</h4><ul class="plain">${rows.map(r => `<li>${stockLink(r)}<span class="${cls(r.chg)}">${r.chg > 0 ? '+' : ''}${r.chg.toFixed(2)}</span></li>`).join('')}</ul></div>` : '');
  return card('千張大戶一週增減', `集保 ${esc(recap.md(h.date))} 的資料，跟上一週比，單位是百分點。`, `<div class="rc-two">${list('增加最多', h.up)}${list('減少最多', h.down)}</div>`, 'recap-holders');
}
function revenue(p) {
  const r = p.rev;
  if (!r) return '';
  const list = (t, rows) => (rows.length ? `<div><h4>${t}</h4><ul class="plain">${rows.map(x => `<li>${stockLink(x)}<span class="${cls(x.yoy)}">${pct(x.yoy, 1)}</span></li>`).join('')}</ul></div>` : '');
  return card(`新公布的 ${Number(r.ym.slice(5))} 月營收`, `${r.n} 家新公布。只列今年和去年同月都有 1 億以上的，跟去年同月比。`, `<div class="rc-two">${list('年增最多', r.best)}${list('年減最多', r.worst)}</div>`, 'recap-rev');
}
function ahead(p, mac) {
  const a = recap.ahead(p, mac);
  if (!a) return '';
  const names = l => l.map(e => `<a href="#/chart/${esc(e.code)}">${esc(e.name)}</a>`).join('、');
  const more = [a.moreEx > 0 ? `除權息還有 ${a.moreEx} 檔` : '', a.moreAgm > 0 ? `股東會還有 ${a.moreAgm} 場` : ''].filter(Boolean).join('，');
  return card('接下來一週要注意的日期', '日期是公司、交易所和各國官方公布的預告，可能再調整。', `<ul class="rc-dates">${a.list.map(e => `<li data-hook="recap-ahead"><time>${recap.md(e.date)}<small>週${recap.weekday(e.date)}</small></time><span class="tag">${e.kind}</span><span>${e.code ? `<a href="#/chart/${esc(e.code)}"><b>${esc(e.name)}</b></a> ` : ''}${esc(e.text)}</span></li>`).join('') || '<li class="muted">沒有已公布的日期。</li>'}</ul>
    ${a.disposalNew.length ? `<p class="small">新的處置股：${names(a.disposalNew)}</p>` : ''}${a.disposalEnd.length ? `<p class="small">這週處置到期：${names(a.disposalEnd)}</p>` : ''}<p class="muted small">${more ? `${more}，` : ''}全部在<a href="#/calendar">行事曆</a>。</p>`, 'recap-dates');
}
