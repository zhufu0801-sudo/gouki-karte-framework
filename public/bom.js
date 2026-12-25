'use strict';
// 部品表の画面。app.js より先に読み込み、中の関数は表示するときに app.js のものを使う
const bomSt = { key: '', chosen: {}, open: new Set(), q: '', wear: false, abroad: false, diff: false };
let bomInfo = () => ''; // 立体図で選んだ部位の説明
let bomRows = null; // いま表示している部品表の、ユニットの中の部品
const rowsIn = (tree, P, unit) => { const u = tree.find(l => l.child.endsWith('-' + unit)), out = new Map(); (function walk(x) { for (const l of x.children) if (l.children.length) walk(l); else if (out.has(l.child)) out.get(l.child).qty += l.qty; else { const p = P[l.child] || {}; out.set(l.child, { id: l.child, name: p.name || '', qty: l.qty, unit: p.unit, spec: [p.spec, l.option].filter(Boolean).join('　') }); } })(u || { children: [] }); return [...out.values()]; };
// 立体図で部位を分解したときに出す品番。部品表の画面では選んだ構成のまま、ほかの画面ではその機種と出力の標準の構成を使う
window.machineParts = async (unit, model, kw) => { if (bomRows && $('bom')) return bomRows(unit); if (!db.boms?.some(b => b.code === model)) return []; const bom = await get('/bom/' + encodeURIComponent(model)); return rowsIn(Karte.bomTree(bom, Object.fromEntries(bom.options.map(o => [o.group, o.choices.includes(kw) ? kw : o.default]))), bom.parts, unit); };
async function bomView(arg) {
  if (!db.boms.length) return view(sec('部品表', `<p>部品表がまだありません。${can('admin') ? '<a href="#settings">設定</a>の「CSV」から、「部品表の部品」と「部品表」の順に取り込んでください。知筑から書き出した表と同じ見出しで読み込めます。' : '管理者に登録を依頼してください。'}</p>`));
  const m = arg && mac(arg), model = m ? m.model : db.boms.some(b => b.code === arg) ? arg : db.boms[0].code;
  if (m && !db.boms.some(b => b.code === model)) return view(sec('部品表がありません', `<p>${h(model)} の部品表はまだ登録されていません。</p><a href="#machine-${h(m.serial)}">${h(m.serial)} へ戻る</a>`));
  const my = seq, bom = await get('/bom/' + encodeURIComponent(model)), S = bomSt, key = m ? m.serial : model; if (my !== seq) return;
  if (S.key !== key) {
    Object.assign(S, { key, q: '', wear: false, abroad: false, diff: false, open: new Set(), chosen: Object.fromEntries(bom.options.map(o => [o.group, (m && m.options[o.group]) || o.default])) });
    if (m) for (const o of bom.options) if (o.choices.includes(m.currentPower)) S.chosen[o.group] = m.currentPower; // 納入後に変えた出力を使う
  }
  const P = bom.parts, power = Object.values(S.chosen).find(v => db.configs.some(c => c.model === model && c.power === v)) || (db.configs.find(c => c.model === model) || {}).power;
  const items = (db.configs.find(c => c.model === model && c.power === power) || { items: [] }).items, inst = m ? Object.fromEntries(Karte.installedAt(db, m.serial).map(i => [i.position, i])) : {};
  const tree = Karte.bomTree(bom, S.chosen), flat = []; const walk = (ls, up) => ls.forEach(l => { const r = { ...l, up, p: P[l.child] || { name: '' }, id: [...up, l.child].join('>') }; flat.push(r); walk(l.children, [...up, l.child]); }); walk(tree, []);
  const leaf = flat.filter(r => !r.children.length), has = new Set(leaf.map(r => r.child)), byPart = Map.groupBy(items, i => i.partNo);
  // 部品表と、いま付いている部品の違い。付いている品番が部品表のどこかにあれば違いとしない
  const diff = !m ? [] : items.filter(i => inst[i.position] && !has.has(inst[i.position].partNo)).map(i => ({ ...i, now: inst[i.position].partNo })), dBy = Map.groupBy(diff, d => d.partNo);
  const sum = new Set(leaf.map(r => r.child)), kinds = f => new Set(leaf.filter(f).map(r => r.child)).size, longest = leaf.reduce((a, r) => (r.p.leadDays || 0) > (a ? a.p.leadDays : 0) ? r : a, null);
  const nowText = d => d.now ? `いまは <code>${h(d.now)}</code> ${h((part(d.now) || {}).name)}` : 'いまの品番は未確認';
  view(`<div class="hero"><div class="fig">${machineBox({ label: '加工機のイメージ', model, kw: /kW$/.test(power || '') ? power : '', opt: S.chosen, key, marks: Object.fromEntries(diff.map(d => [d.position, d.now ? 'chg' : 'chk'])) })}<p class="cap">${m ? '<span><i class="chg"></i>部品表と違う部品が付いている</span><span><i class="chk"></i>型番未確認</span>' : ''}<span>図はイメージです</span></p></div>
    <div class="info"><h2>${h(model)} の部品表</h2><p>${h(bom.name)}</p><div class="pick"><label>機種<select id="b-model">${opts(db.boms.map(b => [b.code, b.code]), model)}</select></label><label>号機<select id="b-mac">${opts(db.machines.filter(x => x.model === model).map(x => [x.serial, `${x.serial} ${x.customer}`]), m && m.serial, '選ばない（標準の構成）')}</select></label></div>
    <div class="pick">${bom.options.map((o, n) => `<label>${h(o.group || '条件')}<select data-o="${n}">${opts(o.choices.map(c => [c, c]), S.chosen[o.group])}</select></label>`).join('')}</div>
    <dl><dt>ユニット</dt><dd>${tree.length}</dd><dt>部品</dt><dd>${sum.size}種類（うち消耗品 ${kinds(r => r.p.wear)}、海外調達 ${kinds(r => r.p.origin === '海外')}）</dd>${longest ? `<dt>一番長い調達</dt><dd>${longest.p.leadDays}日　<code>${h(longest.child)}</code></dd>` : ''}</dl>
    ${diff.length ? `<p class="note w1"><b>${h(m.serial)} には、部品表と違う部品が ${diff.length}か所に付いています。</b><br>${diff.map(d => `${h(pos(d.position).name)}：${nowText(d)}`).join('<br>')}</p>` : m ? '<p class="note">履歴で追っている部位は、すべて部品表どおりです。</p>' : ''}
    <div class="btns">${m ? `<a class="btn" href="#machine-${h(m.serial)}">この号機のカルテ</a>` : ''}${db.zhizhuUrl ? `<a class="btn" href="${h(db.zhizhuUrl)}" target="zhizhu" rel="noopener">知筑で生産計画を見る</a>` : ''}</div></div></div>`
    + sec('構成', `<div class="pick"><label>品番・品名・仕様で探す<input id="b-q" type="search" value="${h(S.q)}"></label><label class="ck"><input type="checkbox" data-f="wear" ${S.wear ? 'checked' : ''}>消耗品だけ</label><label class="ck"><input type="checkbox" data-f="abroad" ${S.abroad ? 'checked' : ''}>海外調達だけ</label>${m ? `<label class="ck"><input type="checkbox" data-f="diff" ${S.diff ? 'checked' : ''}>違うところだけ</label>` : ''}</div><div id="bom"></div>`, `<button type="button" id="b-all"></button><a class="btn" href="/api/csv/bom?model=${h(encodeURIComponent(model))}">CSVで保存</a>`));
  const units = flat.filter(r => r.children.length), shown = r => [(byPart.get(r.child) || [{}])[0].position, r.child, r.up[0] || r.child].find(c => c && window.Machine3D?.has(c)) || '';
  const at = c => { const std = (items.find(i => i.position === c) || {}).partNo; return /^\d\d$/.test(c) ? flat.find(r => !r.up.length && r.child.endsWith('-' + c)) : flat.find(r => r.child === std) || flat.find(r => !r.children.length && r.child.startsWith(c)); };
  bomInfo = c => { const r = at(c), i = inst[c]; if (!r) return ''; return (r.children.length ? `<p><code>${h(r.child)}</code></p>` : `<p>${i ? 'いま' : '部品表'}：${i ? pn(i.partNo) : pn(r.child)}</p>`) + '<button type="button" class="link" data-row>表で見る</button>'; };
  bomRows = unit => rowsIn(tree, P, unit); let picked = '';
  const draw = () => {
    const q = S.q.trim().toLowerCase(), on = q || S.wear || S.abroad || S.diff, hit = r => !r.children.length && (!q || (r.child + ' ' + r.p.name + ' ' + r.p.spec).toLowerCase().includes(q)) && (!S.wear || r.p.wear) && (!S.abroad || r.p.origin === '海外') && (!S.diff || dBy.has(r.child));
    const show = new Set(); let n = 0; if (on) for (const r of flat) if (hit(r)) { n++; show.add(r.id); r.up.forEach((_, i) => show.add(r.up.slice(0, i + 1).join('>'))); }
    const rows = flat.filter(r => on ? show.has(r.id) : r.up.every((_, i) => S.open.has(r.up.slice(0, i + 1).join('>'))));
    const count = r => new Set((function all(x) { return x.children.flatMap(c => c.children.length ? all(c) : [c.child]); })(r)).size;
    $('b-all').hidden = !!on; $('b-all').textContent = S.open.size ? 'すべて閉じる' : 'すべて開く';
    $('bom').innerHTML = (on ? `<p role="status">${n}行見つかりました。</p>` : '') + (rows.length ? `<table class="stack bomt"><thead><tr><th>部品</th><th class="n">員数</th><th class="n">1台分</th><th>区分</th><th>調達</th><th>仕様</th></tr></thead><tbody>${rows.map(r => {
      const k = r.children.length, op = on || S.open.has(r.id), d = dBy.get(r.child), name = `${part(r.child) ? `<a href="#part-${h(encodeURIComponent(r.child))}"><code>${h(r.child)}</code></a>` : `<code>${h(r.child)}</code>`} ${h(k ? r.p.name.replace(model + ' ', '') : r.p.name)}`;
      return `<tr class="${k ? 'unit' : ''} ${picked === r.id ? 'on' : ''}" data-id="${h(r.id)}"><td data-l="部品" style="--d:${r.up.length}">${k ? `<button type="button" class="tw" aria-expanded="${op}" ${on ? 'disabled' : ''}><i>${op ? '−' : '＋'}</i><span>${name}</span></button>` : name}${r.p.wear ? ' <span class="tag">消耗品</span>' : ''}${r.option ? ` <span class="tag chg">${h(r.option)}</span>` : ''}${(d || []).map(x => `<br><span class="tag ${x.now ? 'chg' : 'chk'}">${h(pos(x.position).name)}</span> ${nowText(x)}`).join('')}</td><td data-l="員数" class="n">${k ? '' : r.qty + ' ' + h(r.p.unit || '')}</td><td data-l="1台分" class="n">${k ? count(r) + '種類' : r.total}</td><td data-l="区分">${h(k ? '組立品' : r.p.kind)}</td><td data-l="調達">${k ? '' : h(r.p.origin) + (r.p.leadDays == null ? '' : `　${r.p.leadDays}日`)}</td><td data-l="仕様">${h(r.p.spec)}${r.p.drawing ? ` <span class="hint">図番 ${h(r.p.drawing)}</span>` : ''}</td></tr>`;
    }).join('')}</tbody></table>` : '<p>該当する部品はありません。</p>');
  };
  $('b-model').onchange = e => { location.hash = 'bom-' + e.target.value; }; $('b-mac').onchange = e => { location.hash = 'bom-' + (e.target.value || model); };
  $$('[data-o]').forEach(x => x.onchange = () => { S.chosen[bom.options[x.dataset.o].group] = x.value; bomView(arg); });
  $('b-q').oninput = e => { S.q = e.target.value; draw(); }; $$('[data-f]').forEach(x => x.onchange = () => { S[x.dataset.f] = x.checked; draw(); });
  $('b-all').onclick = () => { S.open = new Set(S.open.size ? [] : units.map(r => r.id)); draw(); };
  $('bom').onclick = e => {
    const tr = e.target.closest('tr[data-id]'); if (!tr || e.target.closest('a')) return; const id = tr.dataset.id;
    if (e.target.closest('.tw')) { S.open.has(id) ? S.open.delete(id) : S.open.add(id); draw(); document.querySelector(`[data-id="${CSS.escape(id)}"] .tw`)?.focus(); }
    picked = id; $$('#bom tr.on').forEach(x => x.classList.remove('on')); document.querySelector(`[data-id="${CSS.escape(id)}"]`)?.classList.add('on'); if (!window.Machine3D) return;
    const r = flat.find(x => x.id === id), c = shown(r); if (r.children.length || c !== r.up[0]) Machine3D.pick(c); else Machine3D.part(r.up[0].slice(-2), rowsIn(tree, P, r.up[0].slice(-2)).find(x => x.id === r.child)); // 位置を持たない小さい部品は、その部品だけを大きく見せる
  };
  // 立体図で選んだ場所を、表で開いて見せる。部位コード・ユニットの2けた・品番の先頭のどれかが届く
  document.querySelector('.hero .fig').addEventListener('m3pick', e => {
    const { code: c, part: no, unit } = e.detail; if (!c && !no) { picked = ''; return draw(); }
    const r = no ? flat.find(x => x.child === no && x.up[0]?.endsWith('-' + unit)) : at(c); if (!r || r.id === picked) return;
    if (S.q || S.wear || S.abroad || S.diff) { Object.assign(S, { q: '', wear: false, abroad: false, diff: false }); $('b-q').value = ''; $$('[data-f]').forEach(x => x.checked = false); }
    r.up.forEach((_, i) => S.open.add(r.up.slice(0, i + 1).join('>'))); if (r.children.length) S.open.add(r.id); picked = r.id; draw(); // 図が画面の外へ流れないよう、ここでは表を動かさない
  });
  document.querySelector('.hero .fig').addEventListener('click', e => { if (e.target.closest('[data-row]')) document.querySelector('#bom tr.on')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); });
  draw();
}
