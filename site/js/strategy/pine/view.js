// Pine 回測結果多出來的部分：提醒、規則說明、畫線、每檔成績。版面跟原本的回測共用。
import { esc } from '../../screener.js';
import { lineChart } from '../lineChart.js';

const COLORS = ['#e09a1a', '#b38cff', '#3ecf8e', '#ff7ab6', '#5bc8ff', '#ffd166', '#ff9f7a', '#8fe388', '#c0a3ff', '#7fdcc4', '#f28482', '#a0b4d0'];
const fmt = v => v.toLocaleString('zh-TW', { maximumFractionDigits: Math.abs(v) < 10 ? 2 : Math.abs(v) < 1000 ? 1 : 0 });

/** 「先看這裡」要多講的事 */
export function cautions(r) {
  const p = r.pine, s = r.skipped, out = [];
  if (r.failed.length) out.push(`有 ${r.failed.length} 檔執行失敗，沒有算進來。例如 ${r.failed[0].code}：${r.failed[0].message}`);
  if (s.limitUp || r.sellBlocked) out.push(`有 ${[s.limitUp && `${s.limitUp} 筆買在整天鎖漲停`, r.sellBlocked && `${r.sellBlocked} 筆賣在整天鎖跌停`].filter(Boolean).join('、')}的日子，實際上很可能成交不了，但 Pine 的規則會當作成交。`);
  if (p.tooBig) out.push(`有 ${p.tooBig.toLocaleString()} 筆超過當天成交量的 10%，實際上很難用這個價格買到。`);
  if (p.broke) out.push(`${r.settings.universe === 'single' ? '這個策略' : `有 ${p.broke} 檔`}中途賠到超過本金，實際上早就不能再買了，後面的數字不能當真。`);
  if (p.shorts) out.push(`有 ${p.shorts} 筆放空。沒有算融券的保證金、利息和能不能借到券。`);
  if (p.breaks) out.push(`${r.settings.universe === 'single' ? '這檔' : `有 ${p.breaks} 檔`}期間有分割或減資，之前的價格已經換算成現在的基準，買賣價會跟當時看到的不同。`);
  for (const w of r.warnings) out.push(`Pine 引擎：${w}`);
  return out;
}

export function rules(r) {
  const script = r.pine.script, one = r.settings.universe === 'single';
  return [
    ['照 Pine 的規則成交', '市價單在下一個交易日開盤成交；停損、停利和掛單在盤中碰到價格就成交，不用等收盤。這跟「中文寫法」的回測不同，那邊停損停利是看收盤、隔天開盤才賣。'],
    ['錢不夠就不買', '買幾股是用訊號那天的收盤價算的。隔天開盤變貴、錢不夠時，Pine 會取消整筆買單，明細裡看不到。用超過 90% 的資金買時很常發生。'],
    ['只有日線', '同一天又碰到停損又碰到停利時，Pine 用開高低收猜哪個先到，不一定跟當天真的走勢一樣。'],
    one ? ['股數', '照程式裡的設定，最小單位是 1 股。'] : ['每檔分開跑', `每一檔都各用 ${fmt(r.settings.capital)} 元自己跑一次，再把結果平均，不是一筆錢同時買很多檔。「對照」也是把同一批股票都抱著的平均。`],
    script ? ['成本', '照程式裡 strategy() 寫的本金、手續費和滑價，沒有算證交稅。適合拿來跟 TradingView 比對。']
      : ['成本', '不用程式裡寫的手續費和滑價，改用上面的設定：手續費 0.1425% × 折扣，每筆最低 20 元；賣出證交稅股票 0.3%、ETF 0.1%；再加滑價。算下一次買幾股時會先扣掉已經付的成本（用平均費率估）。'],
    ['鎖漲跌停、成交量', 'Pine 不管這些，一律當作買得到、賣得掉。上面會列出有幾筆可能成交不了。'],
    ['股價', '分割、減資有換算，除權息沒有，也沒有算進股利，所以報酬偏低。跟 TradingView 的還原設定不同時，結果會不一樣。'],
    ['改到好看為止', '同一段歷史上反覆調整參數，很容易只是剛好符合過去。'],
  ];
}

/** 每檔成績表（多檔時） */
export function stockTable(r, { pct, tone }) {
  const list = r.pine.perStock, win = list.filter(s => s.ret > 0).length, traded = list.filter(s => s.trades + s.open).length;
  const shown = list.length > 40 ? [...list.slice(0, 20), null, ...list.slice(-20)] : list;
  return `<div class="label st-gap">每檔成績（${traded.toLocaleString()} 檔有交易，${win.toLocaleString()} 檔賺錢）</div>
    <p class="muted small">這是剛好適合這套規則的股票排在前面，不代表接下來也會。${list.length > 40 ? '只列出最好和最差的各 20 檔。' : ''}</p>
    <div class="table-wrap"><table class="grid"><thead><tr><th>代號</th><th>名稱</th><th>報酬</th><th>一直抱著</th><th>交易次數</th><th>賺的次數</th></tr></thead><tbody>
    ${shown.map(s => (s ? `<tr data-code="${esc(s.code)}"><td><b>${esc(s.code)}</b></td><td>${esc(s.name)}</td><td class="${tone(s.ret)}">${pct(s.ret)}</td><td class="${tone(s.hold)}">${pct(s.hold)}</td><td>${s.trades}${s.open ? '＋持有中' : ''}</td><td>${s.wins}</td></tr>` : '<tr><td colspan="6" class="muted">…</td></tr>')).join('')}
    </tbody></table></div>`;
}

/** plot() 畫的線：overlay 的跟股價畫一起，其他的另外一格 */
export function overlays(r) {
  return (r.pine.plots?.list || []).filter(p => p.overlay).map((p, i) => ({ name: p.title || `線 ${i + 1}`, color: COLORS[i % COLORS.length], values: p.values }));
}
export function drawPane(el, r) {
  const own = (r.pine.plots?.list || []).filter(p => !p.overlay), other = r.pine.plots?.other || 0;
  if (other) el.insertAdjacentHTML('beforeend', `<p class="muted small">程式裡還有 ${other} 種圖形（標記、底色、文字、表格等）這裡沒有畫，不影響回測結果。</p>`);
  if (!own.length) return;
  el.insertAdjacentHTML('beforeend', '<div class="label st-gap">程式畫的線</div><div></div>');
  lineChart(el.lastElementChild, { dates: r.dates, axis: fmt, tip: fmt, height: 200, series: own.map((p, i) => ({ name: p.title || `線 ${i + 1}`, color: COLORS[i % COLORS.length], values: p.values })) });
}
