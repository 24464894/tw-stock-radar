// 回測和選股的操作面板：設定、執行按鈕、結果。編輯自己的策略和看別人公開的策略都用這一份。
import { esc } from '../screener.js';
import { getWatchlist, DEFAULT_WATCHLIST } from '../store.js';
import { cleanSettings, DEFAULTS, UNIVERSES, REASON, drawdown } from './backtest.js';
import { lineChart } from './lineChart.js';
import * as runner from './runner.js';
import { isPine } from './compileAny.js';
import * as pineRunner from './pine/runner.js';
import { cautions as pineCautions, rules as pineRules, stockTable, overlays, drawPane } from './pine/view.js';

const COLOR = { mine: '#e09a1a', bench: '#5b8cff', dd: '#b38cff' };
export const num = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : v.toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d }));
const pct = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v) ? '—' : `${v > 0 ? '+' : ''}${num(v, d)}%`);
const tone = v => (v > 0 ? 'up' : v < 0 ? 'down' : '');
const why = t => (Object.hasOwn(REASON, t.reason) ? REASON[t.reason] : t.reason);   // Pine 的原因是程式裡寫的文字，用的時候要 esc()

/**
 * controls 放設定和按鈕，out 放結果。
 * getSource() 回傳要跑的策略文字，null 代表現在不能跑。
 */
