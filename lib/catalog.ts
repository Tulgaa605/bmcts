import { DbConnectionConfig } from './connection';
import { dbGet, dbRun, updateItemQty } from './db';

export type CatalogInput = {
  code: string;
  name: string;
  unit?: string;
  initial_qty?: number;
  initial_price?: number;
};

export type StockRef = {
  id: number;
  org_code: string;
  destination_code: string;
  item_code: string;
};

export async function nextOrgCode(config: DbConnectionConfig | undefined) {
  const row = await dbGet<{ c: string | null }>(config, 'SELECT MAX(code) as c FROM organizations');
  const n = parseInt(String(row?.c || '0').replace(/\D/g, ''), 10) || 0;
  return String(n + 1).padStart(5, '0');
}

export async function upsertCatalogItem(
  config: DbConnectionConfig | undefined,
  orgCode: string,
  input: CatalogInput,
  destinationCode?: string | null
): Promise<StockRef> {
  const code = String(input.code || '').trim();
  const name = String(input.name || '').trim();
  const unit = String(input.unit || 'ш').trim() || 'ш';
  const initialQty = Number(input.initial_qty) || 0;
  const price = Number(input.initial_price) || 0;
  const dest = destinationCode || orgCode;

  let nameRow = await dbGet<{ code: string }>(config, 'SELECT code FROM itemname WHERE name = ?', [name]);
  if (!nameRow) {
    await dbRun(config, 'INSERT INTO itemname (name, code) VALUES (?, ?)', [name, code]);
    nameRow = await dbGet<{ code: string }>(config, 'SELECT code FROM itemname WHERE name = ?', [name]);
  }
  if (!nameRow) throw new Error('Барааны нэр үүсгэхэд алдаа гарлаа');

  const priceRow = await dbGet<{ code: string }>(config, 'SELECT code FROM itemprice WHERE code = ?', [code]);
  if (priceRow) {
    await dbRun(config, 'UPDATE itemprice SET itemname_code = ?, price = ?, unit = ? WHERE code = ?', [
      nameRow.code,
      price,
      unit,
      code,
    ]);
  } 
  else {
    await dbRun(config, 'INSERT INTO itemprice (itemname_code, code, price, unit) VALUES (?, ?, ?, ?)', [
      nameRow.code,
      code,
      price,
      unit,
    ]);
  }

  let stock = await dbGet<{ id: number }>(
    config,
    'SELECT id FROM bm_items WHERE org_code = ? AND item_code = ? AND destination_code = ?',
    [orgCode, code, dest]
  );
  if (!stock) {
    stock = await dbGet<{ id: number }>(config, 'SELECT id FROM bm_items WHERE org_code = ? AND item_code = ?', [orgCode, code]);
  }
  if (stock) {
    await dbRun(config, 'UPDATE bm_items SET destination_code = ?, org_code = ?, initial_qty = ? WHERE org_code = ? AND item_code = ?', [
      dest,
      orgCode,
      initialQty,
      orgCode,
      code,
    ]);
    await updateItemQty(config, orgCode, code, dest);
  } else {
    await dbRun(
      config,
      'INSERT INTO bm_items (org_code, destination_code, item_code, initial_qty, current_qty) VALUES (?, ?, ?, ?, ?)',
      [orgCode, dest, code, initialQty, initialQty]
    );
    stock = await dbGet<{ id: number }>(
      config,
      'SELECT id FROM bm_items WHERE org_code = ? AND item_code = ? AND destination_code = ?',
      [orgCode, code, dest]
    );
  }
  if (!stock) throw new Error('Үлдэгдэл үүсгэхэд алдаа гарлаа');
  return { id: stock.id, org_code: orgCode, destination_code: dest, item_code: code };
}
