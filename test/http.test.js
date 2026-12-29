const test = require('node:test'), A = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { createApp, DEMO } = require('../lib/app.js'); const { open } = require('../lib/db.js'); const csv = require('../lib/csv.js'), ai = require('../lib/ai.js'), { upgrade: HERO, plain: PLAIN } = require('../seed/sample.json').heroes;
async function boot(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karte-')); const app = createApp({ dataDir: dir, today: () => '2026-12-22' });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r)); const base = 'http://127.0.0.1:' + app.server.address().port; t.after(async () => { await app.close(); fs.rmSync(dir, { recursive: true }); });
  const call = (ck, hd = {}) => async (m, p, b) => { const r = await fetch(base + p, { method: m, headers: { ...(b ? { 'content-type': 'application/json' } : {}), ...(ck ? { cookie: ck } : {}), ...hd }, body: b && (typeof b === 'string' ? b : JSON.stringify(b)) }); const x = await r.text(); let j; try { j = JSON.parse(x); } catch { j = x; } return { s: r.status, b: j, ck: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  A.equal((await call()('POST', '/api/setup', { code: 'x', login: 'a', name: 'A', password: 'password-1', sample: true })).s, 403);
  const su = await call()('POST', '/api/setup', { code: app.setupCode, login: 'admin', name: '管理者', password: 'password-1', sample: true }); A.equal(su.s, 200, JSON.stringify(su.b));
  return { app, base, dir, call, admin: call(su.ck) };
}
test('ログイン・権限・別サイトからの操作', async t => {
  const { call, admin } = await boot(t);
  A.equal((await call()('GET', '/api/data')).s, 401); A.equal((await call()('POST', '/api/setup', { code: 'x' })).s, 409);
  for (const role of ['viewer', 'staff']) A.equal((await admin('POST', '/api/users', { login: role, name: role, role, password: 'password-2' })).s, 200);
  const v = call((await call()('POST', '/api/login', { login: 'viewer', password: 'password-2' })).ck), s = call((await call()('POST', '/api/login', { login: 'staff', password: 'password-2' })).ck);
  A.equal((await v('GET', '/api/data')).s, 200); A.equal((await v('POST', '/api/stock', {})).s, 403); A.equal((await s('POST', '/api/parts', {})).s, 403); A.equal((await v('GET', '/api/settings')).s, 403); A.equal((await v('GET', '/api/audit')).s, 403);
  A.equal((await s('POST', '/api/stock', { kind: 'receipt', partNo: 'P-NOZZLE', site: 'SITE-B', qty: 1 })).s, 200);
  A.equal((await call((await call()('POST', '/api/login', { login: 'staff', password: 'password-2' })).ck, { origin: 'http://evil.example' })('POST', '/api/stock', { kind: 'receipt', partNo: 'P-NOZZLE', site: 'SITE-B', qty: 1 })).s, 403);
  A.equal((await admin('PUT', '/api/users/1', { name: '管理者', role: 'viewer', active: true })).s, 409);
  await admin('PUT', '/api/users/3', { name: 'staff', role: 'staff', active: false }); A.equal((await s('GET', '/api/data')).s, 401);
  for (let i = 0; i < 5; i++) A.equal((await call()('POST', '/api/login', { login: 'viewer', password: 'wrong' })).s, 401); A.equal((await call()('POST', '/api/login', { login: 'viewer', password: 'password-2' })).s, 429);
  A(!JSON.stringify((await admin('GET', '/api/settings')).b).includes('"hash"')); A((await admin('GET', '/api/audit')).b.length > 3);
});
test('連携API', async t => {
  const { call, admin } = await boot(t); const tk = (await admin('POST', '/api/tokens', { name: '故障診断', canWrite: true })).b.token, ro = (await admin('POST', '/api/tokens', { name: 'r', canWrite: false })).b.token;
  const x = call('', { authorization: 'Bearer ' + tk }); A.equal((await call()('GET', '/api/v1/installed')).s, 401);
  A.equal((await x('GET', '/api/v1/installed')).b.machines.length, 5); const ma = (await x('GET', '/api/v1/master')).b; A.equal(ma.asOf, '2026-12-22'); A(ma.closedDays.length); A.equal(ma.machines.find(m => m.serial === HERO).currentPower, '2kW');
  const ev = { externalId: 'S-1', serial: HERO, date: '2026-12-22', type: 'replace', title: 'レンズ交換', site: 'SITE-A', changes: [{ position: 'HEAD-LENS-L', from: 'P-LENS', to: 'P-LENS', qty: 1 }] };
  A.equal((await call('', { authorization: 'Bearer ' + ro })('POST', '/api/v1/events', ev)).s, 403);
  const r = await x('POST', '/api/v1/events', ev); A.equal(r.s, 201); const r2 = await x('POST', '/api/v1/events', ev); A.equal(r2.s, 200); A.equal(r2.b.id, r.b.id);
  const c = await x('POST', '/api/v1/events', { ...ev, externalId: 'S-2', changes: [{ ...ev.changes[0], from: 'P-HEAD-2K' }] }); A.equal(c.s, 409); A.equal(c.b.current['HEAD-LENS-L'], 'P-LENS');
  A.equal((await x('POST', '/api/v1/events', { ...ev, externalId: 'S-3', changes: 'x' })).s, 400); A.equal((await x('POST', '/api/v1/events', '{')).s, 400);
  A.deepEqual((await x('GET', '/api/v1/events/S-1')).b, { id: r.b.id, voided: false, voidReason: null }); A.equal((await x('GET', '/api/v1/events/none')).s, 404);
  await admin('POST', '/api/tokens/1/stop', {}); A.equal((await x('GET', '/api/v1/installed')).s, 401);
});
test('CSV：往復・確認だけ・誤りがあれば全行を戻す・Shift_JIS', async t => {
  const { app, admin, base, call } = await boot(t); const S = app.store;
  for (const k of ['parts', 'stock']) { const x = csv.importCsv(S, 'u', k, Buffer.from(csv.exportCsv(S, k)), true); A.deepEqual(x.errors, [], k); }
  A.equal(S.snapshot().parts.find(p => p.partNo === 'P-HEAD-6K').successor, 'P-HEAD-6KJ');
  { const n = S.snapshot().parts.length, x = csv.importCsv(S, 'u', 'parts', Buffer.from(csv.exportCsv(S, 'parts')), false); A.deepEqual([x.same, x.updated, x.added], [n, 0, 0], '書き出したままなら変更なし');
    const y = csv.importCsv(S, 'u', 'parts', Buffer.from(csv.exportCsv(S, 'parts').replace('リニアガイド', 'リニアガイド改')), false); A.deepEqual([y.same, y.updated], [n - 1, 1]); }
  for (const p of ['/api/stock', '/api/orders']) A.equal((await admin('POST', p, { kind: 'receipt' })).s, 400, '品番なしは入力の誤りとして返す');
  const H = csv.HEAD.machines.join(','); let c = Buffer.from(H + '\nMA-C1,MODEL-A,2kW,2026/12/1,"甲, 乙",,\nMA-C2,MODEL-A,9kW,2026-12-01,丙,,\n');
  let r = csv.importCsv(S, 'u', 'machines', c, true); A.equal(r.committed, false); A.equal(r.errors[0].line, 3); A.equal(S.snapshot().machines.length, 5);
  c = Buffer.from(H + '\nMA-C1,MODEL-A,2kW,2026/12/1,"甲, 乙",,\n'); A.equal(csv.importCsv(S, 'u', 'machines', c, false).added, 1); A.equal(S.snapshot().machines.length, 5); A(csv.importCsv(S, 'u', 'machines', c, true).committed); A.equal(S.snapshot().machines.length, 6);
  A(csv.importCsv(S, 'u', 'stock', Buffer.concat([Buffer.from('956994d42c8b92935f2c8ddd8cc990940a', 'hex'), Buffer.from('P-NOZZLE,SITE-B,77\n')]), true).committed, 'Shift_JIS'); A.equal(S.get("SELECT onHand n FROM stock WHERE partNo='P-NOZZLE' AND site='SITE-B'").n, 77);
  A(csv.make(['a'], [['=1+1']]).includes("'=1+1")); A.equal((await admin('GET', '/api/csv/events')).s, 200); A.equal((await admin('GET', '/api/csv/xx')).s, 404);
});
test('部品表：画面用の取得と、知筑の見出しでの CSV 取り込み', async t => {
  const { app, admin } = await boot(t), S = app.store, D = (await admin('GET', '/api/data')).b; A.equal(D.boms.length, 2); A.equal(D.zhizhuUrl, ''); const b = (await admin('GET', '/api/bom/MODEL-A')).b; A.equal(b.parts['P-HEAD-6K'].name, '切断ヘッド 6kW対応'); A.equal((await admin('GET', '/api/bom/none')).s, 404);
  A.deepEqual((await admin('GET', '/api/parts/P-LASER-6K/moves')).b.boms.length, 2);
  const all = csv.exportCsv(S, 'bom'), one = csv.exportCsv(S, 'bom', 'MODEL-B'), n = m => S.bom.read(m).lines.length, was = { a: n('MODEL-B'), b: n('MODEL-A') };
  for (const [k, x] of [['bomparts', csv.exportCsv(S, 'bomparts')], ['bom', one]]) { const r = csv.importCsv(S, 'u', k, Buffer.from(x), true); A.deepEqual(r.errors, []); A(r.committed); } A.deepEqual({ a: n('MODEL-B'), b: n('MODEL-A') }, was); A(all.split('\n').length > 20);
  const H = '機種,版,親品番,子品番,員数,オプション,備考\n', put = x => csv.importCsv(S, 'u', 'bom', Buffer.from(H + x), true);
  A(put('MODEL-B,A,MODEL-B,AS-MB-01,1,,\nMODEL-B,A,AS-MB-01,P-BOLT,4,,\n').committed); A.equal(n('MODEL-B'), 2); A.equal(n('MODEL-A'), was.b);
  A.throws(() => put('MODEL-B,A,MODEL-B,AS-MB-01,1,,\nMODEL-B,A,AS-MB-01,AS-MB-01,4,,\n'), /元に戻って/); A.throws(() => put('MODEL-B,A,AS-MB-01,P-BOLT,4,,\n'), /機種の行がありません/); A.equal(put('MODEL-B,A,MODEL-B,NAI-1,1,,\n').errors[0].line, 2); A.equal(n('MODEL-B'), 2, '誤りがあれば元のまま');
});
test('バックアップから開ける', async t => { const { app, dir, admin } = await boot(t); const r = await admin('POST', '/api/backup', {}); A.equal(r.s, 200); const d = open(path.join(dir, 'backup', r.b.name)); A.equal(d.prepare('SELECT COUNT(*) n FROM machines').get().n, 5); A.equal(d.prepare('PRAGMA integrity_check').get().integrity_check, 'ok'); d.close(); A.equal((await admin('GET', '/api/backup/..%2Fkarte.db')).s, 404); });
test('AI：お客様名を伏せて送り、台帳にない品番と原文にない根拠を捨てる', async t => {
  const { admin } = await boot(t); let got, reply; const f = http.createServer(async (q, r) => { let s = ''; for await (const c of q) s += c; got = s; r.end(reply); }); await new Promise(r => f.listen(0, r)); t.after(() => f.close());
  A.equal((await admin('POST', '/api/read-ai', { text: 'x' })).s, 409);
  Object.assign(process.env, { KARTE_AI_URL: 'http://127.0.0.1:' + f.address().port, KARTE_AI_KEY: 'k', KARTE_AI_MODEL: 'm' }); t.after(() => { delete process.env.KARTE_AI_URL; });
  reply = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ serial: PLAIN, date: '2026-12-13', items: [{ position: 'HEAD', partNo: 'P-HEAD-6K', qty: 1, quote: '〔お客様1〕でヘッドを交換' }, { position: 'HEAD', partNo: 'ZZZ', qty: 1, quote: 'レンズも' }, { position: 'NOZ', partNo: 'P-NOZZLE', qty: 1, quote: 'ない文' }] }) } }] });
  const r = await admin('POST', '/api/read-ai', { text: '乙川工業でヘッドを交換。レンズも。a@b.co.jp 06-1234-5678' }); A.equal(r.s, 200, JSON.stringify(r.b));
  A(!got.includes('乙川工業')); A(!got.includes('a@b.co.jp')); A(!got.includes('06-1234')); A.equal(r.b.items.length, 2); A.equal(r.b.items[0].quote, '乙川工業でヘッドを交換'); A(r.b.items[0].guess); A.equal(r.b.items[1].partNo, null);
  reply = 'こわれた'; A.equal((await admin('POST', '/api/read-ai', { text: 'x' })).s, 502);
});
test('終了：予定した自動バックアップは動かず、進行中のバックアップは終わってから閉じる', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karte-')), app = createApp({ dataDir: dir }); await app.auth.addUser('t', { login: 'a', name: 'a', role: 'admin', password: 'password-1' });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r)); const b = app.doBackup(); await Promise.all([app.close(), app.close()]);
  const { name } = await b; await new Promise(r => setTimeout(r, 1200)); // 起動1秒後の自動バックアップの時刻をまたぐ
  A.deepEqual(fs.readdirSync(path.join(dir, 'backup')), [name]); await A.rejects(app.doBackup(), /終了処理中/); fs.rmSync(dir, { recursive: true });
});
test('試用版：開くだけでログインでき、ほかのホスト名は断る。正式版は自動ログインしない', async t => {
  const start = async demo => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karte-')), app = createApp({ dataDir: dir, demo }); await app.prepareDemo(); await app.prepareDemo(); await new Promise(r => app.server.listen(0, '127.0.0.1', r)); t.after(async () => { await app.close(); fs.rmSync(dir, { recursive: true }); }); return 'http://127.0.0.1:' + app.server.address().port; };
  const d = await start(true), r = await fetch(d + '/api/me'), ck = r.headers.get('set-cookie').split(';')[0]; A.equal((await r.json()).user.role, 'admin');
  const data = await (await fetch(d + '/api/data', { headers: { cookie: ck } })).json(); A.equal(data.machines.length, 5); A.match(data.notice, /架空/); A.equal(data.zhizhuUrl, '', '知筑へのリンクは ZHIZHU_URL を書いたときだけ'); A.equal((await fetch(d + '/api/data')).status, 401);
  A.equal((await fetch(d + '/api/v1/installed', { headers: { authorization: 'Bearer ' + DEMO.token } })).status, 200);
  const code = await new Promise(ok => http.get(d + '/api/me', { headers: { host: 'evil.example' } }, x => { x.resume(); ok(x.statusCode); })); A.equal(code, 403);
  const n = await start(false), m = await fetch(n + '/api/me'); A.deepEqual(await m.json(), { user: null, setup: true, demo: false }); A.equal(m.headers.get('set-cookie'), null); A.equal((await fetch(n + '/api/v1/installed', { headers: { authorization: 'Bearer ' + DEMO.token } })).status, 401);
});
