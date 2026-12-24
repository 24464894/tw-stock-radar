import { readFileSync } from 'node:fs';
import { toBars, toActs } from '../site/js/longHistory.js';
import { monthly, byMonth, byYear } from '../site/js/seasonality.js';
const D = JSON.parse(readFileSync('/tmp/d.json', 'utf8')), out = {};
for (const [code, d] of Object.entries(D)) { const months = monthly(toBars(d.price), toActs(d.div, d.cut, d.split)); out[code] = { months, stats: byMonth(months, 'adj').map(({ list, ...m }) => m), years: byYear(months, 'adj'), rawYears: byYear(months, 'raw') }; }
console.log(JSON.stringify(out));
