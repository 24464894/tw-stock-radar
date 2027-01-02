// 假的會員伺服器 (Supabase) 和假的 FinMind：測試不會連到真的服務，也不會碰到任何人的資料。
// 網站用的是真的 supabase-js，這裡只在網路那一層回答它。
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: body === undefined ? '' : JSON.stringify(body) });
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
let seq = 0;
export const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
const NOW = '2026-12-23T04:00:00+00:00';

export class Cloud {
  constructor() {
    this.users = []; this.calls = []; this.mail = { on: false }; this.daily = { on: false };
    this.t = { profiles: [], watchlists: [], saved_screens: [], user_docs: [], strategies: [], strategy_versions: [], shared: [], reports: [], uses: [] };
    this.ranking = true;          // false：站長還沒執行 010_shared_ranking.sql
  }
  addUser(email, password, { role = 'user', name = null } = {}) {
    const id = uuid();
    this.users.push({ id, email, password });
    this.t.profiles.push({ id, email, display_name: name, role, disabled: false, hidden: false, created_at: NOW });
    return id;
  }
  table(name) { return this.t[name]; }
  /** 某一種寫入做了幾次、最後一次送了什麼 */
  sent(method, path) { return this.calls.filter(c => c.method === method && c.path === path).map(c => c.body); }

