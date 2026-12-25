// 知筑との連携：取り込み、出庫待ち、取消、断り、停止と再開
const test = require('node:test'), A = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createApp } = require('../lib/app.js');
const raw = (over = {}) => ({
  v: 1, tenant: 't1', company: '見本工業', asOf: '2026-12-22', transferDays: 2, sites: [{ code: 'SITE-B', name: '拠点B' }, { code: 'SITE-A', name: '拠点A' }],
  parts: [['P-NOZZLE', 'ノズル', 5], ['P-LENS', '保護レンズ', 5], ['P-HEAD-2K', '切断ヘッド 2kW', 0], ['P-HEAD-6K', '切断ヘッド 6kW', 0]].map(([part_no, name, safety]) => ({ part_no, name, kind: 'buy', category: '光学', unit: '個', origin: '', lead_days: 30, wear: safety ? 1 : 0, spec: '', safety, drawing: '' })),
  models: [{ code: 'MODEL-A', name: 'MODEL-A', type: 'laser', options: [{ group: '出力', choices: ['2kW', '6kW'] }] }],
  boms: [{ model: 'MODEL-A', version: 'A', lines: [['P-HEAD-2K', '出力=2kW'], ['P-HEAD-6K', '出力=6kW'], ['P-NOZZLE', ''], ['P-LENS', '']].map(([child, option]) => ({ parent: 'MODEL-A', child, qty: 1, option, note: '' })) }],
  orders: [], stock: [{ part: 'P-LENS', site: 'SITE-B', qty: 10 }, { part: 'P-HEAD-6K', site: 'SITE-B', qty: 1 }], pos: [{ po_no: 'PO-0007', part: 'P-HEAD-6K', site: 'SITE-B', qty: 2, due: '2027-01-10', supplier: '架空光学' }],
  machines: [{ serial: 'MA-24-0001', model: 'MODEL-A', options: { 出力: '2kW' }, shipped: '2024-04-01', customer: '甲製作所', area: '地域A' }],
  services: [{ id: 's1', serial: 'MA-24-0001', date: '2025-05-01', kind: '点検', engineer: '乙', hours: 100, unit: '', parts: [{ part: 'P-LENS', qty: 1 }] }], ...over });
