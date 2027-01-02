// 回測和選股的操作面板：設定、執行按鈕、結果。編輯自己的策略和看別人公開的策略都用這一份。
// 執行、提醒、買賣點在 strategy/report.js，回測本身在 strategy/backtest.js。
import { UNIVERSES, DEFAULTS, US_DEFAULTS, cleanSettings, isUsRun, drawdown } from '../../strategy/backtest.js';
import { changeSetting, runStrategy, cancelRun, allTrades, why, cautions, rules, perStock, plotLines, short as plain, tradeMarks, tradesCSV, inTwd } from '../../strategy/report.js';
import { PERIODS } from '../../strategy/period.js';
import { findRange, shownDays, outOfReach, pickDays } from '../../strategy/range.js';
import { num, numPct as pct } from '../../format.js';
import { esc, cls as tone } from '../html.js';
import { logo } from '../logo.js';
import { download, dialog, toast } from '../widgets.js';
import { askLong, openLabel, finmindCredit } from '../longDialog.js';
import { lineChart } from './lineChart.js';
import { iexCredit } from '../stockNav.js';
import { stockHref } from '../../stockPages.js';
import { rates } from '../../fx.js';
import { testCard, testKeys } from '../../share.js';
import { compileAny } from '../../strategy/compileAny.js';
import { shareDialog, testPicture } from '../shareView.js';
import { tune } from '../../strategy/tuner.js';
import { tuneForm, drawTune } from './tuneView.js';

const COLOR = { mine: 'var(--bt-mine)', bench: 'var(--bt-bench)', dd: 'var(--bt-dd)' };
const LINES = 12, plotColor = i => `var(--plot-${i % LINES + 1})`;   // 程式畫的線，照順序用
const colored = lines => lines.map((l, i) => ({ ...l, color: plotColor(i) }));

/**
 * controls 放設定和按鈕，out 放結果。
 * getSource() 回傳要跑的策略文字，null 代表現在不能跑。getName() 是分享圖上的策略名稱。canScreen：要不要有「選出今天符合的股票」。
 * onUse(source, 換成什麼)：使用者在「試不同數字」選了一組，要放進策略。
 */
