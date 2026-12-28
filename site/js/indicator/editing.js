// 編輯中的指標：內容、有沒有改過、草稿、檢查、存檔。畫面在 ui/indicatorView.js。
import * as store from '../strategy/store.js';
import * as account from '../account.js';
import { DEFAULTS } from '../strategy/backtest.js';
import { lintPine } from '../strategy/pine/lint.js';
import { setDraft, saved } from './list.js';
import { NEW } from './key.js';
import { INDICATOR_BLANK } from './examples.js';

const DRAFT = 'tw-stock-radar.indicator-draft';      // 放 sessionStorage：重新整理不會不見，關掉分頁就清掉

export class IndicatorEditing {
  constructor() { this.key = null; this.row = null; this.name = ''; this.source = ''; this.saved = { name: '', source: '' }; this.checked = null; this.user = account.getState().user?.id ?? null; }
  get isOpen() { return this.key !== null; }
  get dirty() { return this.isOpen && (this.name.trim() !== this.saved.name || this.source !== this.saved.source); }

  /** item 是 indicator/list.js 的一筆（存好的），或 { name, source }（範例、空白），沒給就是上次沒存完的或空白的 */
  open(item = null) {
    store.start();
    if (this.isOpen && this.key !== item?.key) setDraft(this.key, null);
    let kept = null;
    if (!item) { try { kept = JSON.parse(sessionStorage.getItem(DRAFT) || 'null'); } catch { /* 壞掉就當沒有 */ } }
    const back = kept?.key && kept.key !== NEW ? saved({ key: kept.key, name: kept.was }) : null, it = item ?? (typeof kept?.source === 'string' ? kept : { name: '', source: INDICATOR_BLANK });
    this.row = item?.row ?? back?.row ?? null; this.key = this.row ? `my:${this.row.id}` : NEW;
    this.name = String(it.name || ''); this.source = it.source;
    this.saved = this.row ? { name: this.row.name, source: this.row.source } : item ? { name: this.name, source: this.source } : { name: '', source: INDICATOR_BLANK };
    this.check();
  }
  edit(change) {
    Object.assign(this, change);
    try { if (this.dirty) sessionStorage.setItem(DRAFT, JSON.stringify({ key: this.key, was: this.row?.name, name: this.name, source: this.source })); else sessionStorage.removeItem(DRAFT); } catch { /* 存不了就算了 */ }
  }
  /** 檢查語法；對的話線圖上馬上換成新的內容 */
  check() {
    this.checked = lintPine(this.source, { chart: true });
    if (this.checked.ok) setDraft(this.key, { name: this.name.trim() || '還沒存的指標', source: this.source });
    return this.checked;
  }
  /** 存檔。回傳 { key, name }，之後線圖上用這個 */
  async save() {
    const c = this.check(); if (!c.ok) throw new Error(`第 ${c.errors[0].line} 行：${c.errors[0].message}`);
    await store.settled();
    try {
      const row = await store.save(this.row, { name: this.name, source: this.source, settings: this.row?.settings ?? { ...DEFAULTS, universe: 'single' } });
      const was = this.key;
      this.row = row; this.key = `my:${row.id}`; this.name = row.name; this.saved = { name: row.name, source: row.source };
      if (was !== this.key) setDraft(was, null);
      setDraft(this.key, { name: row.name, source: row.source });
      this.edit({});
      return { key: this.key, name: row.name };
    } catch (err) { if (err.conflict) this.row = null; throw Object.assign(new Error(store.friendly(err)), { cause: err }); }
  }
  /** 關掉編輯器，線圖回到存好的內容。沒存的留在草稿裡 */
  close() { const k = this.key; this.key = null; this.row = null; setDraft(k, null); }
  /** 登出或換成別人：上一個人的程式和草稿都從畫面清掉，回傳 true。沒登入 → 登入不算，寫到一半的帶著走 */
  switchUser() {
    const now = account.getState().user?.id ?? null, was = this.user; this.user = now;
    if (!was || was === now) return false;
    try { sessionStorage.removeItem(DRAFT); } catch { /* 沒有就算了 */ }
    if (this.isOpen) this.close();
    return true;
  }
  /** 登入後編號換了，或那一筆不見了：編輯中的那一筆不在清單裡了，就當成新的。清單還在讀就先不動 */
  relink() {
    if (!this.row || store.getState().loading) return;
    const m = saved({ key: this.key, name: this.saved.name });
    if (m && m.key === this.key) return;
    const was = this.key;
    this.row = m?.row ?? null; this.key = m ? m.key : NEW;
    if (was !== this.key) { setDraft(was, null); this.check(); }
  }
  async remove() { const id = this.row?.id; if (id) await store.remove(id); this.saved = { name: this.name.trim(), source: this.source }; this.edit({}); this.close(); }
}