export function createRunPanel(controls, out, { getEnv, getSource, onSettings = () => {} }) {
  let settings = { ...DEFAULTS }, trades = [], running = null, pine = false;
  controls.innerHTML = `
        <div class="st-set">
          <label>股票範圍<select id="s-universe" data-hook="set-universe">${Object.entries(UNIVERSES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label id="s-code-box">代號<input id="s-code" data-hook="set-code" maxlength="8" autocomplete="off"><small id="s-code-name"></small></label>
          <label id="s-cost-box" hidden title="照程式碼的設定，適合跟 TradingView 比對">本金和成本<select id="s-cost" data-hook="set-cost"><option value="tw">用這裡的設定</option><option value="script">照程式碼裡的</option></select></label>
          <label id="s-capital-box">本金（元）<input id="s-capital" data-hook="set-capital" type="number" min="10000" step="10000"></label>
          <label id="s-pos-box">最多同時持有<input id="s-positions" data-hook="set-positions" type="number" min="1" max="50"></label>
          <label id="s-discount-box" title="60 代表 6 折。手續費 0.1425%，每筆最低 20 元">手續費折扣 %<input id="s-discount" data-hook="set-discount" type="number" min="0" max="100"></label>
          <label id="s-slippage-box" title="實際成交價比開盤價差多少">滑價 %<input id="s-slippage" data-hook="set-slippage" type="number" min="0" max="5" step="0.05"></label>
        </div>
        <div class="toolbar">
          <button class="btn primary" id="st-run" data-hook="run-backtest">開始回測</button>
          <button class="btn" id="st-screen" data-hook="run-screen">選出今天符合的股票</button>
          <button class="btn" id="st-stop" data-hook="run-stop" hidden>停止</button>
          <span id="st-busy" data-hook="run-busy" class="muted" role="status"></span>
        </div>`;
  const $ = s => controls.querySelector(s) || out.querySelector(s);

  function draw() {
    for (const k of ['universe', 'code', 'capital', 'positions', 'discount', 'slippage']) $(`#s-${k}`).value = settings[k];
    $('#s-code-box').hidden = settings.universe !== 'single';
    const script = pine && settings.cost === 'script';
    $('#s-pos-box').hidden = pine || settings.universe === 'single';
    $('#s-cost-box').hidden = !pine;
    $('#s-cost').value = settings.cost === 'script' ? 'script' : 'tw';
    for (const k of ['capital', 'discount', 'slippage']) $(`#s-${k}-box`).hidden = script;
    $('#s-code-name').textContent = getEnv().byCode.get(settings.code)?.name || '找不到這個代號';
  }
  controls.querySelector('.st-set').addEventListener('change', e => {
    const k = e.target.id.slice(2);
    settings = cleanSettings({ ...settings, [k]: k === 'code' ? e.target.value.trim().toUpperCase() : e.target.value });
    draw(); onSettings(settings);
  });

  async function run(type) {
    const source = getSource();
    if (source === null) return;
    const mine = Symbol(); running = mine;
    $('#st-stop').hidden = false;
    const usePine = isPine(source), busy = type === 'screen' ? '選股中…' : '回測中…（第一次要下載全部歷史資料，約 2.5 MB）';
    $('#st-busy').textContent = busy;
    const codes = settings.universe === 'watchlist' ? getWatchlist() ?? DEFAULT_WATCHLIST : undefined;
    try {
      const job = { source, settings: { ...settings, codes }, base: getEnv().base };
      const r = usePine
        ? await pineRunner.run(type, { ...job, onProgress: (n, all) => { if (running === mine && all > 1) $('#st-busy').textContent = `${type === 'screen' ? '選股' : '回測'}中… ${n.toLocaleString()} / ${all.toLocaleString()} 檔`; } })
        : await runner.run(type, job);
      if (running !== mine) return;
      out.innerHTML = '';
      if (type === 'screen') drawScreen(r); else drawBacktest(r);
      out.scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('#st-busy').textContent = '';
    } catch (err) {
      if (running !== mine) return;
      const m = /Failed to fetch|NetworkError|Load failed/i.test(err.message) ? '歷史資料下載失敗，請檢查網路再試一次' : err.message;
      $('#st-busy').textContent = m;
    }
    $('#st-stop').hidden = true;
  }
  $('#st-run').onclick = () => run('backtest');
  $('#st-screen').onclick = () => run('screen');
  const cancel = () => { pineRunner.cancel(); runner.cancel(); };
  $('#st-stop').onclick = cancel;

  function drawScreen(r) {
    out.innerHTML = `<div class="card st-res" data-hook="scan-result" data-n="${r.pine ? r.now : r.rows.length}">
      <h3>${esc(r.date)} 收盤後${r.pine ? '，程式要買進' : '符合「買進」'}的股票：${r.pine ? r.now : r.rows.length} 檔${r.pine && r.rows.length > r.now ? `<span class="muted small">，另外 ${r.rows.length - r.now} 檔有掛單，到價才買</span>` : ''}</h3>
      <p class="muted">檢查了 ${r.checked.toLocaleString()} 檔當天有成交的股票${r.rows.length > 300 ? '，只列出前 300 檔' : ''}。這是條件篩選結果，不是買進建議。${r.failed?.length ? `另外有 ${r.failed.length} 檔執行失敗，例如 ${esc(r.failed[0].code)}：${esc(r.failed[0].message)}` : ''}</p>
      ${r.rows.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>代號</th><th>名稱</th><th>收盤</th><th>漲跌幅</th><th>成交量（張）</th>${r.pine ? '<th>成交金額（萬）</th><th>怎麼買</th>' : '<th>排序數字</th>'}</tr></thead><tbody>
      ${r.rows.slice(0, 300).map(s => `<tr data-hook="scan-row" data-code="${esc(s.code)}"><td><b>${esc(s.code)}</b></td><td>${esc(s.name)}${s.market === 'TPEx' ? '<span class="tag">櫃</span>' : ''}</td><td>${num(s.close)}</td><td class="${tone(s.chg_pct)}">${pct(s.chg_pct)}</td><td>${num(s.volume, 0)}</td><td>${num(s.rank, r.pine ? 0 : 2)}</td>${r.pine ? `<td>${esc(s.order)}</td>` : ''}</tr>`).join('')}
      </tbody></table></div>` : ''}
    </div>`;
  }

  function drawBacktest(r) {
    const s = r.stats, single = r.settings.universe === 'single';
    if (r.kind === 'indicator') { drawIndicator(r); return; }
    const many = r.pine && !single;
    const all = [...r.trades, ...r.open].sort((a, b) => (a.entry < b.entry ? 1 : a.entry > b.entry ? -1 : 0));
    trades = all;
    const tile = (label, value, sub = '', cls = '') => `<div class="stat"><span>${label}</span><b class="${cls}">${value}</b><small>${sub}</small></div>`;
    const cautions = [
      r.dates.length < 500 ? `歷史只有 ${r.dates[0]} 到 ${r.dates.at(-1)} 共 ${r.dates.length} 個交易日，遠遠不夠判斷一個策略好不好。${single ? '在個股線圖上方打開「完整歷史」，就能用多年資料回測這一檔。' : ''}` : '',
      s.trades < 30 ? `只有 ${s.trades} 筆賣掉的交易，太少了，結果很可能是運氣。` : '',
      r.skipped.slots ? `有 ${r.skipped.slots.toLocaleString()} 次訊號因為名額滿了沒買到。改「排序」或持有檔數，結果可能差很多。` : '',
      ...(r.pine ? pineCautions(r) : []),
    ].filter(Boolean);
    out.innerHTML = `<div class="card st-res" data-hook="bt-result" data-trades="${all.length}" data-return="${s.totalReturn}" data-final="${s.final ?? ''}">
      <h3>回測結果 <span class="muted small">${esc(UNIVERSES[r.settings.universe])}${single ? ` ${esc(r.settings.code)} ${esc(getEnv().byCode.get(r.settings.code)?.name || '')}` : `，${r.stocks.toLocaleString()} 檔`}，${r.dates[0]} 到 ${r.dates.at(-1)}</span></h3>
      <div class="note st-caution"><b>先看這裡</b><ul>${cautions.map(c => `<li>${esc(c)}</li>`).join('')}<li>過去的結果不保證未來，也不是投資建議。</li></ul></div>
      <div class="st-tiles">
        ${tile(many ? '平均總報酬' : '總報酬', pct(s.totalReturn), many ? `每檔各用 ${num(r.settings.capital, 0)} 元` : `${num(s.final, 0)} 元`, tone(s.totalReturn))}
        ${tile('對照：' + esc(r.bench?.name || '—'), pct(s.benchReturn), '同一段時間，不計成本', tone(s.benchReturn))}
        ${tile('最大回落', pct(s.maxDrawdown), '從最高點跌下來最多')}
        ${tile('勝率', s.winRate === null ? '—' : `${num(s.winRate, 1)}%`, `賣掉 ${s.trades} 筆，賺 ${s.wins} 筆`)}
        ${tile('平均每筆', pct(s.avgRet), `賺時 ${pct(s.avgWin)}，賠時 ${pct(s.avgLoss)}`, tone(s.avgRet))}
        ${tile('獲利因子', num(s.profitFactor), '總賺 ÷ 總賠，大於 1 才是賺')}
        ${tile('平均持有', s.avgBars === null ? '—' : `${num(s.avgBars, 1)} 天`, `資金平均用了 ${num(s.exposure, 0)}%`)}
        ${tile('交易成本', num(s.costs, 0), r.pine?.script ? '照程式的 commission（元）' : many ? '全部加總，手續費＋證交稅（元）' : '手續費＋證交稅（元）')}
      </div>
      <div class="label">資產變化（元${many ? '，每檔平均' : ''}）</div><div id="c-eq"></div>
      <div class="label st-gap">從最高點回落（%）</div><div id="c-dd"></div>
      ${single ? `<div class="label st-gap">買賣點 <span class="mk buy">▲ 買</span> <span class="mk sell">▼ 賣</span></div><div id="c-px"></div>` : ''}
      ${r.pine ? `<div id="c-pine"></div>${many ? stockTable(r, { pct, tone }) : ''}` : ''}
      <div class="st-row st-gap"><div class="label">交易明細（${all.length} 筆${r.open.length ? `，其中 ${r.open.length} 筆還沒賣` : ''}）</div>${all.length ? '<button class="icon-btn" id="st-csv" data-hook="bt-csv">下載 CSV</button>' : ''}</div>
      ${all.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>代號</th><th>名稱</th><th>買進日</th><th>買進價</th><th>賣出日</th><th>賣出價</th><th>股數</th><th>損益（元）</th><th>報酬</th><th>天數</th><th>原因</th></tr></thead><tbody>
        ${all.slice(0, 500).map(t => `<tr data-hook="bt-trade" data-code="${esc(t.code)}"><td><b>${esc(t.code)}</b></td><td>${esc(t.name)}</td><td>${esc(t.entry)}</td><td>${num(t.entryPrice)}</td><td>${t.exit ? esc(t.exit) : '<span class="muted">持有中</span>'}</td><td>${num(t.exitPrice)}</td><td>${num(t.shares, 0)}</td><td class="${tone(t.pnl)}">${num(t.pnl, 0)}</td><td class="${tone(t.ret)}">${pct(t.ret)}</td><td>${t.bars}</td><td>${t.side < 0 ? '放空｜' : ''}${esc(why(t))}</td></tr>`).join('')}
      </tbody></table></div>${all.length > 500 ? '<p class="muted small">只列出最近 500 筆，完整的請下載 CSV。</p>' : ''}` : '<p class="muted">這段時間沒有任何一筆交易。可能是條件太嚴，或指標天數太長。' + (r.pine ? '也可能是本金不夠買程式裡設定的股數。' : '') + '</p>'}
      <details class="st-how"><summary>這個回測怎麼算、有什麼限制</summary><ul>${r.pine ? pineRules(r).map(([a, b]) => `<li><b>${a}：</b>${b}</li>`).join('') : `
        <li><b>不偷看未來：</b>收盤後才看訊號，下一個交易日用開盤價成交。停損停利也是看收盤價、隔天開盤賣，所以實際虧損可能比設定的多。</li>
        <li><b>股價沒有還原：</b>除權息當天的下跌會被當成虧損，也沒有算進股利，所以報酬偏低，停損也可能被除息觸發。分割、減資時用改變前最後的收盤價結算。</li>
        <li><b>成本：</b>手續費 0.1425% × 折扣，每筆最低 20 元；賣出證交稅股票 0.3%、0 開頭的 ETF 等 0.1%；再加上滑價。</li>
        <li><b>成交限制：</b>資金平分成 ${single ? 1 : r.settings.positions} 份，以 1 股為單位。開盤就鎖漲停買不到（這次 ${r.skipped.limitUp} 次）、鎖跌停賣不掉（${r.sellBlocked} 次），一次最多買當天成交量的 10%。</li>
        <li><b>停牌或下市：</b>抱到停牌的股票會停在最後一個收盤價，恢復交易才賣得掉；如果下市了，真正的損失可能更大。</li>
        <li><b>改到好看為止：</b>同一段歷史上反覆調整參數，很容易只是剛好符合過去。</li>`}
      </ul></details>
    </div>`;
    const money = v => num(v, 0), short = v => (Math.abs(v) >= 1e4 ? `${num(v / 1e4, Number.isInteger(v / 1e4) ? 0 : 1)}萬` : num(v, 0));
    lineChart($('#c-eq'), {
      dates: r.dates, axis: short, tip: money, zero: r.settings.capital, height: 260, label: '資產變化',
      series: [...(r.bench ? [{ name: r.bench.name, color: COLOR.bench, values: r.bench.equity }] : []), { name: '這個策略', color: COLOR.mine, values: r.equity }].reverse(),
    });
    lineChart($('#c-dd'), { dates: r.dates, axis: v => `${num(v, 0)}%`, tip: v => `${num(v)}%`, zero: 0, height: 130, series: [{ name: '回落', color: COLOR.dd, values: drawdown(r.equity, r.settings.capital).series, area: true }] });
    if (single) {
      const at = new Map(r.dates.map((d, i) => [d, i])), marks = [];
      for (const t of all) {
        const a = at.get(t.entry), b = at.get(t.exit);
        const short = t.side < 0;
        if (a !== undefined) marks.push({ i: a, v: t.entryPrice, kind: short ? 'sell' : 'buy', text: `${short ? '▼ 放空' : '▲ 買進'} ${num(t.entryPrice)}` });
        if (b !== undefined) marks.push({ i: b, v: t.exitPrice, kind: short ? 'buy' : 'sell', text: `${short ? '▲' : '▼'} ${why(t)} ${num(t.exitPrice)}` });
      }
      lineChart($('#c-px'), { dates: r.dates, axis: v => num(v, v < 100 ? 1 : 0), tip: v => num(v), height: 260, markers: marks, series: [{ name: '收盤價', color: COLOR.bench, values: r.price }, ...(r.pine ? overlays(r) : [])] });
    }
    if (r.pine) drawPane($('#c-pine'), r);
    const csv = $('#st-csv'); if (csv) csv.onclick = download;
  }
  /** indicator()：沒有買賣，只畫線 */
  function drawIndicator(r) {
    trades = [];
    out.innerHTML = `<div class="card st-res" data-hook="indicator-result"><h3>${esc(r.settings.code)} ${esc(getEnv().byCode.get(r.settings.code)?.name || '')} <span class="muted small">指標，沒有買賣</span></h3>
      <div id="c-px"></div><div id="c-pine"></div></div>`;
    lineChart($('#c-px'), { dates: r.dates, axis: v => num(v, v < 100 ? 1 : 0), tip: v => num(v), height: 260, series: [{ name: '收盤價', color: COLOR.bench, values: r.price }, ...overlays(r)] });
    drawPane($('#c-pine'), r);
  }
  out.addEventListener('click', e => { const tr = e.target.closest('tr[data-code]'); if (tr) location.hash = `#/chart/${tr.dataset.code}`; });

  function download() {
    const head = ['代號', '名稱', '訊號日', '買進日', '買進價', '賣出日', '賣出價', '股數', '成本', '損益', '報酬%', '持有天數', '原因'];
    const rows = trades.map(t => [`="${t.code}"`, t.name, t.signal, t.entry, t.entryPrice.toFixed(2), t.exit || '', t.exitPrice.toFixed(2), t.shares, Math.round(t.cost), Math.round(t.pnl), t.ret.toFixed(2), t.bars, `${t.side < 0 ? '放空 ' : ''}${why(t)}`.replace(/^[=+\-@\t]/, "'$&")]);   // 開頭是 = 的文字，Excel 會當公式執行
    const text = '\ufeff' + [head, ...rows].map(r => r.map(v => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
    a.download = '回測交易明細.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  draw();
  return {
    run,
    /** 換成別的設定（不會觸發 onSettings） */
    set(s) { settings = cleanSettings(s); draw(); },
    setKind(v) { pine = v; draw(); },
    clear() { running = null; cancel(); out.innerHTML = ''; $('#st-busy').textContent = ''; $('#st-stop').hidden = true; },
  };
}
