// 知筑（生産・購買）との連携。知筑の生データを号機カルテの形に直し（convert）、正本として取り込む（makeLink）。
// 機械・お客様・部品・部品表・在庫・入荷予定は知筑が正本。号機ごとの部品履歴と案件は号機カルテが持つ。
const crypto = require('node:crypto');

// 部位：コード, 名前, 種類, グループ, 親, 知筑の品名, 優先するユニット。知筑の部品表にない部位は、その機種では持たない
const POSITIONS = [
  ['NOZ', 'ノズル', 'nozzle', 'ヘッド', null, ['=P-NOZZLE']], ['HEAD', '切断ヘッド', 'head', 'ヘッド', null, ['*head']], ['HEAD-LENS-L', '下部保護レンズ', 'lens', 'ヘッド', 'HEAD', ['=P-LENS']],
  ['HEAD-CRM', 'セラミックリング', 'ceramic-ring', 'ヘッド', 'HEAD', ['=P-RING']], ['HEAD-SNS', '倣いセンサー（高さ制御）', 'height-sensor', 'ヘッド', null, ['高さ制御アンプ'], '07'], ['HEAD-SNS-CBL', '倣いセンサーケーブル', 'height-sensor-cable', 'ヘッド', null, ['中継ケーブル'], '07'],
  ['LSR-SRC', 'レーザー発振器', 'laser-source', '発振器・電源', null, ['*src']], ['LSR-FBR', '伝送ファイバー', 'fiber', '発振器・電源', null, ['=P-FIBER']], ['PWR-MCB', '主幹ブレーカ', 'main-breaker', '発振器・電源', null, ['ブレーカー'], '07'],
  ['CHL-UNIT', 'チラー', 'chiller', 'チラー', null, ['*chl']], ['CHL-TEMP', '水温センサー', 'water-temp-sensor', 'チラー', 'CHL-UNIT', ['水温センサー'], '06'], ['CHL-FLOW', '流量計', 'flow-switch', 'チラー', null, ['流量計'], '08'], ['CHL-FLT', '冷却水フィルター', 'water-filter', 'チラー', null, ['冷却水フィルター', '=P-WFILTER'], '06'],
  ['SRV-AMP-X', 'X軸サーボアンプ', 'servo-amp', '駆動', null, ['サーボアンプ'], '02'], ['SRV-AMP-Y', 'Y軸サーボアンプ', 'servo-amp', '駆動', null, ['サーボアンプ'], '03'], ['SRV-AMP-Z', 'Z軸サーボアンプ', 'servo-amp', '駆動', null, ['サーボアンプ'], '04'],
  ['SRV-MTR-X', 'X軸サーボモーター', 'servo-motor', '駆動', null, ['ACサーボモーター'], '02'], ['SRV-MTR-Y', 'Y軸サーボモーター', 'servo-motor', '駆動', null, ['ACサーボモーター'], '03'], ['SRV-MTR-Z', 'Z軸サーボモーター', 'servo-motor', '駆動', null, ['ACサーボモーター'], '04'], ['AXS-LG', 'リニアガイド', 'linear-guide', '駆動', null, ['リニアガイド'], '02'],
  ['DST-FLT', '集塵機フィルター', 'air-filter', '集塵機', null, ['エアフィルター'], '10'], ['DST-FAN', '集塵機送風機', 'fan', '集塵機', null, ['ファン'], '10'],
  ['GAS-REG', 'アシストガスレギュレーター', 'gas-regulator', 'ガス・安全・制御', null, ['レギュレーター'], '08'], ['GAS-PRS', 'アシストガス圧力スイッチ', 'gas-pressure-sensor', 'ガス・安全・制御', null, ['圧力スイッチ'], '08'], ['GAS-FLT', 'エアフィルター', 'air-filter', 'ガス・安全・制御', null, ['エアフィルター'], '08'],
  ['SAF-DOOR', '扉インターロックスイッチ', 'door-switch', 'ガス・安全・制御', null, ['リミットスイッチ'], '07'], ['CTL-PC', '制御装置（PC・CNC）', 'control-pc', 'ガス・安全・制御', null, ['CNC制御装置', 'PLC', 'I/Oユニット'], '07'], ['CTL-FAN', '制御盤ファン', 'fan', 'ガス・安全・制御', null, ['ファン'], '07'],
  ['ROL-TOP', '上ロール軸', 'top-roll', 'ロール・油圧', null, []], ['ROL-BRG', 'ロール軸受', 'roll-bearing', 'ロール・油圧', null, ['深溝玉軸受'], '03'],
  ['HYD-PMP', '油圧ポンプ', 'hyd-pump', 'ロール・油圧', null, ['油圧ポンプ'], '04'], ['HYD-SEL', 'オイルシール', 'oil-seal', 'ロール・油圧', null, ['オイルシール'], '04'], ['HYD-HOS', '油圧ホース', 'hyd-hose', 'ロール・油圧', null, ['油圧ホース'], '04'], ['HYD-FLT', '油圧フィルター', 'hyd-filter', 'ロール・油圧', null, ['油圧フィルター'], '04'],
].map(([code, name, category, group, parent, words, unit]) => ({ code, name, category, group, parent, words, unit }));
const WHERE = [['P-LENS', 'HEAD-LENS-L'], ['P-NOZZLE', 'NOZ'], ['P-RING', 'HEAD-CRM'], ['P-WFILTER', 'CHL-FLT'], ['P-AFILTER', 'GAS-FLT'], ['P-FAN', 'CTL-FAN'], ['P-GUIDE', 'AXS-LG'], ['P-BEARING', 'ROL-BRG']];
const HY = { オイルシール: 'HYD-SEL', 油圧ホース: 'HYD-HOS', 油圧フィルター: 'HYD-FLT' };
const KIND = { buy: '購入品', make: '加工品', assy: '組立品' };
const rollPos = c => ['ROL-', 'HYD-'].some(x => c.startsWith(x)), common = ['PWR-MCB', 'CTL-PC', 'CTL-FAN', 'SAF-DOOR'];

