// 編輯中的策略：內容、有沒有改過、草稿、檢查語法、存檔。畫面在 ui/strategy/editorView.js。
import * as store from './store.js';
import { compileAny, isPine } from './compileAny.js';
import { cleanSettings, DEFAULTS } from './backtest.js';
import { EXAMPLES } from './examples.js';
import { PINE_EXAMPLES } from './pine/examples.js';
import { tryCompile } from './pine/runner.js';
import { split, join, mentions } from './attached.js';

const DRAFT = 'tw-stock-radar.strategy-draft';   // 放 sessionStorage：重新整理不會不見，關掉分頁就清掉
const NEW = { name: '', source: '', settings: '' };

export class Editing {
  constructor() {
    this.name = ''; this.source = ''; this.settings = { ...DEFAULTS };
    this.row = null;            // 正在編輯的那一筆（還沒存過就是 null）
    this.saved = NEW;           // 上次存好的樣子，用來判斷有沒有改過
    this.checked = null; this.pine = null;
    this.user = null; this.mode = 'local';
    try { this.draft = JSON.parse(sessionStorage.getItem(DRAFT) || 'null'); } catch { this.draft = null; }
  }
  /** 整份策略。text 是編輯器裡看得到的，attached 是附在後面的指標 (attached.js)。文字裡已經沒有用到的指標不會存進去 */
  get source() { return join(this.text, this.attached.filter(a => mentions(this.text, a.name))); }
  set source(v) { const { text, list } = split(v); this.text = text; this.attached = list; }
  now() { return { name: this.name.trim(), source: this.source, settings: JSON.stringify(this.settings) }; }
  get dirty() { const s = this.now(); return s.name !== this.saved.name || s.source !== this.saved.source || s.settings !== this.saved.settings; }
  /** 換到別的策略會不會丟掉東西 */
  get safeToLeave() { return !this.dirty || !this.source.trim(); }
  /** 清單裡存好的那一筆；還沒存過是 null，已經不在清單裡是 undefined */
  get stored() { return this.row && store.getState().list.find(s => s.id === this.row.id); }
  keep() {
    try { sessionStorage.setItem(DRAFT, JSON.stringify({ ...this.now(), settings: this.settings, id: this.row?.id ?? null, version: this.row?.version ?? null })); } catch { /* 存不了就算了 */ }
  }
  /** 使用者改了什麼：{ name, source, settings } 給其中幾個 */
  edit(change) { Object.assign(this, change); this.keep(); }

  /** 打開一個策略。clean = true 代表內容跟存好的一樣 */
  open(item, { clean = true, row = null } = {}) {
    this.row = row; this.settings = cleanSettings(item.settings); this.name = item.name || ''; this.source = item.source;
    this.saved = clean ? this.now() : NEW;
  }
  /** 第一次打開要放什麼：草稿，沒有就是第一個 Pine 範例 */
  first() {
    return this.draft?.source ? { item: this.draft, clean: false } : { item: { name: PINE_EXAMPLES[0].name, source: PINE_EXAMPLES[0].source, settings: { ...this.settings, universe: 'single' } }, clean: true };
  }
  /** 範例。Pine 範例先用單一股票跑 */
  example(e) { return { name: e.name, source: e.source, settings: PINE_EXAMPLES.includes(e) ? { ...this.settings, universe: 'single' } : this.settings }; }

  /** 檢查語法，結果在 checked。switched：換了一種寫法（Pine ↔ 中文）；narrowed：順便把股票範圍改成單一股票 */
  check() {
    this.checked = compileAny(this.source);
    const pine = isPine(this.source), switched = pine !== this.pine;
    // 剛貼上 Pine 時先用單一股票跑，跟 TradingView 一樣一次看一檔
    const narrowed = switched && pine && this.pine === false && !this.row && this.settings.universe === 'all';
    if (narrowed) this.settings = { ...this.settings, universe: 'single' };
    this.pine = pine;
    return { switched, narrowed };
  }
  /** Pine 還要真的試編譯一次才知道有沒有錯，在隔離區做，晚一點才會有結果。回傳 checked 有沒有更新 */
  async checkDeep() {
    const source = this.source, mine = this.checked;
    let err;
    try { err = await tryCompile(source); } catch { return false; }
    if (err === undefined || mine !== this.checked || source !== this.source) return false;
    this.checked = err ? { ...mine, ok: false, prog: null, errors: [{ line: 1, pos: 0, len: 1, ...err }] } : { ...mine, deep: true };
    return true;
  }

  async save() {
    try {
      const row = await store.save(this.row, { name: this.name, source: this.source, settings: this.settings });
      this.row = row; this.name = row.name; this.saved = this.now(); this.keep();
      return row;
    } catch (err) { if (err.conflict) this.row = null; throw err; }   // 之後再按儲存就是存成新的一份
  }
  useVersion(v) { this.settings = cleanSettings(v.settings); this.source = v.source; }

  /** 登出或換人了嗎？是的話要把上一個人的策略從畫面上清掉 */
  switchUser(user) { const left = Boolean(this.user) && user !== this.user; this.user = user; return left; }
  /** 策略清單更新後，找回正在編輯的是哪一筆 */
  relink() {
    const st = store.getState();
    // 存在這台裝置的那一筆被帶進帳號後，換成帳號裡的那一筆
    if (st.mode !== this.mode) {
      this.mode = st.mode;
      if (this.row) this.row = st.list.find(s => s.name === this.row.name && s.source === this.row.source) || null;
    }
    // 重新整理後，找回草稿原本是哪一筆。版本用草稿當時的，別處改過的話儲存時會提醒
    const d = this.draft;
    if (!d?.id || this.row || st.loading) return;
    const row = st.list.find(s => s.id === d.id);
    if (!row) return;
    this.row = { ...row, version: d.version };
    this.saved = { name: row.name, source: row.source, settings: JSON.stringify(cleanSettings(row.settings)) };
    this.draft = null;
  }
}
export const ALL_EXAMPLES = [...PINE_EXAMPLES, ...EXAMPLES];
