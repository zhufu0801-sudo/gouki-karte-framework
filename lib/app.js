// HTTP の入口。画面用は /api、ほかのシステム用は /api/v1
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { backup } = require('node:sqlite');
const { open } = require('./db.js'), { makeStore, Err } = require('./store.js'), { makeAuth } = require('./auth.js');
const K = require('./logic.js'), csv = require('./csv.js'), ai = require('./ai.js');
const PUB = path.join(__dirname, '../public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };
const SEC = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };

const ZHIZHU = 'http://127.0.0.1:4321/plugins/machinery/index.html'; // 知筑の生産管理画面（同じパソコンで動いているとき）
const seedFile = f => JSON.parse(fs.readFileSync(path.join(__dirname, '../seed', f)));
const DEMO = { login: 'admin', password: 'demo-pass-2027', token: 'gk_demo_local_only' };
function createApp({ dataDir, today, secure = false, demo = false }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const sql = open(path.join(dataDir, 'karte.db')), store = makeStore(sql, { today }), auth = makeAuth(store);
  const setupCode = auth.hasUsers() ? null : crypto.randomBytes(9).toString('base64url');
  const bdir = path.join(dataDir, 'backup');
  let backing = null, closing = null;
  function doBackup() {
    if (closing) return Promise.reject(new Err(503, '終了処理中です'));
    return backing ||= (async () => {
      fs.mkdirSync(bdir, { recursive: true });
      for (const f of fs.readdirSync(bdir)) if (/^karte-.*\.part$/.test(f)) fs.rmSync(path.join(bdir, f), { force: true }); // 途中で止まった分
      const name = 'karte-' + new Date().toISOString().replace(/[:.]/g, '-') + '.db', tmp = path.join(bdir, name + '.part');
      await backup(sql, tmp); fs.renameSync(tmp, path.join(bdir, name));
      const old = fs.readdirSync(bdir).filter(f => /^karte-.*\.db$/.test(f)).sort().slice(0, -30); for (const f of old) fs.unlinkSync(path.join(bdir, f));
      return { name };
    })().finally(() => { backing = null; });
  }
  const backups = () => fs.existsSync(bdir) ? fs.readdirSync(bdir).filter(f => /^karte-.*\.db$/.test(f)).sort().reverse().map(f => ({ name: f, size: fs.statSync(path.join(bdir, f)).size })) : [];
  const daily = () => { const last = backups()[0]; if (auth.hasUsers() && (!last || Date.now() - fs.statSync(path.join(bdir, last.name)).mtimeMs > 864e5)) doBackup().catch(e => console.error('自動バックアップに失敗しました：', e.message)); };
  const timer = setInterval(daily, 36e5); timer.unref(); const first = setTimeout(daily, 1000); first.unref();

  async function body(req, max = 1e6) { const parts = []; let n = 0; for await (const c of req) { n += c.length; if (n > max) throw new Err(413, 'データが大きすぎます'); parts.push(c); } return Buffer.concat(parts); }
  async function json(req, max) { if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Err(400, 'JSONで送ってください'); try { const v = JSON.parse(await body(req, max)); if (v && typeof v === 'object' && !Array.isArray(v)) return v; } catch (e) { if (e.status) throw e; } throw new Err(400, 'JSONの形が正しくありません'); }

  // [メソッド, パス, 必要な権限, 処理]
  const S = store, W = 'staff', R = 'viewer', AD = 'admin';
  const routes = [
    ['GET', '/api/data', R, () => ({ ...S.snapshot(), ai: ai.enabled(), demo, shindanUrl: process.env.SHINDAN_URL || (demo ? 'http://localhost:8702' : ''), zhizhuUrl: process.env.ZHIZHU_URL || (demo ? ZHIZHU : ''), boms: S.bom.models(), zhizhu: S.zhizhu.status() })],
    ['GET', '/api/bom/:id', R, c => S.bom.read(c.id)],
    ['GET', '/api/machines/:id/history', R, c => S.history(c.id)],
    ['POST', '/api/machines', W, c => S.addMachine(c.who, c.b)], ['PUT', '/api/machines/:id', W, c => S.editMachine(c.who, c.id, c.b)],
    ['POST', '/api/events', W, c => S.addEvent(c.who, c.b)], ['POST', '/api/events/:id/void', AD, c => S.voidEvent(c.who, c.id, c.b)],
    ['POST', '/api/read', W, c => K.readReport(S.snapshot(), S.str(c.b.text, '本文', 20000))],
    ['POST', '/api/read-ai', W, async c => { const t = S.str(c.b.text, '本文', 20000), r = await ai.readReport(S.snapshot(), t, Err); S.log(c.who, 'AIで読み取り', r.serial || '-', { chars: t.length, items: r.items.length }); return r; }],
    ['GET', '/api/cases', R, () => S.listCases()], ['GET', '/api/cases/:id', R, c => S.getCase(c.id)], ['POST', '/api/cases', W, c => S.addCase(c.who, c.b)], ['PUT', '/api/cases/:id', W, c => S.editCase(c.who, c.id, c.b)],
    ['POST', '/api/cases/:id/reserve', W, c => S.reserveCase(c.who, c.id, c.b)], ['POST', '/api/cases/:id/release', W, c => S.releaseCase(c.who, c.id, c.b)], ['POST', '/api/cases/:id/order', W, c => S.orderForCase(c.who, c.id, c.b)], ['POST', '/api/cases/:id/complete', W, c => S.completeCase(c.who, c.id, c.b)], ['POST', '/api/cases/:id/cancel', W, c => S.cancelCase(c.who, c.id, c.b)],
    ['GET', '/api/orders', R, () => S.listOrders()], ['POST', '/api/orders', W, c => S.addOrder(c.who, c.b)], ['PUT', '/api/orders/:id', W, c => S.editOrder(c.who, c.id, c.b)], ['POST', '/api/orders/:id/receive', W, c => S.receiveOrder(c.who, c.id, c.b)], ['POST', '/api/orders/:id/cancel', W, c => S.cancelOrder(c.who, c.id, c.b)],
    ['POST', '/api/stock', W, c => S.stockMove(c.who, c.b)], ['GET', '/api/parts/:id/moves', R, c => ({ moves: S.partMoves(c.id), holds: S.partHolds(c.id), boms: S.all('SELECT DISTINCT model FROM bom_lines WHERE child=? ORDER BY model', c.id).map(x => x.model) })],
    ['POST', '/api/parts', AD, c => S.savePart(c.who, c.b, true)], ['PUT', '/api/parts/:id', AD, c => S.savePart(c.who, { ...c.b, partNo: c.id }, false)],
    ['POST', '/api/configs', AD, c => S.saveConfig(c.who, c.b)], ['POST', '/api/positions', AD, c => S.savePosition(c.who, c.b)],
    ['GET', '/api/settings', AD, () => ({ closedDays: S.all('SELECT date,name FROM closed_days ORDER BY date'), users: auth.users(), tokens: auth.tokens(), backups: backups() })],
    ['PUT', '/api/settings', AD, c => S.saveSettings(c.who, c.b)], ['POST', '/api/users', AD, c => auth.addUser(c.who, c.b)], ['PUT', '/api/users/:id', AD, c => auth.editUser(c.who, c.id, c.b)],
    ['POST', '/api/tokens', AD, c => auth.addToken(c.who, c.b)], ['POST', '/api/tokens/:id/stop', AD, c => auth.stopToken(c.who, c.id)],
    ['POST', '/api/zhizhu', AD, c => S.zhizhu.toggle(c.who, !!c.b.on)],
    ['POST', '/api/backup', AD, async c => { const r = await doBackup(); S.log(c.who, 'バックアップ', r.name); return r; }],
    ['GET', '/api/audit', AD, c => S.auditLog(Number(c.q.get('before')) || 0, (c.q.get('q') || '').slice(0, 100))],
  ].map(([m, p, role, fn]) => ({ m, role, fn, re: new RegExp('^' + p.replace(':id', '([^/]+)') + '$') }));

  const cookie = req => (/(?:^|;\s*)karte=([\w-]+)/.exec(req.headers.cookie || '') || [])[1];
  const setCookie = (t, age) => `karte=${t}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`;
  const send = (res, status, v, head = {}) => { const s = JSON.stringify(v ?? { ok: true }); res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SEC, ...head }); res.end(s); };

  // 試用版だけ：架空のサンプルと利用者を入れる
  async function prepareDemo() {
    if (!demo || auth.hasUsers()) return;
    for (const [login, name, role] of [['admin', '管理 花子', 'admin'], ['staff', '業務 太郎', 'staff'], ['viewer', '閲覧 次郎', 'viewer']]) await auth.addUser('試用版', { login, name, role, password: DEMO.password });
    if (!S.get('SELECT 1 x FROM positions')) S.seed('試用版', seedFile('sample.json'), true, seedFile('bom.json'));
    auth.addToken('試用版', { name: '故障診断（試用版）', canWrite: true }, DEMO.token);
  }

  async function v1(req, res, url) {
    const t = auth.tokenOf((/^Bearer (\S+)$/.exec(req.headers.authorization || '') || [])[1]); if (!t) throw new Err(401, 'トークンが正しくありません');
    const p = decodeURIComponent(url.pathname);
    if (req.method === 'GET' && p === '/api/v1/installed') return send(res, 200, S.installedView());
    if (req.method === 'GET' && p === '/api/v1/master') return send(res, 200, { ...S.snapshot(), zhizhu: { linked: S.zhizhu.linked() } });
    if (req.method === 'POST' && p === '/api/v1/events') { if (!t.canWrite) throw new Err(403, 'このトークンでは登録できません'); const r = S.externalEvent('連携：' + t.name, await json(req)); return send(res, r.repeated ? 200 : 201, { id: r.id }); }
    // 知筑（生産・購買）からの取り込み。GET で前回の内容と出庫待ちを返し、POST で入れ替える
    if (p === '/api/v1/zhizhu') {
      if (!t.canWrite) throw new Err(403, 'このトークンでは登録できません');
      if (req.method === 'GET') return send(res, 200, S.zhizhu.seen(url.searchParams.get('tenant') || ''));
      if (req.method === 'POST') { const b = await json(req, 3e7), r = b.data ? S.zhizhu.apply(b.data, String(b.hash || ''), Array.isArray(b.settled) ? b.settled : []) : (S.zhizhu.seen(String(b.tenant || '')), S.zhizhu.settle(Array.isArray(b.settled) ? b.settled : []), null); return send(res, 200, { report: r, ...S.zhizhu.status() }); }
    }
    const m = /^\/api\/v1\/events\/(.+)$/.exec(p); if (req.method === 'GET' && m) return send(res, 200, S.externalStatus(m[1]));
    throw new Err(404, 'この操作はありません');
  }
  async function api(req, res, url) {
    const p = url.pathname;
    if (req.method !== 'GET') { const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) throw new Err(403, '別のサイトからの操作は受け付けません'); }
    if (demo && p === '/api/me' && req.method === 'GET' && !auth.userOf(cookie(req))) { // 試用版は、開いただけで管理者としてログインする
      const t = auth.openSession(DEMO.login); if (t) return send(res, 200, { user: auth.userOf(t), setup: false, demo: true }, { 'set-cookie': setCookie(t, 604800) });
    }
    if (p === '/api/me' && req.method === 'GET') return send(res, 200, { user: auth.userOf(cookie(req)) || null, setup: !auth.hasUsers(), demo });
    if (p === '/api/setup' && req.method === 'POST') {
      if (auth.hasUsers()) throw new Err(409, '初期設定は終わっています'); const b = await json(req);
      if (!setupCode || b.code !== setupCode) throw new Err(403, '初期設定コードが違います。起動した画面に表示されたコードを入れてください。');
      await auth.addUser('初期設定', { ...b, role: 'admin' }); if (!S.get('SELECT 1 x FROM positions')) S.seed(b.name, seedFile('sample.json'), !!b.sample, seedFile('bom.json'));
      return send(res, 200, null, { 'set-cookie': setCookie(await auth.login(b, 'setup'), 604800) });
    }
    if (p === '/api/login' && req.method === 'POST') return send(res, 200, null, { 'set-cookie': setCookie(await auth.login(await json(req), req.socket.remoteAddress), 604800) });
    const u = auth.userOf(cookie(req));
    if (p === '/api/logout' && req.method === 'POST') { auth.logout(cookie(req)); return send(res, 200, null, { 'set-cookie': setCookie('', 0) }); }
    if (!u) throw new Err(401, 'ログインしてください');
    const need = r => { if (auth.ROLES[u.role] < auth.ROLES[r]) throw new Err(403, 'この操作の権限がありません'); };
    let m;
    if (req.method === 'GET' && (m = /^\/api\/csv\/(\w+)$/.exec(p))) { need('viewer'); const model = (url.searchParams.get('model') || '').slice(0, 40), t = csv.exportCsv(S, m[1], model); if (!t) throw new Err(404, 'CSVの種類がありません'); res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${m[1]}${/^[\w-]+$/.test(model) ? '-' + model : ''}-${S.today()}.csv"`, 'cache-control': 'no-store', ...SEC }); return res.end(t); }
    if (req.method === 'POST' && (m = /^\/api\/csv\/(\w+)$/.exec(p))) { need('admin'); if (!/^text\/csv/.test(req.headers['content-type'] || '')) throw new Err(400, 'CSVで送ってください'); S.zhizhu.guard('CSVの取り込み'); return send(res, 200, csv.importCsv(S, u.name, m[1], await body(req, 5e6), url.searchParams.get('commit') === '1')); }
    if (req.method === 'GET' && (m = /^\/api\/backup\/(karte-[\w-]+\.db)$/.exec(p))) { need('admin'); const f = path.join(bdir, m[1]); if (!fs.existsSync(f)) throw new Err(404, 'バックアップがありません'); res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${m[1]}"`, ...SEC }); return fs.createReadStream(f).pipe(res); }
    for (const r of routes) if (r.m === req.method && (m = r.re.exec(p))) { need(r.role); const b = req.method === 'GET' ? {} : await json(req); return send(res, 200, await r.fn({ who: u.name, b, q: url.searchParams, id: m[1] && decodeURIComponent(m[1]) })); }
    throw new Err(404, 'この操作はありません');
  }
  const files = { '/': 'index.html', '/app.js': 'app.js', '/bom.js': 'bom.js', '/style.css': 'style.css', '/logic.js': '../lib/logic.js', '/base.css': 'base.css', '/shell.js': 'shell.js', '/help.js': 'help.js', '/inter.woff2': 'inter.woff2', '/noto-jp.woff2': 'noto-jp.woff2' };
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      if (demo && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) throw new Err(403, '試用版は、このパソコンの中だけで使えます');
      if (url.pathname.startsWith('/api/v1/')) return await v1(req, res, url);
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      const f = files[url.pathname]; if (!f || (req.method !== 'GET' && req.method !== 'HEAD')) throw new Err(404, 'ページがありません');
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)], 'cache-control': f.endsWith('.woff2') ? 'max-age=604800' : 'no-cache', ...SEC }); res.end(fs.readFileSync(path.join(PUB, f)));
    } catch (e) {
      const known = e instanceof Err; if (!known && !(e instanceof URIError)) console.error(e);
      if (res.headersSent) return res.destroy();
      send(res, known ? e.status : e instanceof URIError ? 400 : 500, { error: known ? e.message : e instanceof URIError ? 'URLが正しくありません' : 'サーバーで問題が起きました。もう一度お試しください。', ...(known ? e.extra : {}) });
    }
  });
  // 予定した処理を止め、進行中のバックアップを待ってからデータベースを閉じる
  function close() {
    return closing ||= (async () => {
      clearInterval(timer); clearTimeout(first);
      if (backing) await backing.catch(() => {});
      if (server.listening) await new Promise(r => { server.close(r); server.closeAllConnections(); });
      sql.close();
    })();
  }
  return { server, store, auth, prepareDemo, setupCode, doBackup, close };
}
module.exports = { createApp, DEMO };
