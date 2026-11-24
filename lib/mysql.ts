import fs from 'fs';
import path from 'path';
import mysql, { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { DbConnectionConfig } from './connection';

let pool: Pool | null = null;
let initPromise: Promise<Pool> | null = null;
let lastInsertId = 0;

function schemaStatements() {
  const schemaPath = path.join(process.cwd(), 'sql', 'schema.mysql.sql');
  const raw = fs.readFileSync(schemaPath, 'utf8');
  return raw
    .replace(/--.*$/gm, '')
    .split(';')
    .map((s) => s.trim())
    .filter(
      (s) =>
        s.length > 0 &&
        !/^CREATE\s+DATABASE/i.test(s) &&
        !/^USE\s+/i.test(s) &&
        !/^DROP\s+/i.test(s)
    );
}

async function ensurePool(config: DbConnectionConfig): Promise<Pool> {
  if (pool) return pool;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const dbName = config.database.replace(/`/g, '');
    const admin = await mysql.createConnection({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      charset: 'utf8mb4',
      multipleStatements: true,
    });

    try {
      await admin.query(
        `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`
      );
      await admin.query(`USE \`${dbName}\``);
      for (const stmt of schemaStatements()) {
        try {
          await admin.query(stmt);
        } catch {
          // table/seed may already exist
        }
      }
    } finally {
      await admin.end();
    }

    pool = mysql.createPool({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: dbName,
      charset: 'utf8mb4',
      dateStrings: true,
      waitForConnections: true,
      connectionLimit: 10,
    });
    await migrateMysql(pool);
    return pool;
  })();

  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