async function boot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karte-')), app = createApp({ dataDir: dir, today: () => '2026-12-22' });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + app.server.address().port; t.after(async () => { await app.close(); fs.rmSync(dir, { recursive: true }); });
  const call = hd => async (m, p, b) => { const r = await fetch(base + p, { method: m, headers: { ...(b ? { 'content-type': 'application/json' } : {}), ...hd }, body: b && JSON.stringify(b) }); return { s: r.status, b: await r.json(), ck: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  const su = await call({})('POST', '/api/setup', { code: app.setupCode, login: 'admin', name: '管理者', password: 'password-1', sample: false }), admin = call({ cookie: su.ck });
  const key = async canWrite => call({ authorization: 'Bearer ' + (await admin('POST', '/api/tokens', { name: '知筑', canWrite })).b.token });
  return { S: app.store, admin, z: await key(true), ro: await key(false) };
}
const stock = (S, n = 'P-LENS') => { const i = S.snapshot().inventory.find(x => x.partNo === n && x.site === 'SITE-B'); return [i.onHand, i.reserved || 0]; };
const lens = { type: 'replace', serial: 'MA-24-0001', date: '2026-12-20', note: '', source: '', site: 'SITE-B', changes: [{ position: 'HEAD-LENS-L', to: 'P-LENS', qty: 1 }] };

test('知筑のデータを取り込み、もう一度送られても増えない', async t => {
  const { S, z, ro, admin } = await boot(t);
  A.equal((await ro('POST', '/api/v1/zhizhu', { data: raw(), hash: 'a' })).s, 403);
  const r = await z('POST', '/api/v1/zhizhu', { data: raw(), hash: 'a' }); A.equal(r.s, 200, JSON.stringify(r.b)); A.equal(r.b.linked, true); A.deepEqual([r.b.report.newMachines, r.b.report.newEvents, r.b.hash], [1, 1, 'a']);
  const d = S.snapshot(); A.equal(d.machines[0].customer, '甲製作所'); A.deepEqual(stock(S), [10, 0]); A.equal(d.events.length, 2); A.equal(d.policy.transferDays, 2);
  const r2 = await z('POST', '/api/v1/zhizhu', { data: raw(), hash: 'a' }); A.deepEqual([r2.b.report.newMachines, r2.b.report.newEvents], [0, 0]); A.equal(S.snapshot().events.length, 2); A.equal((await admin('GET', '/api/orders')).b.length, 1);
  const w = raw({ stock: [{ part: 'P-LENS', site: 'SITE-B', qty: 4 }], pos: [], services: [] }); w.machines[0].customer = '甲工業'; await z('POST', '/api/v1/zhizhu', { data: w, hash: 'b' });
  A.deepEqual(stock(S), [4, 0]); A.equal(S.snapshot().machines[0].customer, '甲工業'); A.equal(S.snapshot().events.length, 1); A.equal((await admin('GET', '/api/orders')).b[0].status, 'done');
  A.equal((await z('POST', '/api/v1/zhizhu', { data: raw({ tenant: 't2' }), hash: 'c' })).s, 409); A.equal((await z('GET', '/api/v1/zhizhu?tenant=t2')).s, 409);
  A.equal((await z('POST', '/api/v1/zhizhu', { data: raw({ v: 9 }) })).s, 400); A.equal((await z('POST', '/api/v1/zhizhu', { data: raw({ machines: [] }) })).s, 400);
});
test('使った部品は出庫待ちになり、知筑が出庫すると消える。取り消すと戻しになる', async t => {
  const { S, z, admin } = await boot(t); await z('POST', '/api/v1/zhizhu', { data: raw(), hash: 'a' });
  const e1 = (await admin('POST', '/api/events', lens)).b.id; A.deepEqual(stock(S), [10, 1]);
  await z('POST', '/api/v1/zhizhu', { data: raw(), hash: 'a2' }); A.deepEqual(stock(S), [10, 1], '取り込みで出庫待ちが消えない');
  let p = (await z('GET', '/api/v1/zhizhu?tenant=t1')).b.pending; A.equal(p.length, 1); A.deepEqual([p[0].partNo, p[0].site, p[0].qty, p[0].serial], ['P-LENS', 'SITE-B', 1, lens.serial]);
  A.equal((await admin('POST', `/api/events/${e1}/void`, { reason: '間違い' })).s, 200); A.deepEqual(stock(S), [10, 0]); A.equal(S.zhizhu.pending().length, 0);
  const e2 = (await admin('POST', '/api/events', lens)).b.id; p = S.zhizhu.pending();
  await z('POST', '/api/v1/zhizhu', { data: raw({ stock: [{ part: 'P-LENS', site: 'SITE-B', qty: 9 }] }), hash: 'b', settled: [p[0].id] }); A.deepEqual(stock(S), [9, 0]); A.equal(S.zhizhu.pending().length, 0);
  await admin('POST', `/api/events/${e2}/void`, { reason: '間違い' }); p = S.zhizhu.pending(); A.deepEqual([p.length, p[0].qty], [1, -1]); A.deepEqual(stock(S), [9, 0]);
  await z('POST', '/api/v1/zhizhu', { tenant: 't1', settled: [p[0].id] }); A.equal(S.zhizhu.pending().length, 0);
});
test('アップグレード案件：引き当て、完了、出庫待ち', async t => {
  const { S, z, admin } = await boot(t); await z('POST', '/api/v1/zhizhu', { data: raw(), hash: 'a' });
  const id = (await admin('POST', '/api/cases', { serial: lens.serial, power: '6kW', note: '' })).b.id, v = async () => (await admin('GET', '/api/cases/' + id)).b.version;
  A.equal((await admin('POST', `/api/cases/${id}/reserve`, { version: await v() })).s, 200); A.deepEqual(stock(S, 'P-HEAD-6K'), [1, 1]);
  await z('POST', '/api/v1/zhizhu', { data: raw(), hash: 'b' }); A.deepEqual(stock(S, 'P-HEAD-6K'), [1, 1], '取り込みで案件の引当が消えない');
  const r = await admin('POST', `/api/cases/${id}/complete`, { version: await v(), date: '2026-12-22', note: '' }); A.equal(r.s, 200, JSON.stringify(r.b));
  A.deepEqual(S.zhizhu.pending().map(x => [x.partNo, x.qty]), [['P-HEAD-6K', 1]]); A.deepEqual(stock(S, 'P-HEAD-6K'), [1, 1]);
});
test('連携中は、知筑が正本のものを変えられない。停止すると変えられ、再開すると合わせ直す', async t => {
  const { S, z, admin } = await boot(t); await z('POST', '/api/v1/zhizhu', { data: raw(), hash: 'a' }); const m = S.snapshot().machines[0], put = { kind: 'receipt', partNo: 'P-LENS', site: 'SITE-B', qty: 5 };
  for (const [me, p, b] of [['POST', '/api/stock', put], ['POST', '/api/orders', { partNo: 'P-LENS', site: 'SITE-B', qty: 1, date: '2027-01-05' }], ['PUT', '/api/machines/' + m.serial, { customer: '別', area: m.area, note: '', version: m.version }], ['PUT', '/api/settings', { addSite: { code: 'NEW', name: '新' } }]]) { const r = await admin(me, p, b); A.equal(r.s, 409, p); A.match(r.b.error, /知筑と連携中/); }
  A.equal((await admin('PUT', '/api/machines/' + m.serial, { customer: m.customer, area: m.area, note: 'メモだけ', version: m.version })).s, 200); await z('POST', '/api/v1/zhizhu', { data: raw(), hash: 'z' }); A.equal(S.snapshot().machines[0].note, 'メモだけ');
  const ev = (await admin('GET', '/api/machines/' + m.serial + '/history')).b; if (Array.isArray(ev)) A.equal((await admin('POST', `/api/events/${ev.find(e => e.type === 'replace').id}/void`, { reason: 'x' })).s, 409);
  A.equal((await admin('POST', '/api/zhizhu', { on: false })).s, 200); A.equal((await z('POST', '/api/v1/zhizhu', { data: raw(), hash: 'a' })).s, 409); A.equal((await admin('POST', '/api/stock', put)).s, 200); A.deepEqual(stock(S), [15, 0]);
  await admin('POST', '/api/zhizhu', { on: true }); A.equal((await z('POST', '/api/v1/zhizhu', { data: raw(), hash: 'a' })).s, 200); A.deepEqual(stock(S), [10, 0]);
});
