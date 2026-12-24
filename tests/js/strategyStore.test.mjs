// 策略存檔：本機、登入後帶進帳號、版本衝突、資料表還沒建好。
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) };
const store = await import(new URL('../../site/js/strategy/store.js', import.meta.url));
const local = () => JSON.parse(mem.get('tw-stock-radar.strategies') || '[]');

function cloud(rows = []) {
  let n = 0;
  return {
    rows,
    list: async () => [...rows].reverse(),
    insert: async d => { if (d.name === 'boom') throw new Error('Failed to fetch'); const r = { ...d, id: `c${++n}`, version: 1, updated_at: '2026-01-01' }; rows.push(r); return r; },
    update: async (id, version, d) => { const r = rows.find(x => x.id === id && x.version === version); if (!r) return null; Object.assign(r, d, { version: version + 1 }); return { ...r }; },
    remove: async id => { rows.splice(rows.findIndex(r => r.id === id), 1); },
    versions: async () => [],
  };
}

test('本機存檔有版本，同名和空白會擋', async () => {
  const a = await store.save(null, { name: ' 甲 ', source: 's1', settings: {} });
  const b = await store.save(a, { name: '甲', source: 's2', settings: {} });
  assert.deepEqual([b.id, b.version, b.name, store.getState().list.length], [a.id, 2, '甲', 1]);
  assert.deepEqual((await store.versions(b.id)).map(v => v.source), ['s2', 's1']);
  await assert.rejects(store.save(null, { name: '甲', source: 'x' }), /已經有一個/);
  await assert.rejects(store.save(null, { name: ' ', source: 'x' }), /名字/);
  await assert.rejects(store.save(null, { name: '乙', source: '  ' }), /空的/);
  await assert.rejects(store.save(null, { name: '乙', source: 'x'.repeat(6001) }), /太長/);
});

test('資料表還沒建好：先留在這台裝置，之後自動帶進帳號', async () => {
  const missing = { list: async () => { throw Object.assign(new Error("Could not find the table 'public.strategies' in the schema cache"), { code: 'PGRST205' }); } };
  await store.connect(missing);
  assert.equal(store.getState().mode, 'local'); assert.match(store.getState().reason, /還沒開放/);
  await store.save(null, { name: '乙', source: 'y', settings: {} });
  assert.equal(local().length, 2);

  const be = cloud([{ id: 'x1', name: '甲', source: '別的內容', settings: {}, version: 1, updated_at: '2026-01-01' }]);
  await store.connect(be);
  assert.equal(store.getState().mode, 'cloud'); assert.equal(store.getState().imported, 2);
  assert.deepEqual(be.rows.map(r => r.name).sort(), ['乙', '甲', '甲 (2)']);   // 同名但內容不同的不會蓋掉
  assert.deepEqual(local(), []);
  assert.ok(!('user_id' in be.rows[1]));
  await store.connect(be);
  assert.equal(be.rows.length, 3);   // 再登入一次不會重複帶
});

test('別的裝置改過：不覆蓋，重新載入清單', async () => {
  const be = cloud([{ id: 'x1', name: '甲', source: '1', settings: {}, version: 1, updated_at: 'a' }]);
  await store.connect(be);
  const mine = store.getState().list[0];
  be.rows[0] = { ...be.rows[0], source: '別台', version: 2 };
  await assert.rejects(store.save(mine, { name: '甲', source: '我的' }), e => e.conflict === true);
  assert.equal(be.rows[0].source, '別台'); assert.equal(store.getState().list[0].source, '別台');
});

test('帶到一半斷線：帶成功的不重複，沒帶成的還在', async () => {
  await store.connect(null);
  await store.save(null, { name: 'boom', source: 'b' });
  await store.save(null, { name: '先', source: 'a' });
  const be = cloud();
  mem.set('tw-stock-radar.strategies', JSON.stringify([...local()].sort(a => (a.name === 'boom' ? -1 : 1))));
  await store.connect(be);
  assert.equal(store.getState().mode, 'local');
  assert.deepEqual([be.rows.map(r => r.name), local().map(s => s.name)], [['先'], ['boom']]);
});

test('登出後看不到帳號裡的策略', async () => {
  mem.clear();
  await store.connect(cloud([{ id: 'x1', name: '甲', source: '1', settings: {}, version: 1, updated_at: 'a' }]));
  assert.equal(store.getState().list.length, 1);
  await store.connect(null);
  assert.deepEqual([store.getState().mode, store.getState().list], ['local', []]);
});

test('太長的 Pine：留在這台裝置，不擋其他策略同步', async () => {
  await store.connect(null); mem.clear(); await store.connect(null);
  const long = `//@version=6\nstrategy("x")\n${'// 註解\n'.repeat(1500)}`;
  const kept = await store.save(null, { name: '長', source: long });
  assert.equal(kept.lang_version, 2);
  assert.equal((await store.save(null, { name: '短', source: '買進: 收盤 > 5' })).lang_version, 1);
  await assert.rejects(store.save(null, { name: '超長', source: `//@version=6\n${'x'.repeat(20000)}` }), /20000/);
  const be = cloud(), insert = be.insert;
  be.insert = async d => { if (d.source.length > 6000) throw new Error('new row for relation "strategies" violates check constraint "strategies_source_check"'); return insert(d); };
  await store.connect(be);
  assert.equal(store.getState().mode, 'cloud'); assert.deepEqual(be.rows.map(r => r.name), ['短']);
  assert.match(store.getState().reason, /太長/); assert.deepEqual(local().map(s => s.name), ['長']);
  await assert.rejects(store.save(null, { name: '長2', source: long }).catch(e => { throw new Error(store.friendly(e)); }), /6000/);
});
