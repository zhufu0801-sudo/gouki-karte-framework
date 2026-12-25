// SQLite の表と、版の更新
const { DatabaseSync } = require('node:sqlite');

const MIGRATIONS = [`
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE sites(code TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE closed_days(date TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '');
CREATE TABLE models(code TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '');
CREATE TABLE positions(code TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, grp TEXT NOT NULL, parent TEXT REFERENCES positions(code), sort INTEGER NOT NULL);
CREATE TABLE parts(partNo TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, spec TEXT NOT NULL DEFAULT '', leadDays INTEGER,
  discontinued INTEGER NOT NULL DEFAULT 0, successor TEXT REFERENCES parts(partNo) DEFERRABLE INITIALLY DEFERRED, consumable INTEGER NOT NULL DEFAULT 0,
  includes TEXT NOT NULL DEFAULT '[]', reorderPoint INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE configs(id INTEGER PRIMARY KEY, model TEXT NOT NULL REFERENCES models(code), power TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1, UNIQUE(model,power));
CREATE TABLE config_items(configId INTEGER NOT NULL REFERENCES configs(id) ON DELETE CASCADE, position TEXT NOT NULL REFERENCES positions(code), partNo TEXT NOT NULL REFERENCES parts(partNo), qty INTEGER NOT NULL CHECK(qty>0), PRIMARY KEY(configId,position));
CREATE TABLE machines(serial TEXT PRIMARY KEY, model TEXT NOT NULL REFERENCES models(code), power TEXT NOT NULL, shippedOn TEXT NOT NULL, customer TEXT NOT NULL, area TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE cases(id INTEGER PRIMARY KEY, serial TEXT NOT NULL REFERENCES machines(serial), power TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('open','done','cancelled')), dueDate TEXT, note TEXT NOT NULL DEFAULT '', createdBy TEXT NOT NULL, createdAt TEXT NOT NULL, closedAt TEXT, version INTEGER NOT NULL DEFAULT 1);
CREATE UNIQUE INDEX one_open_case ON cases(serial) WHERE status='open';
CREATE TABLE events(id INTEGER PRIMARY KEY, serial TEXT NOT NULL REFERENCES machines(serial), date TEXT NOT NULL, type TEXT NOT NULL, title TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', power TEXT, caseId INTEGER REFERENCES cases(id), externalId TEXT UNIQUE, externalBody TEXT, createdBy TEXT NOT NULL, createdAt TEXT NOT NULL, voidedBy TEXT, voidedAt TEXT, voidReason TEXT);
CREATE INDEX ev_serial ON events(serial,date);
CREATE TABLE changes(eventId INTEGER NOT NULL REFERENCES events(id), position TEXT NOT NULL REFERENCES positions(code), partNo TEXT REFERENCES parts(partNo), qty INTEGER NOT NULL CHECK(qty>0), PRIMARY KEY(eventId,position));
CREATE TABLE stock(partNo TEXT NOT NULL REFERENCES parts(partNo), site TEXT NOT NULL REFERENCES sites(code), onHand INTEGER NOT NULL DEFAULT 0 CHECK(onHand>=0), PRIMARY KEY(partNo,site));
CREATE TABLE moves(id INTEGER PRIMARY KEY, partNo TEXT NOT NULL, site TEXT NOT NULL, qty INTEGER NOT NULL, kind TEXT NOT NULL, eventId INTEGER, orderId INTEGER, caseId INTEGER, note TEXT NOT NULL DEFAULT '', by TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX mv_part ON moves(partNo,id);
CREATE TABLE orders(id INTEGER PRIMARY KEY, partNo TEXT NOT NULL REFERENCES parts(partNo), site TEXT NOT NULL REFERENCES sites(code), qty INTEGER NOT NULL CHECK(qty>0), received INTEGER NOT NULL DEFAULT 0 CHECK(received<=qty), date TEXT NOT NULL, supplier TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open' CHECK(status IN('open','done','cancelled')), createdBy TEXT NOT NULL, createdAt TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1);
CREATE TABLE reservations(id INTEGER PRIMARY KEY, caseId INTEGER REFERENCES cases(id), partNo TEXT NOT NULL, site TEXT, orderId INTEGER REFERENCES orders(id), qty INTEGER NOT NULL CHECK(qty>0), note TEXT NOT NULL DEFAULT '', CHECK((site IS NULL)<>(orderId IS NULL)));
CREATE TABLE users(id INTEGER PRIMARY KEY, login TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('viewer','staff','admin')), salt TEXT NOT NULL, hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE sessions(hash TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
CREATE TABLE tokens(id INTEGER PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE, canWrite INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1, createdAt TEXT NOT NULL, lastUsed TEXT);
CREATE TABLE audit(id INTEGER PRIMARY KEY, at TEXT NOT NULL, who TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
`, `
ALTER TABLE models ADD COLUMN options TEXT NOT NULL DEFAULT '[]';
ALTER TABLE machines ADD COLUMN options TEXT NOT NULL DEFAULT '{}';
ALTER TABLE configs ADD COLUMN note TEXT NOT NULL DEFAULT '';
CREATE TABLE bom_parts(partNo TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT '', origin TEXT NOT NULL DEFAULT '', leadDays INTEGER, wear INTEGER NOT NULL DEFAULT 0, spec TEXT NOT NULL DEFAULT '', drawing TEXT NOT NULL DEFAULT '');
CREATE TABLE bom_lines(id INTEGER PRIMARY KEY, model TEXT NOT NULL REFERENCES models(code), version TEXT NOT NULL DEFAULT 'A', parent TEXT NOT NULL, child TEXT NOT NULL REFERENCES bom_parts(partNo), qty REAL NOT NULL CHECK(qty>0), option TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '');
CREATE INDEX bom_model ON bom_lines(model,parent);
`, `
ALTER TABLE orders ADD COLUMN externalId TEXT;
CREATE UNIQUE INDEX order_ext ON orders(externalId);
CREATE TABLE uses(id INTEGER PRIMARY KEY, eventId INTEGER NOT NULL REFERENCES events(id), partNo TEXT NOT NULL, site TEXT NOT NULL, qty INTEGER NOT NULL, reservationId INTEGER, state TEXT NOT NULL CHECK(state IN('wait','done','cancel')), at TEXT NOT NULL, doneAt TEXT);
`];

function open(file) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
  const v = db.prepare('PRAGMA user_version').get().user_version;
  if (v > MIGRATIONS.length) throw new Error('データベースのほうが新しい版です。新しい号機カルテで開いてください。');
  for (let i = v; i < MIGRATIONS.length; i++) {
    db.exec('BEGIN'); 
    try { db.exec(MIGRATIONS[i]); db.exec('PRAGMA user_version=' + (i + 1)); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  return db;
}
module.exports = { open, MIGRATIONS };
