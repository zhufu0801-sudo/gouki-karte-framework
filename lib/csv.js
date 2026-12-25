// CSV の読み書き。取り込みは全行が正しいときだけ反映する
function parse(text) {
  const rows = []; let row = [], f = '', q = false; text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"' && f === '') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
    else f += c;
  }
  if (q) throw new Error('引用符「"」が閉じていません');
  if (f !== '' || row.length) { row.push(f); rows.push(row); }
  return rows.filter(r => r.some(x => x.trim() !== ''));
}
// 表計算ソフトが式として実行しないよう、危ない先頭文字には ' を付ける
const cell = v => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const uncell = s => /^'[=+\-@\t\r]/.test(s) ? s.slice(1) : s;
const make = (head, rows) => '\uFEFF' + [head, ...rows].map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';
const yes = v => /^(1|はい|true|yes|○)$/i.test(v || '');

// 書き出した行と中身が同じか
const partLine = p => [p.partNo, p.name, p.category, p.spec, p.leadDays, p.discontinued ? '1' : '', p.successor, p.consumable ? '1' : '', p.reorderPoint].map(v => String(v ?? ''));
const sameLine = (p, o) => partLine(p).every((v, i) => { const k = HEAD.parts[i], x = String(o[k] ?? ''); return ['生産終了', '消耗品'].includes(k) ? yes(x) === !!v : ['品番', '後継品番'].includes(k) ? x.toUpperCase() === v.toUpperCase() : x === v; });

