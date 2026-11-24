import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import path from 'path';

const db = new Database(path.join(process.cwd(), 'nebo.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS organizations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    register TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    code TEXT UNIQUE
  );
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org_code TEXT NOT NULL,
    username TEXT NOT NULL,
    password TEXT NOT NULL,
    full_name TEXT NOT NULL,
    UNIQUE(org_code, username)
  );
  CREATE TABLE IF NOT EXISTS itemname (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    code TEXT
  );
  CREATE TABLE IF NOT EXISTS itemprice (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    itemname_code TEXT NOT NULL,
    code TEXT NOT NULL UNIQUE,
    price REAL NOT NULL DEFAULT 0,
    unit TEXT NOT NULL DEFAULT 'ш'
  );
  CREATE TABLE IF NOT EXISTS bm_destinations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    code TEXT,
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
    UNIQUE(org_code, destination_code, item_code)
  );
  CREATE TABLE IF NOT EXISTS bm_income (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org_code TEXT NOT NULL,
    doc_no TEXT NOT NULL,
    doc_date TEXT NOT NULL,
    item_code TEXT,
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
    source_expense_doc_no TEXT
  );
  CREATE TABLE IF NOT EXISTS bm_expense (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org_code TEXT NOT NULL,
    doc_no TEXT NOT NULL,
    doc_date TEXT NOT NULL,
    item_code TEXT,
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
    source_expense_doc_no TEXT
  );
  CREATE TABLE IF NOT EXISTS bm_sales (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org_id INTEGER NOT NULL,
    doc_no TEXT NOT NULL,
    doc_date TEXT NOT NULL,
    item_id INTEGER NOT NULL,
    qty REAL NOT NULL,
    price REAL NOT NULL,
    total REAL NOT NULL,
    customer TEXT,
    note TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE TABLE IF NOT EXISTS bm_transfers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org_id INTEGER NOT NULL,
    doc_no TEXT NOT NULL,
    doc_date TEXT NOT NULL,
    item_id INTEGER NOT NULL,
    qty REAL NOT NULL,
    from_keeper TEXT NOT NULL,
    to_keeper TEXT NOT NULL,
    note TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE TABLE IF NOT EXISTS bm_inventory (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org_id INTEGER NOT NULL,
    doc_no TEXT NOT NULL,
    doc_date TEXT NOT NULL,
    item_id INTEGER NOT NULL,
    book_qty REAL NOT NULL,
    actual_qty REAL NOT NULL,
    diff_qty REAL NOT NULL,
    note TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );
  CREATE TABLE IF NOT EXISTS bm_loading (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    org_id INTEGER NOT NULL,
    doc_no TEXT NOT NULL,
    doc_date TEXT NOT NULL,
    item_id INTEGER NOT NULL,
    qty REAL NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('load','unload')),
    vehicle TEXT,
    driver TEXT,
    note TEXT,
    created_by INTEGER,
    created_at TEXT DEFAULT (datetime('now','localtime'))
  );
