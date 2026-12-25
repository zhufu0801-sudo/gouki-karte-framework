// 号機カルテの計算部分。画面にも Node のテストにも同じものを使う。AI は使わない。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Karte = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const DAY = 86400000;
  const toUtc = d => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd); };
  const fromUtc = t => new Date(t).toISOString().slice(0, 10);

  // 暦日で足し、土日か会社の休日に当たれば次の営業日へ送る
  function addDays(db, date, days) {
    const closed = db.closedDays || [];
    let t = toUtc(date) + days * DAY;
    while ([0, 6].includes(new Date(t).getUTCDay()) || closed.includes(fromUtc(t))) t += DAY;
    return fromUtc(t);
  }
  const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(toUtc(d)) && fromUtc(toUtc(d)) === d;

  function eventsOf(db, serial, until) {
    return db.events
      .map((e, i) => ({ e, i }))
      .filter(x => x.e.serial === serial && (!until || x.e.date <= until))
      .sort((a, b) => a.e.date.localeCompare(b.e.date) || a.i - b.i)
      .map(x => x.e);
  }

  // 出荷時の構成に交換履歴を順に重ねて、その日の構成を出す
  function installedAt(db, serial, until) {
    const state = {};
    for (const e of eventsOf(db, serial, until)) {
      for (const c of e.changes) {
        state[c.position] = {
          position: c.position, partNo: c.to, qty: c.qty, installedOn: e.date, eventId: e.id,
          status: c.to ? 'confirmed' : 'unverified'
        };
      }
    }
    return db.positions.filter(p => state[p.code]).map(p => state[p.code]);
  }

  function powerAt(db, serial, until) {
    return eventsOf(db, serial, until).reduce((p, e) => e.power || p, null);
  }

  function shippedConfig(db, serial) {
    const ship = eventsOf(db, serial).find(e => e.type === 'ship');
    return ship ? installedAt({ ...db, events: [ship] }, serial) : [];
  }

  function successors(db, partNo) {
    const out = [];
    let p = db.parts.find(x => x.partNo === partNo);
    while (p && p.successor && !out.includes(p.successor)) {
      out.push(p.successor);
      p = db.parts.find(x => x.partNo === p.successor);
    }
    return out;
  }
  // 廃番品なら、いま手配できる後継品番に置きかえる
  function orderable(db, partNo) {
    const p = db.parts.find(x => x.partNo === partNo);
    if (!p || !p.discontinued) return partNo;
    return successors(db, partNo).find(n => !db.parts.find(x => x.partNo === n).discontinued) || null;
  }

  function stockOf(db, partNo) {
    return db.sites.map(s => {
      const r = db.inventory.find(x => x.partNo === partNo && x.site === s.code) || { onHand: 0, reserved: 0 };
      return { site: s.code, name: s.name, onHand: r.onHand, reserved: r.reserved, available: Math.max(0, r.onHand - r.reserved) };
    });
  }

  // 必要数を 出荷拠点の在庫 → 他拠点からの移動 → 入荷予定 → 新規発注 の順に当てる
  function supply(db, partNo, need) {
    const part = db.parts.find(p => p.partNo === partNo);
    const lines = [];
    let rest = need;
    const take = (kind, qty, date, extra) => {
      const q = Math.min(rest, qty);
      if (q > 0) { lines.push({ kind, qty: q, date, ...extra }); rest -= q; }
    };
    const stock = stockOf(db, partNo);
    const base = db.policy.shipFrom;
    for (const s of stock.filter(s => s.site === base)) take('stock', s.available, db.asOf, { site: s.site });
    for (const s of stock.filter(s => s.site !== base)) take('transfer', s.available, addDays(db, db.asOf, db.policy.transferDays), { site: s.site });
    const inbound = db.inbound
      .filter(i => i.partNo === partNo)
      .map(i => ({ ...i, ready: i.site === base ? i.date : addDays(db, i.date, db.policy.transferDays) }))
      .sort((a, b) => a.ready.localeCompare(b.ready));
    const orderDate = part && Number.isFinite(part.leadDays) ? addDays(db, db.asOf, part.leadDays) : null;
    for (const i of inbound) {
      if (i.date < db.asOf) continue; // 予定日を過ぎた入荷は当てにしない
      if (orderDate && orderDate < i.ready) break; // 新規発注のほうが早い
      take('inbound', i.qty - i.allocated, i.ready, { site: i.site, ref: i.id });
    }
    if (rest > 0) { lines.push({ kind: orderDate ? 'order' : 'ask', qty: rest, date: orderDate }); rest = 0; }
    const unknown = lines.some(l => !l.date);
    const ready = unknown ? null : lines.reduce((m, l) => l.date > m ? l.date : m, db.asOf);
    return { partNo, need, stock, lines, ready, short: lines.filter(l => l.kind === 'inbound' || l.kind === 'order' || l.kind === 'ask').reduce((n, l) => n + l.qty, 0) };
  }

  const satisfies = (db, installed, wanted) =>
    installed === wanted || successors(db, wanted).includes(installed);

  // 装着構成と目標構成を部位ごとに比べる
  function compare(db, installed, model, power) {
    const target = db.configs.find(c => c.model === model && c.power === power);
    if (!target) throw new Error('目標構成がありません: ' + model + ' ' + power);
    const now = Object.fromEntries(installed.map(i => [i.position, i]));
    const rows = target.items.map(t => {
      const cur = now[t.position];
      const row = { position: t.position, current: cur ? cur.partNo : null, currentQty: cur ? cur.qty : 0, target: t.partNo, qty: t.qty, order: null, orderQty: 0 };
      if (!cur) return { ...row, result: 'add' };
      if (cur.status === 'unverified') return { ...row, result: 'check' };
      if (!satisfies(db, cur.partNo, t.partNo)) return { ...row, result: 'replace' };
      if (cur.qty < t.qty) return { ...row, result: 'add' };
      return { ...row, result: 'keep', newer: cur.partNo !== t.partNo };
    });
    const included = {};
    const collect = (r) => {
      const p = db.parts.find(x => x.partNo === orderable(db, r.target));
      return (p && p.includes) || [];
    };
    for (const r of rows.filter(r => r.result === 'replace' || r.result === 'add'))
      for (const pos of collect(r)) included[pos] = { by: r.position, sure: true };
    for (const r of rows.filter(r => r.result === 'check'))
      for (const pos of collect(r)) if (!included[pos]) included[pos] = { by: r.position, sure: false };
    for (const r of rows) {
      const inc = included[r.position];
      if (inc && inc.sure && r.result !== 'keep') { r.result = 'included'; r.includedBy = inc.by; continue; }
      // 親部品が未確認なら、付属部品も親の確認しだい
      if (inc && !inc.sure && r.result !== 'keep') { r.result = 'check'; r.includedBy = inc.by; continue; }
      if (r.result === 'replace' || r.result === 'add' || r.result === 'check') {
        r.order = orderable(db, r.target);
        r.orderQty = r.result === 'add' ? r.qty - r.currentQty : r.qty;
      }
    }
    return rows;
  }

  function gather(db, rows) {
    const need = {};
    for (const r of rows) if (r.order) need[r.order] = (need[r.order] || 0) + r.orderQty;
    const parts = Object.entries(need).map(([p, q]) => supply(db, p, q));
    const unknown = parts.some(p => !p.ready);
    const ready = unknown ? null : parts.reduce((m, p) => p.ready > m ? p.ready : m, db.asOf);
    return { parts, ready, blockers: ready && ready > db.asOf ? parts.filter(p => p.ready === ready).map(p => p.partNo) : [] };
  }

  // from: 'current' = いまの構成 / 'shipped' = 出荷時の記録だけ
  function plan(db, serial, power, from) {
    const m = db.machines.find(x => x.serial === serial);
    if (!m) throw new Error('号機が見つかりません: ' + serial);
    const installed = from === 'shipped' ? shippedConfig(db, serial) : installedAt(db, serial);
    const rows = compare(db, installed, m.model, power);
    const sure = gather(db, rows.filter(r => r.result !== 'check'));
    const checks = rows.filter(r => r.result === 'check');
    const worst = checks.length ? gather(db, rows) : sure;
    return { serial, model: m.model, power, rows, parts: sure.parts, ready: sure.ready, blockers: sure.blockers, checks, worst, nothing: rows.every(r => r.result === 'keep') };
  }

  // 履歴の登録内容を調べる。矛盾する記録は受け付けない
  // type: replace（交換）/ confirm（現物確認）/ unknown（別品らしいが型番不明）/ upgrade
  function validateEvent(db, ev) {
    const errs = [];
    const m = db.machines.find(x => x.serial === ev.serial);
    if (!m) return ['号機番号が台帳にありません'];
    if (!isDate(ev.date)) return ['日付が正しくありません'];
    if (ev.date < m.shippedOn) errs.push('出荷日（' + m.shippedOn + '）より前の日付です');
    if (ev.date > db.asOf) errs.push('今日（' + db.asOf + '）より後の日付です');
    if (!Array.isArray(ev.changes) || !ev.changes.length) return [...errs, '部品がありません'];
    const now = Object.fromEntries(installedAt(db, ev.serial).map(i => [i.position, i]));
    const seen = new Set();
    for (const c of ev.changes) {
      const pos = db.positions.find(p => p.code === c.position);
      if (!pos) { errs.push('部位を選んでください'); continue; }
      if (seen.has(c.position)) errs.push(pos.name + 'が二重に入っています');
      seen.add(c.position);
      if (ev.type !== 'unknown') {
        const part = db.parts.find(p => p.partNo === c.to);
        if (!part) errs.push(pos.name + '：品番が部品マスターにありません');
        else if (part.category !== pos.category) errs.push(pos.name + 'に「' + part.name + '」は付きません');
      }
      if (!Number.isInteger(c.qty) || c.qty < 1 || c.qty > 999) errs.push(pos.name + '：数量は1以上の整数です');
      const cur = now[c.position];
      if (cur && cur.installedOn > ev.date) errs.push(pos.name + 'には、これより新しい記録（' + cur.installedOn + '）があります');
    }
    return errs;
  }

  // 報告書から品番・号機・日付を規則で拾う。品番の書いていない部品は拾わない
  function readReport(db, text) {
    const norm = text.normalize('NFKC');
    const up = norm.toUpperCase();
    const serial = (db.machines.find(m => up.includes(m.serial)) || {}).serial || null;
    const d = norm.match(/(20\d{2})\s*[-\/.年]\s*(\d{1,2})\s*[-\/.月]\s*(\d{1,2})/);
    const date = d ? [d[1], d[2].padStart(2, '0'), d[3].padStart(2, '0')].join('-') : null;
    const items = [];
    for (const line of norm.split(/\n/)) {
      const L = line.toUpperCase();
      const hits = db.parts
        .map(p => ({ p, at: L.search(new RegExp('(^|[^A-Z0-9-])' + p.partNo.replace(/-/g, '\\-') + '(?![A-Z0-9-])')) }))
        .filter(h => h.at >= 0).sort((a, b) => a.at - b.at);
      if (!hits.length) continue;
      // 「旧 → 新」の行は矢印の右だけを取る
      const arrow = Math.max(L.lastIndexOf('→'), L.lastIndexOf('->'), L.lastIndexOf('⇒'));
      for (const h of hits) {
        if (arrow >= 0 && h.at < arrow) continue;
        const pos = db.positions.filter(p => p.category === h.p.category);
        const named = pos.find(p => line.includes(p.name));
        const q = L.slice(h.at + h.p.partNo.length).match(/^[^0-9A-Z]{0,8}(\d{1,2})\s*(個|台|枚|本|式|PCS)/) || L.slice(h.at + h.p.partNo.length).match(/[X×]\s*(\d{1,2})/);
        items.push({ position: (named || (pos.length === 1 ? pos[0] : null) || {}).code || null, partNo: h.p.partNo, qty: q ? Number(q[1]) : 1, quote: line.trim() });
      }
    }
    return { serial, date, items };
  }

  // 部品表の条件「出力=6kW+12kW」。条件のない行は、いつも使う
  function parseOption(text) {
    const m = /^\s*([^=＝:：]*?)\s*[=＝:：]\s*(.+?)\s*$/.exec(text || '');
    return m ? { group: m[1], values: m[2].split(/[+＋|]/).map(v => v.trim()).filter(Boolean) } : null;
  }
  const optionApplies = (text, chosen) => { const o = parseOption(text); return !o || o.values.includes(String((chosen || {})[o.group] ?? '')); };
  // 部品表を、選んだオプションで木にする。total は1台あたりの数
  function bomTree(bom, chosen, root = bom.model) {
    const kids = Map.groupBy(bom.lines.filter(l => optionApplies(l.option, chosen)), l => l.parent);
    const walk = (no, times) => (kids.get(no) || []).map(l => ({ ...l, total: times * l.qty, children: walk(l.child, times * l.qty) }));
    return walk(root, 1);
  }

  return { parseOption, optionApplies, bomTree, addDays, eventsOf, installedAt, shippedConfig, successors, orderable, stockOf, supply, compare, gather, plan, powerAt, isDate, validateEvent, readReport };
});