const HEAD = {
  machines: ['号機番号', '機種', '出荷時出力', '出荷日', 'お客様', '地域', 'メモ'],
  parts: ['品番', '品名', '種類', '仕様', '調達日数', '生産終了', '後継品番', '消耗品', '補充の目安'],
  stock: ['品番', '拠点', '在庫数'],
};
function exportCsv(store, kind, model = '') {
  if (store.bom.HEAD[kind]) return make(store.bom.HEAD[kind], store.bom.rows[kind](model));
  const d = store.snapshot(), part = Object.fromEntries(d.parts.map(p => [p.partNo, p]));
  if (kind === 'machines') return make([...HEAD.machines, 'いまの出力'], d.machines.map(m => [m.serial, m.model, m.power, m.shippedOn, m.customer, m.area, m.note, m.currentPower]));
  if (kind === 'parts') return make(HEAD.parts, d.parts.map(p => [p.partNo, p.name, p.category, p.spec, p.leadDays, p.discontinued ? 'はい' : '', p.successor, p.consumable ? 'はい' : '', p.reorderPoint]));
  if (kind === 'stock') return make([...HEAD.stock, '引当済み', '品名'], d.inventory.map(i => [i.partNo, i.site, i.onHand, i.reserved, part[i.partNo].name]));
  if (kind === 'installed') return make(['号機番号', 'お客様', '部位コード', '部位', '品番', '品名', '数量', '取付日', '出荷時の品番'], store.installedView(d).machines.flatMap(m => m.installed.map(i => [m.serial, m.customer, i.position, i.positionName, i.partNo || '未確認', i.partName, i.qty, i.installedOn, i.shippedPartNo])));
  if (kind === 'events') return make(['日付', '号機番号', '種類', '件名', '部位コード', '交換前', '交換後', '数量', 'メモ', '登録者'], d.events.flatMap(e => e.changes.map(c => [e.date, e.serial, e.type, e.title, c.position, c.from, c.to || '未確認', c.qty, e.note, e.by])));
  return null;
}
function importCsv(store, who, kind, buf, commit) {
  const { Err } = store; let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('shift_jis').decode(buf); }
  let rows; try { rows = parse(text); } catch (e) { throw new Err(400, e.message); }
  const B = store.bom.HEAD[kind], head = HEAD[kind] || B; if (!head) throw new Err(400, '取り込める種類ではありません');
  const h = (rows.shift() || []).map(x => x.trim()), miss = head.filter(x => !h.includes(x));
  if (miss.length) throw new Err(400, '見出しが足りません：' + miss.join('、'));
  if (rows.length > 5000) throw new Err(400, '一度に取り込めるのは5000行までです');
  const errors = [], sum = { added: 0, updated: 0, same: 0 };
  const undo = Symbol('undo');
  try {
    store.tx(() => {
      if (kind === 'bom') store.bom.clear(rows.map(r => (r[h.indexOf('機種')] || '').trim()));
      const old = Object.fromEntries(store.snapshot().parts.map(p => [p.partNo, p])), seen = new Set(), later = [];
      rows.forEach((r, n) => {
        const o = Object.fromEntries(h.map((k, i) => [k, uncell((r[i] || '').trim())]));
        // 1行ごとに区切り、失敗した行の途中の書き込みを残さない
        store.sql.exec('SAVEPOINT line');
        try {
          if (r.length > h.length) throw new Error('列が多すぎます');
          const key = kind === 'stock' ? o.品番 + '|' + o.拠点 : kind === 'bom' ? n : (o.品番 || o.号機番号 || '').toUpperCase(); if (seen.has(key)) throw new Error('同じ行が2回あります'); seen.add(key);
          if (B) sum[store.bom.importRow[kind](o)]++;
          if (kind === 'machines') { store.addMachine(who, { serial: o.号機番号, model: o.機種, power: o.出荷時出力, shippedOn: o.出荷日.replace(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, (_, y, m, d) => [y, m.padStart(2, 0), d.padStart(2, 0)].join('-')), customer: o.お客様, area: o.地域, note: o.メモ }); sum.added++; }
          if (kind === 'parts') {
            const p = old[key]; const b = { partNo: o.品番, name: o.品名, category: o.種類, spec: o.仕様, leadDays: o.調達日数, discontinued: yes(o.生産終了), successor: null, consumable: yes(o.消耗品), reorderPoint: o.補充の目安, includes: p?.includes || [], version: p?.version };
            if (p && sameLine(p, o)) { sum.same++; store.sql.exec('RELEASE line'); return; } // 書き出したままの行は触らない
            store.savePart(who, p ? { ...b, partNo: key } : b, !p); if (o.後継品番) later.push([n, key, { ...b, partNo: key, successor: o.後継品番.toUpperCase() }]); p ? sum.updated++ : sum.added++;
          }
          if (kind === 'stock') { store.needPart(o.品番); const site = store.needSite(o.拠点).code, cur = store.get('SELECT onHand FROM stock WHERE partNo=? AND site=?', o.品番, site); if (String(cur?.onHand ?? 0) === o.在庫数) sum.same++; else { store.stockMove(who, { kind: 'adjust', partNo: o.品番, site, qty: o.在庫数, note: 'CSV取り込み' }); sum.updated++; } }
          store.sql.exec('RELEASE line');
        } catch (e) { store.sql.exec('ROLLBACK TO line; RELEASE line'); if (!e.status && !['列が多すぎます', '同じ行が2回あります'].includes(e.message)) throw e; errors.push({ line: n + 2, message: e.message }); }
      });
      const v = p => store.get('SELECT version FROM parts WHERE partNo=?', p)?.version;
      for (const [n, key, b] of later) try { store.savePart(who, { ...b, version: v(key) }, false); } catch (e) { if (!e.status) throw e; errors.push({ line: n + 2, message: e.message }); }
      if (kind === 'bom' && !errors.length) for (const m of new Set(rows.map(r => r[h.indexOf('機種')].trim()))) store.bom.check(m);
      if (errors.length || !commit) throw undo;
      store.log(who, 'CSVを取り込み', kind, sum);
    });
  } catch (e) { if (e !== undo) throw e; }
  return { ...sum, rows: rows.length, errors: errors.sort((a, b) => a.line - b.line).slice(0, 100), committed: !!commit && !errors.length };
}
module.exports = { parse, make, exportCsv, importCsv, HEAD };
