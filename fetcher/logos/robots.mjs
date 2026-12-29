// 看網站的 robots.txt 准不准我們看這個網址。寫給我們的規則優先，沒有才看寫給所有人 (*) 的；長的規則贏，一樣長就准。
export const NAME = 'TradeNiu-logo';

export function mayFetch(text, path) {
  const groups = []; let g = null, rules = true;
  for (const raw of text.split(/\r?\n/)) {
    const m = /^\s*(user-agent|allow|disallow)\s*:\s*([^#]*)/i.exec(raw); if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === 'user-agent') { if (rules) { g = { who: [], rules: [] }; groups.push(g); rules = false; } g.who.push(v.toLowerCase()); }
    else if (g) { rules = true; if (v) g.rules.push([k === 'allow', v]); }
  }
  const mine = groups.filter(x => x.who.some(w => w !== '*' && NAME.toLowerCase().startsWith(w))), use = mine.length ? mine : groups.filter(x => x.who.includes('*'));
  const hit = p => new RegExp(`^${p.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\$$/, '\u0000').replace(/\$/g, '\\$').replace('\u0000', '$')}`).test(path);
  const best = use.flatMap(x => x.rules).filter(([, p]) => hit(p)).sort((a, b) => b[1].length - a[1].length || b[0] - a[0])[0];
  return best ? best[0] : true;
}
