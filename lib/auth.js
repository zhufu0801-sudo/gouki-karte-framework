// 利用者・ログイン・連携用トークン
const crypto = require('node:crypto');
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const hashPw = (pw, salt) => new Promise((ok, ng) => crypto.scrypt(pw, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => e ? ng(e) : ok(k.toString('hex'))));
const WEEK = 7 * 864e5;
const ROLES = { viewer: 1, staff: 2, admin: 3 };

function makeAuth(store) {
  const { Err, get, all, run, tx, log, str } = store;
  const fails = new Map();
  const checkPw = pw => { if (typeof pw !== 'string' || pw.length < 10) throw new Err(400, 'パスワードは10文字以上にしてください'); if (pw.length > 200) throw new Err(400, 'パスワードが長すぎます'); };
  async function addUser(who, b) {
    const login = str(b.login, 'ログイン名', 50), name = str(b.name, '名前', 50);
    if (!ROLES[b.role]) throw new Err(400, '権限を選んでください'); checkPw(b.password);
    const salt = crypto.randomBytes(16).toString('hex'), h = await hashPw(b.password, salt);
    return tx(() => { if (get('SELECT 1 x FROM users WHERE login=?', login)) throw new Err(409, 'このログイン名は使われています'); const id = Number(run('INSERT INTO users(login,name,role,salt,hash) VALUES(?,?,?,?,?)', login, name, b.role, salt, h).lastInsertRowid); log(who, '利用者を登録', login, { role: b.role }); return { id }; });
  }
  async function editUser(who, id, b) {
    const u = get('SELECT * FROM users WHERE id=?', Number(id)); if (!u) throw new Err(404, '利用者がありません');
    if (!ROLES[b.role]) throw new Err(400, '権限を選んでください');
    let salt = u.salt, h = u.hash; if (b.password) { checkPw(b.password); salt = crypto.randomBytes(16).toString('hex'); h = await hashPw(b.password, salt); }
    tx(() => {
      run('UPDATE users SET name=?,role=?,active=?,salt=?,hash=? WHERE id=?', str(b.name, '名前', 50), b.role, b.active ? 1 : 0, salt, h, u.id);
      if (!get("SELECT 1 x FROM users WHERE role='admin' AND active=1")) throw new Err(409, '有効な管理者が1人は必要です');
      if (!b.active || b.password) run('DELETE FROM sessions WHERE userId=?', u.id);
      log(who, '利用者を変更', u.login, { role: b.role, active: !!b.active, password: b.password ? '変更' : undefined });
    });
  }
  async function login(b, ip) {
    const key = ip + '|' + String(b.login || '').toLowerCase(), f = fails.get(key);
    if (f && f.n >= 5 && Date.now() < f.until) throw new Err(429, '失敗が続いたため、5分ほど待ってからお試しください');
    const u = get('SELECT * FROM users WHERE login=? AND active=1', String(b.login || ''));
    const h = await hashPw(String(b.password || '').slice(0, 200), u ? u.salt : 'x');
    if (!u || !crypto.timingSafeEqual(Buffer.from(h), Buffer.from(u.hash))) {
      if (fails.size > 5000) fails.clear();
      fails.set(key, { n: (f && Date.now() < f.until ? f.n : 0) + 1, until: Date.now() + 3e5 }); throw new Err(401, 'ログイン名かパスワードが違います');
    }
    fails.delete(key); return session(u.id);
  }
  function session(userId) { run('DELETE FROM sessions WHERE expires<?', Date.now()); const t = crypto.randomBytes(32).toString('base64url'); run('INSERT INTO sessions VALUES(?,?,?)', sha(t), userId, Date.now() + WEEK); return t; }
  const openSession = login => { const u = get('SELECT id FROM users WHERE login=? AND active=1', login); return u ? session(u.id) : null; }; // 試用版の自動ログイン用
  const userOf = t => t ? get('SELECT u.id,u.login,u.name,u.role FROM sessions s JOIN users u ON u.id=s.userId WHERE s.hash=? AND s.expires>? AND u.active=1', sha(t), Date.now()) : null;
  const logout = t => t && run('DELETE FROM sessions WHERE hash=?', sha(t));
  function addToken(who, b, fixed) { const t = fixed || 'gk_' + crypto.randomBytes(24).toString('base64url'); tx(() => { run('INSERT INTO tokens(name,hash,canWrite,createdAt) VALUES(?,?,?,?)', str(b.name, '連携先の名前', 50), sha(t), b.canWrite ? 1 : 0, store.now()); log(who, '連携トークンを発行', b.name, { canWrite: !!b.canWrite }); }); return { token: t }; }
  function stopToken(who, id) { tx(() => { const t = get('SELECT * FROM tokens WHERE id=?', Number(id)); if (!t) throw new Err(404, 'トークンがありません'); run('UPDATE tokens SET active=0 WHERE id=?', t.id); log(who, '連携トークンを停止', t.name); }); }
  function tokenOf(t) { const r = t ? get('SELECT * FROM tokens WHERE hash=? AND active=1', sha(t)) : null; if (r) run('UPDATE tokens SET lastUsed=? WHERE id=?', store.now(), r.id); return r; }
  return { ROLES, addUser, editUser, login, openSession, logout, userOf, addToken, stopToken, tokenOf, hasUsers: () => !!get('SELECT 1 x FROM users'), users: () => all('SELECT id,login,name,role,active FROM users ORDER BY id').map(x => ({ ...x })), tokens: () => all('SELECT id,name,canWrite,active,createdAt,lastUsed FROM tokens ORDER BY id').map(x => ({ ...x })) };
}
module.exports = { makeAuth };
