// 業務の処理。書き込みはすべて1つのトランザクションの中で行い、操作記録を残す
const K = require('./logic.js');
const crypto = require('node:crypto');

class Err extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra || {}; } }
const bad = (m, x) => { throw new Err(400, m, x); };
const conflict = (m, x) => { throw new Err(409, m, x); };
const missing = m => { throw new Err(404, m); };
const str = (v, name, max = 100, need = true) => { const s = String(v ?? '').trim(); if (need && !s) bad(name + 'を入力してください'); if (s.length > max) bad(name + 'は' + max + '文字までです'); return s; };
const int = (v, name, min = 0, max = 99999) => { if (typeof v === 'string' && v.trim() === '') v = NaN; const n = Number(v); if (!Number.isInteger(n) || n < min || n > max) bad(`${name}は${min}以上の整数で入力してください`); return n; };
const date = (v, name) => { if (!K.isDate(v)) bad(name + 'を正しい日付で入力してください'); return v; };
const code = (v, name) => { const s = str(v, name, 40).toUpperCase(); if (!/^[A-Z0-9][A-Z0-9._\/-]*$/.test(s)) bad(name + 'は半角の英数字とハイフンで入力してください'); return s; };

function makeStore(sql, { today, now } = {}) {
  now = now || (() => new Date().toISOString());
  today = today || (() => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date()));
  const cache = new Map();
  let Z; // 知筑との連携（最後に組み立てる）
  const q = s => { let p = cache.get(s); if (!p) cache.set(s, p = sql.prepare(s)); return p; };
  const all = (s, ...a) => q(s).all(...a), get = (s, ...a) => q(s).get(...a), run = (s, ...a) => q(s).run(...a);
  let depth = 0;
  function tx(fn) {
    if (depth) return fn();
    sql.exec('BEGIN IMMEDIATE'); depth++;
    try { const r = fn(); sql.exec('COMMIT'); return r; } catch (e) { sql.exec('ROLLBACK'); throw e; } finally { depth--; }
  }
  const log = (who, action, target, detail = '') => run('INSERT INTO audit(at,who,action,target,detail) VALUES(?,?,?,?,?)', now(), who, action, String(target), typeof detail === 'string' ? detail : JSON.stringify(detail));
  const setting = (k, d = '') => (get('SELECT value FROM settings WHERE key=?', k) || { value: d }).value;
  const setSetting = (k, v) => run('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', k, String(v));
  const stale = r => { if (!r.changes) conflict('ほかの人が先に更新しました。画面を開き直してください。'); };

  const partOut = p => ({ partNo: p.partNo, name: p.name, category: p.category, spec: p.spec, leadDays: p.leadDays, ...(p.discontinued ? { discontinued: true } : {}), ...(p.successor ? { successor: p.successor } : {}), ...(p.consumable ? { consumable: true } : {}), ...(p.includes !== '[]' ? { includes: JSON.parse(p.includes) } : {}), reorderPoint: p.reorderPoint, version: p.version });

  // 計算に渡すデータ一式。exceptCase の引当は「使える分」に戻して数える
  function snapshot(exceptCase = 0) {
    const items = all('SELECT * FROM config_items'), ch = Map.groupBy(all('SELECT * FROM changes'), c => c.eventId);
    const db = {
      schemaVersion: 1, notice: setting('notice'), asOf: today(),
      policy: { shipFrom: setting('shipFrom'), transferDays: Number(setting('transferDays', '1')) },
      closedDays: all('SELECT date FROM closed_days ORDER BY date').map(d => d.date),
      sites: all('SELECT code,name FROM sites ORDER BY rowid').map(x => ({ ...x })),
      models: all('SELECT code,name FROM models ORDER BY code').map(x => ({ ...x })),
      positions: all('SELECT code,name,category,grp AS "group",parent FROM positions ORDER BY sort').map(x => ({ ...x })),
      parts: all('SELECT * FROM parts ORDER BY partNo').map(partOut),
      configs: all('SELECT * FROM configs ORDER BY model,length(power),power').map(c => ({ id: c.id, model: c.model, power: c.power, version: c.version, ...(c.note ? { note: c.note } : {}), items: items.filter(i => i.configId === c.id).map(i => ({ position: i.position, partNo: i.partNo, qty: i.qty })) })),
      machines: all('SELECT * FROM machines ORDER BY serial').map(x => ({ ...x, options: JSON.parse(x.options) })),
      events: all('SELECT * FROM events WHERE voidedAt IS NULL ORDER BY date,id').map(e => ({ id: e.id, serial: e.serial, date: e.date, type: e.type, title: e.title, note: e.note, source: e.source, power: e.power, caseId: e.caseId, by: e.createdBy, changes: (ch.get(e.id) || []).map(c => ({ position: c.position, from: null, to: c.partNo, qty: c.qty })) })),
      inventory: all(`SELECT s.partNo,s.site,s.onHand,COALESCE((SELECT SUM(qty) FROM reservations r WHERE r.partNo=s.partNo AND r.site=s.site AND r.caseId IS NOT ?),0) AS reserved FROM stock s ORDER BY s.partNo,s.site`, exceptCase).map(x => ({ ...x })),
      inbound: all(`SELECT o.id,o.partNo,o.site,o.qty-o.received AS qty,o.date,COALESCE((SELECT SUM(qty) FROM reservations r WHERE r.orderId=o.id AND r.caseId IS NOT ?),0) AS allocated FROM orders o WHERE o.status='open' ORDER BY o.date,o.id`, exceptCase).map(o => ({ ...o, id: 'PO-' + o.id, orderId: o.id })),
    };
    const state = {};
    for (const e of db.events) for (const c of e.changes) { const k = e.serial + '|' + c.position; c.from = state[k] ?? null; state[k] = c.to; }
    for (const m of db.machines) m.currentPower = K.powerAt(db, m.serial) || m.power;
    return db;
  }
  function installedView(db = snapshot()) {
    const pos = Object.fromEntries(db.positions.map(p => [p.code, p.name])), part = Object.fromEntries(db.parts.map(p => [p.partNo, p.name]));
    return { schemaVersion: 1, notice: db.notice, asOf: db.asOf, machines: db.machines.map(m => {
      const ship = Object.fromEntries(K.shippedConfig(db, m.serial).map(i => [i.position, i.partNo]));
      return { ...m, installed: K.installedAt(db, m.serial).map(i => ({ ...i, positionName: pos[i.position], partName: part[i.partNo] || '未確認', shippedPartNo: ship[i.position] ?? null })) };
    }) };
  }

  // ---- 在庫 ----
  const avail = (partNo, site) => { const r = get('SELECT s.onHand-COALESCE((SELECT SUM(qty) FROM reservations r WHERE r.partNo=s.partNo AND r.site=s.site),0) AS n FROM stock s WHERE partNo=? AND site=?', partNo, site); return r ? r.n : 0; };
  const needPart = p => get('SELECT * FROM parts WHERE partNo=?', String(p ?? '')) || (p ? missing('品番がありません：' + p) : bad('品番を選んでください'));
  const needSite = s => get('SELECT * FROM sites WHERE code=?', String(s ?? '')) || bad('拠点を選んでください');
  function move(who, partNo, site, qty, kind, ref = {}, note = '') {
    run('INSERT INTO stock(partNo,site,onHand) VALUES(?,?,0) ON CONFLICT DO NOTHING', partNo, site);
    const cur = get('SELECT onHand FROM stock WHERE partNo=? AND site=?', partNo, site).onHand;
    if (cur + qty < 0) conflict(`${partNo} の在庫が足りません（現在 ${cur}）`);
    run('UPDATE stock SET onHand=onHand+? WHERE partNo=? AND site=?', qty, partNo, site);
    run('INSERT INTO moves(partNo,site,qty,kind,eventId,orderId,caseId,note,by,at) VALUES(?,?,?,?,?,?,?,?,?,?)', partNo, site, qty, kind, ref.eventId ?? null, ref.orderId ?? null, ref.caseId ?? null, note, who, now());
  }
  // 履歴の登録で使った部品。知筑と連携中は在庫を直接減らさず、知筑での出庫を待つ
  const consume = (who, partNo, site, qty, ref, note) => Z.linked() ? Z.use(ref.eventId, partNo, site, qty) : move(who, partNo, site, -qty, 'issue', ref, note);
  function stockMove(who, b) {
    Z.guard('在庫の変更');
    return tx(() => {
      const p = needPart(b.partNo).partNo, site = needSite(b.site), note = str(b.note, '理由', 200, b.kind !== 'receipt' && b.kind !== 'transfer');
      if (b.kind === 'adjust') {
        const count = int(b.qty, '数えた数'), cur = (get('SELECT onHand FROM stock WHERE partNo=? AND site=?', p, site.code) || { onHand: 0 }).onHand;
        const held = cur - avail(p, site.code);
        if (count < held) conflict(`引当済みが ${held} あります。先に案件の引当を外してください。`);
        if (count !== cur) move(who, p, site.code, count - cur, 'adjust', {}, note);
      } else {
        const n = int(b.qty, '数量', 1);
        if (b.kind === 'receipt') move(who, p, site.code, n, 'receipt', {}, note);
        else if (b.kind === 'issue' || b.kind === 'transfer') {
          if (avail(p, site.code) < n) conflict(`${site.name}で使える在庫は ${avail(p, site.code)} です`);
          if (b.kind === 'transfer') { const to = needSite(b.toSite); if (to.code === site.code) bad('移動先は別の拠点を選んでください'); move(who, p, site.code, -n, 'transfer', {}, note); move(who, p, to.code, n, 'transfer', {}, note); }
          else move(who, p, site.code, -n, 'issue', {}, note);
        } else bad('在庫操作の種類が正しくありません');
      }
      log(who, '在庫：' + ({ adjust: '棚卸', receipt: '入庫', issue: '出庫', transfer: '移動' })[b.kind], p, { site: b.site, toSite: b.toSite, qty: b.qty, note });
    });
  }

  // ---- 発注・入荷 ----
  function addOrder(who, b) {
    Z.guard('発注の登録');
    return tx(() => {
      const p = needPart(b.partNo); if (p.discontinued) conflict('生産終了品のため発注できません');
      const id = Number(run('INSERT INTO orders(partNo,site,qty,date,supplier,note,createdBy,createdAt) VALUES(?,?,?,?,?,?,?,?)', p.partNo, needSite(b.site).code, int(b.qty, '数量', 1), date(b.date, '入荷予定日'), str(b.supplier, '仕入先', 100, false), str(b.note, 'メモ', 300, false), who, now()).lastInsertRowid);
      log(who, '発注を登録', 'PO-' + id, { partNo: p.partNo, qty: b.qty, date: b.date });
      return { id };
    });
  }
  const needOrder = id => { const o = get('SELECT * FROM orders WHERE id=?', Number(id)) || missing('発注がありません'); if (o.status !== 'open') conflict('この発注はすでに終わっています'); return o; };
  function editOrder(who, id, b) {
    Z.guard('発注の変更');
    return tx(() => {
      const o = needOrder(id), n = int(b.qty, '数量', Math.max(1, o.received)), held = (get('SELECT SUM(qty) n FROM reservations WHERE orderId=?', o.id).n || 0);
      if (n - o.received < held) conflict(`案件に ${held} 引き当てているため、これより減らせません`);
      stale(run("UPDATE orders SET qty=?,date=?,supplier=?,note=?,status=CASE WHEN received=? THEN 'done' ELSE 'open' END,version=version+1 WHERE id=? AND version=?", n, date(b.date, '入荷予定日'), str(b.supplier, '仕入先', 100, false), str(b.note, 'メモ', 300, false), n, o.id, Number(b.version)));
      log(who, '発注を変更', 'PO-' + o.id, { from: { qty: o.qty, date: o.date }, to: { qty: n, date: b.date } });
    });
  }
  function receiveOrder(who, id, b) {
    Z.guard('入荷の登録');
    return tx(() => {
      const o = needOrder(id), n = int(b.qty, '入荷数', 1);
      if (Number(b.version) !== o.version) conflict('ほかの人が先に更新しました。画面を開き直してください。');
      if (n > o.qty - o.received) bad(`残りは ${o.qty - o.received} です`);
      move(who, o.partNo, o.site, n, 'receipt', { orderId: o.id }, 'PO-' + o.id);
      let rest = n;
      for (const r of all('SELECT * FROM reservations WHERE orderId=? ORDER BY id', o.id)) {
        const t = Math.min(rest, r.qty); if (!t) break; rest -= t;
        if (t === r.qty) run('DELETE FROM reservations WHERE id=?', r.id); else run('UPDATE reservations SET qty=qty-? WHERE id=?', t, r.id);
        run('INSERT INTO reservations(caseId,partNo,site,qty,note) VALUES(?,?,?,?,?)', r.caseId, r.partNo, o.site, t, r.note);
      }
      run("UPDATE orders SET received=received+?,version=version+1,status=CASE WHEN received+?=qty THEN 'done' ELSE 'open' END WHERE id=?", n, n, o.id);
      log(who, '入荷', 'PO-' + o.id, { partNo: o.partNo, qty: n });
    });
  }
  function cancelOrder(who, id, b) {
    Z.guard('発注の取消');
    return tx(() => {
      const o = needOrder(id);
      if (get('SELECT 1 x FROM reservations WHERE orderId=?', o.id)) conflict('案件に引き当てています。先に案件の引当を外してください。');
      stale(run("UPDATE orders SET status='cancelled',version=version+1 WHERE id=? AND version=?", o.id, Number(b.version)));
      log(who, '発注を取消', 'PO-' + o.id);
    });
  }

  // ---- 号機と履歴 ----
  function writeEvent(who, ev) {
    const id = Number(run('INSERT INTO events(serial,date,type,title,note,source,power,caseId,externalId,externalBody,createdBy,createdAt) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ev.serial, ev.date, ev.type, ev.title, ev.note || '', ev.source || '', ev.power ?? null, ev.caseId ?? null, ev.externalId ?? null, ev.externalBody ?? null, who, now()).lastInsertRowid);
    for (const c of ev.changes) run('INSERT INTO changes VALUES(?,?,?,?)', id, c.position, c.to ?? null, c.qty);
    return id;
  }
  function addMachine(who, b) {
    Z.guard('号機の登録');
    return tx(() => {
      const serial = code(b.serial, '号機番号'), d = date(b.shippedOn, '出荷日');
      if (get('SELECT 1 x FROM machines WHERE serial=?', serial)) conflict('この号機番号はすでにあります');
      const cfg = get('SELECT * FROM configs WHERE model=? AND power=?', String(b.model), String(b.power)) || bad('機種と出力の標準構成がありません');
      if (d > today()) bad('出荷日は今日までの日付にしてください');
      run('INSERT INTO machines(serial,model,power,shippedOn,customer,area,note) VALUES(?,?,?,?,?,?,?)', serial, cfg.model, cfg.power, d, str(b.customer, 'お客様名'), str(b.area, '地域', 50, false), str(b.note, 'メモ', 500, false));
      const over = new Map((b.changes || []).map(c => [c.position, c]));
      const changes = all('SELECT position,partNo,qty FROM config_items WHERE configId=?', cfg.id).map(i => over.has(i.position) ? { position: i.position, to: over.get(i.position).to, qty: Number(over.get(i.position).qty) } : { position: i.position, to: i.partNo, qty: i.qty });
      const ev = { serial, date: d, type: 'ship', title: '出荷', source: '出荷時の登録', power: cfg.power, changes };
      const e = K.validateEvent(snapshot(), ev); if (e.length) bad(e[0], { details: e });
      writeEvent(who, ev); log(who, '号機を登録', serial, { model: cfg.model, power: cfg.power, shippedOn: d });
      return { serial };
    });
  }
  function editMachine(who, serial, b) {
    return tx(() => {
      const m = get('SELECT * FROM machines WHERE serial=?', serial) || missing('号機がありません');
      const v = { customer: str(b.customer, 'お客様名'), area: str(b.area, '地域', 50, false), note: str(b.note, 'メモ', 500, false) };
      if (v.customer !== m.customer || v.area !== m.area) Z.guard('お客様名と地域の変更');
      stale(run('UPDATE machines SET customer=?,area=?,note=?,version=version+1 WHERE serial=? AND version=?', v.customer, v.area, v.note, serial, Number(b.version)));
      log(who, '号機を変更', serial, { from: { customer: m.customer, area: m.area, note: m.note }, to: v });
    });
  }
  const TITLE = { replace: 'を交換', confirm: 'の品番を現物で確認', unknown: 'の品番が不明と判明' };
  function addEvent(who, b, ext) {
    return tx(() => {
      if (!TITLE[b.type]) bad('記録の種類が正しくありません');
      const db = snapshot(), serial = String(b.serial || '');
      const ev = { serial, date: b.date, type: b.type, note: str(b.note, 'メモ', 1000, false), source: str(b.source, '記録元', 200, false), externalId: ext && ext.id, externalBody: ext && ext.body,
        changes: (Array.isArray(b.changes) ? b.changes : []).map(c => ({ position: c.position, to: b.type === 'unknown' ? null : c.to, qty: Number(c.qty) })) };
      const e = K.validateEvent(db, ev); if (e.length) bad(e[0], { details: e });
      const now0 = Object.fromEntries(K.installedAt(db, serial).map(i => [i.position, i.partNo]));
      if (ext) for (const c of b.changes) if ((c.from ?? null) !== (now0[c.position] ?? null)) conflict('現在の品番と「交換前」の品番が違います', { current: Object.fromEntries(b.changes.map(x => [x.position, now0[x.position] ?? null])) });
      ev.title = str(b.title, '件名', 200, false) || ev.changes.map(c => db.positions.find(p => p.code === c.position).name).join('・') + TITLE[b.type];
      const id = writeEvent(who, ev);
      if (b.site) {
        if (b.type !== 'replace') bad('在庫を使えるのは交換の登録だけです');
        const site = needSite(b.site);
        for (const c of ev.changes) {
          if (avail(c.to, site.code) < c.qty) conflict(`${site.name}で使える ${c.to} は ${avail(c.to, site.code)} です`);
          consume(who, c.to, site.code, c.qty, { eventId: id }, serial);
        }
      }
      log(who, '履歴を登録', serial, { id, title: ev.title, changes: ev.changes });
      return { id };
    });
  }
  function externalEvent(who, b) {
    const id = str(b.externalId, 'externalId', 200);
    const { externalId, ...rest } = b;
    const body = crypto.createHash('sha256').update(JSON.stringify([b.serial, b.date, b.type, b.site ?? null, (Array.isArray(b.changes) ? b.changes : []).map(c => [c?.position, c?.from ?? null, c?.to, c?.qty])])).digest('hex');
    return tx(() => {
      const old = get('SELECT id,externalBody FROM events WHERE externalId=?', id);
      if (old) { if (old.externalBody !== body) conflict('同じ externalId で内容の違う登録があります', { id: old.id }); return { id: old.id, repeated: true }; }
      return addEvent(who, { ...rest, type: b.type || 'replace' }, { id, body });
    });
  }
  function voidEvent(who, id, b) {
    return tx(() => {
      const e = get('SELECT * FROM events WHERE id=?', Number(id)) || missing('履歴がありません');
      if (e.voidedAt) conflict('すでに取り消されています');
      if (e.type === 'ship') conflict('出荷時の記録は取り消せません');
      if (e.externalId?.startsWith('zhizhu:')) Z.guard('知筑のサービス記録の取消');
      const reason = str(b.reason, '取り消す理由', 300);
      run('UPDATE events SET voidedBy=?,voidedAt=?,voidReason=? WHERE id=?', who, now(), reason, e.id);
      if (e.caseId && get("SELECT 1 x FROM cases WHERE serial=? AND status='open'", e.serial)) conflict('この号機には進行中の別の案件があります。先にそちらを終えてください。');
      for (const u of Z.undo(e.id)) if (e.caseId) run('INSERT INTO reservations(caseId,partNo,site,qty) VALUES(?,?,?,?)', e.caseId, u.partNo, u.site, u.qty);
      if (!Z.linked()) for (const m of all("SELECT * FROM moves WHERE eventId=? AND kind='issue'", e.id)) {
        move(who, m.partNo, m.site, -m.qty, 'return', { eventId: e.id, caseId: m.caseId }, '登録の取消');
        if (e.caseId) run('INSERT INTO reservations(caseId,partNo,site,qty) VALUES(?,?,?,?)', e.caseId, m.partNo, m.site, -m.qty);
      }
      if (e.caseId) run("UPDATE cases SET status='open',closedAt=NULL,version=version+1 WHERE id=?", e.caseId);
      log(who, '履歴を取消', e.serial, { id: e.id, title: e.title, reason });
    });
  }

  // ---- アップグレード案件 ----
  function planCase(c) {
    const p = K.plan(snapshot(c.id), c.serial, c.power);
    const held = all('SELECT r.*,o.date,o.site AS osite FROM reservations r LEFT JOIN orders o ON o.id=r.orderId WHERE caseId=? ORDER BY r.id', c.id).map(x => ({ ...x }));
    const parts = p.parts.map(x => { const h = held.filter(r => r.partNo === x.partNo), n = h.reduce((s, r) => s + r.qty, 0); return { ...x, held: h, heldQty: n, inHand: h.filter(r => r.site).reduce((s, r) => s + r.qty, 0), missing: Math.max(0, x.need - n) }; });
    return { ...p, parts };
  }
  function getCase(id) {
    const c = get('SELECT * FROM cases WHERE id=?', Number(id)) || missing('案件がありません');
    const ev = get('SELECT id,date FROM events WHERE caseId=? AND voidedAt IS NULL', c.id);
    return { ...c, event: ev ? { ...ev } : null, plan: c.status === 'open' ? planCase(c) : null };
  }
  const openCase = (id, v) => { const c = get('SELECT * FROM cases WHERE id=?', Number(id)) || missing('案件がありません'); if (c.status !== 'open') conflict('この案件は終わっています'); if (v !== undefined && Number(v) !== c.version) conflict('ほかの人が先に更新しました。画面を開き直してください。'); return c; };
  function addCase(who, b) {
    return tx(() => {
      const db = snapshot(), m = db.machines.find(x => x.serial === b.serial) || missing('号機がありません');
      if (!db.configs.some(c => c.model === m.model && c.power === b.power)) bad('目標の構成がありません');
      if (get("SELECT 1 x FROM cases WHERE serial=? AND status='open'", m.serial)) conflict('この号機には進行中の案件があります');
      if (K.plan(db, m.serial, b.power).nothing) conflict('すでにこの出力の構成です');
      const id = Number(run("INSERT INTO cases(serial,power,status,dueDate,note,createdBy,createdAt) VALUES(?,?,'open',?,?,?,?)", m.serial, b.power, b.dueDate ? date(b.dueDate, '希望日') : null, str(b.note, 'メモ', 1000, false), who, now()).lastInsertRowid);
      log(who, '案件を作成', id, { serial: m.serial, power: b.power });
      return { id };
    });
  }
  const bump = id => run('UPDATE cases SET version=version+1 WHERE id=?', id);
  function editCase(who, id, b) { return tx(() => { const c = openCase(id, b.version); run('UPDATE cases SET dueDate=?,note=? WHERE id=?', b.dueDate ? date(b.dueDate, '希望日') : null, str(b.note, 'メモ', 1000, false), c.id); bump(c.id); log(who, '案件を変更', c.id); }); }
  // いま必要な部品を、在庫と発注済みの入荷から引き当て直す
  function reserveCase(who, id, b) {
    return tx(() => {
      const c = openCase(id, b.version); run('DELETE FROM reservations WHERE caseId=?', c.id);
      for (const p of planCase(c).parts) for (const l of p.lines) {
        if (l.kind === 'stock' || l.kind === 'transfer') run('INSERT INTO reservations(caseId,partNo,site,qty) VALUES(?,?,?,?)', c.id, p.partNo, l.site, l.qty);
        if (l.kind === 'inbound') run('INSERT INTO reservations(caseId,partNo,orderId,qty) VALUES(?,?,?,?)', c.id, p.partNo, Number(l.ref.slice(3)), l.qty);
      }
      bump(c.id); log(who, '案件の部品を引当', c.id);
    });
  }
  function releaseCase(who, id, b) { return tx(() => { const c = openCase(id, b.version); run('DELETE FROM reservations WHERE caseId=?', c.id); bump(c.id); log(who, '案件の引当を解除', c.id); }); }
  function orderForCase(who, id, b) {
    return tx(() => {
      const c = openCase(id, b.version), p = planCase(c).parts.find(x => x.partNo === b.partNo);
      if (!p || !p.missing) conflict('不足していない部品です');
      const qty = int(b.qty, '数量', p.missing), o = addOrder(who, { ...b, qty, note: `案件 ${c.id}` });
      run('INSERT INTO reservations(caseId,partNo,orderId,qty) VALUES(?,?,?,?)', c.id, p.partNo, o.id, p.missing); bump(c.id);
      return o;
    });
  }
  function completeCase(who, id, b) {
    return tx(() => {
      const c = openCase(id, b.version), db = snapshot(c.id), p = planCase(c);
      if (p.checks.length) conflict('現物確認が終わっていない部位があります：' + p.checks.map(r => db.positions.find(x => x.code === r.position).name).join('、'));
      const cfg = db.configs.find(x => x.model === p.model && x.power === c.power);
      const changes = p.rows.filter(r => r.result !== 'keep').map(r => ({ position: r.position, to: r.order || K.orderable(db, r.target), qty: r.qty }));
      const ev = { serial: c.serial, date: b.date, type: 'upgrade', title: `${c.power}へアップグレード`, note: str(b.note, 'メモ', 1000, false), source: `案件 ${c.id}`, power: cfg.power, caseId: c.id, changes };
      if (changes.length) { const e = K.validateEvent(db, ev); if (e.length) bad(e[0], { details: e }); }
      else conflict('替える部品がありません。案件を中止してください。');
      const lack = p.parts.filter(x => x.inHand < x.need);
      if (lack.length) conflict('手元にそろっていない部品があります：' + lack.map(x => x.partNo).join('、'));
      const evId = writeEvent(who, ev);
      for (const x of p.parts) { let n = x.need; for (const h of x.held.filter(r => r.site)) { const t = Math.min(n, h.qty); if (t) { consume(who, x.partNo, h.site, t, { eventId: evId, caseId: c.id }, c.serial); n -= t; } } }
      run('DELETE FROM reservations WHERE caseId=?', c.id);
      run("UPDATE cases SET status='done',closedAt=?,version=version+1 WHERE id=?", now(), c.id);
      log(who, '案件を完了', c.id, { serial: c.serial, eventId: evId });
      return { eventId: evId };
    });
  }
  function cancelCase(who, id, b) { return tx(() => { const c = openCase(id, b.version); run('DELETE FROM reservations WHERE caseId=?', c.id); run("UPDATE cases SET status='cancelled',closedAt=?,version=version+1 WHERE id=?", now(), c.id); log(who, '案件を中止', c.id, str(b.reason, '中止の理由', 300)); }); }

  // ---- マスター ----
  function savePart(who, b, isNew) {
    Z.guard('部品マスターの変更');
    return tx(() => {
      const partNo = isNew ? code(b.partNo, '品番') : needPart(b.partNo).partNo;
      const cat = String(b.category); if (!get('SELECT 1 x FROM positions WHERE category=?', cat)) bad('部品の種類を選んでください');
      if (!isNew && needPart(partNo).category !== cat && get('SELECT 1 x FROM changes WHERE partNo=? UNION SELECT 1 FROM config_items WHERE partNo=?', partNo, partNo)) conflict('使われている部品の種類は変えられません');
      const suc = b.successor ? needPart(b.successor) : null;
      if (suc) { if (suc.category !== cat) bad('後継・代替品は同じ種類の部品にしてください'); const seen = new Set([partNo]); for (let x = suc; x; x = x.successor && get('SELECT * FROM parts WHERE partNo=?', x.successor)) { if (seen.has(x.partNo)) bad('後継・代替品のつながりが循環しています'); seen.add(x.partNo); } }
      const inc = [...new Set(b.includes || [])]; for (const i of inc) if (!get('SELECT 1 x FROM positions p JOIN positions par ON par.code=p.parent WHERE p.code=? AND par.category=?', i, cat)) bad('付属する部位の指定が正しくありません');
      const v = [str(b.name, '品名'), cat, str(b.spec, '仕様', 200, false), b.leadDays === '' || b.leadDays == null ? null : int(b.leadDays, '調達日数', 0, 999), b.discontinued ? 1 : 0, suc ? suc.partNo : null, b.consumable ? 1 : 0, JSON.stringify(inc), int(b.reorderPoint || 0, '補充の目安')];
      if (isNew) { if (get('SELECT 1 x FROM parts WHERE partNo=?', partNo)) conflict('この品番はすでにあります'); run('INSERT INTO parts(name,category,spec,leadDays,discontinued,successor,consumable,includes,reorderPoint,partNo) VALUES(?,?,?,?,?,?,?,?,?,?)', ...v, partNo); for (const s of all('SELECT code FROM sites')) run('INSERT INTO stock VALUES(?,?,0)', partNo, s.code); }
      else stale(run('UPDATE parts SET name=?,category=?,spec=?,leadDays=?,discontinued=?,successor=?,consumable=?,includes=?,reorderPoint=?,version=version+1 WHERE partNo=? AND version=?', ...v, partNo, Number(b.version)));
      log(who, isNew ? '部品を登録' : '部品を変更', partNo, { name: b.name, leadDays: b.leadDays, discontinued: !!b.discontinued, successor: b.successor });
      return { partNo };
    });
  }
  function saveConfig(who, b) {
    Z.guard('標準構成（部品表）の変更');
    return tx(() => {
      const model = code(b.model, '機種'), power = str(b.power, '出力', 20).replace(/\s/g, '');
      if (/^\d/.test(power) && !/^\d+(\.\d+)?kW$/.test(power)) bad('出力は「6kW」の形で入力してください');
      run('INSERT INTO models(code) VALUES(?) ON CONFLICT DO NOTHING', model);
      const items = Array.isArray(b.items) ? b.items : []; if (!items.length) bad('構成に部品がありません');
      const seen = new Set();
      for (const i of items) { const pos = get('SELECT * FROM positions WHERE code=?', i.position) || bad('部位が正しくありません'); if (seen.has(i.position)) bad(pos.name + 'が二重に入っています'); seen.add(i.position); if (needPart(i.partNo).category !== pos.category) bad(`${pos.name}に ${i.partNo} は付きません`); int(i.qty, pos.name + 'の数量', 1, 999); }
      let c = get('SELECT * FROM configs WHERE model=? AND power=?', model, power);
      if (c) { if (b.version === undefined) conflict('この機種と出力の構成はすでにあります'); stale(run('UPDATE configs SET version=version+1 WHERE id=? AND version=?', c.id, Number(b.version))); run('DELETE FROM config_items WHERE configId=?', c.id); }
      else c = { id: Number(run('INSERT INTO configs(model,power) VALUES(?,?)', model, power).lastInsertRowid) };
      for (const i of items) run('INSERT INTO config_items VALUES(?,?,?,?)', c.id, i.position, i.partNo, Number(i.qty));
      log(who, '標準構成を保存', model + ' ' + power, { items: items.length });
      return { id: c.id };
    });
  }
  function savePosition(who, b) {
    return tx(() => {
      const c = code(b.code, '部位コード'), old = get('SELECT * FROM positions WHERE code=?', c), par = b.parent ? get('SELECT * FROM positions WHERE code=?', b.parent) || bad('親の部位がありません') : null;
      if (par && (par.code === c || par.parent)) bad('親にできるのは、ほかの部位に付属していない部位だけです');
      const cat = code(b.category, '種類コード').toLowerCase();
      if (old && old.category !== cat && get('SELECT 1 x FROM changes WHERE position=? UNION SELECT 1 FROM config_items WHERE position=?', c, c)) conflict('使われている部位の種類は変えられません');
      run('INSERT INTO positions(code,name,category,grp,parent,sort) VALUES(?,?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name,category=excluded.category,grp=excluded.grp,parent=excluded.parent', c, str(b.name, '部位名'), cat, str(b.group, 'グループ'), par ? par.code : null, (get('SELECT MAX(sort) n FROM positions').n || 0) + 1);
      log(who, '部位を保存', c, { name: b.name });
    });
  }
  function saveSettings(who, b) {
    if (b.addSite || (b.transferDays !== undefined && Number(b.transferDays) !== Number(setting('transferDays')))) Z.guard('拠点と移動日数の変更');
    return tx(() => {
      if (b.shipFrom !== undefined) setSetting('shipFrom', needSite(b.shipFrom).code);
      if (b.transferDays !== undefined) setSetting('transferDays', int(b.transferDays, '拠点間の移動日数', 0, 60));
      if (b.addSite) { const c = code(b.addSite.code, '拠点コード'); if (get('SELECT 1 x FROM sites WHERE code=?', c)) conflict('この拠点はすでにあります'); run('INSERT INTO sites VALUES(?,?)', c, str(b.addSite.name, '拠点名')); run('INSERT INTO stock(partNo,site,onHand) SELECT partNo,?,0 FROM parts', c); if (!setting('shipFrom')) setSetting('shipFrom', c); }
      if (b.closedDays) { run('DELETE FROM closed_days'); for (const d of b.closedDays) run('INSERT INTO closed_days VALUES(?,?) ON CONFLICT DO NOTHING', date(d.date, '休日'), str(d.name, '名前', 50, false)); }
      log(who, '設定を変更', Object.keys(b).join(','));
    });
  }

  // 架空サンプルか、部位だけの空の状態を入れる
  function seed(who, src, withSample, bom) {
    return tx(() => {
      if (get('SELECT 1 x FROM positions')) conflict('すでにデータがあります');
      src.positions.filter(p => !p.parent).concat(src.positions.filter(p => p.parent)).forEach(p => run('INSERT INTO positions VALUES(?,?,?,?,?,?)', p.code, p.name, p.category, p.group, p.parent, src.positions.indexOf(p)));
      for (const s of src.sites) run('INSERT INTO sites VALUES(?,?)', s.code, s.name);
      for (const d of src.closedDays) run('INSERT INTO closed_days VALUES(?,?)', d.date, d.name);
      setSetting('shipFrom', src.policy.shipFrom); setSetting('transferDays', src.policy.transferDays); setSetting('notice', withSample ? src.notice : '');
      if (withSample) {
        for (const p of src.parts) run('INSERT INTO parts(partNo,name,category,spec,leadDays,discontinued,successor,consumable,includes,reorderPoint) VALUES(?,?,?,?,?,?,?,?,?,?)', p.partNo, p.name, p.category, p.spec, p.leadDays, p.discontinued ? 1 : 0, p.successor ?? null, p.consumable ? 1 : 0, JSON.stringify(p.includes || []), p.reorderPoint || 0);
        for (const m of src.models || []) run('INSERT INTO models(code,name,options) VALUES(?,?,?)', m.code, m.name, JSON.stringify(m.options || []));
        for (const c of src.configs) { run('INSERT INTO models(code) VALUES(?) ON CONFLICT DO NOTHING', c.model); const id = run('INSERT INTO configs(model,power,note) VALUES(?,?,?)', c.model, c.power, c.note || '').lastInsertRowid; for (const i of c.items) run('INSERT INTO config_items VALUES(?,?,?,?)', id, i.position, i.partNo, i.qty); }
        for (const m of src.machines) run('INSERT INTO machines(serial,model,power,shippedOn,customer,area,options) VALUES(?,?,?,?,?,?,?)', m.serial, m.model, m.power, m.shippedOn, m.customer, m.area, JSON.stringify(m.options || {}));
        for (const e of src.events) writeEvent('サンプル', { ...e, type: e.type === 'replace' && e.changes.some(c => !c.to) ? 'unknown' : e.type, power: e.type === 'ship' ? src.machines.find(m => m.serial === e.serial).power : null });
        for (const i of src.inventory) { run('INSERT INTO stock VALUES(?,?,0)', i.partNo, i.site); if (i.onHand) move('サンプル', i.partNo, i.site, i.onHand, 'initial', {}, '架空の初期在庫'); if (i.reserved) run("INSERT INTO reservations(partNo,site,qty,note) VALUES(?,?,?,'製作中の受注で使う分（架空）')", i.partNo, i.site, i.reserved); }
        for (const o of src.inbound) { const id = run('INSERT INTO orders(id,partNo,site,qty,date,supplier,createdBy,createdAt) VALUES(?,?,?,?,?,?,?,?)', o.id, o.partNo, o.site, o.qty, o.date, o.supplier, 'サンプル', now()).lastInsertRowid; if (o.allocated) run("INSERT INTO reservations(partNo,orderId,qty,note) VALUES(?,?,?,'製作中の受注で使う分（架空）')", o.partNo, id, o.allocated); }
        if (bom) api.bom.seed(bom);
      }
      log(who, '初期データを登録', withSample ? 'サンプル' : '空');
    });
  }

  const listCases = () => all('SELECT c.*,m.customer FROM cases c JOIN machines m USING(serial) ORDER BY c.status=\'open\' DESC,c.id DESC').map(c => { const p = c.status === 'open' ? planCase(c) : null; return { ...c, ready: p && (p.parts.every(x => !x.missing) ? 'held' : 'short'), readyDate: p && p.ready, checks: p ? p.checks.length : 0 }; });
  const listOrders = () => all('SELECT o.*,COALESCE((SELECT SUM(qty) FROM reservations r WHERE r.orderId=o.id),0) held FROM orders o ORDER BY o.status=\'open\' DESC,o.date,o.id').map(x => ({ ...x }));
  const partMoves = p => all('SELECT * FROM moves WHERE partNo=? ORDER BY id DESC LIMIT 200', p).map(x => ({ ...x }));
  const partHolds = p => all('SELECT r.*,c.serial FROM reservations r LEFT JOIN cases c ON c.id=r.caseId WHERE r.partNo=?', p).map(x => ({ ...x }));
  const history = s => all('SELECT * FROM events WHERE serial=? ORDER BY date DESC,id DESC', s).map(e => ({ ...e, externalBody: undefined }));
  const auditLog = (before, text) => all("SELECT * FROM audit WHERE id<? AND (?='' OR who||action||target||detail LIKE '%'||?||'%') ORDER BY id DESC LIMIT 100", before || 1e15, text || '', text || '').map(x => ({ ...x }));
  const externalStatus = id => { const e = get('SELECT id,voidedAt,voidReason FROM events WHERE externalId=?', id) || missing('この externalId の登録はありません'); return { id: e.id, voided: !!e.voidedAt, voidReason: e.voidReason }; };

  const api = { Err, sql, all, get, run, tx, log, setting, setSetting, snapshot, installedView, stockMove, addOrder, editOrder, receiveOrder, cancelOrder, addMachine, editMachine, addEvent, externalEvent, externalStatus, voidEvent, getCase, addCase, editCase, reserveCase, releaseCase, orderForCase, completeCase, cancelCase, savePart, saveConfig, savePosition, saveSettings, seed, listCases, listOrders, partMoves, partHolds, history, auditLog, avail, today, now, str, needPart, needSite };
  api.bom = require('./bom.js')(api);
  Z = api.zhizhu = require('./zhizhu.js').makeLink(api, { Err, writeEvent });
  return api;
}
module.exports = { makeStore, Err };
