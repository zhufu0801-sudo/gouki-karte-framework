// 部品表（機種 → ユニット → 部品）。品番は在庫・履歴と同じものを使い、購入価格と仕入先は持たない
const K = require('./logic.js');
module.exports = store => {
  const { Err, all, get, run, tx } = store, bad = m => { throw new Err(400, m); };
  const savePart = p => run('INSERT INTO bom_parts(partNo,name,kind,category,unit,origin,leadDays,wear,spec,drawing) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(partNo) DO UPDATE SET name=excluded.name,kind=excluded.kind,category=excluded.category,unit=excluded.unit,origin=excluded.origin,leadDays=excluded.leadDays,wear=excluded.wear,spec=excluded.spec,drawing=excluded.drawing', ...p);
  const addLine = l => run('INSERT INTO bom_lines(model,version,parent,child,qty,option,note) VALUES(?,?,?,?,?,?,?)', ...l);
  const seed = src => { for (const p of src.parts) savePart(p); for (const l of src.lines) addLine(l); };
  const models = () => all('SELECT b.model code,COALESCE(m.name,b.model) name,COUNT(*) lines FROM bom_lines b LEFT JOIN models m ON m.code=b.model GROUP BY b.model ORDER BY b.model').map(x => ({ ...x }));
  // 選べるオプション。機種に登録がなければ、部品表の条件から拾う
  function optionsOf(model, lines) {
    const own = JSON.parse((get('SELECT options FROM models WHERE code=?', model) || { options: '[]' }).options); if (own.length) return own;
    const m = new Map(); for (const l of lines) { const o = K.parseOption(l.option); if (o) m.set(o.group, [...new Set([...(m.get(o.group) || []), ...o.values])]); }
    return [...m].map(([group, choices]) => ({ group, choices, default: choices[0] }));
  }
  function read(model) {
    const lines = all('SELECT version,parent,child,qty,option,note FROM bom_lines WHERE model=? ORDER BY id', model).map(x => ({ ...x })); if (!lines.length) throw new Err(404, 'この機種の部品表がありません');
    const parts = {}; for (const p of all('SELECT * FROM bom_parts WHERE partNo IN (SELECT child FROM bom_lines WHERE model=?)', model)) parts[p.partNo] = { ...p };
    return { model, name: (get('SELECT name FROM models WHERE code=?', model) || {}).name || model, options: optionsOf(model, lines), lines, parts };
  }

  // 知筑の部品マスタ・BOM シートと同じ見出しで読み書きする
  const HEAD = { bomparts: ['品番', '品名', '図番', '区分', 'カテゴリ', '単位', '調達区分', '調達LT(日)', '消耗品', '仕様'], bom: ['機種', '版', '親品番', '子品番', '員数', 'オプション', '備考'] };
  const rows = { bomparts: () => all('SELECT * FROM bom_parts ORDER BY partNo').map(p => [p.partNo, p.name, p.drawing, p.kind, p.category, p.unit, p.origin, p.leadDays, p.wear ? '○' : '', p.spec]), bom: m => all('SELECT * FROM bom_lines WHERE ?=\'\' OR model=? ORDER BY id', m, m).map(l => [l.model, l.version, l.parent, l.child, l.qty, l.option, l.note]) };
  const CODE = /^[A-Z0-9][A-Z0-9._\/-]{0,39}$/i, need = (v, n) => { if (!v) bad(n + 'がありません'); if (v.length > 200) bad(n + 'は200文字までです'); return v; };
  const importRow = {
    bomparts(o) { if (!CODE.test(o.品番)) bad('品番は半角の英数字とハイフンで入力してください'); const d = o['調達LT(日)']; if (d && !/^\d{1,3}$/.test(d)) bad('調達LT(日)は整数で入力してください'); const old = get('SELECT 1 x FROM bom_parts WHERE partNo=?', o.品番); savePart([o.品番, need(o.品名, '品名'), o.区分, o.カテゴリ, o.単位, o.調達区分, d ? Number(d) : null, /^(○|1|はい)$/.test(o.消耗品) ? 1 : 0, o.仕様, o.図番]); return old ? 'updated' : 'added'; },
    bom(o) { for (const k of ['機種', '親品番', '子品番']) if (!CODE.test(o[k])) bad(k + 'は半角の英数字とハイフンで入力してください'); const q = Number(o.員数); if (!(q > 0 && q < 1e5)) bad('員数は0より大きい数で入力してください'); if (!get('SELECT 1 x FROM bom_parts WHERE partNo=?', o.子品番)) bad(`${o.子品番} が部品表の部品にありません。先に部品を取り込んでください`); run('INSERT INTO models(code) VALUES(?) ON CONFLICT DO NOTHING', o.機種); addLine([o.機種, o.版 || 'A', o.親品番, o.子品番, q, o.オプション, o.備考]); return 'added'; },
  };
  // ファイルにある機種は、部品表をまるごと入れ替える
  const clear = ms => { for (const m of new Set(ms)) run('DELETE FROM bom_lines WHERE model=?', m); };
  function check(model) {
    const kids = Map.groupBy(all('SELECT parent,child FROM bom_lines WHERE model=?', model), l => l.parent), seen = new Set(), walk = (n, up) => { if (up.includes(n)) bad(`${model} の部品表がつながりの途中で元に戻っています：${n}`); if (up.length > 11) bad(`${model} の階層が深すぎます`); seen.add(n); for (const l of kids.get(n) || []) walk(l.child, [...up, n]); };
    if (!kids.has(model)) bad(`${model} の部品表に、親品番が機種の行がありません`);
    walk(model, []); const lost = [...kids.keys()].find(p => !seen.has(p)); if (lost) bad(`${model} の部品表で、${lost} が機種につながっていません`);
  }
  return { seed, models, read, HEAD, rows, importRow, clear, check, tx };
};