// raw：知筑が送る形。{ v, tenant, company, asOf, transferDays, sites, parts, models, boms, orders, stock, pos, machines, services }
function convert(raw) {
  const P = new Map(raw.parts.map(p => [p.part_no, p])), type = Object.fromEntries(raw.models.map(m => [m.code, m.type])), skipped = [];
  const boms = Object.fromEntries(raw.boms.map(b => [b.model, b.lines]));
  const powers = m => (m.options.find(o => o.group === '出力') || {}).choices || (m.type === 'roll' ? ['手動', 'NC'] : ['6kW']);
  const unitOf = l => l.parent.split('-').slice(2).join('-').replace(/-1$/, ''), nameOf = n => P.get(n)?.name || '';
  function find(model, p, power) {
    const bom = boms[model] || [];
    for (const w of p.words) {
      if (w[0] === '=') { if (P.has(w.slice(1))) return w.slice(1); continue; }
      if (w[0] === '*') { const pre = { head: 'P-HEAD-', src: 'P-LASER-', chl: 'P-CHILLER-' }[w.slice(1)]; return bom.find(l => l.child.startsWith(pre) && (!l.option || l.option === '出力=' + power))?.child; }
      const hit = bom.filter(l => nameOf(l.child).startsWith(w) && (!l.option || l.option === '制御=' + power)), got = hit.find(l => l.option) || hit.find(l => unitOf(l) === p.unit || (p.unit === '07' && type[model] === 'roll' && unitOf(l) === '06')) || hit[0];
      if (got) return got.child;
    }
  }
  const configs = raw.models.filter(m => boms[m.code]?.length).flatMap(m => powers(m).map(power => ({ model: m.code, power, items: POSITIONS.filter(p => m.type === 'roll' ? (rollPos(p.code) && p.code !== 'ROL-TOP') || common.includes(p.code) : !rollPos(p.code)).map(p => ({ position: p.code, partNo: find(m.code, p, power), qty: 1 })).filter(i => i.partNo && P.has(i.partNo)) }))).filter(c => c.items.length);
  const cfg = (m, p) => configs.find(c => c.model === m && c.power === p);

  const machines = raw.machines.map(m => ({ serial: m.serial, model: m.model, power: m.options.出力 || m.options.制御 || '6kW', shippedOn: m.shipped, customer: m.customer, area: m.area || '', options: m.options }))
    .filter(m => { const why = !/^\d{4}-\d\d-\d\d$/.test(m.shippedOn || '') ? '出荷日がない' : !cfg(m.model, m.power) ? `標準構成（${m.model} ${m.power}）がない` : ''; if (why) skipped.push({ serial: m.serial, why }); return !why; });
  const M = Object.fromEntries(machines.map(m => [m.serial, m])), events = [];
  for (const m of machines) { const top = m.options.上ロール && 'MF-' + m.options.上ロール; events.push({ serial: m.serial, date: m.shippedOn, type: 'ship', title: '出荷', source: '知筑の出荷記録', changes: [...cfg(m.model, m.power).items.map(i => ({ position: i.position, to: i.partNo, qty: i.qty })), ...(P.has(top) ? [{ position: 'ROL-TOP', to: top, qty: 1 }] : [])] }); }
  let swapped = 0; const twice = new Set();
  for (const s of [...raw.services].sort((a, b) => a.date.localeCompare(b.date))) {
    const m = M[s.serial]; if (!m || s.date < m.shippedOn) continue;
    const items = cfg(m.model, m.power).items, changes = [];
    for (const x of s.parts) {
      const code = s.unit === '集塵' ? 'DST-FLT' : x.part.startsWith('HY-') ? HY[Object.keys(HY).find(w => nameOf(x.part).startsWith(w))] : WHERE.find(([p]) => x.part.startsWith(p))?.[1], std = items.find(i => i.position === code); if (!std) continue;
      // その機種の部品表にない品番で記録されているときは、部品表の品番に読み替える
      const own = boms[m.model].some(l => l.child === x.part) && POSITIONS.find(p => p.code === code).words.some(w => nameOf(x.part).startsWith(w) || w === '=' + x.part); if (!own && std.partNo !== x.part) swapped++;
      const k = [s.serial, s.date, code].join(); if (twice.has(k)) continue; twice.add(k);
      changes.push({ position: code, to: own ? x.part : std.partNo, qty: 1 });
    }
    if (changes.length) events.push({ id: s.id, serial: s.serial, date: s.date, type: 'replace', title: s.kind === '修理' ? s.symptom + 'の修理' : '定期点検で消耗品を交換', source: `知筑のサービス記録・${s.engineer || '担当未記入'}`, note: s.kind === '修理' ? `原因：${s.cause || '未記入'}` : `稼働 ${s.hours} 時間`, changes });
  }

  // 号機カルテで追う部品だけ。知筑の受注残が使う分は引当済みにする
  const cat = {}; for (const c of configs) for (const i of c.items) cat[i.partNo] ??= POSITIONS.find(p => p.code === i.position).category;
  for (const e of events) for (const c of e.changes) cat[c.to] ??= POSITIONS.find(p => p.code === c.position).category;
  for (const t of raw.models.flatMap(m => (m.options.find(o => o.group === '上ロール') || { choices: [] }).choices)) if (P.has('MF-' + t)) cat['MF-' + t] = 'top-roll';
  if (P.has('P-HEAD-6KJ')) cat['P-HEAD-6KJ'] = 'head';
  const parts = Object.keys(cat).sort().map(n => { const p = P.get(n); return { partNo: n, name: p.name, category: cat[n], spec: p.spec || p.category || '', leadDays: p.lead_days ?? null, ...(p.wear ? { consumable: true, reorderPoint: Math.ceil(p.safety || 0) } : {}), ...(n === 'P-HEAD-6K' && cat['P-HEAD-6KJ'] ? { successor: 'P-HEAD-6KJ' } : {}), ...(/^P-CHILLER/.test(n) ? { includes: ['CHL-TEMP'] } : {}) }; });
  const qty = new Map(raw.stock.map(s => [s.part + '|' + s.site, s.qty]));
  const inventory = parts.flatMap(p => raw.sites.map(s => ({ partNo: p.partNo, site: s.code, onHand: Math.max(0, Math.floor(qty.get(p.partNo + '|' + s.code) || 0)), reserved: 0 })));
  const inbound = raw.pos.filter(o => cat[o.part] && o.qty >= 1).map(o => ({ key: [o.po_no, o.part, o.n || 0].join('|'), id: Number(o.po_no.replace(/\D/g, '')) || null, partNo: o.part, site: o.site, qty: Math.floor(o.qty), allocated: 0, date: o.due, supplier: o.supplier || '' }));
  for (const o of [...raw.orders].sort((a, b) => a.due.localeCompare(b.due))) for (const [part, q] of o.needs) {
    let rest = Math.ceil(q); if (!cat[part]) continue;
    for (const i of inbound.filter(i => i.partNo === part && i.site === o.site && i.date <= o.start).sort((a, b) => b.date.localeCompare(a.date))) { const t = Math.min(rest, i.qty - i.allocated); i.allocated += t; rest -= t; }
    const s = inventory.find(i => i.partNo === part && i.site === o.site); if (s) s.reserved += Math.min(rest, s.onHand - s.reserved);
  }
  for (const b of raw.boms) for (const l of b.lines) if (!P.has(l.child)) P.set(l.child, { part_no: l.child, name: l.child, kind: l.child.startsWith('AS-') ? 'assy' : '' }); // 部品マスターにない品番
  const used = new Set(raw.boms.flatMap(b => b.lines).map(l => l.child).concat(Object.keys(cat)));
  const bom = { parts: [...P.values()].filter(p => used.has(p.part_no)).map(p => [p.part_no, p.name, KIND[p.kind] || p.kind || '', p.category || '', p.unit || '', p.origin || '', p.lead_days ?? null, p.wear ? 1 : 0, p.spec || '', p.drawing || '']),
    lines: raw.boms.flatMap(b => b.lines.filter(l => l.qty > 0).map(l => [b.model, b.version, l.parent, l.child, l.qty, l.option || '', l.note || ''])) };
  return { sites: raw.sites, positions: POSITIONS.map(({ words, unit, ...p }) => p), models: raw.models.map(m => ({ code: m.code, name: m.name, options: m.options })), parts, configs, machines, events, inventory, inbound, bom, skipped, swapped };
}

