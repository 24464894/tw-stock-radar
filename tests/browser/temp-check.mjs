// 暫時的：FinMind 單季加總出來的累計，跟官方開放資料的累計比
import fs from 'node:fs';
const L = await import('../../site/js/longHistory.js'), R = await import('../../site/js/strategy/reports.js');
const codes = ['2330', '6488', '3008', '2454', '2317', '1101', '2603', '2412', '2801', '2881', '2850', '6005', '8044', '5274'], lines = [];
const get = async (dataset, code) => (await (await fetch(`https://api.finmindtrade.com/api/v4/data?${new URLSearchParams({ dataset, data_id: code, start_date: '2024-01-01' })}`)).json()).data;
for (const c of codes) {
  const doc = JSON.parse(fs.readFileSync(new URL(`../../site/data/daily/${c}.json`, import.meta.url)));
  try {
    const r = R.fundReports({ fin: L.toFin(await get('TaiwanStockFinancialStatements', c)), rev: L.toRev(await get('TaiwanStockMonthRevenue', c)) }, c, doc.name);
    const a = r.fin.find(x => x.q === '2026Q3'), b = R.docReports(doc).fin.at(-1), m = r.rev.at(-1), n = R.docReports(doc).rev.at(-1), f = v => (v === null || v === undefined ? '-' : (+v).toFixed(2));
    lines.push(`${c} ${doc.name} EPS ${f(a?.eps)}/${f(b.eps)} GM ${f(a?.gm)}/${f(b.gm)} OM ${f(a?.om)}/${f(b.om)} NM ${f(a?.nm)}/${f(b.nm)} YOY ${m.ym} ${f(m.yoy)}/${f(n.yoy)} CUM ${f(m.cum)}/${f(n.cum)} nQ ${r.fin.length}`);
  } catch (e) { lines.push(`${c} ${e.message}`); }
}
console.log(lines.join('\n'));
console.log(`::notice title=check::${lines.join('%0A')}`);