  async install(page) {
    await page.route(/supabase\.co\//, route => this.handle(route));
    return this;
  }
  session(u) {
    const exp = Math.floor(Date.now() / 1000) + 3600 * 24 * 30;
    return { access_token: `${b64({ alg: 'HS256' })}.${b64({ sub: u.id, exp })}.x`, token_type: 'bearer', expires_in: 3600 * 24 * 30, expires_at: exp, refresh_token: 'r', user: this.user(u) };
  }
  user(u) { return { id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email, app_metadata: {}, user_metadata: {}, identities: [], created_at: NOW }; }
  me(req) {
    try { const t = (req.headers().authorization || '').split('.')[1]; return JSON.parse(Buffer.from(t, 'base64url')).sub; } catch { return null; }
  }

  async handle(route) {
    const req = route.request(), url = new URL(req.url()), method = req.method(), path = url.pathname;
    if (method === 'OPTIONS') return json(route);
    let body = null; try { body = req.postDataJSON(); } catch { /* 沒有內容 */ }
    this.calls.push({ method, path, body });
    if (path.startsWith('/auth/v1/')) return this.auth(route, path.slice(9), url, method, body, req);
    if (path.startsWith('/rest/v1/rpc/')) return this.rpc(route, path.slice(13), body || {}, this.me(req));
    if (path.startsWith('/rest/v1/')) return this.rest(route, path.slice(9), url, method, body, req);
    return json(route, { message: 'no such path' }, 404);
  }

  auth(route, what, url, method, body, req) {
    const fail = (code, msg) => json(route, { code, error_code: code, msg }, 400);
    if (what === 'token') {
      const u = this.users.find(x => x.email === body.email && x.password === body.password);
      return u ? json(route, this.session(u)) : fail('invalid_credentials', 'Invalid login credentials');
    }
    if (what === 'signup') {
      if (this.users.some(u => u.email === body.email)) return fail('user_already_exists', 'User already registered');
      this.addUser(body.email, body.password, { name: body.data?.display_name });
      return json(route, this.session(this.users.at(-1)));
    }
    if (what === 'recover') return json(route, {});
    const u = this.users.find(x => x.id === this.me(req));
    if (what === 'user') { if (!u) return json(route, { message: 'no session' }, 401); if (method === 'PUT' && body.password) u.password = body.password; return json(route, this.user(u)); }
    if (what === 'logout') return json(route, undefined, 204);
    return json(route, { message: 'no such auth path' }, 404);
  }

  rest(route, name, url, method, body, req) {
    const rows = this.t[name], uid = this.me(req);
    if (!rows) return json(route, { code: 'PGRST205', message: `Could not find the table ${name}` }, 404);
    const filters = [...url.searchParams].filter(([k]) => !['select', 'order', 'limit', 'on_conflict', 'columns'].includes(k));
    const owner = r => (name === 'profiles' ? r.id === uid : name === 'strategy_versions' ? this.t.strategies.some(s => s.id === r.strategy_id && s.user_id === uid) : r.user_id === uid);
    const hit = r => owner(r) && filters.every(([k, v]) => v === `eq.${r[k]}`);
    const one = (req.headers().accept || '').includes('vnd.pgrst.object');
    const reply = list => (one ? (list.length === 1 ? json(route, list[0]) : json(route, { code: 'PGRST116', details: `The result contains ${list.length} rows`, message: 'not one row' }, 406)) : json(route, list));
    const stamp = () => new Date(Date.parse(NOW) + ++seq * 1000).toISOString();
    const keep = s => { if (name === 'strategies') this.t.strategy_versions.push({ strategy_id: s.id, version: s.version, name: s.name, source: s.source, settings: s.settings, created_at: s.updated_at }); };
    if (method === 'GET') return reply(rows.filter(hit));
    if (method === 'POST') {
      let full = false;
      const list = (Array.isArray(body) ? body : [body]).map(b => {
        const KEY = { watchlists: ['user_id'], user_docs: ['user_id', 'kind', 'key'] }[name];
        const old = KEY && rows.find(r => KEY.every(k => r[k] === b[k]));
        if (old) return Object.assign(old, b, { updated_at: stamp() });
        const cap = name === 'user_docs' && ({ drawings: 300, layout: 20 }[b.kind] ?? 1);          // 跟資料庫的 limit_user_docs() 一樣
        if (cap && rows.filter(r => r.user_id === uid && r.kind === b.kind).length >= cap) { full = true; return null; }
        const r = { id: uuid(), user_id: uid, version: 1, ...b, updated_at: stamp() };
        rows.push(r); keep(r); return r;
      });
      if (full) return json(route, { code: '23514', message: '已經存滿' }, 400);
      return (req.headers().prefer || '').includes('return=representation') ? reply(list) : json(route, undefined, 201);
    }
    if (method === 'PATCH') {
      const list = rows.filter(hit).map(r => { Object.assign(r, body, { updated_at: stamp() }); if (name === 'strategies') { r.version++; keep(r); } return r; });
      return (req.headers().prefer || '').includes('return=representation') ? reply(list) : json(route, undefined, 204);
    }
    if (method === 'DELETE') { this.t[name] = rows.filter(r => !hit(r)); return json(route, undefined, 204); }
    return json(route, { message: 'no' }, 405);
  }

  rpc(route, name, a, uid) {
    const p = this.t.profiles.find(x => x.id === uid), admin = p?.role === 'admin', T = this.t;
    const off = s => T.profiles.find(x => x.id === s.user_id)?.disabled, pub = s => ({ ...s, author: '匿名會員', mine: s.user_id === uid, status: s.status === 'public' && off(s) ? 'hidden' : s.status });
    const need = ok => { if (!ok) throw Object.assign(new Error('permission denied'), { status: 403 }); };
    const F = {
      admin_list_users: () => { need(admin); return T.profiles.map(q => ({ ...q, last_sign_in_at: NOW, watch_count: T.watchlists.find(w => w.user_id === q.id)?.codes.length || 0, screen_count: T.saved_screens.filter(s => s.user_id === q.id).length })); },
      admin_set_role: () => { need(admin); T.profiles.find(q => q.id === a.target).role = a.new_role; },
      admin_set_disabled: () => { need(admin); T.profiles.find(q => q.id === a.target).disabled = a.value; },
      admin_set_hidden: () => { need(admin); const l = T.profiles.filter(q => a.targets.includes(q.id) && q.hidden !== a.value); l.forEach(q => { q.hidden = q.disabled = a.value; }); return l.length; },
      admin_delete_user: () => { need(admin); T.profiles = T.profiles.filter(q => q.id !== a.target); },
      delete_my_account: () => { T.profiles = T.profiles.filter(q => q.id !== uid); },
      mail_status: () => (uid ? { available: true, email: p.email, on: this.mail.on, confirmed: false, confirm_sent: false, last_sent: null, scripts: this.mail.scripts !== false } : { available: true }),
      mail_set: () => { this.mail.on = a.p_on; },
      mail_daily_status: () => (uid ? { available: true, email: p.email, on: this.daily.on, confirmed: false, confirm_sent: false, last_sent: null, full: Boolean(this.daily.full) } : { available: true }),
      mail_daily_set: () => { this.daily.on = a.p_on; }, mail_daily_confirm: () => a.p_token.startsWith('1'), mail_daily_off: () => a.p_token.startsWith('1'),
      mail_confirm: () => a.p_token.startsWith('1'), mail_off: () => a.p_token.startsWith('1'),
      list_shared_strategies: () => T.shared.filter(s => s.status === 'public' && !off(s) && (!a.search || s.name.includes(a.search))).map(pub),
      ...(this.ranking && {
        list_shared_ranked: () => {
          const users = s => T.uses.filter(u => u.shared_id === s.id && !off(u)).length, at = s => s.published_at || s.updated_at;
          return T.shared.filter(s => s.status === 'public' && !off(s) && (!a.search || s.name.includes(a.search))).map(s => ({ ...pub(s), published_at: at(s), users: users(s), counted_since: '2026-12-20T04:00:00+00:00' }))
            .sort((x, y) => (a.sort === 'used' ? y.users - x.users : 0) || (at(x) < at(y) ? 1 : at(x) > at(y) ? -1 : 0)).slice((a.page || 0) * 30, ((a.page || 0) + 1) * 30);
        },
        use_shared_strategy: () => { need(uid); const s = T.shared.find(x => x.id === a.target); if (s && s.user_id !== uid && !T.uses.some(u => u.shared_id === s.id && u.user_id === uid)) T.uses.push({ shared_id: s.id, user_id: uid }); },
      }),
      get_shared_strategy: () => T.shared.filter(s => s.id === a.target && ((s.status === 'public' && !off(s)) || admin)).map(pub),
      my_shared_strategies: () => T.shared.filter(s => s.user_id === uid).map(s => ({ ...s })),
      publish_strategy: () => {
        const s = T.strategies.find(x => x.id === a.target && x.user_id === uid); need(s);
        T.shared = T.shared.filter(x => x.strategy_id !== s.id);
        T.shared.push({ id: uuid(), strategy_id: s.id, user_id: uid, name: s.name, source: s.source, settings: s.settings, version: s.version, description: a.new_description, status: 'public', removed_reason: null, updated_at: NOW });
      },
      unpublish_strategy: () => { T.shared = T.shared.filter(x => x.strategy_id !== a.target); },
      report_shared_strategy: () => { need(uid); T.reports.push({ shared_id: a.target, reason: a.new_reason }); },
      admin_shared_strategies: () => { need(admin); return T.shared.map(s => ({ ...s, author: '匿名會員', author_email: 'x@example.com', reasons: T.reports.filter(r => r.shared_id === s.id).map(r => r.reason) })).map(s => ({ ...s, report_count: s.reasons.length })).filter(s => s.report_count || s.status === 'removed'); },
      admin_set_shared_removed: () => { need(admin); const s = T.shared.find(x => x.id === a.target); s.status = a.removed ? 'removed' : 'public'; s.removed_reason = a.new_reason; if (!a.removed) T.reports = T.reports.filter(r => r.shared_id !== s.id); },
    }[name];
    if (!F) return json(route, { code: 'PGRST202', message: `no function ${name}` }, 404);
    try { const r = F(); return r === undefined ? json(route, undefined, 204) : json(route, r); } catch (err) { return json(route, { code: '42501', message: err.message }, err.status || 400); }
  }
}

/** 測試用的假 token，FinMind 不認得 */
export const FM_TOKEN = 'fake-finmind-token-for-tests.0123456789';
/** 假美股每 63 個交易日除息一次，每次配前一天收盤價的 0.5%：這是第 i 天「還原收盤價 ÷ 收盤價」 */
const US_ADJ = i => 0.995 ** (22 - Math.floor((i + 23) / 63));
/**
 * 假的 FinMind：六年的日 K、法人、融資券、季報、月營收、股利和本益比，加上美股。沒帶 token 或 token 不對就跟真的一樣：
 * 真的會回 400 但不給跨網域標頭，瀏覽器只看得到連線失敗，所以這裡直接斷線（2026-12-28 用真的 FinMind 和錯的 token 試過）。
 */
export async function installFinMind(page, { snapshotClose }) {
  const asked = [];
  await page.route(/api\.finmindtrade\.com/, async route => {
    const q = new URL(route.request().url()).searchParams, set = q.get('dataset'), code = q.get('data_id'), from = q.get('start_date');
    if (q.get('token') !== FM_TOKEN) { asked.push('拒絕'); await route.abort('failed'); return; }
    asked.push(`${set} ${code}`);
    const days = []; for (let t = Date.UTC(2021, 0, 4); t < Date.UTC(2026, 5, 20); t += 864e5) { const d = new Date(t); if (d.getUTCDay() % 6) days.push(d.toISOString().slice(0, 10)); }
    const px = i => Math.round((snapshotClose * (0.6 + 0.0002 * i + 0.1 * Math.sin(i / 60))) * 100) / 100;
    const q4 = ['03-31', '06-30', '09-30', '12-31'], fin = [];
    for (let y = 2021; y <= 2026; y++) q4.forEach((m, k) => { if (y === 2026 && k > 2) return; const v = 5e10 + (y - 2021) * 6e9 + k * 1e9; for (const [type, value] of Object.entries({ Revenue: v, GrossProfit: v * 0.4, OperatingIncome: v * 0.25, IncomeAfterTaxes: v * 0.2, EPS: 2 + (y - 2021) * 0.4 + k * 0.1 })) fin.push({ date: `${y}-${m}`, type, value }); });
    const rev = []; for (let y = 2021; y <= 2026; y++) for (let m = 1; m <= (y === 2026 ? 11 : 12); m++) rev.push({ revenue_year: y, revenue_month: m, revenue: 1.6e10 + (y - 2021) * 2e9 + m * 1e8 });
    const data = {
      TaiwanStockPrice: () => days.map((date, i) => ({ date, open: px(i), max: px(i) * 1.01, min: px(i) * 0.99, close: px(i), spread: i ? px(i) - px(i - 1) : 0, Trading_Volume: 5e6 + i * 1000 })),
      TaiwanStockInstitutionalInvestorsBuySell: () => days.slice(-300).flatMap(date => [{ date, name: 'Foreign_Investor', buy: 3e6, sell: 2e6 }, { date, name: 'Investment_Trust', buy: 1e5, sell: 2e5 }]),
      TaiwanStockMarginPurchaseShortSale: () => days.slice(-300).map((date, i) => ({ date, MarginPurchaseTodayBalance: 9000 + i, MarginPurchaseYesterdayBalance: 8999 + i, ShortSaleTodayBalance: 100, ShortSaleYesterdayBalance: 90 })),
      TaiwanStockPER: () => days.map((date, i) => ({ date, PER: 10 + 5 * Math.sin(i / 100) + 5, PBR: 2 + Math.sin(i / 100) * 0.5, dividend_yield: 3 })),
      TaiwanStockFinancialStatements: () => fin, TaiwanStockMonthRevenue: () => rev,
      USStockPrice: () => days.map((date, i) => ({ date, stock_id: code, Open: px(i), High: px(i) * 1.01, Low: px(i) * 0.99, Close: px(i), Adj_Close: px(i) * US_ADJ(i), Volume: 3e6 + i })),
      TaiwanStockDividend: () => [2021, 2022, 2023, 2024, 2025].map((y, i) => ({ year: `${y - 1911}年`, CashEarningsDistribution: 2 + i * 0.5 })),
    }[set]?.() ?? [];
    await json(route, { status: 200, data: data.filter(r => !r.date || r.date >= from) });
  });
  return asked;
}
