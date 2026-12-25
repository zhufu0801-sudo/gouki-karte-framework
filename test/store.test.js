const test = require('node:test'), A = require('node:assert');
const { open } = require('../lib/db.js'), { makeStore } = require('../lib/store.js'), K = require('../lib/logic.js');
const sample = require('../seed/sample.json'), bom = require('../seed/bom.json'), { upgrade: HERO, plain: PLAIN, unknown: UNK } = sample.heroes;
const mk = (t = '2026-12-22') => { const s = makeStore(open(':memory:'), { today: () => t }); s.seed('test', sample, true, bom); return s; };
const st = (s, c) => e => e.status === c;
const ver = (s, id) => s.getCase(id).version;

// 見せ場になる3台：HERO はヘッドだけ6kW対応に交換済み、PLAIN は出荷時のまま、UNK はヘッドの品番が不明
test('サンプル投入後の計画と現在構成', () => {
  const s = mk(), d = s.snapshot();
  A.equal(d.machines.length, 5); A.equal(d.models.length, 2); A.deepEqual(d.sites.map(x => x.code), ['SITE-A', 'SITE-B']);
  const p = K.plan(d, HERO, '6kW'); A.deepEqual(p.parts.map(x => x.partNo).sort(), ['P-CHILLER-6K', 'P-LASER-6K']); A(p.rows.find(r => r.position === 'HEAD').newer, '代替品は交換不要');
  const o = K.plan(d, HERO, '6kW', 'shipped'); A(o.parts.some(x => x.partNo === 'P-HEAD-6K')); A(o.ready > p.ready, '出荷時の記録だけだと遅く見積もる');
  A.equal(s.installedView(d).machines.find(m => m.serial === HERO).installed.find(i => i.position === 'HEAD').shippedPartNo, 'P-HEAD-2K');
});
test('見本：品番は部品表と部品マスターにそろっている', () => {
  const d = mk().snapshot(), inBom = Map.groupBy(bom.lines, l => l[0]), cat = Object.fromEntries(d.parts.map(p => [p.partNo, p.category])), pos = Object.fromEntries(d.positions.map(p => [p.code, p.category])), names = new Set(bom.parts.map(p => p[0]));
  for (const c of d.configs) for (const i of c.items) { A.equal(cat[i.partNo], pos[i.position], i.partNo); A(names.has(i.partNo), i.partNo); }
  for (const e of d.events) for (const c of e.changes) if (c.to) A.equal(cat[c.to], pos[c.position], `${e.serial} ${c.to}`);
  const lost = d.configs.flatMap(c => c.items.filter(i => !inBom.get(c.model).some(l => l[3] === i.partNo)).map(i => c.model + ' ' + i.partNo)); A.deepEqual([...new Set(lost)], [], '標準構成の部品はすべて部品表にある');
  for (const m of d.machines) A(/（架空）$/.test(m.customer)); for (const i of d.inventory) A(i.reserved <= i.onHand); for (const o of d.inbound) A(o.allocated <= o.qty);
});
test('休日：年末年始と土日を飛ばす', () => { const d = mk().snapshot(); A.equal(K.addDays(d, '2026-12-28', 1), '2027-01-05'); A.equal(K.addDays(d, '2027-02-10', 1), '2027-02-12'); });
test('交換を登録すると在庫が減り、取り消すと戻る', () => {
  const s = mk(), n = () => s.avail('P-NOZZLE', 'SITE-A'), a = n(), h = s.history(PLAIN).length;
  const { id } = s.addEvent('u', { serial: PLAIN, date: '2026-12-20', type: 'replace', site: 'SITE-A', changes: [{ position: 'NOZ', to: 'P-NOZZLE', qty: 1 }] });
  A.equal(n(), a - 1); A.throws(() => s.voidEvent('u', id, {}), st(s, 400)); s.voidEvent('u', id, { reason: '誤登録' }); A.equal(n(), a);
  A.throws(() => s.voidEvent('u', id, { reason: 'x' }), st(s, 409)); A.equal(s.history(PLAIN).length, h + 1);
});
test('在庫不足なら履歴も残らない', () => {
  const s = mk(), n = s.history(PLAIN).length;
  A.throws(() => s.addEvent('u', { serial: PLAIN, date: '2026-12-20', type: 'replace', site: 'SITE-B', changes: [{ position: 'HEAD', to: 'P-HEAD-6K', qty: 1 }] }), st(s, 409));
  A.equal(s.history(PLAIN).length, n);
});
test('外部登録：重複・内容違い・交換前の不一致', () => {
  const s = mk(), b = { externalId: 'c1', serial: HERO, date: '2026-12-21', type: 'replace', site: null, changes: [{ position: 'HEAD', from: 'P-HEAD-6KJ', to: 'P-HEAD-6KJ', qty: 1 }] };
  const r = s.externalEvent('x', b); A.equal(s.externalEvent('x', b).id, r.id); A.throws(() => s.externalEvent('x', { ...b, date: '2026-12-20' }), st(s, 409));
  A.throws(() => s.externalEvent('x', { ...b, externalId: 'c2', changes: [{ ...b.changes[0], from: 'P-HEAD-2K' }] }), e => e.status === 409 && e.extra.current.HEAD === 'P-HEAD-6KJ');
  s.voidEvent('u', r.id, { reason: 'r' }); A.deepEqual(s.externalStatus('c1'), { id: r.id, voided: true, voidReason: 'r' });
});
test('案件：引当→不足を発注→入荷→完了→取消', () => {
  const s = mk(), { id } = s.addCase('u', { serial: PLAIN, power: '6kW' }), chl = 260003, src = () => s.get("SELECT onHand n FROM stock WHERE partNo='P-LASER-6K' AND site='SITE-B'").n;
  A.throws(() => s.addCase('u', { serial: PLAIN, power: '6kW' }), st(s, 409));
  s.reserveCase('u', id, { version: ver(s, id) });
  let p = s.getCase(id).plan; A.deepEqual(p.parts.filter(x => x.missing).map(x => x.partNo), ['P-HEAD-6K']); A.equal(p.parts.find(x => x.partNo === 'P-CHILLER-6K').held[0].orderId, chl, '知筑と同じ発注番号の入荷を引き当てる');
  s.addCase('u', { serial: UNK, power: '6kW' }); A.equal(K.stockOf(s.snapshot(), 'P-LASER-6K').find(x => x.site === 'SITE-B').available, 1, '別の号機からは引当済みに見える');
  const n = s.get('SELECT COUNT(*) n FROM reservations WHERE caseId=?', id).n; s.reserveCase('u', id, { version: ver(s, id) }); A.equal(s.get('SELECT COUNT(*) n FROM reservations WHERE caseId=?', id).n, n, '引当のやり直しで増えない');
  const o = s.orderForCase('u', id, { partNo: 'P-HEAD-6K', qty: 1, site: 'SITE-B', date: '2027-01-20', version: ver(s, id) }); A(o.id > 260003);
  A.throws(() => s.completeCase('u', id, { date: '2026-12-22', version: ver(s, id) }), st(s, 409));
  A.throws(() => s.cancelOrder('u', o.id, { version: 1 }), st(s, 409));
  s.receiveOrder('u', o.id, { qty: 1, version: 1 }); s.receiveOrder('u', chl, { qty: 2, version: 1 });
  A.throws(() => s.stockMove('u', { kind: 'issue', partNo: 'P-HEAD-6K', site: 'SITE-B', qty: 1, note: 'x' }), st(s, 409));
  const before = src(), { eventId } = s.completeCase('u', id, { date: '2026-12-22', version: ver(s, id) });
  let d = s.snapshot(); A.equal(d.machines.find(m => m.serial === PLAIN).currentPower, '6kW'); A(K.plan(d, PLAIN, '6kW').nothing); A.equal(src(), before - 1);
  s.voidEvent('u', eventId, { reason: '日付違い' }); d = s.snapshot(); A.equal(d.machines.find(m => m.serial === PLAIN).currentPower, '2kW'); A.equal(s.getCase(id).status, 'open'); A(s.getCase(id).plan.parts.every(x => x.inHand === x.need));
  s.completeCase('u', id, { date: '2026-12-22', version: ver(s, id) });
});
test('現物確認が残る案件は完了できず、確認すると進む', () => {
  const s = mk(), { id } = s.addCase('u', { serial: UNK, power: '6kW' });
  A.deepEqual(s.getCase(id).plan.checks.map(r => r.position), ['HEAD']); A.throws(() => s.completeCase('u', id, { date: '2026-12-22', version: ver(s, id) }), /現物確認/);
  s.addEvent('u', { serial: UNK, date: '2026-12-21', type: 'confirm', changes: [{ position: 'HEAD', to: 'P-HEAD-6KJ', qty: 1 }] });
  A.equal(s.getCase(id).plan.checks.length, 0); A(!s.getCase(id).plan.parts.some(p => p.partNo.startsWith('P-HEAD')));
});
test('親の部品に付属する部位は、単品で手配しない', () => {
  const d = mk().snapshot(), c = d.configs.find(x => x.model === 'MODEL-A' && x.power === '6kW'), base = d.configs.find(x => x.model === 'MODEL-A' && x.power === '2kW'), P = (n, x) => d.parts.push({ partNo: n, name: n, category: 'water-temp-sensor', leadDays: 9, ...x });
  P('T-1'); P('T-2'); base.items.push({ position: 'CHL-TEMP', partNo: 'T-1', qty: 1 }); c.items.push({ position: 'CHL-TEMP', partNo: 'T-2', qty: 1 });
  const row = inst => K.compare(d, base.items.map(i => ({ ...i, status: 'confirmed', ...inst[i.position] })), 'MODEL-A', '6kW').find(r => r.position === 'CHL-TEMP');
  A.equal(row({}).result, 'included'); A.equal(row({ 'CHL-UNIT': { partNo: null, status: 'unverified' } }).result, 'check'); A.equal(row({ 'CHL-UNIT': { partNo: 'P-CHILLER-6K' } }).result, 'replace');
});
test('在庫：棚卸・移動・入荷の分割・台帳の合計が一致', () => {
  const s = mk(); s.stockMove('u', { kind: 'transfer', partNo: 'P-LASER-6K', site: 'SITE-B', toSite: 'SITE-A', qty: 1 }); s.stockMove('u', { kind: 'adjust', partNo: 'P-NOZZLE', site: 'SITE-B', qty: 99, note: '棚卸' });
  A.throws(() => s.stockMove('u', { kind: 'adjust', partNo: 'P-NOZZLE', site: 'SITE-B', qty: 5, note: '棚卸' }), st(s, 409)); A.throws(() => s.stockMove('u', { kind: 'receipt', partNo: 'P-NOZZLE', site: 'SITE-B', qty: '' }), st(s, 400));
  const o = 260003; s.receiveOrder('u', o, { qty: 1, version: 1 }); A.throws(() => s.receiveOrder('u', o, { qty: 1, version: 1 }), st(s, 409)); A.throws(() => s.receiveOrder('u', o, { qty: 2, version: 2 }), st(s, 400));
  for (const r of s.all('SELECT * FROM stock')) A.equal(r.onHand, s.get('SELECT COALESCE(SUM(qty),0) n FROM moves WHERE partNo=? AND site=?', r.partNo, r.site).n);
});
test('マスターと号機の登録、二重更新の検出', () => {
  const s = mk(); s.savePart('u', { partNo: 'p-laser-20k', name: '発振器 20kW', category: 'laser-source', leadDays: 60 }, true);
  const c = s.snapshot().configs.find(x => x.model === 'MODEL-A' && x.power === '6kW'); s.saveConfig('u', { model: 'MODEL-A', power: '20kW', items: c.items.map(i => i.position === 'LSR-SRC' ? { ...i, partNo: 'P-LASER-20K' } : i) });
  A.throws(() => s.saveConfig('u', { model: 'MODEL-A', power: '20kW', items: c.items }), st(s, 409)); A.throws(() => s.saveConfig('u', { model: 'MODEL-A', power: '20', items: c.items }), st(s, 400));
  s.addMachine('u', { serial: 'ma-x1', model: 'MODEL-A', power: '20kW', shippedOn: '2026-12-01', customer: 'テスト', changes: [{ position: 'HEAD', to: 'P-HEAD-6KJ', qty: 1 }] });
  A.equal(s.snapshot().machines.find(m => m.serial === 'MA-X1').currentPower, '20kW');
  A.throws(() => s.addMachine('u', { serial: 'MA-X2', model: 'MODEL-A', power: '20kW', shippedOn: '2026-12-01', customer: 'テスト', changes: [{ position: 'HEAD', to: 'P-CHILLER-6K', qty: 1 }] }), st(s, 400)); A.equal(s.get("SELECT COUNT(*) n FROM machines WHERE serial='MA-X2'").n, 0);
  s.editMachine('u', 'MA-X1', { customer: 'A', version: 1 }); A.throws(() => s.editMachine('u', 'MA-X1', { customer: 'B', version: 1 }), st(s, 409));
  A.throws(() => s.savePart('u', { ...s.snapshot().parts.find(p => p.partNo === 'P-HEAD-6KJ'), successor: 'P-HEAD-6K' }), /循環/);
});
test('部品表：オプションで行が変わり、消耗品と階層を保つ', () => {
  const s = mk(), b = s.bom.read('MODEL-A'), leaf = o => { const n = new Map(), w = ls => ls.forEach(l => l.children.length ? w(l.children) : n.set(l.child, (n.get(l.child) || 0) + l.total)); w(K.bomTree(b, o)); return n; };
  A.equal(b.lines.length, bom.lines.filter(l => l[0] === 'MODEL-A').length); A.equal(b.name, '見本の加工機 A');
  const two = leaf({ 出力: '2kW' }), six = leaf({ 出力: '6kW', アシストガス: '全ガス対応' }); A(two.has('P-LASER-2K') && !two.has('P-LASER-6K')); A(six.has('P-LASER-6K') && !six.has('P-LASER-2K')); A(six.has('P-KIT-AIR') && six.has('P-KIT-N2') && !two.has('P-KIT-AIR'));
  A.equal(K.bomTree(b, {}).length, 7); A(K.bomTree(b, {})[1].children.some(l => l.children.length)); A.throws(() => s.bom.read('XX'), st(s, 404));
  A.deepEqual(K.parseOption('アシストガス=簡易対応+全ガス対応'), { group: 'アシストガス', values: ['簡易対応', '全ガス対応'] });
});
test('1.2.1 のデータを開くと、記録を残したまま表が増える', () => {
  const { DatabaseSync } = require('node:sqlite'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karte-m-')), f = path.join(dir, 'k.db');
  const old = new DatabaseSync(f); old.exec(require('../lib/db.js').MIGRATIONS[0]); old.exec("PRAGMA user_version=1; INSERT INTO models(code) VALUES('MODEL-A'); INSERT INTO machines(serial,model,power,shippedOn,customer) VALUES('A-1','MODEL-A','2kW','2026-01-01','甲')"); old.close();
  const s = makeStore(open(f)); A.deepEqual(s.snapshot().machines.map(m => [m.serial, m.options]), [['A-1', {}]]); A.deepEqual(s.bom.models(), []); s.sql.close(); fs.rmSync(dir, { recursive: true });
});
test('空の状態からも始められる', () => { const s = makeStore(open(':memory:'), { today: () => '2026-12-22' }); s.seed('u', sample, false, bom); A.equal(s.snapshot().machines.length, 0); A.equal(s.snapshot().positions.length, sample.positions.length); A.deepEqual(s.bom.models(), []); });