const ORDER_NOTE = '製作中の受注で使う分', HOLD_NOTE = '知筑への出庫待ち';
function makeLink(S, { Err, writeEvent }) {
  const { all, get, run, tx, setting, setSetting, now, log } = S, WHO = '知筑';
  const linked = () => !!setting('zz_tenant') && setting('zz_off') !== '1';
  const guard = what => { if (linked()) throw new Err(409, `知筑と連携中です。${what}は知筑で行ってください。`); };
  const pending = () => all(`SELECT u.id,u.partNo,u.site,u.qty,e.serial,e.date,e.title,p.name FROM uses u JOIN events e ON e.id=u.eventId JOIN parts p ON p.partNo=u.partNo WHERE u.state='wait' ORDER BY u.id`).map(x => ({ ...x }));
  // この台帳そのものの番号。データを作り直すと変わるので、知筑が前の台帳の出庫と取り違えない
  const instance = () => { let v = setting('zz_instance'); if (!v) setSetting('zz_instance', v = crypto.randomBytes(8).toString('hex')); return v; };
  const status = () => ({ linked: linked(), instance: instance(), off: setting('zz_off') === '1', company: setting('zz_company'), at: setting('zz_at'), seen: setting('zz_seen'), hash: setting('zz_hash'), skipped: JSON.parse(setting('zz_skipped', '[]')), gone: JSON.parse(setting('zz_gone', '[]')), pending: linked() ? pending() : [] });
  function check(tenant) {
    if (setting('zz_off') === '1') throw new Err(409, '号機カルテ側で連携を止めています。号機カルテの「設定」で再開できます。');
    const t = setting('zz_tenant'); if (t && t !== tenant) throw new Err(409, `この号機カルテは、別の企業（${setting('zz_company')}）の知筑とつながっています`);
  }
  // 使った部品：在庫の数は知筑が正本なので、ここでは「出庫待ち」として押さえるだけにする
  function use(eventId, partNo, site, qty) {
    const r = run('INSERT INTO reservations(partNo,site,qty,note) VALUES(?,?,?,?)', partNo, site, qty, HOLD_NOTE).lastInsertRowid;
    run("INSERT INTO uses(eventId,partNo,site,qty,reservationId,state,at) VALUES(?,?,?,?,?,'wait',?)", eventId, partNo, site, qty, r, now());
  }
  // 登録の取消。知筑で出庫前なら待ちを消し、出庫後なら「戻し」を待ちに入れる。戻り値は案件に引き当て直せる分
  function undo(eventId) {
    const back = [];
    for (const u of all("SELECT * FROM uses WHERE eventId=? AND qty>0 AND state<>'cancel'", eventId)) {
      if (u.state === 'wait') { run('DELETE FROM reservations WHERE id=?', u.reservationId); run("UPDATE uses SET state='cancel' WHERE id=?", u.id); back.push(u); }
      else run("INSERT INTO uses(eventId,partNo,site,qty,state,at) VALUES(?,?,?,?,'wait',?)", eventId, u.partNo, u.site, -u.qty, now());
    }
    return back;
  }
  function settle(ids) {
    for (const id of ids) { const u = get("SELECT * FROM uses WHERE id=? AND state='wait'", Number(id)); if (!u) continue; if (u.reservationId) run('DELETE FROM reservations WHERE id=?', u.reservationId); run("UPDATE uses SET state='done',doneAt=? WHERE id=?", now(), u.id); }
  }
  const sum = (s, ...a) => get(s, ...a).n || 0;
  // 引当の合計を limit まで減らす（案件の新しい引当から）
  function trim(col, id, limit, extra = '', ...a) {
    let over = sum(`SELECT SUM(qty) n FROM reservations WHERE ${col}=? ${extra}`, id, ...a) - limit;
    for (const r of all(`SELECT * FROM reservations WHERE ${col}=? ${extra} AND caseId IS NOT NULL ORDER BY id DESC`, id, ...a)) { if (over <= 0) break; const t = Math.min(over, r.qty); over -= t; if (t === r.qty) run('DELETE FROM reservations WHERE id=?', r.id); else run('UPDATE reservations SET qty=qty-? WHERE id=?', t, r.id); log(WHO, '在庫が減ったため案件の引当を減らしました', r.caseId, { partNo: r.partNo, qty: t }); }
  }
  const sha = v => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');

  function apply(raw, hash, settled = []) {
    if (raw?.v !== 1 || ['sites', 'parts', 'models', 'boms', 'orders', 'stock', 'pos', 'machines', 'services'].some(k => !Array.isArray(raw[k])) || !raw.tenant) throw new Err(400, '知筑のデータの形式が合いません。どちらかの版が古い可能性があります。');
    if (!raw.sites.length || !raw.parts.length || !raw.machines.length) throw new Err(400, '知筑に機械か部品のデータがまだありません');
    check(raw.tenant);
    const d = convert(raw), first = !setting('zz_tenant');
    return tx(() => {
      settle(settled);
      for (const p of d.positions.filter(p => !p.parent).concat(d.positions.filter(p => p.parent))) run('INSERT INTO positions VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING', p.code, p.name, p.category, p.group, p.parent, d.positions.indexOf(p));
      for (const s of d.sites) run('INSERT INTO sites VALUES(?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name', s.code, s.name);
      if (!get('SELECT 1 x FROM sites WHERE code=?', setting('shipFrom'))) setSetting('shipFrom', d.sites[0].code);
      setSetting('transferDays', Math.max(0, Math.round(raw.transferDays || 0)));
      for (const p of d.parts) run('INSERT INTO parts(partNo,name,category,spec,leadDays,successor,consumable,includes,reorderPoint) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(partNo) DO UPDATE SET name=excluded.name,category=excluded.category,spec=excluded.spec,leadDays=excluded.leadDays,successor=excluded.successor,consumable=excluded.consumable,includes=excluded.includes,reorderPoint=excluded.reorderPoint', p.partNo, p.name, p.category, p.spec, p.leadDays, p.successor ?? null, p.consumable ? 1 : 0, JSON.stringify(p.includes || []), p.reorderPoint || 0);
      for (const m of d.models) run('INSERT INTO models(code,name,options) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name,options=excluded.options', m.code, m.name, JSON.stringify(m.options || []));
      for (const c of d.configs) {
        run('INSERT INTO configs(model,power,note) VALUES(?,?,?) ON CONFLICT(model,power) DO NOTHING', c.model, c.power, c.note || '');
        const id = get('SELECT id FROM configs WHERE model=? AND power=?', c.model, c.power).id; run('DELETE FROM config_items WHERE configId=?', id);
        for (const i of c.items) run('INSERT INTO config_items VALUES(?,?,?,?)', id, i.position, i.partNo, i.qty);
      }
      run('DELETE FROM bom_lines'); run('DELETE FROM bom_parts'); S.bom.seed(d.bom);

      // 号機と履歴。号機カルテで登録した履歴には触れない
      const put = (id, e, body) => { run('UPDATE events SET date=?,title=?,note=?,source=?,power=?,externalBody=? WHERE id=?', e.date, e.title, e.note || '', e.source, e.power ?? null, body, id); run('DELETE FROM changes WHERE eventId=?', id); for (const c of e.changes) run('INSERT INTO changes VALUES(?,?,?,?)', id, c.position, c.to, c.qty); };
      const report = { machines: d.machines.length, newMachines: 0, newEvents: 0 };
      for (const m of d.machines) {
        const old = get('SELECT * FROM machines WHERE serial=?', m.serial);
        if (!old) { report.newMachines++; run('INSERT INTO machines(serial,model,power,shippedOn,customer,area,options) VALUES(?,?,?,?,?,?,?)', m.serial, m.model, m.power, m.shippedOn, m.customer, m.area, JSON.stringify(m.options)); }
        else if (['model', 'power', 'shippedOn', 'customer', 'area'].some(k => old[k] !== m[k]) || old.options !== JSON.stringify(m.options)) run('UPDATE machines SET model=?,power=?,shippedOn=?,customer=?,area=?,options=?,version=version+1 WHERE serial=?', m.model, m.power, m.shippedOn, m.customer, m.area, JSON.stringify(m.options), m.serial);
        const e = { ...d.events.find(x => x.type === 'ship' && x.serial === m.serial), power: m.power }, ship = get("SELECT * FROM events WHERE serial=? AND type='ship' ORDER BY id", m.serial);
        if (!ship) writeEvent(WHO, e); else if (!old || old.model !== m.model || old.power !== m.power || JSON.stringify(m.options) !== old.options) put(ship.id, e, null); else if (ship.date !== m.shippedOn) run('UPDATE events SET date=? WHERE id=?', m.shippedOn, ship.id);
      }
      const keep = new Set();
      for (const e of d.events.filter(x => x.type === 'replace')) {
        const ext = 'zhizhu:' + e.id, body = sha([e.date, e.title, e.note, e.source, e.changes]); keep.add(ext);
        // 連携の前から入っている同じ記録（見本データなど）は、作り直さずに引き継ぐ
        const old = get('SELECT * FROM events WHERE externalId=?', ext) || get("SELECT * FROM events WHERE externalId IS NULL AND caseId IS NULL AND createdBy='サンプル' AND serial=? AND date=? AND type='replace' AND title=? AND note=?", e.serial, e.date, e.title, e.note);
        if (!old) { report.newEvents++; writeEvent(WHO, { ...e, externalId: ext, externalBody: body }); continue; }
        if (!old.externalId) run('UPDATE events SET externalId=? WHERE id=?', ext, old.id);
        if (old.externalBody !== body) put(old.id, e, body);
      }
      for (const e of all("SELECT id,externalId FROM events WHERE externalId LIKE 'zhizhu:%' AND voidedAt IS NULL")) if (!keep.has(e.externalId)) run('UPDATE events SET voidedBy=?,voidedAt=?,voidReason=? WHERE id=?', WHO, now(), '知筑の記録がなくなったため', e.id);

      // 入荷予定：知筑で入荷済み・取消になった分は閉じ、案件の引当は同じ拠点の在庫へ移す
      run('DELETE FROM reservations WHERE caseId IS NULL AND note LIKE ?', ORDER_NOTE + '%');
      const live = new Set();
      for (const o of d.inbound) {
        let old = get('SELECT * FROM orders WHERE externalId=?', o.key) || (o.id && get("SELECT * FROM orders WHERE id=? AND partNo=? AND site=? AND externalId IS NULL AND status='open' AND createdBy='サンプル'", o.id, o.partNo, o.site));
        if (old) run("UPDATE orders SET externalId=?,partNo=?,site=?,qty=?,received=0,date=?,supplier=?,status='open',version=version+1 WHERE id=?", o.key, o.partNo, o.site, o.qty, o.date, o.supplier, old.id);
        else old = { id: Number(run('INSERT INTO orders(id,partNo,site,qty,date,supplier,createdBy,createdAt,externalId) VALUES(?,?,?,?,?,?,?,?,?)', o.id && !get('SELECT 1 x FROM orders WHERE id=?', o.id) ? o.id : null, o.partNo, o.site, o.qty, o.date, o.supplier, WHO, now(), o.key).lastInsertRowid) };
        live.add(old.id); o.row = old.id;
      }
      for (const o of all("SELECT * FROM orders WHERE status='open'")) if (!live.has(o.id)) { run('UPDATE reservations SET site=?,orderId=NULL WHERE orderId=?', o.site, o.id); run("UPDATE orders SET status='done',received=qty,version=version+1 WHERE id=?", o.id); }
      for (const o of d.inbound) { trim('orderId', o.row, o.qty); const free = o.qty - sum('SELECT SUM(qty) n FROM reservations WHERE orderId=?', o.row), n = Math.min(o.allocated, free); if (n > 0) run('INSERT INTO reservations(partNo,orderId,qty,note) VALUES(?,?,?,?)', o.partNo, o.row, n, ORDER_NOTE); }

      // 在庫：知筑の数に合わせる
      const want = new Map(d.inventory.map(i => [i.partNo + '|' + i.site, i]));
      for (const s of all('SELECT * FROM stock')) if (!want.has(s.partNo + '|' + s.site)) want.set(s.partNo + '|' + s.site, { partNo: s.partNo, site: s.site, onHand: 0, reserved: 0 });
      for (const i of want.values()) {
        run('INSERT INTO stock VALUES(?,?,0) ON CONFLICT DO NOTHING', i.partNo, i.site);
        const cur = get('SELECT onHand FROM stock WHERE partNo=? AND site=?', i.partNo, i.site).onHand;
        if (cur !== i.onHand) { run('UPDATE stock SET onHand=? WHERE partNo=? AND site=?', i.onHand, i.partNo, i.site); run("INSERT INTO moves(partNo,site,qty,kind,note,by,at) VALUES(?,?,?,'sync','知筑の在庫数に合わせた',?,?)", i.partNo, i.site, i.onHand - cur, WHO, now()); }
        trim('partNo', i.partNo, i.onHand, 'AND site=?', i.site);
        const free = i.onHand - sum('SELECT SUM(qty) n FROM reservations WHERE partNo=? AND site=?', i.partNo, i.site), n = Math.min(i.reserved, free);
        if (n > 0) run('INSERT INTO reservations(partNo,site,qty,note) VALUES(?,?,?,?)', i.partNo, i.site, n, ORDER_NOTE);
      }

      const serials = new Set(d.machines.map(m => m.serial)), gone = all('SELECT serial FROM machines').map(m => m.serial).filter(s => !serials.has(s));
      setSetting('zz_tenant', raw.tenant); setSetting('zz_company', raw.company || ''); setSetting('zz_at', now()); setSetting('zz_seen', now()); setSetting('zz_hash', hash || ''); setSetting('zz_skipped', JSON.stringify(d.skipped)); setSetting('zz_gone', JSON.stringify(gone));
      if (setting('notice')) setSetting('notice', '架空のサンプルデータが入っています。機種・品番・部品構成・履歴・在庫・納期・お客様名はすべて架空です。');
      if (first || report.newMachines || report.newEvents) log(WHO, first ? '知筑と連携を開始' : '知筑から取り込み', raw.company || '', { ...report, skipped: d.skipped.length });
      return { ...report, skipped: d.skipped, gone };
    });
  }
  const seen = tenant => { check(tenant); if (setting('zz_tenant')) setSetting('zz_seen', now()); return status(); };
  const toggle = (who, on) => tx(() => { setSetting('zz_off', on ? '0' : '1'); if (on) setSetting('zz_hash', ''); else setSetting('zz_tenant', ''); log(who, on ? '知筑との連携を再開' : '知筑との連携を停止', ''); });
  return { linked, guard, status, pending, use, undo, settle: ids => tx(() => settle(ids)), apply, seen, toggle };
}
module.exports = { convert, makeLink, POSITIONS };
