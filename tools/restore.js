// バックアップから戻す。先に号機カルテを止めてから使う。
// node tools/restore.js userdata/backup/karte-....db
const fs = require('node:fs'), path = require('node:path'); const { DatabaseSync } = require('node:sqlite');
const env = path.join(__dirname, '../.env'); if (fs.existsSync(env)) process.loadEnvFile(env);
const src = process.argv[2], dir = process.env.KARTE_DATA || path.join(__dirname, '../userdata'), dst = path.join(dir, 'karte.db');
if (!src || !fs.existsSync(src)) { console.error('戻したいバックアップファイルを指定してください'); process.exit(1); }
const c = new DatabaseSync(src, { readOnly: true }); if (c.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' || !c.prepare("SELECT 1 x FROM sqlite_master WHERE name='machines'").get()) { console.error('号機カルテの正しいバックアップではありません'); process.exit(1); } c.close();
if (fs.existsSync(dst)) {
  const d = new DatabaseSync(dst); try { d.exec('PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE; COMMIT;'); } catch { console.error('号機カルテが動いています。止めてからもう一度実行してください'); process.exit(1); }
  d.exec('PRAGMA wal_checkpoint(TRUNCATE)'); d.close(); const keep = dst + '.before-restore-' + Date.now(); fs.renameSync(dst, keep); console.log('いまのデータは残しました：' + keep);
}
fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(src, dst); console.log('戻しました。号機カルテを起動してください。');
