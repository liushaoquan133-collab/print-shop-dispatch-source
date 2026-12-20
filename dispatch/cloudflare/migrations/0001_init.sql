-- 0001_init.sql —— 派单系统 D1 数据库
CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS riders (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  name TEXT NOT NULL,
  online INTEGER DEFAULT 0,
  last_seen_at TEXT
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  no TEXT UNIQUE NOT NULL,
  from_addr TEXT NOT NULL,
  to_addr TEXT NOT NULL,
  note TEXT DEFAULT '',
  amount REAL NOT NULL DEFAULT 3,
  urgent INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING',
  created_by TEXT,
  rider_id TEXT,
  rider_name TEXT,
  created_at TEXT NOT NULL,
  grabbed_at TEXT,
  delivered_at TEXT,
  cancelled_at TEXT,
  events_json TEXT DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_rider ON orders(rider_id);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  expire_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS seq (
  id INTEGER PRIMARY KEY,
  val INTEGER NOT NULL
);
INSERT OR IGNORE INTO seq (id, val) VALUES (1, 0);

-- 默认账号（上线后请尽快修改密码）
INSERT OR IGNORE INTO admins (id, username, password, name) VALUES ('a1', 'admin', '123456', '老板');
INSERT OR IGNORE INTO riders (id, username, password, name) VALUES ('r1', 'rider1', '123456', '派送员小张');
INSERT OR IGNORE INTO riders (id, username, password, name) VALUES ('r2', 'rider2', '123456', '派送员小李');
