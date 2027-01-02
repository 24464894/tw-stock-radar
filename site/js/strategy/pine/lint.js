// Pine Script 的靜態檢查：只看文字，不執行。真正執行一律在 sandbox.js 的隔離區。
// PineTS 對寫錯的地方比 TradingView 寬鬆（例如 if 後面忘了縮排會默默算錯），這裡先擋下來。
export const PINE_VERSION = 2;               // 存檔時的 lang_version；1 是我們自己的語法
export const PINE_LIMIT = 20000;             // 最多幾個字
const NEVER = { need: 0 };

/** 這份策略是不是 Pine Script。只看內容，舊資料和新資料都分得出來。 */
export function isPine(source) {
  return /^\s*\/\/\s*@version\s*=/m.test(source) || /^\s*(strategy|indicator|study|library)\s*\(/m.test(source);
}

const KEYWORDS = new Set('if else for to by in while switch var varip and or not true false na import export method type enum break continue return as int float bool string color line label box table array matrix map const simple series input'.split(' '));
const TYPES = new Set('int float bool string color line label box table linefill polyline array matrix map const simple series input'.split(' '));

/** 把文字切成一個一個字。{ t: comment|str|num|id|op|nl|bad, v, pos, end, line } */
export function tokenize(src) {
  const out = []; let i = 0, line = 1;
  const push = (t, end) => { out.push({ t, v: src.slice(i, end), pos: i, end, line }); i = end; };
  while (i < src.length) {
    const c = src[i];
    if (c === '\n') { push('nl', i + 1); line++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { let j = src.indexOf('\n', i); if (j < 0) j = src.length; push('comment', j); continue; }
    if (c === '"' || c === "'") { let j = i + 1; while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1; push(src[j] === c ? 'str' : 'bad', Math.min(src.length, src[j] === c ? j + 1 : j)); continue; }
    let m;
    if ((m = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i, i + 40)))) { push('num', i + m[0].length); continue; }
    if ((m = /^#[0-9a-fA-F]{6,8}/.exec(src.slice(i, i + 9)))) { push('num', i + m[0].length); continue; }
    if (/[A-Za-z_]/.test(c)) { let j = i + 1; while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++; push('id', j); continue; }
    if ((m = /^(:=|=>|==|!=|<=|>=|\+=|-=|\*=|\/=|%=|[-+*/%<>=?:,.()[\]])/.exec(src.slice(i, i + 2)))) { push('op', i + m[0].length); continue; }
    let j = i + 1; while (j < src.length && /[^\x00-\x7f]/.test(src[j])) j++;
    push('bad', j);
  }
  return out;
}

/** 編輯器上色用：[{ pos, end, cls }] */
export function paint(src) {
  const toks = tokenize(src);
  return toks.map((t, k) => {
    let cls = { comment: 'c', num: 'n', str: 's', bad: 'bad' }[t.t] || '';
    if (t.t === 'id') {
      const dot = toks[k - 1]?.v === '.', next = toks[k + 1];
      cls = KEYWORDS.has(t.v) && !dot && next?.v !== '.' ? 'k' : next?.v === '(' || next?.v === '.' ? 'f' : dot ? 'f'
        : ['open', 'high', 'low', 'close', 'volume', 'hl2', 'hlc3', 'ohlc4', 'time', 'bar_index'].includes(t.v) ? 'd' : 'v';
    }
    return { pos: t.pos, end: t.end, cls };
  }).filter(x => x.cls);
}

const ARGS = {
  'strategy.entry': 'id direction qty limit stop oca_name oca_type comment alert_message disable_alert when',
  'strategy.order': 'id direction qty limit stop oca_name oca_type comment alert_message disable_alert when',
  'strategy.exit': 'id from_entry qty qty_percent profit limit loss stop trail_price trail_points trail_offset oca_name comment comment_profit comment_loss comment_trailing alert_message alert_profit alert_loss alert_trailing disable_alert when',
  'strategy.close': 'id comment qty qty_percent alert_message immediately disable_alert when',
  'strategy.close_all': 'comment alert_message immediately disable_alert when',
  strategy: 'title shorttitle overlay format precision scale pyramiding calc_on_order_fills calc_on_every_tick max_bars_back backtest_fill_limits_assumption default_qty_type default_qty_value initial_capital currency slippage commission_type commission_value process_orders_on_close close_entries_rule margin_long margin_short explicit_plot_zorder max_lines_count max_labels_count max_boxes_count max_polylines_count calc_bars_count risk_free_rate use_bar_magnifier fill_orders_on_standard_ohlc dynamic_requests behind_chart timeframe timeframe_gaps',
};
for (const k of Object.keys(ARGS)) ARGS[k] = new Set(ARGS[k].split(' '));

// 一行沒寫完、下一行接著寫的情況：括號還沒關，或這行最後是運算符號
const JOINS = new Set(['+', '-', '*', '/', '%', ',', '?', ':', '=', ':=', '==', '!=', '<', '>', '<=', '>=', 'and', 'or', 'not', '(', '[', '.', '+=', '-=', '*=', '/=']);

/** 把 tokens 分成一行一行的敘述，記住每行開頭縮幾格 */
function statements(src, toks) {
  const list = []; let cur = null, depth = 0;
  for (const t of toks) {
    if (t.t === 'comment') continue;
    if (t.t === 'nl') {
      if (cur && depth === 0 && !JOINS.has(cur.toks.at(-1).v)) { list.push(cur); cur = null; }
      continue;
    }
    if (!cur) { const from = src.lastIndexOf('\n', t.pos - 1) + 1; cur = { indent: src.slice(from, t.pos).replace(/\t/g, '    ').length, toks: [] }; }
    if ('([' .includes(t.v) && t.t === 'op') depth++;
    if (')]'.includes(t.v) && t.t === 'op') depth = Math.max(0, depth - 1);
    cur.toks.push(t);
  }
  if (cur) list.push(cur);
  // Pine 允許「縮排不是 4 的倍數」的下一行當作接續
  const out = [];
  for (const s of list) {
    if (out.length && s.indent > 0 && s.indent % 4 !== 0 && s.indent > out.at(-1).indent) out.at(-1).toks.push(...s.toks);
    else out.push(s);
  }
  return out;
}

/** 標籤、線、框這些圖形物件的函式，名稱打錯也先找出來 */
const OBJECTS = ['label', 'line', 'linefill', 'box', 'table', 'polyline'];
const NO_DATA = { 'request.financial': '財報', 'request.earnings': '每股盈餘', 'request.dividends': '股利', 'request.splits': '分割', 'request.economic': '總體經濟', 'request.quandl': 'Quandl', 'request.seed': '外部', 'request.footprint': '逐筆成交', 'request.currency_rate': '匯率' };

/** 回傳跟 lang.js 的 compile 一樣的形狀：{ ok, errors: [{message, line, pos, len}], warnings, prog, pine }。chart：要畫在 K 線圖上的，只收 indicator() */
export function lintPine(source, { chart = false } = {}) {
  source = String(source ?? '');
  const errors = [], warnings = [];
  const at = (t, message) => { if (errors.length < 5 && !errors.some(e => e.pos === t.pos)) errors.push({ message, line: t.line, col: 1, pos: t.pos, len: Math.max(1, (t.end ?? t.pos + 1) - t.pos) }); };
  const start = { pos: 0, end: 1, line: 1 };
  const info = { kind: null, names: [], version: null };
  const done = () => ({ ok: !errors.length, errors: errors.sort((a, b) => a.pos - b.pos), warnings, prog: errors.length ? null : NEVER, pine: info });
  if (source.length > PINE_LIMIT) { at(start, `程式碼太長了（${source.length} 個字），最多 ${PINE_LIMIT} 個字`); return done(); }

  const toks = tokenize(source), code = toks.filter(t => t.t !== 'comment' && t.t !== 'nl');
  const ver = toks.find(t => t.t === 'comment' && /^\/\/\s*@version\s*=\s*\d+\s*$/.test(t.v) && !source.slice(source.lastIndexOf('\n', t.pos - 1) + 1, t.pos).trim());
  if (!ver) at(start, '第一行要寫 Pine 的版本，例如：//@version=6');
  else {
    info.version = +/\d+/.exec(ver.v)[0];
    if (info.version !== 5 && info.version !== 6) at(ver, `目前只支援 Pine v5 和 v6，這份是 v${info.version}。可以先在 TradingView 的 Pine 編輯器按「轉換」升級，再貼過來`);
  }
  for (const t of code) if (t.t === 'bad') at(t, /^["']/.test(t.v) ? '這個字串少了結尾的引號' : /[^\x00-\x7f]/.test(t.v) ? `Pine 的名稱和符號只能用英文，看不懂「${t.v.slice(0, 20)}」。中文只能放在引號或註解裡` : `看不懂「${t.v.slice(0, 20)}」`);

  // 少了右括號時，引擎只說得出「檔案結尾有問題」，這裡直接指出是哪一個左括號
  const left = [];
  for (const t of code) if (t.t === 'op') { if ('(['.includes(t.v)) left.push(t); else if (')]'.includes(t.v)) left.pop(); }
  if (left.length && !errors.length) at(left.at(-1), left.at(-1).v === '(' ? '這個括號沒有關起來，少了 )' : '這個中括號沒有關起來，少了 ]');

  // ---- 宣告
  const top = (name, i) => code[i].t === 'id' && code[i].v === name && code[i + 1]?.v === '(' && code[i - 1]?.v !== '.';
  const decl = code.findIndex((_, i) => top('strategy', i) || top('indicator', i) || top('library', i) || top('study', i));
  if (decl < 0) at(start, chart ? '找不到 indicator(...)。//@version=6 下面要有一行 indicator("名稱")' : '找不到 strategy(...)。能回測的 Pine 程式要有一行 strategy("名稱")');
  else {
    info.kind = code[decl].v;
    if (info.kind === 'library') at(code[decl], '這是 library（函式庫），不能單獨執行');
    if (info.kind === 'strategy' && chart) at(code[decl], '這是策略 strategy()，要到「我的策略」回測。想畫在 K 線圖上，請改成 indicator()，並刪掉 strategy. 開頭的買賣指令');
    if (info.kind === 'study') at(code[decl], 'study() 是舊版寫法，v5 之後改叫 indicator()');
  }
  const has = name => code.some((t, i) => `${t.v}${code[i + 1]?.v === '.' ? `.${code[i + 2]?.v}` : ''}` === name && code[i - 1]?.v !== '.');

  // ---- 函式名稱（留給隔離區核對有沒有）和不支援的功能
  const names = new Set(), own = name => code.some((t, i) => t.v === name && code[i - 1]?.v !== '.' && ['=', ',', 'in'].includes(code[i + 1]?.v));      // 有人把自己的變數也叫 line、box
  code.forEach((t, i) => {
    if (t.t !== 'id' || code[i - 1]?.v === '.') return;
    if ((['ta', 'math', 'str', 'strategy', 'request', 'color', 'input'].includes(t.v) || (OBJECTS.includes(t.v) && !own(t.v))) && code[i + 1]?.v === '.' && code[i + 2]?.t === 'id') {
      let name = `${t.v}.${code[i + 2].v}`;
      names.add(name);
      if (NO_DATA[name]) warnings.push(`${name}：網站沒有${NO_DATA[name]}資料，這裡一律會拿到空值 (na)。`);
    }
    if (t.v === 'import' && (i === 0 || code[i - 1].line !== t.line)) at(t, '不支援 import 別人的函式庫 (library)。請把需要的函式直接貼進程式裡');
  });
  info.names = [...names].slice(0, 200);

  // ---- 每一行的結構
  const sts = statements(source, toks);
  sts.forEach((s, k) => {
    const first = s.toks[0].v, last = s.toks.at(-1).v, next = sts[k + 1];
    const eq = s.toks.findIndex(t => t.v === '=' || t.v === ':=');
    const lead = eq > 0 && ['if', 'for', 'while', 'switch'].includes(s.toks[eq + 1]?.v) ? s.toks[eq + 1].v : first;
    const opens = ['if', 'else', 'for', 'while'].includes(lead) || lead === 'switch' || last === '=>' || ['type', 'enum'].includes(first) && s.toks[1]?.t === 'id' && s.toks.length === 2;
    if (opens && s.toks[0].t === 'id' && (!next || next.indent <= s.indent)) {
      at(next?.toks[0] ?? s.toks[0], `第 ${s.toks[0].line} 行的 ${last === '=>' ? '=>' : lead} 後面，要執行的內容要往右縮 4 格`);
    }
  });

  // ---- 沒宣告過就用 := 改
  const declared = new Set();
  code.forEach((t, i) => {
    if (t.t !== 'id' || code[i - 1]?.v === '.') return;
    const n = code[i + 1]?.v;
    if (n === '=' || n === 'in' || (n === ',' || n === ')' || n === ']')) declared.add(t.v);
  });
  code.forEach((t, i) => {
    if (t.t === 'id' && [':=', '+=', '-=', '*=', '/='].includes(code[i + 1]?.v) && code[i - 1]?.v !== '.' && !declared.has(t.v)) at(t, `「${t.v}」還沒宣告過。第一次要用 = ，之後才能用 ${code[i + 1].v}`);
  });

  // ---- strategy.* 寫錯的參數名稱
  code.forEach((t, i) => {
    if (t.v !== 'strategy' || t.t !== 'id' || code[i - 1]?.v === '.') return;
    let j = i + 1, name = 'strategy';
    if (code[j]?.v === '.') { name += `.${code[j + 1]?.v}`; j += 2; }
    if (code[j]?.v !== '(' || !ARGS[name]) return;
    for (let d = 0, k = j; k < code.length; k++) {
      if ('(['.includes(code[k].v)) d++;
      if (')]'.includes(code[k].v) && --d === 0) break;
      if (d === 1 && code[k].t === 'id' && code[k + 1]?.v === '=' && [',', '('].includes(code[k - 1].v) && !ARGS[name].has(code[k].v)) at(code[k], `${name}() 沒有「${code[k].v}」這個參數`);
    }
  });

  // ---- 提醒：跑得動，但要知道的事
  const flag = name => { const i = code.findIndex((t, k) => t.v === name && code[k + 1]?.v === '='); return i >= 0 && code[i + 2]?.v === 'true'; };
  info.signal = info.kind === 'indicator' && has('alertcondition');      // 有寫提醒條件，可以拿來選股和設警示
  if (info.kind === 'indicator' && !chart) warnings.push('這是指標 indicator()，沒有買賣指令。存好就能加到個股的 K 線圖；要回測請改成 strategy() 並加上 strategy.entry。');
  if (info.kind === 'strategy') {
    if (!has('strategy.entry') && !has('strategy.order')) warnings.push('裡面沒有 strategy.entry 或 strategy.order，不會有任何交易。');
    if (!code.some(t => t.v === 'default_qty_type' || t.v === 'default_qty_value') && !code.some((t, i) => t.v === 'qty' && code[i + 1]?.v === '=')) warnings.push('沒有設定買多少，Pine 預設每次只買 1 股。想用資金比例，可以在 strategy() 加上 default_qty_type=strategy.percent_of_equity, default_qty_value=90。');
    const val = name => { const i = code.findIndex((t, k) => t.v === name && code[k + 1]?.v === '='); return i < 0 ? null : code[i + 2]?.v === 'strategy' ? code[i + 4]?.v : code[i + 2]?.v; };
    if (/percent_of_equity$/.test(val('default_qty_type') ?? '') && Number(val('default_qty_value')) > 90) warnings.push('每次用超過 90% 的資金買：隔天開盤比今天收盤高時，錢可能不夠，Pine 會直接取消這筆買單，不會出現在交易明細（TradingView 也這樣）。台股一天最多漲 10%，設成 90 以下就不會漏掉。');
    if (flag('process_orders_on_close')) warnings.push('process_orders_on_close=true：用當天收盤價成交，但訊號也是收盤才確定，實際上很難買到這個價。');
    if (flag('calc_on_every_tick') || flag('calc_on_order_fills') || flag('use_bar_magnifier')) warnings.push('這裡只有日線，盤中逐筆計算 (calc_on_every_tick、calc_on_order_fills、use_bar_magnifier) 的結果會跟 TradingView 不同。');
    if (code.some((t, i) => ['profit', 'loss', 'trail_points', 'trail_offset'].includes(t.v) && code[i + 1]?.v === '=')) warnings.push('profit、loss、trail_points、trail_offset 的單位是「檔」(tick)。這裡用這段期間最低股價的升降單位換算，可能跟 TradingView 不同；用 stop、limit 直接寫價格最準。');
  }
  if (code.some(t => t.v === 'lookahead_on' || t.v === 'barmerge.lookahead_on')) warnings.push('用了 lookahead_on，會偷看到還沒發生的價格，回測結果會好得不真實。');
  return done();
}

// ---------------------------------------------------------------- 執行時的錯誤，翻成看得懂的話

function locate(source, name) {
  const t = tokenize(source).find((x, i, a) => (x.t === 'id' && x.v === name.split('.')[0]) && (!name.includes('.') || (a[i + 1]?.v === '.' && a[i + 2]?.v === name.split('.')[1])));
  return t ? { line: t.line, pos: t.pos, len: name.length } : null;
}
/** PineTS 的錯誤 → { message, line?, pos?, len? }。message 一定是純文字，放進網頁前還是要 esc()。 */
export function explain(err, source) {
  const m = String(err?.message ?? '').slice(0, 500), found = name => ({ ...(locate(source, name) || {}) });
  let x;
  if ((x = /Undeclared identifier "(\w+)"/.exec(m))) return { message: `不認識「${x[1]}」。可能是打錯字，或還沒宣告`, ...found(x[1]) };
  if ((x = /Access to reserved property "(\w+)"/.exec(m))) return { message: `不能使用「${x[1]}」`, ...found(x[1]) };
  if ((x = /([\w.]+) is not a function/.exec(m))) return { message: `不支援 ${x[1]}()，這個函式 Pine 沒有，或網站還不支援`, ...found(x[1]) };
  if ((x = /Identifier '(\w+)' has already been declared/.exec(m))) return { message: `「${x[1]}」宣告了兩次。第二次要改用 :=`, ...found(x[1]) };
  if (/Loop exceeded maximum/.test(m)) return { message: '迴圈跑太多圈了（一個迴圈最多 20,000 圈），已經停下來' };
  if ((x = /NO_SYMBOL (.*)/.exec(m))) return { message: `request.security 要的「${x[1]}」拿不到。這裡只能用正在回測的那一檔股票` };
  if ((x = /NO_TIMEFRAME (.*)/.exec(m))) return { message: `沒有「${x[1]}」週期的資料。這裡只有日線、週線和月線` };
  if ((x = /^(.*?)(?: at|\s*\()\s*(\d+):(\d+)\)?$/s.exec(m)) && /transpile|Expected|Unexpected/.test(m)) {
    const lines = source.split('\n'), line = Math.min(+x[2], lines.length), pos = lines.slice(0, line - 1).reduce((s, l) => s + l.length + 1, 0) + Math.max(0, +x[3] - 1);
    const why = x[1].replace(/^Failed to transpile Pine Script version \d+:\s*/, '').replace(/Expected RPAREN but got.*/, '括號沒有關起來，少了 )').replace(/Expected RBRACKET but got.*/, '中括號沒有關起來，少了 ]')
      .replace(/Unexpected token \w+ '(.*)'/, '這裡不應該出現「$1」').replace(/Unexpected token.*/, '這裡的寫法看不懂').replace(/Unexpected character '(.*)'/, '看不懂「$1」');
    return { message: `語法錯誤：${why}`, line, pos: Math.min(pos, source.length), len: 1 };
  }
  if ((x = /Index (-?\d+) is out of bounds, array size is (\d+)/.exec(m))) return { message: `array 只有 ${x[2]} 個，卻要拿第 ${x[1]} 個` };
  if (/exceeds the \d+ element limit/.test(m)) return { message: 'array 或 matrix 太大了' };
  return { message: `Pine 引擎回報：${m || '不明的錯誤'}` };
}