export function createRunPanel(controls, out, { getEnv, getSource, getName = () => '', onSettings = () => {}, onUse = () => {}, canScreen = true }) {
  let settings = { ...DEFAULTS }, us = new Map(), trades = [], running = null, pine = false, range = {}, asked = null, asking = 0;
  controls.innerHTML = `
        <div class="st-set">
          <label>股票範圍<select id="s-universe" data-hook="set-universe">${Object.entries(UNIVERSES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
          <label id="s-code-box">台股或美股代號<input id="s-code" data-hook="set-code" maxlength="8" autocomplete="off"><small id="s-code-name"></small></label>
          <label id="s-cost-box" hidden title="照程式碼的設定，適合跟 TradingView 比對">本金和成本<select id="s-cost" data-hook="set-cost"><option value="tw">用這裡的設定</option><option value="script">照程式碼裡的</option></select></label>
          <label id="s-capital-box">本金（元）<input id="s-capital" data-hook="set-capital" type="number" min="10000" step="10000"></label>
          <label id="s-capitalUs-box" hidden>本金（美元）<input id="s-capitalUs" data-hook="set-capital-us" type="number" min="100" step="100"></label>
          <label id="s-pos-box">最多同時持有<input id="s-positions" data-hook="set-positions" type="number" min="1" max="50"></label>
          <label id="s-discount-box" title="60 代表 6 折。手續費 0.1425%，每筆最低 20 元">手續費折扣 %<input id="s-discount" data-hook="set-discount" type="number" min="0" max="100"></label>
          <label id="s-feeUs-box" hidden title="每次買賣都收。填你的券商收多少，免手續費就填 0">每次手續費 %<input id="s-feeUs" data-hook="set-fee-us" type="number" min="0" max="5" step="0.01"></label>
          <label id="s-slippage-box" title="實際成交價比開盤價差多少">滑價 %<input id="s-slippage" data-hook="set-slippage" type="number" min="0" max="5" step="0.05"></label>
          <label class="check st-adj" id="s-adj-box" title="把除權息以前的價格換算成現在的基準，股利也算進報酬"><input type="checkbox" id="s-adj" data-hook="set-adj"> 用還原股價</label>
        </div>
        <div class="st-when" role="group" aria-label="時段">
          <div class="st-when-pick"><span>時段</span>${Object.entries(PERIODS).filter(([k]) => k !== 'custom').map(([k, v]) => `<button type="button" class="chip-btn" data-hook="set-period" data-period="${k}">${v}</button>`).join('')}</div>
          <div class="st-when-days"><label>從<input type="date" id="s-start" data-hook="set-start"></label><label>到<input type="date" id="s-end" data-hook="set-end"></label></div>
          <small id="s-range" data-hook="set-range" role="status"></small> <button type="button" class="link-btn" id="s-long" data-hook="set-long" hidden></button>
        </div>
        <div class="toolbar">
          <button class="btn primary" id="st-run" data-hook="run-backtest">開始回測</button>
          <button class="btn" id="st-screen" data-hook="run-screen" ${canScreen ? '' : 'hidden'}>選出今天符合的股票</button>
          <button class="btn" id="st-tune" data-hook="open-tune" aria-controls="st-tune-box" aria-expanded="false">試不同數字</button>
          <button class="btn" id="st-stop" data-hook="run-stop" hidden>停止</button>
          <span id="st-busy" data-hook="run-busy" class="muted" role="status"></span>
        </div>
        <div id="st-tune-box"></div>`;
  const $ = s => controls.querySelector(s) || out.querySelector(s);

  /** 這檔的名稱。美股的名單第一次用到才下載 */
  const nameOf = code => getEnv().byCode.get(code)?.name ?? us.get(code)?.name ?? null;
  const loadUs = async () => { us = (await getEnv().usQuotes()).by; if (isUsRun(settings)) sayName(); };
  function sayName() {
    const name = nameOf(settings.code), foreign = isUsRun(settings);
    $('#s-code-name').textContent = foreign ? `美股${name ? ` ${name}` : us.size && !us.has(settings.code) ? '（不在本站的名單裡）' : ''}` : name || '找不到這個代號';
  }
  let typing = null;      // 正在打字、還沒打完的那一格。網頁還在載入時會重畫，不能把剛打的蓋掉
  controls.addEventListener('input', e => { typing = e.target; });
  for (const done of ['change', 'focusout']) controls.addEventListener(done, () => { typing = null; }, true);
  function draw() {
    const foreign = isUsRun(settings), set = { ...US_DEFAULTS, ...settings }, put = (k, v) => { const el = $(`#s-${k}`); if (el !== typing) el.value = v; };
    for (const k of ['capitalUs', 'feeUs']) put(k, set[k]);
    for (const k of ['universe', 'code', 'capital', 'positions', 'discount', 'slippage']) put(k, settings[k]);
    $('#s-code-box').hidden = settings.universe !== 'single';
    const script = pine && settings.cost === 'script';
    $('#s-pos-box').hidden = pine || settings.universe === 'single';
    $('#s-cost-box').hidden = !pine;
    $('#s-adj-box').hidden = foreign; $('#s-adj').checked = Boolean(settings.adj);
    $('#s-cost').value = settings.cost === 'script' ? 'script' : 'tw';
    $('#s-slippage-box').hidden = script;
    for (const k of ['capital', 'discount']) $(`#s-${k}-box`).hidden = script || foreign;
    for (const k of ['capitalUs', 'feeUs']) $(`#s-${k}-box`).hidden = script || !foreign;
    sayName(); if (foreign && !us.size) loadUs();
    askRange(); drawPeriod();
  }
  /** 換股票範圍或代號時，重新問可以選哪一段 */
  function askRange() {
    const env = getEnv(), key = `${settings.universe} ${settings.universe === 'single' ? settings.code : ''}`;
    if (key === asked) return;
    asked = key; range = { from: null, to: env.last, more: true };
    clearTimeout(asking);      // 剛打開時會連續設定好幾次，只問最後那一次
    asking = setTimeout(() => findRange(settings, env, r => { if (asked === key) { range = r; drawPeriod(); } }));
  }
  function drawPeriod() {
    const now = settings.period || 'all', days = shownDays(settings, range);
    controls.querySelectorAll('[data-period]').forEach(b => {
      const on = b.dataset.period === now, far = !on && outOfReach(b.dataset.period, range);
      b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); b.disabled = far; b.title = far ? '資料沒有這麼長' : '';
    });
    for (const k of ['start', 'end']) { const el = $(`#s-${k}`); if (document.activeElement !== el) el.value = days[k]; el.min = range.from || ''; el.max = range.to || ''; }
    $('#s-range').textContent = rangeText();
    $('#s-long').hidden = range.long !== false; $('#s-long').textContent = openLabel();
  }
  function rangeText() {
    if (!range.from) return range.more ? '正在查有多長的歷史…' : range.us ? (range.long === null ? `歷史查不到：${range.why}。` : '本站沒有這檔美股的股價，要用你自己的 FinMind token。') : '';
    const MARKET = { TWSE: '上市', TPEx: '上櫃' };
    if (range.markets?.length > 1) return `可以選的資料：${range.markets.map(m => `${MARKET[m.market]}從 ${m.from} 開始`).join('，')}，都到 ${range.to}。`;
    const span = `可以選 ${range.from} 到 ${range.to}。`;
    if (range.more) return `${span}正在查更早的歷史…`;
    if (range.long === null) return `${span}更早的歷史查不到：${range.why}。`;
    return range.long === false ? `${span}${range.us ? '這是本站自己的美股資料，只有最近幾天，不夠回測。' : ''}想選更早的，要用你自己的 FinMind token。` : span;
  }
  controls.querySelector('.st-when').addEventListener('click', e => { const b = e.target.closest('[data-period]'); if (b) change(changeSetting(settings, 'period', b.dataset.period)); });
  $('#s-long').onclick = async () => { if (await askLong()) { asked = null; draw(); } };
  controls.querySelector('.st-when').addEventListener('change', () => change(cleanSettings(pickDays(settings, { start: $('#s-start').value, end: $('#s-end').value }))));
  function change(s) { settings = s; draw(); onSettings(settings); }
  controls.querySelector('.st-set').addEventListener('change', e => {
    change(changeSetting(settings, e.target.id.slice(2), e.target.type === 'checkbox' ? e.target.checked : e.target.value));
  });

  /** siteOnly：接了 FinMind token 也只用本站的資料，分享圖用。回傳結果，沒跑成是 null */
  async function run(type, { siteOnly = false } = {}) {
    const source = getSource();
    if (source === null) return null;
    const mine = Symbol(); running = mine; let done = null;
    $('#st-stop').hidden = false;
    $('#st-busy').textContent = type === 'screen' ? '選股中…' : isUsRun(settings) ? '回測中…' : '回測中…（第一次要下載全部歷史資料，約 2.5 MB）';
    try {
      const r = await runStrategy(type, { source, settings, siteOnly, base: getEnv().base,
        onProgress: (n, all) => { if (running === mine && all > 1) $('#st-busy').textContent = `${type === 'screen' ? '選股' : '回測'}中… ${n.toLocaleString()} / ${all.toLocaleString()} 檔`; } });
      const fx = isUsRun(r.settings) && type !== 'screen' && r.stats ? rates(await getEnv().fx()) : null;
      if (running !== mine) return null;
      out.innerHTML = '';
      r.shown = { source, name: getName() };
      if (type === 'screen') drawScreen(r); else drawBacktest(r, fx);
      done = r;
      out.scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('#st-busy').textContent = '';
    } catch (err) {
      if (running !== mine) return null;
      $('#st-busy').textContent = err.message;
    }
    $('#st-stop').hidden = true;
    return done;
  }
  /** 分享圖。用到 FinMind 的結果只能使用者自己看，要公開就用本站的資料重跑一次，畫面上的結果也跟著換，圖跟看到的才會一樣 */
  async function share(r) {
    if (r.finmind) {
      const yes = await dialog({ title: '要換成本站的資料才能分享', ok: '重跑並做圖', body: `<p data-hook="share-rerun">這次回測用了你的 FinMind 歷史。FinMind 只准你自己看，不能公開。</p><p>可以改用本站自己的資料重跑一次，再做成圖。本站的歷史比較短，結果會不一樣。</p>` });
      if (!yes) return;
      r = await run('backtest', { siteOnly: true });
      if (!r?.stats) { toast($('#st-busy').textContent || '沒有跑完，不能做分享圖', true); return; }
    }
    const env = getEnv(), one = r.settings.universe === 'single' ? env.byCode.get(r.settings.code) : null, c = compileAny(r.shown.source);
    const card = testCard(r, { name: r.shown.name, stock: one?.name, universe: UNIVERSES[r.settings.universe] }), keys = testKeys({ uses: c.prog?.uses || [], market: one?.market, adj: Boolean(r.adj) });
    await shareDialog({ file: card.file, picture: size => testPicture(size, { card, keys, sources: env.sources }) });
  }
  const tuner = tuneForm($('#st-tune-box'), $('#st-tune'), { getSource, start: tryMany });
  /** 試不同數字：一組一組跑，看得到進度，隨時可以停 */
  async function tryMany(job) {
    const mine = Symbol(), ran = settings; let began = 0; running = mine;
    $('#st-stop').hidden = false; $('#st-busy').textContent = '準備股價中…';
    try {
      const r = await tune({ ...job, settings, base: getEnv().base, onProgress: (n, all) => {
        if (running !== mine) return;
        began ||= performance.now();
        const left = n > 2 ? Math.ceil((performance.now() - began) / (n - 1) * (all - n) / 1000) : 0;
        $('#st-busy').textContent = `試到第 ${n} 組，共 ${all} 組${left > 1 ? `，大約還要 ${left} 秒` : ''}`;
      } });
      if (running !== mine) return;
      const one = ran.universe === 'single';
      drawTune(out, job, r, { title: one ? `${esc(ran.code)} ${esc(nameOf(ran.code) || '')}` : `${esc(UNIVERSES[ran.universe])}，${r.stocks.toLocaleString()} 檔`, use: onUse, credit: credit(r) });
      out.scrollIntoView({ behavior: 'smooth', block: 'start' });
      $('#st-busy').textContent = '';
    } catch (err) {
      if (running !== mine) return;
      $('#st-busy').textContent = err.message;
    }
    $('#st-stop').hidden = true;
  }
  $('#st-tune').onclick = tuner.toggle;
  $('#st-run').onclick = () => run('backtest');
  $('#st-screen').onclick = () => run('screen');
  $('#st-stop').onclick = cancelRun;

  function drawScreen(r) {
    out.innerHTML = `<div class="card st-res" data-hook="scan-result" data-n="${r.pine ? r.now : r.rows.length}">
      <h3>${esc(r.date)} 收盤後${r.kind === 'indicator' ? '，指標出現提醒訊號' : r.pine ? '，程式要買進' : '符合「買進」'}的股票：${r.pine ? r.now : r.rows.length} 檔${r.pine && r.rows.length > r.now ? `<span class="muted small">，另外 ${r.rows.length - r.now} 檔有掛單，到價才買</span>` : ''}</h3>
      <p class="muted">檢查了 ${r.checked.toLocaleString()} 檔當天有成交的股票${r.rows.length > 300 ? '，只列出前 300 檔' : ''}。${r.adj && r.short ? `用還原股價，其中 ${r.short.toLocaleString()} 檔還不夠 ${r.need} 天，算不出來。` : r.adj ? '用還原股價。' : ''}這是條件篩選結果，不是買進建議。${r.failed?.length ? `另外有 ${r.failed.length} 檔執行失敗，例如 ${esc(r.failed[0].code)}：${esc(r.failed[0].message)}` : ''}</p>
      ${r.rows.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>代號</th><th>名稱</th><th>收盤</th><th>漲跌幅</th><th>成交量（張）</th>${r.pine ? `<th>成交金額（萬）</th><th>${r.kind === 'indicator' ? '哪個訊號' : '怎麼買'}</th>` : '<th>排序數字</th>'}</tr></thead><tbody>
      ${r.rows.slice(0, 300).map(s => `<tr data-hook="scan-row" data-code="${esc(s.code)}"><td class="nw">${logo(s.code, s.name, 'sm')}<b>${esc(s.code)}</b></td><td>${esc(s.name)}${s.market === 'TPEx' ? '<span class="tag">櫃</span>' : ''}</td><td>${num(s.close)}</td><td class="${tone(s.chg_pct)}">${pct(s.chg_pct)}</td><td>${num(s.volume, 0)}</td><td>${num(s.rank, r.pine ? 0 : 2)}</td>${r.pine ? `<td>${esc(s.order)}</td>` : ''}</tr>`).join('')}
      </tbody></table></div>` : ''}
    </div>`;
  }

  function drawBacktest(r, fx) {
    const s = r.stats, single = r.settings.universe === 'single', foreign = isUsRun(r.settings), unit = foreign ? '美元' : '元', twd = foreign ? inTwd(r, fx) : null;
    if (r.kind === 'indicator') { drawIndicator(r); return; }
    const many = r.pine && !single;
    const all = trades = allTrades(r), plots = plotLines(r);
    const tile = (label, value, sub = '', cls = '') => `<div class="stat"><span>${label}</span><b class="${cls}">${value}</b><small>${sub}</small></div>`;
    out.innerHTML = `<div class="card st-res" data-hook="bt-result" data-trades="${all.length}" data-from="${r.dates[0]}" data-to="${r.dates.at(-1)}" data-return="${s.totalReturn}" data-final="${s.final ?? ''}">
      ${foreign ? '' : '<button type="button" class="btn small share-btn" data-hook="bt-share">分享圖</button>'}
      <h3>回測結果 <span class="muted small">${esc(UNIVERSES[r.settings.universe])}${single ? ` ${esc(r.settings.code)} ${esc(nameOf(r.settings.code) || '')}` : `，${r.stocks.toLocaleString()} 檔`}，${r.dates[0]} 到 ${r.dates.at(-1)}</span></h3>
      <div class="note st-caution"><b>先看這裡</b><ul>${cautions(r).map(c => `<li>${esc(c)}</li>`).join('')}<li>過去的結果不保證未來，也不是投資建議。</li></ul></div>
      <div class="st-tiles" data-hook="bt-tiles">
        ${tile(many ? '平均總報酬' : '總報酬', pct(s.totalReturn), many ? `每檔各用 ${num(r.settings.capital, 0)} 元` : foreign ? `${num(s.final, 0)} 美元` : `${num(s.final, 0)} 元`, tone(s.totalReturn))}
        ${twd ? `<div data-hook="bt-twd" data-v="${twd.ret}" class="stat"><span>換成台幣</span><b class="${tone(twd.ret)}">${pct(twd.ret)}</b><small>1 美元從 ${num(twd.from)} 變 ${num(twd.to)} 元</small></div>` : ''}
        ${tile('對照：' + esc(r.bench?.name || '—'), pct(s.benchReturn), '同一段時間，不計成本', tone(s.benchReturn))}
        ${tile('最大回落', pct(s.maxDrawdown), '從最高點跌下來最多')}
        ${tile('勝率', s.winRate === null ? '—' : `${num(s.winRate, 1)}%`, `賣掉 ${s.trades} 筆，賺 ${s.wins} 筆`)}
        ${tile('平均每筆', pct(s.avgRet), `賺時 ${pct(s.avgWin)}，賠時 ${pct(s.avgLoss)}`, tone(s.avgRet))}
        ${tile('獲利因子', num(s.profitFactor), '總賺 ÷ 總賠，大於 1 才是賺')}
        ${tile('平均持有', s.avgBars === null ? '—' : `${num(s.avgBars, 1)} 天`, `資金平均用了 ${num(s.exposure, 0)}%`)}
        ${tile('交易成本', num(s.costs, 0), r.pine?.script ? `照程式的 commission（${unit}）` : foreign ? '手續費（美元）' : many ? '全部加總，手續費＋證交稅（元）' : '手續費＋證交稅（元）')}
      </div>
      <div class="label">資產變化（${unit}${many ? '，每檔平均' : ''}）</div><div id="c-eq"></div>
      <div class="label st-gap">從最高點回落（%）</div><div id="c-dd"></div>
      ${single ? `<div class="label st-gap">買賣點 <span class="mk buy">▲ 買</span> <span class="mk sell">▼ 賣</span></div><div id="c-px"></div>` : ''}
      ${r.pine ? `<div id="c-pine"></div>${many ? stockTable(r) : ''}` : ''}
      <div class="st-row st-gap"><div class="label">交易明細（${all.length} 筆${r.open.length ? `，其中 ${r.open.length} 筆還沒賣` : ''}）</div>${all.length ? '<button class="icon-btn" id="st-csv" data-hook="bt-csv">下載 CSV</button>' : ''}</div>
      ${all.length ? `<div class="table-wrap"><table class="grid"><thead><tr><th>代號</th><th>名稱</th><th>買進日</th><th>買進價</th><th>賣出日</th><th>賣出價</th><th>股數</th><th>損益（${unit}）</th><th>報酬</th><th>天數</th><th>原因</th></tr></thead><tbody>
        ${all.slice(0, 500).map(t => `<tr data-hook="bt-trade" data-code="${esc(t.code)}"><td><b>${esc(t.code)}</b></td><td>${esc(t.name)}</td><td>${esc(t.entry)}</td><td>${num(t.entryPrice)}</td><td>${t.exit ? esc(t.exit) : '<span class="muted">持有中</span>'}</td><td>${num(t.exitPrice)}</td><td>${num(t.shares, 0)}</td><td class="${tone(t.pnl)}">${num(t.pnl, 0)}</td><td class="${tone(t.ret)}">${pct(t.ret)}</td><td>${t.bars}</td><td>${t.side < 0 ? '放空｜' : ''}${esc(why(t))}</td></tr>`).join('')}
      </tbody></table></div>${all.length > 500 ? '<p class="muted small">只列出最近 500 筆，完整的請下載 CSV。</p>' : ''}` : '<p class="muted">這段時間沒有任何一筆交易。可能是條件太嚴，或指標天數太長。' + (r.pine ? '也可能是本金不夠買程式裡設定的股數。' : '') + '</p>'}
      <details class="st-how"><summary>這個回測怎麼算、有什麼限制</summary><ul>${rules(r).map(([a, b]) => `<li><b>${a}：</b>${b}</li>`).join('')}
      </ul></details>
      ${credit(r)}
    </div>`;
    const money = v => num(v, 0), short = v => (Math.abs(v) >= 1e4 ? `${num(v / 1e4, Number.isInteger(v / 1e4) ? 0 : 1)}萬` : num(v, 0));
    lineChart($('#c-eq'), {
      dates: r.dates, axis: short, tip: money, zero: r.settings.capital, height: 260, label: '資產變化',
      series: [...(r.bench ? [{ name: r.bench.name, color: COLOR.bench, values: r.bench.equity }] : []), { name: '這個策略', color: COLOR.mine, values: r.equity }].reverse(),
    });
    lineChart($('#c-dd'), { dates: r.dates, axis: v => `${num(v, 0)}%`, tip: v => `${num(v)}%`, zero: 0, height: 130, series: [{ name: '回落', color: COLOR.dd, values: drawdown(r.equity, r.settings.capital).series, area: true }] });
    if (single) {
      lineChart($('#c-px'), { dates: r.dates, axis: v => num(v, v < 100 ? 1 : 0), tip: v => num(v), height: 260, markers: tradeMarks(r, all), series: [{ name: '收盤價', color: COLOR.bench, values: r.price }, ...colored(plots.overlay)] });
    }
    if (r.pine) drawPane($('#c-pine'), r, plots);
    const pic = out.querySelector('[data-hook=bt-share]'); if (pic) pic.onclick = () => share(r);      // 美股沒有：FinMind 和 IEX 的資料都不能做成公開的圖
    const csv = $('#st-csv'); if (csv) csv.onclick = () => download('回測交易明細.csv', new Blob([tradesCSV(trades)], { type: 'text/csv' }));
  }
  /** indicator()：沒有買賣，只畫線 */
  function drawIndicator(r) {
    trades = [];
    const plots = plotLines(r);
    out.innerHTML = `<div class="card st-res" data-hook="indicator-result"><h3>${esc(r.settings.code)} ${esc(nameOf(r.settings.code) || '')} <span class="muted small">指標，沒有買賣</span></h3>
      <div id="c-px"></div><div id="c-pine"></div>${credit(r)}</div>`;
    lineChart($('#c-px'), { dates: r.dates, axis: v => num(v, v < 100 ? 1 : 0), tip: v => num(v), height: 260, series: [{ name: '收盤價', color: COLOR.bench, values: r.price }, ...colored(plots.overlay)] });
    drawPane($('#c-pine'), r, plots);
  }
  out.addEventListener('click', e => { const tr = e.target.closest('tr[data-code]'); if (tr) location.hash = stockHref(tr.dataset.code); });

  draw();
  return {
    run,
    /** 換成別的設定（不會觸發 onSettings） */
    set(s) { settings = cleanSettings(s); draw(); },
    /** 重新打開這一頁：可以選的時段可能變了（例如剛接上 FinMind token） */
    recheck() { asked = null; draw(); },
    setKind(v) { pine = v; draw(); },
    /** 策略的內容改過了（語法沒有錯時才叫） */
    changed(source) { tuner.sync(source); },
    clear() { running = null; cancelRun(); out.innerHTML = ''; $('#st-busy').textContent = ''; $('#st-stop').hidden = true; },
  };
}

/** 用了誰的資料，就要放誰規定的文字 */
const credit = r => (r.finmind ? `<p class="muted small">${finmindCredit()}</p>` : r.iex ? iexCredit() : '');

// ---------- Pine 才有的部分 ----------
/** 每檔成績表（多檔時） */
function stockTable(r) {
  const { total, traded, win, shown } = perStock(r);
  return `<div class="label st-gap">每檔成績（${traded.toLocaleString()} 檔有交易，${win.toLocaleString()} 檔賺錢）</div>
    <p class="muted small">這是剛好適合這套規則的股票排在前面，不代表接下來也會。${total > 40 ? '只列出最好和最差的各 20 檔。' : ''}</p>
    <div class="table-wrap"><table class="grid"><thead><tr><th>代號</th><th>名稱</th><th>報酬</th><th>一直抱著</th><th>交易次數</th><th>賺的次數</th></tr></thead><tbody>
    ${shown.map(s => (s ? `<tr data-code="${esc(s.code)}"><td><b>${esc(s.code)}</b></td><td>${esc(s.name)}</td><td class="${tone(s.ret)}">${pct(s.ret)}</td><td class="${tone(s.hold)}">${pct(s.hold)}</td><td>${s.trades}${s.open ? '＋持有中' : ''}</td><td>${s.wins}</td></tr>` : '<tr><td colspan="6" class="muted">…</td></tr>')).join('')}
    </tbody></table></div>`;
}
/** 程式用 plot() 畫、不跟股價疊在一起的線 */
function drawPane(el, r, { own, other }) {
  if (other) el.insertAdjacentHTML('beforeend', `<p class="muted small">程式裡還有 ${other} 種圖形（標記、底色、文字、表格等）這裡沒有畫，不影響回測結果。</p>`);
  if (!own.length) return;
  el.insertAdjacentHTML('beforeend', '<div class="label st-gap">程式畫的線</div><div></div>');
  lineChart(el.lastElementChild, { dates: r.dates, axis: plain, tip: plain, height: 200, series: colored(own) });
}