`);

function columnExists(table: string, column: string) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return cols.some((c) => c.name === column);
}

function addColumn(table: string, column: string, ddl: string) {
  if (!columnExists(table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
}

function dropColumn(table: string, column: string) {
  if (!columnExists(table, column)) return;
  try {
    db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
  } catch {
    // older sqlite may not support DROP COLUMN
  }
}

function dropIdLinkColumns() {
  db.exec('DROP VIEW IF EXISTS bm_report');
  db.exec('DROP VIEW IF EXISTS v_bm_items');
  const pairs: [string, string][] = [
    ['users', 'org_id'],
    ['itemprice', 'itemname_id'],
    ['bm_destinations', 'linked_org_id'],
    ['bm_items', 'org_id'],
    ['bm_income', 'org_id'],
    ['bm_income', 'item_id'],
    ['bm_income', 'source_org_id'],
    ['bm_income', 'source_expense_id'],
    ['bm_expense', 'org_id'],
    ['bm_expense', 'item_id'],
    ['bm_expense', 'dest_id'],
    ['bm_expense', 'dest_org_id'],
    ['bm_expense', 'source_expense_id'],
  ];
  for (const [table, column] of pairs) dropColumn(table, column);
}

function recreateViews() {
  db.exec('DROP VIEW IF EXISTS bm_report');
  db.exec('DROP VIEW IF EXISTS v_bm_items');
  db.exec(`
    CREATE VIEW v_bm_items AS
    SELECT
      i.id,
      i.org_code,
      i.destination_code,
      p.code,
      n.name,
      p.unit,
      i.initial_qty,
      p.price AS initial_price,
      (
        COALESCE(i.initial_qty, 0)
        + COALESCE((SELECT SUM(x.qty) FROM bm_income x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.dest_code, i.org_code) = i.destination_code), 0)
        + COALESCE((SELECT SUM(x.qty) FROM bm_expense x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.destination_code, i.org_code) = i.destination_code AND COALESCE(x.is_return,0)=1), 0)
        - COALESCE((SELECT SUM(x.qty) FROM bm_expense x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.destination_code, i.org_code) = i.destination_code AND COALESCE(x.is_return,0)=0), 0)
      ) AS current_qty,
      i.created_at
    FROM bm_items i
    JOIN itemprice p ON p.code = i.item_code
    JOIN itemname n ON n.code = p.itemname_code
  `);
  db.exec(`
    CREATE VIEW bm_report AS
    SELECT
      p.code AS item_code,
      n.name AS item_name,
      p.unit,
      i.org_code,
      i.destination_code,
      i.initial_qty AS c1_too,
      ROUND(i.initial_qty * p.price, 2) AS c1_dun,
      COALESCE((SELECT SUM(x.qty) FROM bm_income x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.dest_code, i.org_code) = i.destination_code), 0) AS or_too,
      COALESCE((SELECT SUM(x.total) FROM bm_income x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.dest_code, i.org_code) = i.destination_code), 0) AS or_dun,
      COALESCE((SELECT SUM(x.qty) FROM bm_expense x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.destination_code, i.org_code) = i.destination_code AND COALESCE(x.is_return,0)=0), 0) AS zar_too,
      COALESCE((SELECT SUM(x.total) FROM bm_expense x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.destination_code, i.org_code) = i.destination_code AND COALESCE(x.is_return,0)=0), 0) AS zar_dun,
      i.current_qty AS c2_too,
      ROUND(i.current_qty * p.price, 2) AS c2_dun
    FROM bm_items i
    JOIN itemprice p ON p.code = i.item_code
    JOIN itemname n ON n.code = p.itemname_code
  `);
}

function migrateLegacyItems() {
  if (!columnExists('bm_items', 'name')) return;

  db.pragma('foreign_keys = OFF');
  db.exec(`
    CREATE TABLE IF NOT EXISTS itemname (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      code TEXT
    );
    CREATE TABLE IF NOT EXISTS itemprice (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      itemname_code TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      price REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'ш'
    );
  `);
  addColumn('itemprice', 'itemname_code', 'itemname_code TEXT');

  const hasOrgId = columnExists('bm_items', 'org_id');
  const rows = db.prepare(`
    SELECT id, ${hasOrgId ? 'org_id,' : ''} code, name, unit, initial_qty, initial_price, current_qty, created_at
    FROM bm_items
  `).all() as {
    id: number;
    org_id?: number;
    code: string;
    name: string;
    unit: string;
    initial_qty: number;
    initial_price: number;
    current_qty: number;
    created_at: string;
  }[];

  const insertName = db.prepare('INSERT OR IGNORE INTO itemname (name, code) VALUES (?, ?)');
  const getName = db.prepare('SELECT code FROM itemname WHERE name = ?');
  const insertPrice = db.prepare('INSERT OR IGNORE INTO itemprice (itemname_code, code, price, unit) VALUES (?, ?, ?, ?)');
  const updatePrice = db.prepare('UPDATE itemprice SET itemname_code = ?, price = ?, unit = ? WHERE code = ?');

  for (const row of rows) {
    insertName.run(row.name, row.code);
    const nameRow = getName.get(row.name) as { code: string } | undefined;
    if (!nameRow) continue;
    const existing = db.prepare('SELECT id FROM itemprice WHERE code = ?').get(row.code) as { id: number } | undefined;
    if (existing) updatePrice.run(nameRow.code, row.initial_price, row.unit || 'ш', row.code);
    else insertPrice.run(nameRow.code, row.code, row.initial_price, row.unit || 'ш');
  }

  db.exec(`
    CREATE TABLE bm_items_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      org_code TEXT NOT NULL,
      destination_code TEXT,
      item_code TEXT NOT NULL,
      initial_qty REAL DEFAULT 0,
      current_qty REAL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now','localtime')),
      UNIQUE(org_code, destination_code, item_code)
    );
    INSERT INTO bm_items_new (id, org_code, destination_code, item_code, initial_qty, current_qty, created_at)
    SELECT
      i.id,
      COALESCE(
        (SELECT code FROM organizations o WHERE o.id = i.org_id),
        printf('%05d', i.org_id)
      ),
      COALESCE(
        (SELECT code FROM organizations o WHERE o.id = i.org_id),
        printf('%05d', i.org_id)
      ),
      i.code,
      i.initial_qty,
      i.current_qty,
      i.created_at
    FROM bm_items i;
    DROP TABLE bm_items;
    ALTER TABLE bm_items_new RENAME TO bm_items;
  `);
  db.pragma('foreign_keys = ON');
}

function migrateSchema() {
  addColumn('organizations', 'code', 'code TEXT');
  addColumn('users', 'org_code', 'org_code TEXT');
  addColumn('itemname', 'code', 'code TEXT');
  addColumn('itemprice', 'itemname_code', 'itemname_code TEXT');
  addColumn('bm_destinations', 'code', 'code TEXT');
  addColumn('bm_destinations', 'linked_org_code', 'linked_org_code TEXT');
  addColumn('bm_items', 'org_code', 'org_code TEXT');
  addColumn('bm_items', 'destination_code', 'destination_code TEXT');
  addColumn('bm_items', 'item_code', 'item_code TEXT');
  addColumn('bm_income', 'org_code', 'org_code TEXT');
  addColumn('bm_income', 'item_code', 'item_code TEXT');
  addColumn('bm_income', 'dest_code', 'dest_code TEXT');
  addColumn('bm_income', 'source_destination_code', 'source_destination_code TEXT');
  addColumn('bm_income', 'source_org_code', 'source_org_code TEXT');
  addColumn('bm_income', 'source_expense_doc_no', 'source_expense_doc_no TEXT');
  addColumn('bm_expense', 'org_code', 'org_code TEXT');
  addColumn('bm_expense', 'item_code', 'item_code TEXT');
  addColumn('bm_expense', 'destination_code', 'destination_code TEXT');
  addColumn('bm_expense', 'dest_code', 'dest_code TEXT');
  addColumn('bm_expense', 'dest_org_code', 'dest_org_code TEXT');
  addColumn('bm_expense', 'is_return', 'is_return INTEGER DEFAULT 0');
  addColumn('bm_expense', 'source_expense_doc_no', 'source_expense_doc_no TEXT');

  migrateLegacyItems();
  addColumn('bm_items', 'org_code', 'org_code TEXT');
  addColumn('itemprice', 'itemname_code', 'itemname_code TEXT');

  db.exec(`UPDATE organizations SET code = printf('%05d', id) WHERE code IS NULL OR code = ''`);
  if (columnExists('users', 'org_id') && columnExists('users', 'org_code')) {
    db.exec(`
      UPDATE users SET org_code = (
        SELECT code FROM organizations WHERE organizations.id = users.org_id
      ) WHERE org_code IS NULL OR org_code = ''
    `);
  }
  db.exec(`UPDATE itemname SET code = 'N' || printf('%05d', id) WHERE code IS NULL OR code = ''`);
  if (columnExists('itemprice', 'itemname_id') && columnExists('itemprice', 'itemname_code')) {
    db.exec(`
      UPDATE itemprice SET itemname_code = (
        SELECT code FROM itemname WHERE itemname.id = itemprice.itemname_id
      ) WHERE (itemname_code IS NULL OR itemname_code = '') AND itemname_id IS NOT NULL
    `);
  }
  if (columnExists('bm_items', 'org_id') && columnExists('bm_items', 'org_code')) {
    db.exec(`
      UPDATE bm_items SET org_code = (
        SELECT code FROM organizations WHERE organizations.id = bm_items.org_id
      ) WHERE org_code IS NULL OR org_code = ''
    `);
  }
  if (columnExists('bm_items', 'org_code')) {
    db.exec(`UPDATE bm_items SET destination_code = org_code WHERE destination_code IS NULL OR destination_code = ''`);
  }
  if (columnExists('bm_income', 'org_id') && columnExists('bm_income', 'org_code')) {
    db.exec(`
      UPDATE bm_income SET org_code = (
        SELECT code FROM organizations WHERE organizations.id = bm_income.org_id
      ) WHERE org_code IS NULL OR org_code = ''
    `);
  }
  if (columnExists('bm_expense', 'org_id') && columnExists('bm_expense', 'org_code')) {
    db.exec(`
      UPDATE bm_expense SET org_code = (
        SELECT code FROM organizations WHERE organizations.id = bm_expense.org_id
      ) WHERE org_code IS NULL OR org_code = ''
    `);
  }
  if (columnExists('bm_income', 'org_code')) {
    db.exec(`UPDATE bm_income SET dest_code = org_code WHERE dest_code IS NULL OR dest_code = ''`);
  }
  if (columnExists('bm_expense', 'org_code')) {
    db.exec(`UPDATE bm_expense SET destination_code = org_code WHERE destination_code IS NULL OR destination_code = ''`);
  }

  dropIdLinkColumns();
  recreateViews();
}
migrateSchema();

const GEO_DESTINATIONS: [string, string, string][] = [
  ['duureg', 'Баянзүрх', 'DU-BZ'],
  ['duureg', 'Сүхбаатар', 'DU-SB'],
  ['duureg', 'Чингэлтэй', 'DU-CH'],
  ['duureg', 'Хан-Уул', 'DU-HU'],
  ['duureg', 'Баянгол', 'DU-BG'],
  ['duureg', 'Сонгинохайрхан', 'DU-SH'],
  ['duureg', 'Багануур', 'DU-BN'],
  ['duureg', 'Налайх', 'DU-NL'],
  ['duureg', 'Багахангай', 'DU-BH'],
  ['sum', 'Архангай / Цэцэрлэг', 'SU-AR'],
  ['sum', 'Баянхонгор / Баянхонгор', 'SU-BH'],
  ['sum', 'Булган / Булган', 'SU-BU'],
  ['sum', 'Говь-Алтай / Есөнбулаг', 'SU-GA'],
  ['sum', 'Дорноговь / Сайншанд', 'SU-DG'],
  ['sum', 'Дорнод / Хэрлэн', 'SU-DO'],
  ['sum', 'Дундговь / Мандалговь', 'SU-DU'],
  ['sum', 'Завхан / Улиастай', 'SU-ZA'],
  ['sum', 'Өвөрхангай / Арвайхээр', 'SU-OV'],
  ['sum', 'Өмнөговь / Даланзадгад', 'SU-UM'],
  ['sum', 'Сүхбаатар / Баруун-Урт', 'SU-SU'],
  ['sum', 'Сэлэнгэ / Сүхбаатар', 'SU-SE'],
  ['sum', 'Төв / Зуунмод', 'SU-TO'],
  ['sum', 'Увс / Улаангом', 'SU-UV'],
  ['sum', 'Ховд / Жаргалант', 'SU-HO'],
  ['sum', 'Хөвсгөл / Мөрөн', 'SU-HV'],
  ['sum', 'Хэнтий / Чингис', 'SU-HE'],
  ['sum', 'Орхон / Баян-Өндөр', 'SU-OR'],
  ['sum', 'Дархан-Уул / Дархан', 'SU-DA'],
  ['sum', 'Говьсүмбэр / Сүмбэр', 'SU-GS'],
];

function seedDestinations() {
  const insert = db.prepare('INSERT OR IGNORE INTO bm_destinations (kind, name, code) VALUES (?, ?, ?)');
  const updateCode = db.prepare("UPDATE bm_destinations SET code = ? WHERE kind = ? AND name = ? AND (code IS NULL OR code = '')");
  for (const [kind, name, code] of GEO_DESTINATIONS) {
    insert.run(kind, name, code);
    updateCode.run(code, kind, name);
  }
}
seedDestinations();

function seedData() {
  const orgCount = db.prepare('SELECT COUNT(*) as c FROM organizations').get() as { c: number };
  if (orgCount.c > 0) return;
  db.prepare('INSERT INTO organizations (register, name, code) VALUES (?, ?, ?)').run('1234567', 'Тест байгууллага', '00001');
  const hash = bcrypt.hashSync('admin123', 10);
  db.prepare('INSERT INTO users (org_code, username, password, full_name) VALUES (?, ?, ?, ?)').run('00001', 'admin', hash, 'О.Оюунцэцэг');
}
seedData();

export function sqliteGet<T>(sql: string, params: unknown[] = []): T | undefined {
  return db.prepare(sql).get(...params) as T | undefined;
}

export function sqliteQuery<T>(sql: string, params: unknown[] = []): T[] {
  return db.prepare(sql).all(...params) as T[];
}

export function sqliteRun(sql: string, params: unknown[] = []): void {
  db.prepare(sql).run(...params);
}

export function sqliteLastId(): number {
  return Number((db.prepare('SELECT last_insert_rowid() as id').get() as { id: number }).id);
}

export function sqliteExec(sql: string): void {
  db.exec(sql);
}

export { db as sqliteDb };
