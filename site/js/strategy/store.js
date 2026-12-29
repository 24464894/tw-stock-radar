// 會員的策略存在哪裡。
//   沒登入：這台裝置的瀏覽器 (localStorage)
//   登入後：Supabase 的 strategies 資料表，只有本人讀得到
//   登入了但資料表還沒建好、或連不上：先存這台裝置，下次連上時自動帶進帳號
import * as account from '../account.js';
import { cleanSettings } from './backtest.js';
import { LANG_VERSION, LIMITS } from './lang.js';
import { isPine, PINE_LIMIT, PINE_VERSION } from './pine/lint.js';
import { split } from './attached.js';

const LOCAL = 'tw-stock-radar.strategies';
export const MAX = 30;
const COLS = 'id, name, source, settings, lang_version, version, updated_at';

const state = { mode: 'local', reason: null, list: [], imported: 0, loading: false };
let backend = null, owner = null, chain = Promise.resolve();
const listeners = new Set();
const notify = () => { for (const fn of listeners) fn(state); };
export function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function getState() { return state; }

function readLocal() {
  try { const v = JSON.parse(localStorage.getItem(LOCAL) || '[]'); return Array.isArray(v) ? v.filter(s => s && typeof s.name === 'string' && typeof s.source === 'string') : []; } catch { return []; }
}
function writeLocal(list) {
  try { localStorage.setItem(LOCAL, JSON.stringify(list)); } catch { throw new Error('這個瀏覽器存不了資料（可能是無痕模式或空間滿了）'); }
}
const newId = () => `local-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

/** 資料表還沒建立（站長還沒跑 supabase/strategies.sql） */
export function isMissingTable(err) {
  return ['PGRST205', 'PGRST204', '42P01'].includes(err?.code) || /could not find the table|relation .* does not exist/i.test(err?.message || '');
}

const tooLong = err => /strategies_source_check/.test(err?.message || '');
export function friendly(err) {
  const msg = String(err?.message || '');
  if (tooLong(err)) return `這份策略太長，帳號裡存不下（目前一份最多 ${LIMITS.source} 個字）。放進去的指標程式也算在內。可以刪掉一些註解，或請站長放寬上限`;
  if (/strategies_name_check/.test(msg)) return '名稱要 1 到 40 個字';
  return account.friendlyError(err);
}

function ok({ data, error }) { if (error) throw error; return data; }
/** 雲端讀寫。sb 是 Supabase client；權限由資料庫的 RLS 把關，這裡不用也不能指定擁有者。 */
export function makeBackend(sb) {
  const t = () => sb.from('strategies');
  return {
    list: async () => ok(await t().select(COLS).order('updated_at', { ascending: false })),
    insert: async d => ok(await t().insert(d).select(COLS).single()),
    // 只有版本號還是我看到的那一版才更新，避免蓋掉另一台裝置剛改的內容
    update: async (id, version, d) => ok(await t().update(d).eq('id', id).eq('version', version).select(COLS).maybeSingle()),
    remove: async id => { ok(await t().delete().eq('id', id)); },
    versions: async id => ok(await sb.from('strategy_versions').select('version, name, source, settings, created_at').eq('strategy_id', id).order('version', { ascending: false })),
  };
}

function record({ name, source, settings }) {
  name = String(name || '').trim();
  if (!name) throw new Error('請先取個名字');
  if (name.length > 40) throw new Error('名稱最多 40 個字');
  source = String(source || '');
  if (!source.trim()) throw new Error('內容是空的');
  const pine = isPine(source), max = pine ? PINE_LIMIT : LIMITS.source;
  if (!pine && source.length > PINE_LIMIT) throw new Error(`加上放進去的指標，總共 ${source.length} 個字，最多 ${PINE_LIMIT} 個字。請拿掉一個指標`);
  if ((pine ? source : split(source).text).length > max) throw new Error(`太長了，最多 ${max} 個字`);
  return { name, source, settings: cleanSettings(settings), lang_version: pine ? PINE_VERSION : LANG_VERSION };
}

export function uniqueName(name, taken) {
  if (!taken.has(name)) return name;
  for (let i = 2; ; i++) { const s = ` (${i})`, n = name.slice(0, 40 - s.length) + s; if (!taken.has(n)) return n; }
}

// 登入後把這台裝置的策略帶進帳號。成功一個就從這台裝置移掉一個，中途斷線也不會重複或遺失。
async function importLocal(be, cloud) {
  const local = readLocal();
  let list = cloud, count = 0, long = 0;
  for (const s of [...local].reverse()) {
    if (list.length >= MAX) break;
    if (!list.some(c => c.source === s.source && c.name === s.name)) {
      let d;
      try { d = record({ ...s, name: uniqueName(s.name.trim().slice(0, 40) || '未命名', new Set(list.map(c => c.name))) }); } catch { continue; }
      try { list = [await be.insert(d), ...list]; } catch (err) { if (tooLong(err)) { long++; continue; } throw err; }   // 太長的留在這台裝置，不擋其他的
      count++;
    }
    writeLocal(readLocal().filter(x => x.id !== s.id));
  }
  const left = readLocal().length;
  return { list, count, reason: long ? `有 ${long} 個策略太長，帳號裡存不下，先留在這台裝置` : left ? `帳號已經存滿 ${MAX} 個策略，還有 ${left} 個留在這台裝置` : null };
}

function useLocal(reason = null) {
  backend = null;
  Object.assign(state, { mode: 'local', reason, list: readLocal(), loading: false });
}

/** 登入狀態變了就呼叫。be 是雲端讀寫，null 代表沒登入。 */
export async function connect(be) {
  state.imported = 0;
  if (!be) { useLocal(); notify(); return; }
  state.loading = true; notify();
  try {
    const r = await importLocal(be, await be.list());
    backend = be;
    Object.assign(state, { mode: 'cloud', reason: r.reason, list: r.list, imported: r.count, loading: false });
  } catch (err) {
    useLocal(isMissingTable(err) ? '雲端策略還沒開放，先存在這台裝置，開放後會自動帶進你的帳號' : `連不上你的雲端策略（${friendly(err)}），先存在這台裝置，下次連上會自動帶進帳號`);
  }
  notify();
}

let started = false;
/** 策略頁第一次打開時呼叫，之後跟著登入狀態走 */
export function start() {
  if (started) return;
  started = true;
  const sync = st => {
    const id = st.ready && st.user && st.profile && !st.profile.disabled ? st.user.id : null;
    if (id === owner) return;
    owner = id;
    chain = chain.then(() => connect(owner && owner === id ? makeBackend(account.getClient()) : null));
  };
  state.list = readLocal();
  account.onAuthChange(sync);
  sync(account.getState());
}

/** 登入狀態剛變、清單還在讀的話，等它讀完。存檔前先等，才不會存到舊的地方 */
export async function settled() { start(); await chain; }

/** 新增或更新。current = 正在編輯的那一筆（沒有就是新的）。回傳存好的那一筆。 */
export async function save(current, draft) {
  const d = record(draft);
  const others = state.list.filter(s => s.id !== current?.id);
  if (others.some(s => s.name === d.name)) throw new Error(`已經有一個叫「${d.name}」了，請換個名字`);
  const exists = current && state.list.some(s => s.id === current.id);
  if (!exists && state.list.length >= MAX) throw new Error(`策略和指標加起來最多存 ${MAX} 個，請先到策略頁刪掉一些`);
  let saved;
  if (backend) {
    if (exists) {
      saved = await backend.update(current.id, current.version, d);
      if (!saved) {
        state.list = await backend.list(); notify();
        throw Object.assign(new Error('這個策略在別的地方改過或刪掉了，這次沒有存，避免蓋掉它。可以改個名字存成新的，或從左邊重新打開最新的版本'), { conflict: true });
      }
    } else saved = await backend.insert(d);
    state.list = [saved, ...state.list.filter(s => s.id !== saved.id)];
  } else {
    const now = new Date().toISOString(), old = exists ? state.list.find(s => s.id === current.id) : null;
    const changed = !old || old.source !== d.source || JSON.stringify(old.settings) !== JSON.stringify(d.settings);
    const version = old ? old.version + (changed ? 1 : 0) : 1;
    const history = [...(old?.history || [])];
    if (changed) history.unshift({ version, name: d.name, source: d.source, settings: d.settings, created_at: now });
    saved = { ...d, id: old?.id || newId(), version, updated_at: now, history: history.slice(0, 21) };
    const list = [saved, ...others];
    writeLocal(list);
    state.list = list;
  }
  notify();
  return saved;
}

export async function remove(id) {
  if (backend) await backend.remove(id); else writeLocal(readLocal().filter(s => s.id !== id));
  state.list = state.list.filter(s => s.id !== id);
  notify();
}

/** 這個策略的歷史版本，新的在前面 */
export async function versions(id) {
  if (backend) return backend.versions(id);
  return state.list.find(s => s.id === id)?.history || [];
}
