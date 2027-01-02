// 模擬交易的「選策略回測」：選策略、選股票和時段、看結果。設定和結果跟策略頁用同一份面板 (runPanel.js)。
import { choices, onChoices, last, remember } from '../../strategy/simulate.js';
import { esc } from '../html.js';
import { highlight } from './editor.js';
import { createRunPanel } from './runPanel.js';
import { US_CODE } from '../../stockPages.js';
import { send } from '../../strategy/handoff.js';

const GROUPS = [['mine', '我的策略'], ['zh', '範例（中文寫法）'], ['pine', '範例（Pine Script）']];
let ui = null;

/** ask：網址指定的 { code 股票, strategy 策略 }，沒指定就照上次選的。code 是沒有「上次」時的預設股票 */
export function renderSimulate(root, env, code, ask = {}) {
  if (ui) { ui.env = env; ui.panel.recheck(); } else ui = build(root, env, code);
  if (ask.code || ask.strategy) ui.take(ask);
}

function build(root, env, code) {
  const self = { env }, saved = last(code);
  let list = [], want = saved.key, key = null, settings = saved.settings;       // want：使用者選的；帳號裡的策略要等一下才讀得到，先用清單第一個
  root.innerHTML = `<div class="wrap st">
    <div class="page-head"><div><h2>模擬交易</h2><p>選一個策略和一段時間，看當時照著做會賺還是賠，每一筆買賣都列出來。台股、美股都可以。</p></div><a class="btn tour-open" href="#/tour/backtest" data-hook="open-tour">教我怎麼用</a></div>
    <div class="card">
      <div class="sim-pick"><label>策略<select id="sim-s" data-hook="sim-strategy"></select></label><a class="btn" id="sim-edit" data-hook="sim-edit" href="#/strategy">修改</a><a class="btn" href="#/strategy">寫新的策略</a></div>
      <p class="muted small" id="sim-note" data-hook="sim-note"></p>
      <details class="sim-code"><summary>看策略內容</summary><pre class="sh-code" tabindex="0" aria-label="策略內容"></pre></details>
      <div id="sim-panel"></div>
    </div>
    <div class="sim-result"></div></div>`;
  const $ = s => root.querySelector(s), chosen = () => list.find(s => s.key === key);

  const panel = self.panel = createRunPanel($('#sim-panel'), $('.sim-result'), {
    getEnv: () => self.env, getName: () => chosen().name, canScreen: false,
    getSource: () => { const s = chosen(); want = key; return s.error ? null : s.source; },
    onSettings: s => { settings = s; remember(want, settings); },
    onUse: (source, what) => {
      const s = chosen();
      send({ ...(s.kind === 'mine' && { id: s.key.slice(5) }), name: s.name, source, settings }, `已經把「${s.name}」改成 ${what}，還沒儲存。過去成績好不代表以後也會，先換幾段時間、幾檔股票再回測看看。`);
      location.hash = '#/strategy';
    },
  });

  function draw() {
    const old = chosen();
    list = choices();
    key = list.some(s => s.key === want) ? want : list[0].key;
    if (old && (old.key !== key || old.source !== chosen().source)) panel.clear();      // 登出、刪掉或改過了：舊的結果也收起來
    $('#sim-s').innerHTML = GROUPS.map(([kind, title]) => { const own = list.filter(s => s.kind === kind); return own.length ? `<optgroup label="${title}">${own.map(s => `<option value="${esc(s.key)}">${esc(s.name)}${s.error ? '（語法有錯）' : ''}</option>`).join('')}</optgroup>` : ''; }).join('');
    $('#sim-s').value = key;
    drawChosen();
  }
  function drawChosen() {
    const s = chosen(), note = $('#sim-note');
    $('.sim-code pre').innerHTML = highlight(s.source, s.error ? [s.error] : []);
    note.textContent = s.error ? `這個策略第 ${s.error.line} 行有錯，請先到策略頁修好：${s.error.message}` : s.kind !== 'mine' ? `${s.note} 這是語法範例，不是推薦。${list.some(x => x.kind === 'mine') ? '' : '在策略頁存好自己的策略，就會出現在這裡。'}` : '';
    note.classList.toggle('warn-text', Boolean(s.error));
    $('#sim-edit').hidden = s.kind !== 'mine'; $('#sim-edit').href = `#/strategy?edit=${encodeURIComponent(s.key.slice(5))}`;
    panel.setKind(s.pine);
    if (!s.error) panel.changed(s.source);
  }
  $('#sim-s').onchange = e => { want = key = e.target.value; panel.clear(); drawChosen(); remember(want, settings); };

  /** 從個股、財報頁帶股票來，或從策略頁帶策略來。時段和本金維持上次的 */
  self.take = ({ code: stock, strategy }) => {
    if (strategy) want = strategy;
    if (stock && (self.env.byCode.has(stock) || US_CODE.test(stock))) { settings = { ...settings, universe: 'single', code: stock }; panel.clear(); panel.set(settings); }
    remember(want, settings);
    draw();
  };

  panel.set(settings);
  onChoices(draw);
  draw();
  return self;
}
