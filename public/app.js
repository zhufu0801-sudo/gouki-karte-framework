'use strict';
const $ = i => document.getElementById(i), $$ = s => [...document.querySelectorAll(s)];
const h = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
let me = null, demo = false, db = null, seq = 0, draft = null;
const LV = { viewer: 1, staff: 2, admin: 3 }, ROLE = { viewer: '閲覧', staff: '業務', admin: '管理者' };
const can = r => LV[me.role] >= LV[r];
const zz = () => !!db.zhizhu?.linked, own = r => can(r) && !zz(); // zz：知筑と連携中。機械・お客様・部品・在庫・発注は知筑が正本なので、ここでは変えない（own が false）

async function api(method, path, body) {
  let r;
  try { r = await fetch('/api' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) }); } catch { throw new Error('サーバーにつながりません。号機カルテが起動しているか確認してください。'); }
  const v = await r.json().catch(() => ({}));
  if (r.status === 401 && me) { me = null; login('ログインの期限が切れました。もう一度ログインしてください。'); }
  if (!r.ok) throw Object.assign(new Error((v.details || [v.error || '処理できませんでした']).join('\n')), { status: r.status });
  return v;
}
const post = (p, b = {}) => api('POST', p, b), put = (p, b) => api('PUT', p, b), get = p => api('GET', p);
let tt; const toast = m => { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, 3500); };
const er = e => `<p class="note er" role="alert">${h(e.message).replace(/\n/g, '<br>')}</p>`;

