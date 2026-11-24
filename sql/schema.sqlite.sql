-- NEBO BMCTS — SQLite: хүснэгтүүд зөвхөн code-оор холбогдоно
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS organizations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  register TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  code TEXT UNIQUE NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_code TEXT NOT NULL,
  username TEXT NOT NULL,
  password TEXT NOT NULL,
  full_name TEXT NOT NULL,
  UNIQUE(org_code, username),
  FOREIGN KEY (org_code) REFERENCES organizations(code)
);

CREATE TABLE IF NOT EXISTS itemname (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS itemprice (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  itemname_code TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  price REAL NOT NULL DEFAULT 0,
  unit TEXT NOT NULL DEFAULT 'ш',
  FOREIGN KEY (itemname_code) REFERENCES itemname(code)
);

CREATE TABLE IF NOT EXISTS bm_destinations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  linked_org_code TEXT,
  UNIQUE(kind, name)
);

CREATE TABLE IF NOT EXISTS bm_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_code TEXT NOT NULL,
  destination_code TEXT,
  item_code TEXT NOT NULL,
  initial_qty REAL DEFAULT 0,
  current_qty REAL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  UNIQUE(org_code, destination_code, item_code),
  FOREIGN KEY (org_code) REFERENCES organizations(code),
  FOREIGN KEY (item_code) REFERENCES itemprice(code)
);

CREATE TABLE IF NOT EXISTS bm_income (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_code TEXT NOT NULL,
  doc_no TEXT NOT NULL,
  doc_date TEXT NOT NULL,
  item_code TEXT NOT NULL,
  qty REAL NOT NULL,
  price REAL NOT NULL,
  total REAL NOT NULL,
  dest_code TEXT,
  supplier TEXT,
  note TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  source_destination_code TEXT,
  source_org_code TEXT,
  source_expense_doc_no TEXT,
  FOREIGN KEY (org_code) REFERENCES organizations(code),
  FOREIGN KEY (item_code) REFERENCES itemprice(code)
);

CREATE TABLE IF NOT EXISTS bm_expense (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  org_code TEXT NOT NULL,
  doc_no TEXT NOT NULL,
  doc_date TEXT NOT NULL,
  item_code TEXT NOT NULL,
  destination_code TEXT,
  qty REAL NOT NULL,
  price REAL NOT NULL,
  total REAL NOT NULL,
  purpose TEXT,
  note TEXT,
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  dest_code TEXT,
  dest_org_code TEXT,
  is_return INTEGER DEFAULT 0,
  source_expense_doc_no TEXT,
  FOREIGN KEY (org_code) REFERENCES organizations(code),
  FOREIGN KEY (item_code) REFERENCES itemprice(code)
);

INSERT OR IGNORE INTO organizations (id, register, name, code) VALUES (1, '1234567', 'Тест байгууллага', '00001');

INSERT OR IGNORE INTO users (org_code, username, password, full_name)
VALUES ('00001', 'admin', '$2a$10$7IxhwssDyvQY0glaE1pfPuryHZgXht4cEbqaySVh3eZwBPPkriuoS', 'О.Оюунцэцэг');
