const path = require('node:path'), fs = require('node:fs');
const [maj, min] = process.versions.node.split('.').map(Number);
if (maj < 22 || (maj === 22 && min < 16)) { console.error(`Node.js 22.16 以上が必要です（現在 ${process.versions.node}）。https://nodejs.org/ から入れてください。`); process.exit(1); }
const env = path.join(__dirname, '.env'); if (fs.existsSync(env)) process.loadEnvFile(env);
const { createApp, DEMO } = require('./lib/app.js');
const port = Number(process.env.PORT || 8701), host = process.env.HOST || '127.0.0.1';
const demo = process.argv.includes('--demo'); // 架空データの試用版。本番のデータとは別のフォルダを使う。見本を作り直したら（asOf が変わったら）新しいフォルダで始め、前の分は残す
if (demo && !['127.0.0.1', 'localhost'].includes(host)) { console.error('試用版は、このパソコンの中だけで使えます。HOST の指定を外してください。'); process.exit(1); }
const app = createApp({ dataDir: (process.env.KARTE_DATA || path.join(__dirname, 'userdata')) + (demo ? '-demo-' + require('./seed/sample.json').asOf : ''), secure: !demo && process.env.KARTE_HTTPS === '1', demo });
app.server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `ポート ${port} は使用中です。号機カルテがすでに動いていないか確認してください。` : e); process.exit(1); });
app.prepareDemo().then(() => app.server.listen(port, host, () => {
  const url = `http://localhost:${port}/`;
  console.log('\n号機カルテを起動しました： ' + url);
  if (demo) console.log(`試用版です（データはすべて架空）。開くと管理者として自動でログインします。\n  ほかの利用者： staff（業務）／ viewer（閲覧）　パスワードはどれも ${DEMO.password}`);
  else if (app.setupCode) console.log('最初の1回だけ、次のアドレスを開いて管理者を作ってください：\n  ' + url + '#setup-' + app.setupCode);
  if (process.argv.includes('--open')) { const u = url + (!demo && app.setupCode ? '#setup-' + app.setupCode : ''), [c, a] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', u]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [u]]; require('node:child_process').spawn(c, a, { stdio: 'ignore', windowsVerbatimArguments: true }).on('error', () => {}); }
  console.log('止めるときは、この画面で Ctrl+C を押してください。\n');
}));
const stop = () => app.close().then(() => process.exit(0)); process.on('SIGINT', stop); process.on('SIGTERM', stop); process.on('SIGHUP', stop); // SIGHUP: Windows で画面を閉じたとき