const pos = c => db.positions.find(p => p.code === c), part = n => db.parts.find(p => p.partNo === n), mac = s => db.machines.find(m => m.serial === s), site = c => (db.sites.find(s => s.code === c) || {}).name || c;
const fd = d => { if (!d) return '納期確認'; const [y, m, x] = d.split('-').map(Number); return `${y}/${m}/${x}（${'日月火水木金土'[new Date(Date.UTC(y, m - 1, x)).getUTCDay()]}）`; };
const ft = t => new Date(t).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Tokyo' }); // 日付の計算と同じく日本時間で表示する
const pn = n => n ? `<a href="#part-${h(encodeURIComponent(n))}"><code>${h(n)}</code></a> ${h((part(n) || {}).name)}` : '<span class="tag chk">型番未確認</span>';
const opts = (list, v, blank) => (blank === undefined ? '' : `<option value="">${h(blank)}</option>`) + list.map(([k, t]) => `<option value="${h(k)}" ${String(k) === String(v ?? '') ? 'selected' : ''}>${h(t)}</option>`).join('');
const siteOpts = () => db.sites.map(s => [s.code, s.name]);
const btn = (act, text, data = {}, cls = '') => `<button type="button" class="${cls}" data-act="${act}" ${Object.entries(data).map(([k, v]) => `data-${k}="${h(v)}"`).join(' ')}>${h(text)}</button>`;
const table = (head, rows, empty = '該当するものはありません。') => rows.length ? `<table class="stack"><thead><tr>${head.map(x => `<th class="${x[0] === '#' ? 'n' : ''}">${h(x.replace('#', ''))}</th>`).join('')}</tr></thead><tbody>${rows.map(r => typeof r === 'string' ? r : `<tr>${r.map((c, i) => `<td data-l="${h(head[i].replace('#', ''))}" class="${head[i][0] === '#' ? 'n' : head[i] === '' ? 'a' : ''}">${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : `<p>${h(empty)}</p>`;
const sec = (title, inner, right = '') => `<section class="sec"><div class="top"><h2>${title}</h2><div class="btns">${right}</div></div>${inner}</section>`;

// 入力用のダイアログ。fields: [キー, 見出し, 種類, 値, 選択肢や補足]
function ask(title, fields, submit, { ok = '保存', intro = '' } = {}) {
  const d = document.createElement('dialog');
  d.innerHTML = `<form><h2>${h(title)}</h2>${intro}${fields.map(([k, label, type, v, x]) => type === 'check' ? `<label class="ck"><input type="checkbox" name="${k}" ${v ? 'checked' : ''}>${h(label)}</label>` : `<label>${h(label)}${type === 'select' ? `<select name="${k}">${opts(x, v)}</select>` : type === 'area' ? `<textarea name="${k}">${h(v)}</textarea>` : `<input name="${k}" type="${type}" value="${h(v)}" ${type === 'number' ? 'min="0" inputmode="numeric"' : ''} ${type === 'password' ? 'autocomplete="new-password"' : ''}>${typeof x === 'string' ? `<span class="hint">${h(x)}</span>` : ''}`}</label>`).join('')}<div class="err"></div><div class="btns"><button class="go">${h(ok)}</button><button type="button" class="x">やめる</button></div></form>`;
  document.body.append(d); d.showModal(); d.querySelector('.x').onclick = () => d.close(); d.onclose = () => d.remove();
  const f = d.querySelector('form'); f.onsubmit = async e => {
    e.preventDefault(); const b = {}; for (const [k, , t] of fields) b[k] = t === 'check' ? f.elements[k].checked : f.elements[k].value;
    const go = f.querySelector('.go'); go.disabled = true;
    try { await submit(b); d.close(); } catch (x) { d.querySelector('.err').innerHTML = er(x); } finally { go.disabled = false; }
  };
  return d;
}
const done = async (m = '保存しました') => { toast(m); await route(); };

// ---- 機械の図 ----
// key: [[色の種類, 説明], …]
const drawing = (m, key, side) => `<div class="hero"><div class="fig">${machineBox({ label: '加工機のイメージ。部位の色で状態を示す', key: current + location.hash, model: m.model, kw: m.currentPower, opt: m.options })}<p class="cap">${key.map(([c, t]) => `<span><i class="${c}"></i>${h(t)}</span>`).join('')}<span>図はイメージです</span></p></div><div class="info">${side}</div></div>`;
const paint = map => { $$('#app .mc [data-pos]').forEach(g => g.setAttribute('class', map[g.dataset.pos] || '')); const m = document.querySelector('#app .m3'); if (m) m.dataset.marks = JSON.stringify(map); }; // 平面図にない部位は data-marks で立体図に伝える
// 立体の図で部位を押したときの説明。いま開いている号機の部品を出す
window.machineInfo = c => { if (current === 'bom') return bomInfo(c); if (/^\d\d$/.test(c)) return ''; const s = /^#(?:machine|upgrade)-(.+)$/.exec(location.hash), m = s && db && mac(decodeURIComponent(s[1])), i = m && Karte.installedAt(db, m.serial, current === 'machine' && mdate >= m.shippedOn && mdate < db.asOf ? mdate : db.asOf).find(x => x.position === c), r = m && current === 'upgrade' && Karte.plan(db, m.serial, upw).rows.find(x => x.position === c); return !m ? '' : (i ? `<p>いま：${pn(i.partNo)}</p>` : '<p>いま付いている部品はありません</p>') + (r && ['replace', 'add'].includes(r.result) ? `<p>${h(upw)}では：${pn(r.order)}</p>` : r ? `<p>${{ keep: 'そのまま使えます', check: '現物確認が必要です', included: '本体に付属します' }[r.result] || ''}</p>` : ''); };

// ---- 画面 ----
const V = { bom: bomView };
V.machines = () => {
  const open = new Set((V.cases.list || []).filter(c => c.status === 'open').map(c => c.serial));
  const un = m => Karte.installedAt(db, m.serial).filter(i => !i.partNo).length, low = db.parts.filter(p => !p.discontinued && Karte.stockOf(db, p.partNo).reduce((n, s) => n + s.available, 0) < p.reorderPoint).length, chk = db.machines.filter(un).length;
  const tile = (to, t, n, u, warn) => `<a class="tile ${warn && n ? 'warn' : ''}" href="#${to}">${t}<b>${n}<small>${u}</small></b></a>`;
  view(`<div class="tiles">${tile('machines', '出荷した号機', db.machines.length, '台')}${tile('machines', '型番未確認がある号機', chk, '台', true)}${tile('cases', '進行中の案件', open.size, '件')}${tile('stock', '補充の目安を下回る部品', low, '品目', true)}</div>` + sec('号機一覧', `<label class="find">号機番号・お客様・地域で探す<input id="q" type="search"></label><div id="list"></div>`, own('staff') ? '<a class="btn go" href="#newmachine">号機を登録する</a>' : ''));
  const draw = () => { const q = $('q').value.trim().toLowerCase(); $('list').innerHTML = table(['号機番号', 'お客様', '機種', 'いまの仕様', '出荷日', '状態'], db.machines.filter(m => (m.serial + m.customer + m.area + m.model).toLowerCase().includes(q)).map(m => { const un = Karte.installedAt(db, m.serial).filter(i => !i.partNo).length; return [`<a href="#machine-${h(m.serial)}"><b>${h(m.serial)}</b></a>`, h(m.customer), `<code>${h(m.model)}</code>`, h(m.currentPower) + (m.currentPower !== m.power ? `（出荷時 ${h(m.power)}）` : ''), fd(m.shippedOn), [un ? `<span class="tag chk">型番未確認 ${un}</span>` : '', open.has(m.serial) ? '<span class="tag chg">案件あり</span>' : ''].filter(Boolean).join(' ') || '―']; }), db.machines.length ? undefined : 'まだ号機がありません。先に「マスター」で部品と標準構成を登録してください。'); };
  $('q').oninput = draw; draw();
};
let mdate = '', monly = false;
V.machine = async s => {
  const m = mac(s); if (!m) return view(sec('号機が見つかりません', '<a href="#machines">号機一覧へ</a>'));
  const hist = await get(`/machines/${encodeURIComponent(s)}/history`), until = mdate && mdate >= m.shippedOn && mdate < db.asOf ? mdate : db.asOf;
  const now = Karte.installedAt(db, s, until), sh = Object.fromEntries(Karte.shippedConfig(db, s).map(i => [i.position, i.partNo])), diff = now.filter(i => i.partNo !== sh[i.position]);
  const list = monly ? diff : now, ev = Object.fromEntries(db.events.filter(e => e.serial === s).map(e => [e.id, e])), groups = [...new Set(db.positions.map(p => p.group))];
  const un = now.filter(i => !i.partNo);
  view(drawing(m, [['chg', '出荷時と品番が違う'], ['chk', '型番未確認']], `<h2>${h(s)}</h2><dl><dt>お客様</dt><dd>${h(m.customer)}</dd><dt>機種・出力</dt><dd>${h(m.model)}・${h(m.currentPower)}${m.currentPower !== m.power ? `（出荷時 ${h(m.power)}）` : ''}</dd><dt>出荷日</dt><dd>${fd(m.shippedOn)}</dd>${Object.keys(m.options).length ? `<dt>オプション</dt><dd>${h(Object.entries(m.options).filter(([, v]) => v !== m.power && v !== 'なし').map(([k, v]) => `${k} ${v}`).join('、') || 'なし')}</dd>` : ''}${m.area ? `<dt>地域</dt><dd>${h(m.area)}</dd>` : ''}${m.note ? `<dt>メモ</dt><dd>${h(m.note)}</dd>` : ''}</dl><p><b>${diff.length}か所</b>が出荷時と違う品番です。${un.length ? `<span class="tag chk">型番未確認 ${un.length}</span>` : ''}</p>
    <div class="btns">${can('staff') ? `<a class="btn go" href="#record-${h(s)}">交換・確認を登録</a>` : ''}<a class="btn" href="#upgrade-${h(s)}">アップグレードを計算</a>${db.boms.some(b => b.code === m.model) ? `<a class="btn" href="#bom-${h(s)}">部品表</a>` : ''}${can('staff') ? btn('editMachine', '号機情報を変更', { id: s }) : ''}</div>${db.shindanUrl ? `<p style="margin:14px 0 0"><a target="shindan" rel="noopener" href="${h(db.shindanUrl)}/#cases?machine=${h(encodeURIComponent(s))}">この号機の故障対応を見る</a></p>` : ''}`)
    + sec(`${fd(until)}に付いている部品`, `<label class="ck"><input type="checkbox" id="only" ${monly ? 'checked' : ''}>出荷時と違う部位だけ表示</label>` + table(['部位', '付いている部品', '#数量', '取付日', '出荷時の品番'], groups.flatMap(g => { const r = list.filter(i => pos(i.position).group === g); return r.length ? [`<tr class="grp"><td colspan="5">${h(g)}</td></tr>`, ...r.map(i => [h(pos(i.position).name), pn(i.partNo), i.qty, fd(i.installedOn), i.partNo === sh[i.position] ? '同じ' : `<span class="tag chg">変更あり</span> <code>${h(sh[i.position] || 'なし')}</code>`])] : []; })), `<label>この日の構成を見る<input type="date" id="on" min="${m.shippedOn}" max="${db.asOf}" value="${until}"></label>`)
    + sec('履歴', `<ol class="plain">${hist.map(e => `<li><b class="${e.voidedAt ? 'voided' : ''}">${fd(e.date)}　${h(e.title)}</b> ${e.voidedAt ? `<span class="tag chk">取消済み</span><br>${h(e.voidReason)}（${h(e.voidedBy)}・${ft(e.voidedAt)}）` : `${e.type !== 'ship' && can('admin') && !(zz() && e.externalId?.startsWith('zhizhu:')) ? btn('voidEvent', 'この登録を取り消す', { id: e.id }, 'link') : ''}<br>${e.note ? h(e.note) + '<br>' : ''}${e.type === 'ship' ? `${ev[e.id].changes.length}部位を記録` : ev[e.id].changes.map(c => `${h(pos(c.position).name)}：<code>${h(c.from || '未確認')}</code> → <code>${h(c.to || '未確認')}</code>${c.qty > 1 ? ' ×' + c.qty : ''}`).join('<br>')}`}<br><span class="hint">${h([e.source, '登録：' + e.createdBy].filter(Boolean).join('　'))}</span>${e.caseId ? ` <a href="#case-${e.caseId}">案件 ${e.caseId}</a>` : ''}</li>`).join('')}</ol>`));
  paint(Object.fromEntries(diff.map(i => [i.position, i.partNo ? 'chg' : 'chk'])));
  $('on').onchange = e => { mdate = e.target.value; V.machine(s); }; $('only').onchange = e => { monly = e.target.checked; V.machine(s); };
};
// 操作記録の内容（JSON）を、画面の言葉に直す
const AL = { canWrite: '書き込み', role: '権限', active: '利用', password: 'パスワード', site: '拠点', toSite: '移動先', qty: '数量', note: 'メモ', partNo: '品番', date: '日付', from: '変更前', to: '変更後', customer: '納入先', area: '地域', model: '機種', power: '出力', shippedOn: '出荷日', id: '番号', title: '件名', changes: '交換', reason: '理由', serial: '号機', eventId: '履歴番号', name: '名前', leadDays: '納期（日）', discontinued: '生産終了', successor: '後継品', items: '件数', added: '追加', updated: '更新', same: '変更なし', chars: '文字数' };
const AV = { active: ['停止', '有効'], canWrite: ['不可', '可'], discontinued: ['いいえ', 'はい'] };
const auditVal = (k, v) => typeof v === 'boolean' ? (AV[k] || ['いいえ', 'はい'])[+v] : k === 'role' ? ROLE[v] || v : k === 'site' || k === 'toSite' ? site(v)
  : k === 'changes' && Array.isArray(v) ? v.map(c => `${(pos(c.position) || {}).name || c.position} ${c.from || '未確認'}→${c.to || 'なし'}${c.qty > 1 ? ` ×${c.qty}` : ''}`).join('、')
  : v && typeof v === 'object' ? `（${auditObj(v)}）` : v;
const auditObj = o => Object.entries(o).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length)).map(([k, v]) => `${AL[k] || k}：${auditVal(k, v)}`).join('、');
const auditText = s => { if (!/^\{/.test(s)) return s; try { return auditObj(JSON.parse(s)); } catch { return s; } };
const how = l => ({ stock: site(db.policy.shipFrom) + 'の在庫', transfer: site(l.site) + 'の在庫を' + site(db.policy.shipFrom) + 'へ移動', inbound: '入荷予定 ' + l.ref, order: '新規発注', ask: '仕入先へ納期確認' })[l.kind] + (l.qty > 1 ? ` ${l.qty}個` : '');
const cls = { replace: 'rep', add: 'rep', included: 'inc', check: 'chk' };
const judge = (p, power) => table(['判定', '部位', 'いま', power + 'の構成'], ['check', 'replace', 'add', 'included', 'keep'].flatMap(k => p.rows.filter(r => r.result === k)).map(r => [{ replace: '<span class="tag rep">交換</span>', add: '<span class="tag rep">追加</span>', included: '<span class="tag inc">付属</span>', check: '<span class="tag chk">現物確認</span>', keep: 'そのまま' }[r.result], h(pos(r.position).name), r.current || r.result === 'check' ? pn(r.current) : 'なし', r.result === 'keep' ? (r.newer ? '後継・代替品が付いているため交換不要' : '同じ') : r.result === 'included' ? `${h(pos(r.includedBy).name)}に付属（単品の手配は不要）` : pn(r.order)]));
let upw = '';
V.upgrade = s => {
  const m = mac(s); if (!m) return V.machine(s);
  const ps = db.configs.filter(c => c.model === m.model).map(c => c.power); if (!ps.includes(upw) || upw === m.currentPower) upw = ps.find(p => parseFloat(p) > parseFloat(m.currentPower)) || (m.currentPower === '手動' && ps.find(p => p === 'NC')) || m.currentPower;
  if (!ps.includes(upw)) return view(sec('標準構成がありません', `<p>${h(m.model)} の標準構成をマスターに登録してください。</p>`));
  const p = Karte.plan(db, s, upw), o = Karte.plan(db, s, upw, 'shipped'), oc = (V.cases.list || []).find(c => c.serial === s && c.status === 'open'), n = k => p.rows.filter(r => k.includes(r.result)).length;
  const extra = o.parts.filter(x => !p.worst.parts.some(y => y.partNo === x.partNo)), lack = p.parts.filter(x => !o.parts.some(y => y.partNo === x.partNo)), name = x => h(part(x.partNo).name);
  const cfgNote = (db.configs.find(c => c.model === m.model && c.power === upw) || {}).note;
  const alt = p.parts.map(x => { const n = part(x.partNo).successor, y = n && Karte.supply(db, n, x.need); return y && y.ready && (!x.ready || y.ready < x.ready) ? `<p class="note"><b>${name(x)}は、代替品なら ${fd(y.ready)} にそろいます。</b><br>${pn(n)}</p>` : ''; }).join('');
  const t = d => Date.parse(d + 'T00:00Z'), a = t(db.asOf), last = Math.max(a + 864e5, ...p.parts.filter(x => x.ready).map(x => t(x.ready)));
  view(drawing(m, [['rep', '替える'], ['inc', '本体に付属'], ['chk', '現物確認が必要']], `<h2><a href="#machine-${h(s)}">${h(s)}</a></h2><p>${h(m.customer)}</p><div class="pick"><label>目標の仕様（いま ${h(m.currentPower)}）<select id="pw">${opts(ps.map(x => [x, x]), upw)}</select></label></div>
    ${p.nothing ? '<p class="big">替える部品はありません</p>' : `<p style="margin:0">部品がそろう最短日</p><p class="big">${fd(p.ready)}</p><p>${n(['replace', 'add'])}部位を交換、${n(['keep'])}部位はそのまま使えます。${p.blockers.length ? `最後に届くのは${p.blockers.map(b => h(part(b).name)).join('、')}です。` : ''}</p>
    ${p.checks.length ? `<p class="note w1"><b>現物確認が必要：${p.checks.map(r => h(pos(r.position).name)).join('、')}</b><br>交換が必要と分かった場合は ${fd(p.worst.ready)} になります。</p>` : extra.length || lack.length ? `<p class="note"><b>出荷時の記録だけで見積もると ${fd(o.ready)}</b><br>${extra.length ? extra.map(name).join('、') + 'を余分に手配するところでした。' : ''}${lack.length ? lack.map(name).join('、') + 'が漏れるところでした。' : ''}</p>` : ''}
    ${alt}${cfgNote ? `<p class="hint">${h(cfgNote)}</p>` : ''}
    <div class="btns">${oc ? `<a class="btn go" href="#case-${oc.id}">進行中の案件 ${oc.id} を開く</a>` : can('staff') ? btn('newCase', 'この内容で案件を作る', { id: s, power: upw }, 'go') : ''}</div>`}`)
    + (p.nothing ? '' : sec(`手配する部品と、${h(site(db.policy.shipFrom))}にそろう日`, `<ol class="bars">${[...p.parts].sort((x, y) => (y.ready || '9').localeCompare(x.ready || '9')).map(x => `<li><div><b>${name(x)}</b> ×${x.need}<br><code>${h(x.partNo)}</code>　<span class="how">使える在庫：${x.stock.map(q => `${h(q.name)} ${q.available}`).join('・')}</span></div><div><div class="bar ${p.blockers.includes(x.partNo) ? 'last' : ''}"><i style="width:${x.ready ? (t(x.ready) - a) / (last - a) * 100 : 100}%"></i></div><b class="d">${x.ready === db.asOf ? 'いま使える' : fd(x.ready)}</b> <span class="how">${x.lines.map(l => h(how(l))).join('＋')}${(n => n ? `　在庫と入荷予定では ${n}個不足` : '')(x.lines.filter(l => l.kind === 'order' || l.kind === 'ask').reduce((n, l) => n + l.qty, 0))}</span></div></li>`).join('')}</ol>`)) + sec('部位ごとの判定', judge(p, upw)));
  paint(Object.fromEntries(p.rows.map(r => [r.position, cls[r.result] || '']))); $('pw').onchange = e => { upw = e.target.value; V.upgrade(s); };
};
const STAT = { open: '進行中', done: '完了', cancelled: '中止' };
V.cases = () => view(sec('アップグレード案件', table(['案件', '号機番号', 'お客様', '目標', '状態', '部品', '希望日'], V.cases.list.map(c => [`<a href="#case-${c.id}"><b>案件 ${c.id}</b></a>`, `<a href="#machine-${h(c.serial)}">${h(c.serial)}</a>`, h(c.customer), h(c.power), STAT[c.status], c.status !== 'open' ? '―' : c.checks ? `<span class="tag chk">現物確認 ${c.checks}</span>` : c.ready === 'held' ? '<span class="tag chg">引当済み</span>' : '<span class="tag rep">未手配あり</span>', c.dueDate ? fd(c.dueDate) : '―']), 'まだ案件がありません。号機の「アップグレードを計算」から作れます。')));
V.case = async id => {
  const c = await get('/cases/' + id), m = mac(c.serial), p = c.plan, W = can('staff') && c.status === 'open';
  const missing = p ? p.parts.filter(x => x.missing) : [], hand = p && !p.checks.length && p.parts.every(x => x.inHand >= x.need);
  const heldDate = p && !missing.length ? p.parts.flatMap(x => x.held.map(r => r.date)).filter(Boolean).sort().pop() : null;
  view(sec(`案件 ${c.id}　${h(c.power)}へアップグレード`, `<dl><dt>号機番号</dt><dd><a href="#machine-${h(c.serial)}">${h(c.serial)}</a>　${h(m.customer)}</dd><dt>状態</dt><dd>${STAT[c.status]}${c.event ? `（${fd(c.event.date)}に作業）` : ''}</dd><dt>希望日</dt><dd>${c.dueDate ? fd(c.dueDate) : '未定'}</dd><dt>作成</dt><dd>${h(c.createdBy)}・${ft(c.createdAt)}</dd>${c.note ? `<dt>メモ</dt><dd>${h(c.note)}</dd>` : ''}</dl>
    ${!p ? '' : p.nothing ? '<p class="note">この号機は、すでに目標の構成です。案件を中止してください。</p>' : p.checks.length ? `<p class="note w1"><b>先に現物確認が必要です：${p.checks.map(r => h(pos(r.position).name)).join('、')}</b><br>確認した品番を<a href="#record-${h(c.serial)}">登録</a>すると、必要な部品が決まります。</p>` : hand ? '<p class="note"><b>部品が手元にそろいました。</b>作業が終わったら「作業完了を登録」を押してください。</p>' : missing.length ? `<p class="note er"><b>まだ手配していない部品が ${missing.length} 品目あります。</b>${p.parts.some(x => x.held.length) ? (zz() ? '知筑で発注すると、入荷予定としてここに出ます。' : '下の「発注する」から発注を登録してください。') : '「在庫と入荷予定を引き当てる」を押し、足りない分は' + (zz() ? '知筑で' : '') + '発注してください。'}</p>` : `<p class="note"><b>すべて手配済みです。</b>最後の入荷予定は ${fd(heldDate)} です。</p>`}`,
    W ? (p.nothing ? '' : btn('caseReserve', '在庫と入荷予定を引き当てる', { id: c.id, v: c.version }, hand || !missing.length ? '' : 'go') + (hand ? btn('caseDone', '作業完了を登録', { id: c.id, v: c.version }, 'go') : '')) + btn('caseEdit', '変更', { id: c.id }) + btn('caseCancel', '案件を中止', { id: c.id, v: c.version }) : '')
    + (p && !p.nothing ? sec('必要な部品', table(['部品', '#必要', '引き当て', '#不足', ''], p.parts.map(x => [pn(x.partNo), x.need, x.held.length ? x.held.map(r => r.site ? `${h(site(r.site))}の在庫 ${r.qty}` : `<a href="#orders">PO-${r.orderId}</a> ${r.qty}（${fd(r.date)}入荷予定）`).join('<br>') : 'なし', x.missing || '0', x.missing && W && !zz() ? btn('caseOrder', '発注する', { id: c.id, v: c.version, part: x.partNo, n: x.missing }) : '']), '確定した部品はまだありません。'), x_release(c, W)) + sec('部位ごとの判定', judge(p, c.power)) : ''));
  V.case.cur = c;
};
const x_release = (c, W) => W && c.plan.parts.some(x => x.held.length) ? btn('caseRelease', '引き当てをすべて外す', { id: c.id, v: c.version }, 'link') : '';
V.stock = () => {
  view(sec('在庫', `<div class="pick"><label>品番・品名で探す<input id="q" type="search"></label><label class="ck"><input type="checkbox" id="low">補充の目安を下回る部品だけ</label></div><div id="list"></div>`, '<a class="btn" href="/api/csv/stock">CSVで保存</a>'));
  const draw = () => { const q = $('q').value.trim().toLowerCase(); $('list').innerHTML = table(['部品', '仕様', ...db.sites.map(s => '#' + s.name), '#使える合計', '#補充の目安', '状態'], db.parts.map(p => ({ p, s: Karte.stockOf(db, p.partNo) })).map(x => ({ ...x, a: x.s.reduce((n, y) => n + y.available, 0) })).filter(({ p, a }) => (p.partNo + p.name + p.spec).toLowerCase().includes(q) && (!$('low').checked || a < p.reorderPoint)).map(({ p, s, a }) => [pn(p.partNo), h(p.spec), ...s.map(y => y.onHand + (y.reserved ? `<br><span class="hint">引当 ${y.reserved}</span>` : '')), a, p.reorderPoint || '―', p.discontinued ? '生産終了' : a < p.reorderPoint ? '<span class="tag rep">補充</span>' : '―'])); };
  $('q').oninput = $('low').onchange = draw; draw();
};
const KIND = { initial: '初期在庫', receipt: '入庫', issue: '出庫', transfer: '移動', adjust: '棚卸', return: '取消で戻し', sync: '知筑に合わせた' };
V.part = async no => {
  const p = part(no); if (!p) return view(sec('品番が見つかりません', '<a href="#stock">在庫へ</a>'));
  const r = await get(`/parts/${encodeURIComponent(no)}/moves`), used = db.machines.filter(m => Karte.installedAt(db, m.serial).some(i => i.partNo === no));
  const a = (k, t) => btn('stock', t, { id: no, k });
  view(sec(`<code>${h(no)}</code>　${h(p.name)}`, `<dl><dt>種類・仕様</dt><dd>${h(catName(p.category))}　${h(p.spec)}</dd><dt>調達日数</dt><dd>${p.leadDays == null ? '未設定' : p.leadDays + '日'}</dd>${p.discontinued ? `<dt>状態</dt><dd>生産終了</dd>` : ''}${p.successor ? `<dt>後継・代替品</dt><dd>${pn(p.successor)}</dd>` : ''}${p.includes ? `<dt>付属する部位</dt><dd>${p.includes.map(c => h(pos(c).name)).join('、')}</dd>` : ''}</dl>` + table(['拠点', '#在庫', '#引当', '#使える数'], Karte.stockOf(db, no).map(s => [h(s.name), s.onHand, s.reserved, s.available])), zz() ? '' : can('staff') ? a('receipt', '入庫') + a('issue', '出庫') + a('transfer', '拠点間の移動') + a('adjust', '棚卸') + (can('admin') ? btn('partEdit', '部品情報を変更', { id: no }) : '') : '')
    + (r.boms.length ? sec('この部品を使う機種', `<p>${r.boms.map(b => `<a href="#bom-${h(b)}">${h(b)} の部品表</a>`).join('　')}</p>`) : '') + sec('引き当て', table(['引き当て先', '元', '#数量'], r.holds.map(x => [x.caseId ? `<a href="#case-${x.caseId}">案件 ${x.caseId}（${h(x.serial)}）</a>` : h(x.note), x.site ? h(site(x.site)) + 'の在庫' : 'PO-' + x.orderId, x.qty]), '引き当てはありません。')) + sec('この部品が付いている号機', table(['号機番号', 'お客様'], used.map(m => [`<a href="#machine-${h(m.serial)}">${h(m.serial)}</a>`, h(m.customer)]))) + sec('在庫の動き（新しい順に200件まで）', table(['日時', '種類', '拠点', '#数量', '内容', '担当'], r.moves.map(x => [ft(x.at), KIND[x.kind], h(site(x.site)), (x.qty > 0 ? '+' : '') + x.qty, h(x.note), h(x.by)]), 'まだ動きがありません。')));
};
V.orders = async () => {
  const l = await get('/orders'); V.orders.list = l;
  view(sec('発注と入荷予定', table(['発注', '部品', '納入先', '#残り', '#引当', '入荷予定日', '仕入先', ''], l.filter(o => o.status === 'open').map(o => [`<code>PO-${o.id}</code>`, pn(o.partNo), h(site(o.site)), `${o.qty - o.received} / ${o.qty}`, o.held, fd(o.date) + (o.date < db.asOf ? ' <span class="tag rep">予定日超過</span>' : ''), h(o.supplier), own('staff') ? btn('receive', '入荷', { id: o.id }) + ' ' + btn('orderEdit', '変更', { id: o.id }) + ' ' + btn('orderCancel', '取消', { id: o.id }) : '']), '入荷待ちの発注はありません。'), own('staff') ? btn('orderNew', '発注を登録', {}, 'go') : '')
    + sec('終わった発注', table(['発注', '部品', '納入先', '#数量', '結果'], l.filter(o => o.status !== 'open').slice(-100).reverse().map(o => [`<code>PO-${o.id}</code>`, pn(o.partNo), h(site(o.site)), o.received, o.status === 'done' ? '入荷済み' : '取消']))));
};

// ---- 交換・確認の登録 ----
V.record = s => { if (!draft || draft.from !== (s || '')) draft = { from: s || '', type: 'replace', serial: s || '', date: db.asOf, note: '', source: '', site: '', text: '', items: s ? [{ position: '', partNo: '', qty: 1 }] : [], ok: false }; drawRecord(); };
// 号機を選んだら、その機種にある部位だけを出す
const places = s => { const on = s && mac(s) ? new Set(Karte.installedAt(db, s).map(i => i.position)) : null; return on && on.size ? db.positions.filter(p => on.has(p.code) || draft.items.some(i => i.position === p.code)) : db.positions; };
function drawRecord(msg = '') {
  const d = draft, unk = d.type === 'unknown';
  view(sec('交換・確認を登録', `<div class="two"><div><h3>報告書やメールから読み取る</h3><label for="text">本文<textarea id="text" placeholder="修理報告書やメールの本文を貼り付けてください">${h(d.text)}</textarea></label><div class="btns">${btn('read', '品番を読み取る')}${db.ai ? btn('readAi', 'AIで読み取る') : ''}</div><p class="hint">「品番を読み取る」は決まった規則だけで動きます。${db.ai ? 'AIには本文と部品一覧を送ります。台帳にあるお客様名・電話番号・メールアドレスは伏せて送ります。' : ''}読み取らずに、「登録する内容」へ直接入力することもできます。</p></div>
  <div><h3>登録する内容</h3><div class="pick"><label>種類<select data-d="type">${opts([['replace', '部品を交換した'], ['confirm', '現物で品番を確認した'], ['unknown', '別品と判明（品番は不明）']], d.type)}</select></label><label>号機番号<select data-d="serial">${opts(db.machines.map(m => [m.serial, m.serial]), d.serial, '選んでください')}</select></label><label>日付<input type="date" data-d="date" value="${h(d.date)}" max="${db.asOf}"></label></div>
  ${d.items.map((i, n) => `<div class="row"><select aria-label="部位" data-n="${n}" data-k="position">${opts(places(d.serial).map(p => [p.code, p.name]), i.position, '部位を選ぶ')}</select>${unk ? '<span>品番は「未確認」になります</span>' : `<select aria-label="品番" data-n="${n}" data-k="partNo">${opts(db.parts.filter(p => !i.position || p.category === pos(i.position).category).map(p => [p.partNo, p.partNo + ' ' + p.name]), i.partNo, '品番を選ぶ')}</select>`}<input aria-label="数量" type="number" min="1" data-n="${n}" data-k="qty" value="${h(i.qty)}"><div class="q"><span>${i.quote ? `原文：「${h(i.quote)}」` : ''}${i.guess ? ' <span class="tag chk">品番はAIの推定</span>' : ''}${d.serial && i.position ? ` いま：<code>${h((Karte.installedAt(db, d.serial).find(x => x.position === i.position) || {}).partNo || '未確認')}</code>` : ''}</span>${btn('delItem', '削除', { n }, 'link')}</div></div>`).join('')}
  <div class="btns">${btn('addItem', '部品を追加')}</div>${d.type === 'replace' ? `<label>使った部品の在庫<select data-d="site">${opts(siteOpts().map(([k, v]) => [k, v + (zz() ? 'の在庫を使った（知筑で出庫を確認）' : 'の在庫から減らす')]), d.site, '在庫は動かさない')}</select></label>` : ''}<label style="margin-top:12px">メモ（症状・理由など）<textarea data-d="note" style="min-height:80px">${h(d.note)}</textarea></label><label style="margin-top:12px">記録元（報告書番号など）<input data-d="source" value="${h(d.source)}"></label>
  <label class="ck"><input type="checkbox" id="ok" ${d.ok ? 'checked' : ''}>現物または原文と照らし合わせて確認した</label><div id="msg">${msg}</div>${btn('saveEvent', 'この内容で登録する', {}, 'go')}</div></div>`));
  $('text').oninput = e => d.text = e.target.value; $('ok').onchange = e => d.ok = e.target.checked;
  $$('[data-d]').forEach(x => x.onchange = () => { d[x.dataset.d] = x.value; if (['type', 'serial'].includes(x.dataset.d)) { d.ok = false; drawRecord(); } }); $$('textarea[data-d],input[data-d]').forEach(x => x.oninput = () => d[x.dataset.d] = x.value);
  $$('[data-k]').forEach(x => x.onchange = () => { const i = d.items[x.dataset.n]; i[x.dataset.k] = x.dataset.k === 'qty' ? Number(x.value) : x.value; d.ok = false; if (x.dataset.k === 'partNo') i.guess = false; if (x.dataset.k === 'position' && x.value) { const c = pos(x.value).category; if ((part(i.partNo) || {}).category !== c) i.partNo = ''; } drawRecord(); });
}
const fill = (r, none) => { Object.assign(draft, { type: 'replace', serial: r.serial || draft.serial, date: r.date || '', ok: false, items: r.items.map(i => ({ ...i, position: i.position || '', partNo: i.partNo || '' })) }); drawRecord(r.items.length ? '' : er(new Error(none))); };

// ---- 号機の登録と標準構成（部位ごとの表を共用） ----
const itemTable = (items, optional) => table(['部位', '品番', '#数量'], db.positions.map(p => { const i = items.find(x => x.position === p.code); if (!i && !optional) return null; return [h(p.name), `<select aria-label="${h(p.name)}の品番" data-pos="${p.code}">${opts(db.parts.filter(x => x.category === p.category).map(x => [x.partNo, x.partNo + ' ' + x.name]), i && i.partNo, optional ? 'この部位は使わない' : undefined)}</select>`, `<input aria-label="${h(p.name)}の数量" type="number" min="1" style="width:80px" data-qty="${p.code}" value="${i ? i.qty : 1}">`]; }).filter(Boolean));
const readItems = () => $$('select[data-pos]').filter(x => x.value).map(x => ({ position: x.dataset.pos, partNo: x.value, qty: Number(document.querySelector(`[data-qty="${x.dataset.pos}"]`).value) }));
V.newmachine = () => {
  if (!db.configs.length) return view(sec('号機を登録する', '<p>先に「マスター」で標準構成を登録してください。</p>'));
  view(sec('号機を登録する', `<div class="pick"><label>号機番号<input id="f-serial"></label><label>機種と出力<select id="f-cfg">${opts(db.configs.map(c => [c.id, c.model + ' ' + c.power]))}</select></label><label>出荷日<input id="f-date" type="date" max="${db.asOf}" value="${db.asOf}"></label><label>お客様名<input id="f-cust"></label><label>地域<input id="f-area"></label></div><p>標準構成から変えて出荷した部品があれば、ここで直してください。</p><div id="items"></div><div id="msg"></div><div class="btns">${btn('saveMachine', '号機を登録する', {}, 'go')}</div>`));
  const d = () => $('items').innerHTML = itemTable(db.configs.find(c => c.id == $('f-cfg').value).items); $('f-cfg').onchange = d; d();
};
const catName = c => (db.positions.find(p => p.category === c && !/^[XYZ]軸/.test(p.name)) || db.positions.find(p => p.category === c) || { name: c }).name.replace(/^[XYZ]軸/, '');
const cats = () => [...new Set(db.positions.map(p => p.category))].map(c => [c, catName(c)]);
V.masters = () => {
  const A = own('admin'), P = can('admin');
  view(sec('標準構成', table(['機種', '出力・仕様', '#部位数', ''], db.configs.map(c => [h(c.model), h(c.power), c.items.length, `<a href="#config-${c.id}">${A ? '開いて変更' : '開く'}</a>`]), 'まだありません。部品を登録したあとに作ってください。'), A && db.parts.length ? '<a class="btn" href="#config-new">新しい標準構成を作る</a>' : '')
    + sec('部品', table(['部品', '種類', '仕様', '調達日数', '後継・代替品', ''], db.parts.map(p => [pn(p.partNo), h(catName(p.category)), h(p.spec) + (p.discontinued ? ' <span class="tag chk">生産終了</span>' : ''), p.leadDays == null ? '―' : p.leadDays + '日', h(p.successor || '―'), A ? btn('partEdit', '変更', { id: p.partNo }) : '']), 'まだ部品がありません。'), '<a class="btn" href="/api/csv/parts">CSVで保存</a>' + (A ? btn('partNew', '部品を登録', {}, 'go') : ''))
    + sec('部位', table(['部位', 'コード', '種類コード', 'グループ', '付属先', ''], db.positions.map(p => [h(p.name), `<code>${h(p.code)}</code>`, h(p.category), h(p.group), p.parent ? h(pos(p.parent).name) : '―', P ? btn('posEdit', '変更', { id: p.code }) : ''])), P ? btn('posEdit', '部位を追加', { id: '' }) : ''));
};
V.config = id => {
  const c = db.configs.find(x => x.id == id), from = c || db.configs[0];
  view(sec(c ? `標準構成　${h(c.model)} ${h(c.power)}` : '新しい標準構成', `${c ? '<p>変更しても、すでに登録した号機の履歴は変わりません。これからの計算と登録に使われます。</p>' : `<div class="pick"><label>機種<input id="f-model" value="${h(from ? from.model : '')}"></label><label>出力・仕様<input id="f-power" placeholder="12kW"></label></div>${from ? `<p>${h(from.model)} ${h(from.power)} を下書きにしています。</p>` : ''}`}${itemTable(from ? from.items : [], true)}<div id="msg"></div>${own('admin') ? `<div class="btns">${btn('saveConfig', '標準構成を保存', { id: c ? c.id : '' }, 'go')}</div>` : ''}`));
};
// 知筑との連携の状態。閲覧者にも、いつの数字かが分かるようにする
const zzUrl = p => db.zhizhuUrl ? h(db.zhizhuUrl.replace(/[^/]*$/, p + '.html')) : '';
const zzLate = () => Date.now() - Date.parse(db.zhizhu.seen) > 5 * 6e4;
function zzBar() {
  if (!zz()) return ''; const z = db.zhizhu, n = z.pending.length;
  return `<p class="zzbar ${zzLate() ? 'late' : ''}"><span>${icon('link')}${zzLate() ? `知筑が動いていないか、つながっていません。${ft(z.seen)} 時点の機械・お客様・在庫を表示しています。` : '機械・お客様・在庫は知筑のデータです。'}</span>${n ? `<a href="${zzUrl('link')}" target="zhizhu" rel="noopener">知筑での出庫待ち ${n}件</a>` : ''}</p>`;
}
function zhizhuSec() {
  const z = db.zhizhu; if (!z || (!z.linked && !z.off)) return '';
  return sec('知筑との連携', z.linked ? `<dl><dt>企業</dt><dd>${h(z.company || '―')}</dd><dt>最後に確認した日時</dt><dd>${ft(z.seen)}</dd><dt>データが変わった日時</dt><dd>${ft(z.at)}</dd><dt>出庫待ち</dt><dd>${z.pending.length}件</dd></dl>${z.skipped.length ? `<p class="note w1"><b>取り込めなかった機械が ${z.skipped.length} 台あります。</b><br>${z.skipped.slice(0, 20).map(x => h(x.serial + '：' + x.why)).join('<br>')}</p>` : ''}${z.gone.length ? `<p class="note w1"><b>知筑にない機械が ${z.gone.length} 台あります。</b>記録はそのまま残しています。<br>${z.gone.slice(0, 20).map(h).join('、')}</p>` : ''}<p>機械・お客様・部品・部品表・在庫・発注は知筑で変更します。号機ごとの部品の履歴と案件は、ここに記録します。</p>` : '<p>連携は止まっています。在庫や号機は、この画面で変更できます。再開すると、知筑のデータに合わせ直します。</p>', z.linked ? btn('zzOff', '連携を停止') : btn('zzOn', '連携を再開'));
}
V.settings = async () => {
  const s = await get('/settings'); V.settings.d = s;
  view(sec('利用者', table(['ログイン名', '名前', '権限', '状態', ''], s.users.map(u => [h(u.login), h(u.name), ROLE[u.role], u.active ? '有効' : '停止', btn('userEdit', '変更', { id: u.id })])), btn('userNew', '利用者を追加', {}, 'go'))
    + sec('計算の設定', `<dl><dt>部品をそろえる拠点</dt><dd>${h(site(db.policy.shipFrom))}</dd><dt>拠点間の移動</dt><dd>${db.policy.transferDays}日</dd><dt>拠点</dt><dd>${db.sites.map(x => h(x.name)).join('、')}</dd><dt>AIでの読み取り</dt><dd>${db.ai ? '使える' : '未設定（.env に接続先を書くと使えます）'}</dd></dl>`, btn('calcEdit', '変更') + (zz() ? '' : btn('siteNew', '拠点を追加')))
    + zhizhuSec()
    + sec('会社の休日', `<p>土日は自動で休みになります。それ以外の休日を、1行に1日ずつ「2027-01-04 年末年始」の形で書いてください。</p><textarea id="days" aria-label="会社の休日">${h(s.closedDays.map(d => (d.date + ' ' + d.name).trim()).join('\n'))}</textarea><div id="msg"></div><div class="btns">${btn('daysSave', '休日を保存')}</div>`)
    + sec('ほかのシステムとの連携', `<p>故障診断などが、いまの構成を読み、交換を登録するためのトークンです。</p>` + table(['連携先', '権限', '最後に使った日時', '状態', ''], s.tokens.map(t => [h(t.name), t.canWrite ? '読み取りと登録' : '読み取りだけ', t.lastUsed ? ft(t.lastUsed) : 'まだなし', t.active ? '有効' : '停止', t.active ? btn('tokenStop', '停止', { id: t.id }) : '']), 'まだありません。'), btn('tokenNew', 'トークンを発行'))
    + sec('CSV', `<p>保存：${[['machines', '号機'], ['installed', 'いまの構成'], ['events', '履歴'], ['parts', '部品'], ['stock', '在庫'], ['bomparts', '部品表の部品'], ['bom', '部品表']].map(([k, t]) => `<a href="/api/csv/${k}">${t}</a>`).join('　')}</p>${zz() ? '<p>知筑と連携中は、取り込みは使えません。</p><div hidden>' : ''}<div class="pick"><label>取り込む種類<select id="c-kind">${opts([['parts', '部品（追加・変更）'], ['machines', '号機（追加）'], ['stock', '在庫（棚卸の数に合わせる）'], ['bomparts', '部品表の部品（追加・変更）'], ['bom', '部品表（機種ごとに入れ替え）']])}</select></label><label>ファイル<input type="file" id="c-file" accept=".csv,text/csv"></label>${btn('csvCheck', '内容を確認')}</div><div id="csv" role="status"></div>${zz() ? '</div>' : ''}`)
    + sec('バックアップ', `<p>1日1回、自動で保存します（新しい30個）。戻し方は README にあります。</p>` + table(['ファイル', '#大きさ', ''], s.backups.map(b => [h(b.name), Math.ceil(b.size / 1024) + ' KB', `<a href="/api/backup/${h(b.name)}">ダウンロード</a>`]), 'まだありません。'), btn('backup', 'いま保存'))
    + sec('操作記録', `<label>探す<input id="aq" type="search" placeholder="名前・号機番号・操作"></label><div id="audit"></div>`));
  let rows = []; const load = async more => { const b = more && rows.length ? rows[rows.length - 1].id : 0, r = await get(`/audit?before=${b}&q=${encodeURIComponent($('aq').value.trim())}`); rows = more ? [...rows, ...r] : r; if ($('audit')) { $('audit').innerHTML = table(['日時', '担当', '操作', '対象', '内容'], rows.map(a => [ft(a.at), h(a.who), h(a.action), h(a.target), `<span class="hint">${h(auditText(a.detail))}</span>`])) + (r.length === 100 ? '<button id="more">続きを表示</button>' : ''); if ($('more')) $('more').onclick = () => load(true); } };
  $('aq').onchange = () => load(); load();
};

// ---- ボタンの処理 ----
const partForm = p => ask(p ? '部品情報を変更' : '部品を登録', [...(p ? [] : [['partNo', '品番', 'text', '']]), ['name', '品名', 'text', p?.name], ['category', '種類', 'select', p?.category, cats()], ['spec', '仕様', 'text', p?.spec], ['leadDays', '調達日数（暦日）', 'number', p?.leadDays, '空欄なら「納期確認」と表示します'], ['reorderPoint', '補充の目安（使える在庫がこれを下回ると表示）', 'number', p?.reorderPoint ?? 0], ['discontinued', '生産終了', 'check', p?.discontinued], ['successor', '後継・代替品番', 'text', p?.successor, 'なければ空欄'], ['consumable', '消耗品', 'check', p?.consumable], ...db.positions.filter(x => x.parent && (!p || pos(x.parent).category === p.category)).map(x => ['inc_' + x.code, `${pos(x.parent).name}に「${x.name}」が付属する`, 'check', p?.includes?.includes(x.code)])], async b => { const body = { ...b, successor: b.successor.trim().toUpperCase() || null, includes: Object.keys(b).filter(k => k.startsWith('inc_') && b[k]).map(k => k.slice(4)), version: p?.version }; p ? await put('/parts/' + encodeURIComponent(p.partNo), body) : await post('/parts', body); await done(); });
const A = {
  editMachine: d => { const m = mac(d.id); ask('号機情報を変更', [...(zz() ? [] : [['customer', 'お客様名', 'text', m.customer], ['area', '地域', 'text', m.area]]), ['note', 'メモ', 'area', m.note]], async b => { await put('/machines/' + encodeURIComponent(m.serial), { customer: m.customer, area: m.area, ...b, version: m.version }); await done(); }); },
  voidEvent: d => ask('この登録を取り消す', [['reason', '取り消す理由', 'text', '']], async b => { await post(`/events/${d.id}/void`, b); await done('取り消しました'); }, { ok: '取り消す', intro: `<p>履歴には取消済みとして残ります。${zz() ? '知筑で出庫する前の部品は出庫待ちから外れ、出庫したあとの部品は「戻し」として知筑に渡ります。' : '在庫から減らした分は元に戻ります。'}</p>` }),
  newCase: d => ask(`${d.id} を ${d.power} にする案件を作る`, [['dueDate', '希望日（未定なら空欄）', 'date', ''], ['note', 'メモ', 'area', '']], async b => { const r = await post('/cases', { ...b, serial: d.id, power: d.power }); toast('案件を作りました'); location.hash = 'case-' + r.id; }, { ok: '案件を作る' }),
  caseEdit: () => { const c = V.case.cur; ask('案件を変更', [['dueDate', '希望日', 'date', c.dueDate], ['note', 'メモ', 'area', c.note]], async b => { await put('/cases/' + c.id, { ...b, version: c.version }); await done(); }); },
  caseReserve: async d => { await post(`/cases/${d.id}/reserve`, { version: d.v }); await done('引き当てました'); }, caseRelease: async d => { await post(`/cases/${d.id}/release`, { version: d.v }); await done('引き当てを外しました'); },
  caseOrder: d => { const p = part(d.part); ask(`${p.partNo} を発注する`, [['qty', '数量', 'number', d.n], ['site', '納入先', 'select', db.policy.shipFrom, siteOpts()], ['date', '入荷予定日', 'date', p.leadDays == null ? '' : Karte.addDays(db, db.asOf, p.leadDays), p.leadDays == null ? '仕入先に確認した日付を入れてください' : `調達日数 ${p.leadDays}日から計算した目安です`], ['supplier', '仕入先', 'text', '']], async b => { await post(`/cases/${d.id}/order`, { ...b, partNo: p.partNo, version: d.v }); await done('発注を登録し、この案件に引き当てました'); }, { ok: '登録する', intro: '<p>記録だけを行います。仕入先への注文は、別に行ってください。</p>' }); },
  caseDone: d => ask('作業完了を登録', [['date', '作業日', 'date', db.asOf], ['note', 'メモ', 'area', '']], async b => { await post(`/cases/${d.id}/complete`, { ...b, version: d.v }); await done('完了しました。号機の構成に反映しました。'); }, { ok: '完了する', intro: `<p>${zz() ? '号機の履歴に記録し、使った部品を知筑への出庫待ちに入れます。知筑の在庫は、知筑で出庫を確認すると減ります。' : '引き当てた部品を出庫し、号機の履歴に記録します。'}</p>` }),
  caseCancel: d => ask('案件を中止', [['reason', '中止の理由', 'text', '']], async b => { await post(`/cases/${d.id}/cancel`, { ...b, version: d.v }); await done('中止しました'); }, { ok: '中止する', intro: '<p>引き当てた部品は、ほかで使えるようになります。</p>' }),
  stock: d => { const k = d.k, t = { receipt: '入庫', issue: '出庫', transfer: '拠点間の移動', adjust: '棚卸' }[k]; ask(`${t}　${d.id}`, [['site', k === 'transfer' ? '移動元' : '拠点', 'select', db.policy.shipFrom, siteOpts()], ...(k === 'transfer' ? [['toSite', '移動先', 'select', (db.sites.find(s => s.code !== db.policy.shipFrom) || {}).code, siteOpts()]] : []), ['qty', k === 'adjust' ? '数えた数' : '数量', 'number', ''], ['note', k === 'receipt' || k === 'transfer' ? 'メモ' : '理由', 'text', '']], async b => { await post('/stock', { ...b, kind: k, partNo: d.id }); await done('在庫を更新しました'); }, { ok: '登録する' }); },
  partNew: () => partForm(null), partEdit: d => partForm(part(d.id)),
  posEdit: d => { const p = pos(d.id); ask(p ? '部位を変更' : '部位を追加', [...(p ? [] : [['code', '部位コード', 'text', '', '例：NOZ-CHG。あとから変えられません']]), ['name', '部位名', 'text', p?.name], ['category', '種類コード', 'text', p?.category, '同じ種類コードの部品だけを付けられます。例：nozzle'], ['group', 'グループ', 'text', p?.group], ['parent', '付属先の部位', 'select', p?.parent, [['', 'なし'], ...db.positions.filter(x => !x.parent && x.code !== d.id).map(x => [x.code, x.name])]]], async b => { await post('/positions', { ...b, code: p ? p.code : b.code }); await done(); }); },
  orderNew: () => ask('発注を登録', [['partNo', '品番', 'select', '', db.parts.filter(p => !p.discontinued).map(p => [p.partNo, p.partNo + ' ' + p.name])], ['qty', '数量', 'number', ''], ['site', '納入先', 'select', db.policy.shipFrom, siteOpts()], ['date', '入荷予定日', 'date', ''], ['supplier', '仕入先', 'text', ''], ['note', 'メモ', 'text', '']], async b => { await post('/orders', b); await done('発注を登録しました'); }, { ok: '登録する', intro: '<p>記録だけを行います。仕入先への注文は、別に行ってください。</p>' }),
  orderEdit: d => { const o = V.orders.list.find(x => x.id == d.id); ask(`PO-${o.id} を変更`, [['qty', '発注数', 'number', o.qty], ['date', '入荷予定日', 'date', o.date], ['supplier', '仕入先', 'text', o.supplier], ['note', 'メモ', 'text', o.note]], async b => { await put('/orders/' + o.id, { ...b, version: o.version }); await done(); }); },
  receive: d => { const o = V.orders.list.find(x => x.id == d.id); ask(`PO-${o.id} の入荷`, [['qty', '届いた数', 'number', o.qty - o.received]], async b => { await post(`/orders/${o.id}/receive`, { ...b, version: o.version }); await done('入荷を登録しました'); }, { ok: '入荷を登録', intro: `<p>${h(o.partNo)}　残り ${o.qty - o.received}　${h(site(o.site))}</p>` }); },
  orderCancel: d => { const o = V.orders.list.find(x => x.id == d.id); ask(`PO-${o.id} を取り消す`, [], async () => { await post(`/orders/${o.id}/cancel`, { version: o.version }); await done('取り消しました'); }, { ok: '取り消す', intro: `<p>${h(o.partNo)}　残り ${o.qty - o.received} の入荷予定をなくします。</p>` }); },
  read: async () => fill(await post('/read', { text: draft.text }), '部品マスターにある品番が、本文に見つかりません。「登録する内容」へ直接入力してください。'), readAi: async () => fill(await post('/read-ai', { text: draft.text }), 'AIは交換した部品を見つけられませんでした。「登録する内容」へ直接入力してください。'),
  addItem: () => { draft.items.push({ position: '', partNo: '', qty: 1 }); draft.ok = false; drawRecord(); }, delItem: d => { draft.items.splice(d.n, 1); draft.ok = false; drawRecord(); },
  saveEvent: async () => { const d = draft; if (!d.ok) throw new Error('「照らし合わせて確認した」にチェックを入れてください'); if (!d.serial) throw new Error('号機番号を選んでください'); await post('/events', { type: d.type, serial: d.serial, date: d.date, note: d.note, source: d.source, site: d.type === 'replace' ? d.site || null : null, changes: d.items.map(i => ({ position: i.position, to: i.partNo, qty: i.qty })) }); draft = null; toast('登録しました'); location.hash = 'machine-' + d.serial; },
  saveMachine: async () => { const c = db.configs.find(x => x.id == $('f-cfg').value), r = await post('/machines', { serial: $('f-serial').value, model: c.model, power: c.power, shippedOn: $('f-date').value, customer: $('f-cust').value, area: $('f-area').value, changes: readItems().map(i => ({ position: i.position, to: i.partNo, qty: i.qty })) }); toast('号機を登録しました'); location.hash = 'machine-' + r.serial; },
  saveConfig: async d => { const c = db.configs.find(x => x.id == d.id); await post('/configs', { model: c ? c.model : $('f-model').value, power: c ? c.power : $('f-power').value, version: c?.version, items: readItems() }); toast('保存しました'); location.hash = 'masters'; },
  userNew: () => ask('利用者を追加', [['login', 'ログイン名', 'text', ''], ['name', '名前（記録に残ります）', 'text', ''], ['role', '権限', 'select', 'staff', roleOpts], ['password', '最初のパスワード（10文字以上）', 'password', '']], async b => { await post('/users', b); await done('利用者を追加しました'); }),
  userEdit: d => { const u = V.settings.d.users.find(x => x.id == d.id); ask(`${u.login} を変更`, [['name', '名前', 'text', u.name], ['role', '権限', 'select', u.role, roleOpts], ['password', '新しいパスワード（変えないなら空欄）', 'password', ''], ['active', '有効', 'check', u.active]], async b => { await put('/users/' + u.id, b); await done(); }); },
  calcEdit: () => ask('計算の設定', [['shipFrom', '部品をそろえる拠点', 'select', db.policy.shipFrom, siteOpts()], ...(zz() ? [] : [['transferDays', '拠点間の移動日数', 'number', db.policy.transferDays]])], async b => { await put('/settings', b); await done(); }), siteNew: () => ask('拠点を追加', [['code', '拠点コード（半角英数字）', 'text', ''], ['name', '拠点名', 'text', '']], async b => { await put('/settings', { addSite: b }); await done(); }),
  daysSave: async () => { const l = $('days').value.split('\n').map(x => x.trim()).filter(Boolean).map(x => { const m = /^(\S+)\s*(.*)$/.exec(x); return { date: m[1], name: m[2] }; }); await put('/settings', { closedDays: l }); await done(); },
  tokenNew: () => ask('トークンを発行', [['name', '連携先の名前', 'text', '故障診断'], ['canWrite', '交換の登録も許可する', 'check', true]], async b => { const r = await post('/tokens', b); await route(); const d = ask('トークンを控えてください', [], async () => {}, { ok: '控えました', intro: `<p>この画面を閉じると、二度と表示できません。連携先の KARTE_API_TOKEN に設定します。</p><pre>${h(r.token)}</pre>` }); d.querySelector('.x').hidden = true; }, { ok: '発行する' }),
  tokenStop: d => ask('トークンを停止', [], async () => { await post(`/tokens/${d.id}/stop`); await done('停止しました'); }, { ok: '停止する', intro: '<p>この連携先からは、すぐに使えなくなります。</p>' }),
  backup: async () => { await post('/backup'); await done('バックアップを保存しました'); }, csvCheck: () => csvRun(false), csvGo: () => csvRun(true),
  logout: async () => { await post('/logout'); me = null; login(); },
};
Object.assign(A, {
  zzOff: () => ask('知筑との連携を停止', [], async () => { await post('/zhizhu', { on: false }); await done('停止しました'); }, { ok: '停止する', intro: '<p>いまのデータを残したまま、知筑からの更新を止めます。出庫待ちの部品がある間は、先に知筑で確認してください。</p>' }),
  zzOn: async () => { await post('/zhizhu', { on: true }); await done('再開しました。知筑の「号機カルテ」を開くと、データが届きます。'); },
});
const roleOpts = [['viewer', '閲覧（見るだけ）'], ['staff', '業務（登録・在庫・案件）'], ['admin', '管理者（取消・マスター・設定も）']];
async function csvRun(commit) {
  const f = $('c-file').files[0]; if (!f) { $('csv').innerHTML = er(new Error('ファイルを選んでください')); return; }
  const r = await fetch(`/api/csv/${$('c-kind').value}?commit=${commit ? 1 : 0}`, { method: 'POST', headers: { 'content-type': 'text/csv' }, body: await f.arrayBuffer() }), v = await r.json(); if (!r.ok) { $('csv').innerHTML = er(new Error(v.error)); return; }
  if (v.committed) return done(`${v.rows}行を取り込みました`);
  $('csv').innerHTML = v.errors.length ? `<div class="note er"><b>直す行があります。何も取り込んでいません。</b><br>${v.errors.map(e => `${e.line}行目：${h(e.message)}`).join('<br>')}</div>` : `<div class="note"><b>${v.rows}行を確認しました。</b>追加 ${v.added}、変更 ${v.updated}、変わらない行 ${v.same}。<div class="btns">${btn('csvGo', 'この内容で取り込む', {}, 'go')}</div></div>`;
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled) return; b.disabled = true;
  try { await A[b.dataset.act](b.dataset); } catch (x) { const m = $('msg'); if (m && me) m.innerHTML = er(x); else if (me) { const d = ask('できませんでした', [], async () => {}, { ok: '閉じる', intro: er(x) }); d.querySelector('.x').hidden = true; if (x.status === 409) route(); } } finally { b.disabled = false; }
});

V.help = () => { view('<div id="help"></div>'); helpView($('help'), 'karte', { sample: !!mac(HELP_EX) }); };

// ---- 枠・ログイン・画面の切り替え ----
const NAV = [['machines', '号機', ['machine', 'upgrade', 'newmachine'], '', 'machine'], ['record', '交換を登録', [], 'staff', 'swap'], ['cases', '案件', ['case'], '', 'folder'], ['stock', '在庫', ['part'], '', 'box'], ['orders', '発注・入荷', [], '', 'truck'], ['bom', '部品表', [], '', 'table'], ['masters', 'マスター', ['config'], '', 'list'], ['settings', '設定', [], 'admin', 'gear'], ['help', '使い方', [], '', 'help']];
let current = '';
function view(html) {
  $('app').innerHTML = `<header class="side"><a class="brand" href="#machines"><i>${icon('machine')}</i><span>号機カルテ</span></a><nav aria-label="画面">${NAV.filter(n => !n[3] || can(n[3])).map(([k, t, sub, , i]) => `<a href="#${k}" ${k === current || sub.includes(current) ? 'aria-current="page"' : ''}>${icon(i)}${t}</a>`).join('')}</nav>
  <div class="foot">${db.shindanUrl ? `<a class="to" href="${h(db.shindanUrl)}" target="shindan" rel="noopener">${icon('pulse')}故障診断ナビ${icon('link').replace('ico', 'ico go2')}</a>` : ''}${db.zhizhuUrl ? `<a class="to" href="${h(db.zhizhuUrl)}" target="zhizhu" rel="noopener">${icon('chart')}知筑${icon('link').replace('ico', 'ico go2')}</a>` : ''}<details class="user"><summary>${icon('user')}<span>${h(me.name)}<small>${ROLE[me.role]}</small></span></summary><div>${themeButton()}${btn('logout', 'ログアウト')}</div></details></div></header>
  <main>${zzBar()}${db.notice ? `<p class="sampleline">${h(db.notice)}</p>` : ''}${html}</main>`;
}
function login(msg = '') {
  $('app').innerHTML = `<main class="gate"><div class="art">${machineBox({ plain: true })}</div><form class="login"><h1>号機カルテ</h1><p>出荷した機械に、いま付いている部品の記録</p>${msg ? `<p class="note w1">${h(msg)}</p>` : ''}<label>ログイン名<input name="login" autocomplete="username" required></label><label>パスワード<input name="password" type="password" autocomplete="current-password" required></label><div class="err"></div><button class="go">ログイン</button>${demo ? '<p class="hint" style="margin-top:14px">試用版の利用者：admin（管理者）、staff（業務）、viewer（閲覧）。パスワードはどれも demo-pass-2027 です。</p>' : ''}</form></main>`;
  const f = document.querySelector('.login'); f.onsubmit = async e => { e.preventDefault(); try { await post('/login', { login: f.elements.login.value, password: f.elements.password.value }); await boot(); } catch (x) { f.querySelector('.err').innerHTML = er(x); } };
}
function setup() {
  const code = (/^#setup-(.+)$/.exec(location.hash) || [])[1] || '';
  $('app').innerHTML = `<main class="gate"><div class="art">${machineBox({ plain: true })}</div><form class="login"><h1>号機カルテ　初期設定</h1><p>最初の管理者を作ります。</p>${code ? '' : '<label>初期設定コード（起動した画面に表示されています）<input name="code" required></label>'}<label>ログイン名<input name="login" autocomplete="username" required></label><label>名前（記録に残ります）<input name="name" required></label><label>パスワード（10文字以上）<input name="password" type="password" autocomplete="new-password" minlength="10" required></label><fieldset><legend>最初のデータ</legend><label class="ck"><input type="radio" name="sample" value="1" checked>架空のサンプルを入れて試す</label><label class="ck"><input type="radio" name="sample" value="">空の状態から始める（部位と休日だけ用意）</label></fieldset><div class="err"></div><button class="go">始める</button></form></main>`;
  const f = document.querySelector('.login'); f.onsubmit = async e => { e.preventDefault(); try { await post('/setup', { code: code || f.elements.code.value.trim(), login: f.elements.login.value, name: f.elements.name.value, password: f.elements.password.value, sample: !!f.elements.sample.value }); history.replaceState(null, '', '#machines'); await boot(); } catch (x) { f.querySelector('.err').innerHTML = er(x); } };
}
async function route() {
  if (!me) return; const my = ++seq, m = /^#([a-z]+)(?:-(.+))?$/.exec(location.hash) || [], need = { settings: 'admin', record: 'staff', newmachine: 'staff' }[m[1]], k = V[m[1]] && (!need || can(need)) ? m[1] : 'machines';
  try {
    const [d, c] = await Promise.all([get('/data'), get('/cases')]); if (my !== seq) return;
    db = d; V.cases.list = c; current = k; const id = m[2] && decodeURIComponent(m[2]);
    await V[k](id); if (location.hash !== route.last) { scrollTo(0, 0); route.last = location.hash; } document.title = (NAV.find(n => n[0] === k || n[2].includes(k)) || ['', ''])[1] + '｜号機カルテ';
  } catch (x) { if (me) { if (db) view(`<div class="w sec">${er(x)}</div>`); else $('app').innerHTML = `<div class="w sec">${er(x)}</div>`; } }
}
async function boot() { try { const r = await get('/me'); demo = r.demo; if (r.setup) return setup(); me = r.user; me ? await route() : login(); } catch (x) { $('app').innerHTML = `<div class="w sec">${er(x)}</div>`; } }
addEventListener('hashchange', () => { document.querySelectorAll('dialog[open]').forEach(d => d.close()); route(); }); boot(); // 画面を移ったら、開いたままの入力画面は閉じる