async function migrateMysql(db: Pool) {
  const run = async (sql: string) => {
    try {
      await db.query(sql);
    } catch {
    }
  };

  for (const stmt of [
    'ALTER TABLE organizations ADD COLUMN code VARCHAR(20) NULL',
    'ALTER TABLE users ADD COLUMN org_code VARCHAR(20) NULL',
    'ALTER TABLE users MODIFY COLUMN org_id INT NULL',
    'ALTER TABLE itemname ADD COLUMN code VARCHAR(50) NULL',
    'ALTER TABLE itemprice ADD COLUMN itemname_code VARCHAR(50) NULL',
    'ALTER TABLE itemprice MODIFY COLUMN itemname_id INT NULL',
    'ALTER TABLE bm_destinations ADD COLUMN code VARCHAR(50) NULL',
    'ALTER TABLE bm_destinations ADD COLUMN linked_org_code VARCHAR(20) NULL',
    'ALTER TABLE bm_items ADD COLUMN org_code VARCHAR(20) NULL',
    'ALTER TABLE bm_items ADD COLUMN destination_code VARCHAR(50) NULL',
    'ALTER TABLE bm_items ADD COLUMN item_code VARCHAR(50) NULL',
    'ALTER TABLE bm_income ADD COLUMN org_code VARCHAR(20) NULL',
    'ALTER TABLE bm_income ADD COLUMN item_code VARCHAR(50) NULL',
    'ALTER TABLE bm_income ADD COLUMN dest_code VARCHAR(50) NULL',
    'ALTER TABLE bm_income ADD COLUMN source_destination_code VARCHAR(50) NULL',
    'ALTER TABLE bm_income ADD COLUMN source_org_code VARCHAR(20) NULL',
    'ALTER TABLE bm_income ADD COLUMN source_expense_doc_no VARCHAR(50) NULL',
    'ALTER TABLE bm_expense ADD COLUMN org_code VARCHAR(20) NULL',
    'ALTER TABLE bm_expense ADD COLUMN item_code VARCHAR(50) NULL',
    'ALTER TABLE bm_expense ADD COLUMN destination_code VARCHAR(50) NULL',
    'ALTER TABLE bm_expense ADD COLUMN dest_code VARCHAR(50) NULL',
    'ALTER TABLE bm_expense ADD COLUMN dest_org_code VARCHAR(20) NULL',
    'ALTER TABLE bm_expense ADD COLUMN is_return TINYINT NOT NULL DEFAULT 0',
    'ALTER TABLE bm_expense ADD COLUMN source_expense_doc_no VARCHAR(50) NULL',
    'ALTER TABLE bm_items MODIFY COLUMN name VARCHAR(255) NULL',
    'ALTER TABLE bm_items MODIFY COLUMN code VARCHAR(50) NULL',
    'ALTER TABLE bm_items MODIFY COLUMN unit VARCHAR(30) NULL',
    'ALTER TABLE bm_items MODIFY COLUMN org_id INT NULL',
    'ALTER TABLE bm_income MODIFY COLUMN org_id INT NULL',
    'ALTER TABLE bm_income MODIFY COLUMN item_id INT NULL',
    'ALTER TABLE bm_expense MODIFY COLUMN org_id INT NULL',
    'ALTER TABLE bm_expense MODIFY COLUMN item_id INT NULL',
  ]) {
    await run(stmt);
  }

  await run(`UPDATE organizations SET code = LPAD(id, 5, '0') WHERE code IS NULL OR code = ''`);
  await run(`UPDATE bm_items SET destination_code = org_code WHERE destination_code IS NULL OR destination_code = ''`);
  await run(`UPDATE bm_income SET dest_code = org_code WHERE dest_code IS NULL OR dest_code = ''`);
  await run(`UPDATE bm_expense SET destination_code = org_code WHERE destination_code IS NULL OR destination_code = ''`);
  await run(`
    UPDATE bm_items i
    SET current_qty = COALESCE(i.initial_qty, 0)
      + COALESCE((SELECT SUM(x.qty) FROM bm_income x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND (x.dest_code IS NULL OR x.dest_code = i.destination_code OR x.dest_code = i.org_code)), 0)
      + COALESCE((SELECT SUM(x.qty) FROM bm_expense x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND (x.destination_code IS NULL OR x.destination_code = i.destination_code OR x.destination_code = i.org_code) AND COALESCE(x.is_return,0)=1), 0)
      - COALESCE((SELECT SUM(x.qty) FROM bm_expense x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND (x.destination_code IS NULL OR x.destination_code = i.destination_code OR x.destination_code = i.org_code) AND COALESCE(x.is_return,0)=0), 0)
  `);
  await run(`
    UPDATE users u
    JOIN organizations o ON o.id = u.org_id
    SET u.org_code = o.code
    WHERE u.org_code IS NULL OR u.org_code = ''
  `);
  await run(`UPDATE itemname SET code = CONCAT('N', LPAD(id, 5, '0')) WHERE code IS NULL OR code = ''`);
  await run(`
    UPDATE itemprice p
    JOIN itemname n ON n.id = p.itemname_id
    SET p.itemname_code = n.code
    WHERE p.itemname_code IS NULL OR p.itemname_code = ''
  `);
  await run(`
    UPDATE bm_items i
    JOIN organizations o ON o.id = i.org_id
    SET i.org_code = COALESCE(i.org_code, o.code)
    WHERE i.org_code IS NULL OR i.org_code = ''
  `);
  await run(`UPDATE bm_items SET destination_code = org_code WHERE destination_code IS NULL OR destination_code = ''`);
  await run(`
    UPDATE bm_income i
    JOIN organizations o ON o.id = i.org_id
    SET i.org_code = COALESCE(i.org_code, o.code)
    WHERE i.org_code IS NULL OR i.org_code = ''
  `);
  await run(`
    UPDATE bm_expense e
    JOIN organizations o ON o.id = e.org_id
    SET e.org_code = COALESCE(e.org_code, o.code)
    WHERE e.org_code IS NULL OR e.org_code = ''
  `);
  await run(`UPDATE bm_income SET dest_code = org_code WHERE dest_code IS NULL OR dest_code = ''`);
  await run(`UPDATE bm_expense SET destination_code = org_code WHERE destination_code IS NULL OR destination_code = ''`);
  await run(`
    UPDATE bm_income i
    JOIN bm_items s ON s.id = i.item_id
    SET i.item_code = s.item_code
    WHERE (i.item_code IS NULL OR i.item_code = '') AND i.item_id IS NOT NULL
  `);
  await run(`
    UPDATE bm_expense e
    JOIN bm_items s ON s.id = e.item_id
    SET e.item_code = s.item_code
    WHERE (e.item_code IS NULL OR e.item_code = '') AND e.item_id IS NOT NULL
  `);

  await dropIdLinkColumns(db, run);

  await run(`
    CREATE OR REPLACE VIEW v_bm_items AS
    SELECT
      i.id, i.org_code, i.destination_code, p.code, n.name, p.unit,
      i.initial_qty, p.price AS initial_price,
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
  await run(`
    CREATE OR REPLACE VIEW bm_report AS
    SELECT
      p.code AS item_code, n.name AS item_name, p.unit, i.org_code, i.destination_code,
      i.initial_qty AS c1_too, ROUND(i.initial_qty * p.price, 2) AS c1_dun,
      COALESCE((SELECT SUM(x.qty) FROM bm_income x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.dest_code, i.org_code) = i.destination_code), 0) AS or_too,
      COALESCE((SELECT SUM(x.total) FROM bm_income x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.dest_code, i.org_code) = i.destination_code), 0) AS or_dun,
      COALESCE((SELECT SUM(x.qty) FROM bm_expense x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.destination_code, i.org_code) = i.destination_code AND COALESCE(x.is_return,0)=0), 0) AS zar_too,
      COALESCE((SELECT SUM(x.total) FROM bm_expense x WHERE x.org_code = i.org_code AND x.item_code = i.item_code AND COALESCE(x.destination_code, i.org_code) = i.destination_code AND COALESCE(x.is_return,0)=0), 0) AS zar_dun,
      i.current_qty AS c2_too, ROUND(i.current_qty * p.price, 2) AS c2_dun
    FROM bm_items i
    JOIN itemprice p ON p.code = i.item_code
    JOIN itemname n ON n.code = p.itemname_code
  `);

  const dests: [string, string, string][] = [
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
  for (const [kind, name, code] of dests) {
    try {
      await db.execute('INSERT IGNORE INTO bm_destinations (kind, name, code) VALUES (?, ?, ?)', [kind, name, code]);
      await db.execute(
        "UPDATE bm_destinations SET code = ? WHERE kind = ? AND name = ? AND (code IS NULL OR code = '')",
        [code, kind, name]
      );
    } catch {
      // destination may already exist
    }
  }
}

async function dropIdLinkColumns(
  db: Pool,
  run: (sql: string) => Promise<void>
) {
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

  await run('DROP VIEW IF EXISTS bm_report');
  await run('DROP VIEW IF EXISTS v_bm_items');
  await run('SET FOREIGN_KEY_CHECKS = 0');
  for (const [table, column] of pairs) {
    const [fks] = await db.query<RowDataPacket[]>(
      `SELECT CONSTRAINT_NAME AS name
       FROM information_schema.KEY_COLUMN_USAGE
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = ?
         AND COLUMN_NAME = ?
         AND REFERENCED_TABLE_NAME IS NOT NULL`,
      [table, column]
    );
    for (const fk of fks) {
      await run(`ALTER TABLE \`${table}\` DROP FOREIGN KEY \`${fk.name}\``);
    }
    await run(`ALTER TABLE \`${table}\` DROP COLUMN \`${column}\``);
  }
  await run('SET FOREIGN_KEY_CHECKS = 1');
}

type SqlParam = string | number | bigint | boolean | Date | Buffer | null;

export async function mysqlQuery<T>(config: DbConnectionConfig, sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await ensurePool(config);
  const [rows] = await db.execute<RowDataPacket[]>(sql, params as SqlParam[]);
  return rows as T[];
}

export async function mysqlGet<T>(config: DbConnectionConfig, sql: string, params: unknown[] = []): Promise<T | undefined> {
  const rows = await mysqlQuery<T>(config, sql, params);
  return rows[0];
}

export async function mysqlRun(config: DbConnectionConfig, sql: string, params: unknown[] = []): Promise<number> {
  const db = await ensurePool(config);
  const [result] = await db.execute<ResultSetHeader>(sql, params as SqlParam[]);
  lastInsertId = result.insertId || 0;
  return lastInsertId;
}

export function mysqlLastId() {
  return lastInsertId;
}

export async function testMysqlConnection(config: DbConnectionConfig): Promise<boolean> {
  try {
    await mysqlGet(config, 'SELECT 1 AS ok');
    return true;
  } catch {
    return false;
  }
}
