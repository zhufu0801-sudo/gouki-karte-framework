// 開発・連携テスト用。一時フォルダに架空サンプルを入れて起動し、書き込み可のトークンを表示する。
// node tools/dev-server.js [port]   管理者: admin / password-dev
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createApp } = require('../lib/app.js');
(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karte-dev-')), app = createApp({ dataDir: dir });
  await app.auth.addUser('dev', { login: 'admin', name: '開発', role: 'admin', password: 'password-dev' });
  app.store.seed('dev', JSON.parse(fs.readFileSync(path.join(__dirname, '../seed/sample.json'))), true, JSON.parse(fs.readFileSync(path.join(__dirname, '../seed/bom.json'))));
  const { token } = app.auth.addToken('dev', { name: '開発テスト', canWrite: true });
  app.server.listen(Number(process.argv[2] || 8701), '127.0.0.1', () => console.log(JSON.stringify({ url: 'http://127.0.0.1:' + app.server.address().port, token, dataDir: dir })));
  const stop = () => app.close().then(() => process.exit(0)); process.on('SIGINT', stop); process.on('SIGTERM', stop);
})();
