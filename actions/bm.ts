'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { dbGet, dbRun, updateItemQty, nextDocNo, LIVE_CURRENT_QTY } from '@/lib/db';
import { getDbConfig, requireUser } from '@/lib/auth';
import { DbConnectionConfig, useFirebird } from '@/lib/connection';
import { upsertCatalogItem } from '@/lib/catalog';

function redirectWithMsg(path: string, msg: string) {
  redirect(`${path}?msg=${encodeURIComponent(msg)}`);
}

function isNextRedirect(err: unknown) {
  return typeof err === 'object' && err !== null && 'digest' in err && String((err as { digest?: string }).digest).includes('NEXT_REDIRECT');
}

async function returnableFromOrg(
  config: DbConnectionConfig | undefined,
  currentOrgCode: string,
  fromOrgCode: string,
  itemCode: string
) {
  const received = (await dbGet<{ s: number }>(
    config,
    'SELECT COALESCE(SUM(qty),0) as s FROM bm_income WHERE org_code = ? AND item_code = ? AND source_org_code = ?',
    [currentOrgCode, itemCode, fromOrgCode]
  ))?.s || 0;
  const returned = (await dbGet<{ s: number }>(
    config,
    'SELECT COALESCE(SUM(qty),0) as s FROM bm_expense WHERE org_code = ? AND item_code = ? AND dest_org_code = ? AND COALESCE(is_return,0) = 0',
    [currentOrgCode, itemCode, fromOrgCode]
  ))?.s || 0;
  return Math.max(0, received - returned);
}

async function refreshStock(
  config: DbConnectionConfig | undefined,
  orgCode: string,
  itemCode: string,
  destinationCode?: string | null
) {
  await updateItemQty(config, orgCode, itemCode, destinationCode);
}

async function refreshStockById(config: DbConnectionConfig | undefined, id: number) {
  const row = await dbGet<{ org_code: string; item_code: string; destination_code: string }>(
    config,
    'SELECT org_code, item_code, destination_code FROM bm_items WHERE id = ?',
    [id]
  );
  if (row) await updateItemQty(config, row.org_code, row.item_code, row.destination_code);
}

export type ItemImportRow = {
  code: string;
  name: string;
  unit?: string;
  initial_qty?: number;
  initial_price?: number;
};

export type IncomeImportRow = {
  doc_date?: string;
  item_code: string;
  qty: number;
  price: number;
  supplier?: string;
  note?: string;
};

export async function importItemsAction(rows: ItemImportRow[]) {
  const user = await requireUser();
  const config = await getDbConfig();
  let count = 0;
  const errors: string[] = [];

  for (const row of rows) {
    const code = String(row.code || '').trim();
    const name = String(row.name || '').trim();
    if (!code || !name) {
      errors.push('Код эсвэл нэр хоосон мөр алгасав');
      continue;
    }
    const stock = await upsertCatalogItem(config, user.org_code, {
      code,
      name,
      unit: String(row.unit || '').trim() || '',
      initial_qty: Number(row.initial_qty) || 0,
      initial_price: Number(row.initial_price) || 0,
    });
    await refreshStock(config, stock.org_code, stock.item_code, stock.destination_code);
    count++;
  }

  revalidatePath('/bm/items');
  return { ok: true, count, errors };
}

export async function importIncomeAction(rows: IncomeImportRow[]) {
  const user = await requireUser();
  const config = await getDbConfig();
  let count = 0;
  const errors: string[] = [];
  const today = new Date().toISOString().split('T')[0];

  for (const row of rows) {
    const item_code = String(row.item_code || '').trim();
    if (!item_code) {
      errors.push('Барааны код хоосон мөр алгасав');
      continue;
    }

    const ocode = user.org_code;
    const item = await dbGet<{ item_code: string; destination_code: string }>(
      config,
      'SELECT item_code, destination_code FROM bm_items WHERE org_code = ? AND item_code = ?',
      [ocode, item_code]
    );
    if (!item) {
      errors.push(`${item_code}: Бараа олдсонгүй`);
      continue;
    }

    const qty = Number(row.qty);
    const price = Number(row.price);
    if (!qty || qty <= 0) {
      errors.push(`${item_code}: Тоо хэмжээ буруу`);
      continue;
    }
    if (price < 0 || Number.isNaN(price)) {
      errors.push(`${item_code}: Үнэ буруу`);
      continue;
    }

    const docNo = await nextDocNo(config, 'ORL', ocode);
    const doc_date = String(row.doc_date || today).trim() || today;

    await dbRun(
      config,
      'INSERT INTO bm_income (org_code, doc_no, doc_date, item_code, qty, price, total, dest_code, supplier, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      [ocode, docNo, doc_date, item_code, qty, price, qty * price, item.destination_code, row.supplier || '', row.note || '', user.id]
    );
    await refreshStock(config, ocode, item_code, item.destination_code);
    count++;
  }

  revalidatePath('/bm/income');
  return { ok: true, count, errors };
}

export async function createItemAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const code = String(formData.get('code') || '').trim();
  const name = String(formData.get('name') || '').trim();
  const unit = String(formData.get('unit') || '').trim() || '';
  if (!code || !name) return redirectWithMsg('/bm/items', 'Код болон нэр оруулна уу');
  const initial_qty = parseFloat(formData.get('initial_qty') as string) || 0;
  const initial_price = parseFloat(formData.get('initial_price') as string) || 0;

  const stock = await upsertCatalogItem(config, user.org_code, { code, name, unit, initial_qty, initial_price });
  await refreshStock(config, stock.org_code, stock.item_code, stock.destination_code);
  revalidatePath('/bm/items');
  revalidatePath('/bm/expense');
  redirectWithMsg('/bm/items', 'Амжилттай хадгалагдлаа');
}

export async function updateItemAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const id = parseInt(formData.get('id') as string);
  const ocode = user.org_code;
  const stock = await dbGet<{ item_code: string; destination_code: string }>(
    config,
    'SELECT item_code, destination_code FROM bm_items WHERE id = ? AND org_code = ?',
    [id, ocode]
  );
  if (stock) {
    const updated = await upsertCatalogItem(config, user.org_code, {
      code: stock.item_code,
      name: String(formData.get('name') || ''),
      unit: String(formData.get('unit') || ''),
      initial_qty: parseFloat(formData.get('initial_qty') as string) || 0,
      initial_price: parseFloat(formData.get('initial_price') as string) || 0,
    });
    await refreshStock(config, updated.org_code, updated.item_code, updated.destination_code);
  }
  revalidatePath('/bm/items');
  redirectWithMsg('/bm/items', 'Амжилттай засагдлаа');
}

export async function deleteItemAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  try {
    const ocode = user.org_code;
    await dbRun(config, 'DELETE FROM bm_items WHERE id = ? AND org_code = ?', [formData.get('id'), ocode]);
  } catch (err) {
    if (isNextRedirect(err)) throw err;
    redirectWithMsg('/bm/items', 'Устгах боломжгүй - холбоотой бичлэг байна');
  }
  redirectWithMsg('/bm/items', 'Устгагдлаа');
}

export async function createIncomeAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const item_code = String(formData.get('item_code') || '').trim();
  const qty = parseFloat(formData.get('qty') as string);
  const price = parseFloat(formData.get('price') as string);
  const ocode = user.org_code;
  const stock = await dbGet<{ item_code: string; destination_code: string }>(
    config,
    'SELECT item_code, destination_code FROM bm_items WHERE org_code = ? AND item_code = ?',
    [ocode, item_code]
  );
  if (!stock) return redirectWithMsg('/bm/income', 'Бараа олдсонгүй');
  await dbRun(
    config,
    'INSERT INTO bm_income (org_code, doc_no, doc_date, item_code, qty, price, total, dest_code, supplier, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    [ocode, formData.get('doc_no'), formData.get('doc_date'), item_code, qty, price, qty * price, stock.destination_code, formData.get('supplier'), formData.get('note'), user.id]
  );
  await refreshStock(config, ocode, item_code, stock.destination_code);
  revalidatePath('/bm/income');
  revalidatePath('/bm/items');
  revalidatePath('/bm/report');
  redirectWithMsg('/bm/income', 'Орлого бүртгэгдлээ');
}

export async function deleteIncomeAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const ocode = user.org_code;
  const rec = await dbGet<{ item_code: string; dest_code: string | null; source_expense_doc_no: string | null }>(
    config,
    'SELECT item_code, dest_code, source_expense_doc_no FROM bm_income WHERE id = ? AND org_code = ?',
    [formData.get('id'), ocode]
  );
  if (rec) {
    await dbRun(config, 'DELETE FROM bm_income WHERE id = ? AND org_code = ?', [formData.get('id'), ocode]);
    await refreshStock(config, ocode, rec.item_code, rec.dest_code);
    if (rec.source_expense_doc_no) {
      const exp = await dbGet<{ doc_no: string; org_code: string; item_code: string; destination_code: string | null }>(
        config,
        'SELECT doc_no, org_code, item_code, destination_code FROM bm_expense WHERE doc_no = ?',
        [rec.source_expense_doc_no]
      );
      if (exp) {
        await dbRun(config, 'DELETE FROM bm_expense WHERE doc_no = ?', [exp.doc_no]);
        await refreshStock(config, exp.org_code, exp.item_code, exp.destination_code);
      }
    }
  }
  revalidatePath('/bm/income');
  revalidatePath('/bm/expense');
  redirectWithMsg('/bm/income', 'Устгагдлаа');
}

export async function createExpenseAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const item_code = String(formData.get('item_code') || '').trim();
  const qty = parseFloat(formData.get('qty') as string);
  const price = parseFloat(formData.get('price') as string);
  const destination = String(formData.get('destination') || '');
  const ocode = user.org_code;
  const sourceItem = await dbGet<{
    code: string;
    name: string;
    unit: string;
    destination_code: string;
    current_qty: number;
    initial_price: number;
  }>(
    config,
    `SELECT v.code, v.name, v.unit, v.destination_code, ${LIVE_CURRENT_QTY} AS current_qty, v.initial_price FROM v_bm_items v WHERE v.org_code = ? AND v.code = ?`,
    [ocode, item_code]
  );
  const stockQty = Number(sourceItem?.current_qty) || 0;
  if (!sourceItem || stockQty < qty) return redirectWithMsg('/bm/expense', 'Үлдэгдэл хүрэлцэхгүй байна');
  if (!destination) return redirectWithMsg('/bm/expense', 'Хаашаа очих газраа сонгоно уу');

  let destOrgCode: string | null = null;
  let destName = '';
  let destCode: string | null = null;

  if (destination.startsWith('org:')) {
    destOrgCode = destination.slice(4);
    const org = await dbGet<{ name: string; code: string }>(config, 'SELECT name, code FROM organizations WHERE code = ?', [destOrgCode]);
    if (!org || org.code === ocode) return redirectWithMsg('/bm/expense', 'Хаашаа сонголт буруу байна');
    destName = org.name;
    destCode = org.code;
  } else if (destination.startsWith('dest:')) {
    destCode = destination.slice(5);
    const dest = await dbGet<{ name: string; code: string; linked_org_code: string | null }>(
      config,
      'SELECT name, code, linked_org_code FROM bm_destinations WHERE code = ?',
      [destCode]
    );
    if (!dest) return redirectWithMsg('/bm/expense', 'Хаашаа сонголт буруу байна');
    destName = dest.name;
    destCode = dest.code;
    destOrgCode = dest.linked_org_code || null;
  } else {
    return redirectWithMsg('/bm/expense', 'Хаашаа сонголт буруу байна');
  }

  const total = qty * price;
  const note = (formData.get('note') as string) || '';
  const docNo = String(formData.get('doc_no') || '');

  let isReturn = false;
  if (destOrgCode) {
    const returnable = await returnableFromOrg(config, ocode, destOrgCode, item_code);
    if (returnable > 0) {
      if (qty > returnable) {
        return redirectWithMsg(
          '/bm/expense',
          `Буцаах үлдэгдэл ${returnable} ${sourceItem.unit}. Илүү тоог шинэ шилжүүлгээр бүртгэнэ.`
        );
      }
      isReturn = true;
    }
  }

  const purpose = isReturn ? `Буцаалт · ${destName}` : destName;
  await dbRun(
    config,
    'INSERT INTO bm_expense (org_code, doc_no, doc_date, item_code, destination_code, qty, price, total, purpose, note, created_by, dest_code, dest_org_code, is_return, source_expense_doc_no) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,NULL)',
    [ocode, docNo, formData.get('doc_date'), item_code, sourceItem.destination_code, qty, price, total, purpose, note, user.id, destCode, destOrgCode]
  );
  await refreshStock(config, ocode, item_code, sourceItem.destination_code);

  if (destOrgCode) {
    const destOrg = await dbGet<{ code: string }>(config, 'SELECT code FROM organizations WHERE code = ?', [destOrgCode]);
    if (destOrg) {
      const destStock = await upsertCatalogItem(config, destOrg.code, {
        code: sourceItem.code,
        name: sourceItem.name,
        unit: sourceItem.unit,
        initial_qty: 0,
        initial_price: sourceItem.initial_price,
      });
      if (isReturn) {
        const destDocNo = await nextDocNo(config, 'ZAR', destOrgCode);
        await dbRun(
          config,
          'INSERT INTO bm_expense (org_code, doc_no, doc_date, item_code, destination_code, qty, price, total, purpose, note, created_by, dest_code, dest_org_code, is_return, source_expense_doc_no) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)',
          [
            destOrgCode,
            destDocNo,
            formData.get('doc_date'),
            item_code,
            destStock.destination_code,
            qty,
            price,
            total,
            `Буцаан авсан · ${user.org_name}`,
            `Үлдэгдэл буцаалт: ${user.org_name} → ${destName}`,
            user.id,
            ocode,
            ocode,
            docNo,
          ]
        );
        await refreshStock(config, destOrgCode, item_code, destStock.destination_code);
      } else {
        const destDocNo = await nextDocNo(config, 'ORL', destOrgCode);
        await dbRun(
          config,
          'INSERT INTO bm_income (org_code, doc_no, doc_date, item_code, qty, price, total, dest_code, supplier, note, created_by, source_org_code, source_expense_doc_no, source_destination_code) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          [
            destOrgCode,
            destDocNo,
            formData.get('doc_date'),
            item_code,
            qty,
            price,
            total,
            destStock.destination_code,
            user.org_name,
            `Шилжүүлэг: ${user.org_name} → ${destName}`,
            user.id,
            ocode,
            docNo,
            ocode,
          ]
        );
        await refreshStock(config, destOrgCode, item_code, destStock.destination_code);
      }
    }
  }

  revalidatePath('/bm/expense');
  revalidatePath('/bm/income');
  revalidatePath('/bm/items');
  redirectWithMsg(
    '/bm/expense',
    isReturn
      ? `Үлдэгдэл буцаагдлаа. ${destName} талд орлого биш, эцсийн үлдэгдэл нэмэгдлээ.`
      : destOrgCode
        ? `Зарлага бүртгэгдлээ. ${destName} талд орлогоор орлоо.`
        : 'Зарлага бүртгэгдлээ'
  );
}

export async function deleteExpenseAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const ocode = user.org_code;
  const rec = await dbGet<{
    doc_no: string;
    item_code: string;
    destination_code: string | null;
    is_return: number | null;
    source_expense_doc_no: string | null;
  }>(
    config,
    'SELECT doc_no, item_code, destination_code, is_return, source_expense_doc_no FROM bm_expense WHERE id = ? AND org_code = ?',
    [formData.get('id'), ocode]
  );
  if (rec) {
    const linkedIncome = await dbGet<{ id: number; org_code: string; item_code: string; dest_code: string | null }>(
      config,
      'SELECT id, org_code, item_code, dest_code FROM bm_income WHERE source_expense_doc_no = ?',
      [rec.doc_no]
    );
    if (linkedIncome) {
      await dbRun(config, 'DELETE FROM bm_income WHERE id = ?', [linkedIncome.id]);
      await refreshStock(config, linkedIncome.org_code, linkedIncome.item_code, linkedIncome.dest_code);
    }
    const linkedReturn = await dbGet<{ id: number; org_code: string; item_code: string; destination_code: string | null }>(
      config,
      'SELECT id, org_code, item_code, destination_code FROM bm_expense WHERE source_expense_doc_no = ? AND COALESCE(is_return,0) = 1',
      [rec.doc_no]
    );
    if (linkedReturn) {
      await dbRun(config, 'DELETE FROM bm_expense WHERE id = ?', [linkedReturn.id]);
      await refreshStock(config, linkedReturn.org_code, linkedReturn.item_code, linkedReturn.destination_code);
    }
    if (rec.is_return && rec.source_expense_doc_no) {
      const origin = await dbGet<{ id: number; org_code: string; item_code: string; destination_code: string | null }>(
        config,
        'SELECT id, org_code, item_code, destination_code FROM bm_expense WHERE doc_no = ?',
        [rec.source_expense_doc_no]
      );
      if (origin) {
        await dbRun(config, 'DELETE FROM bm_expense WHERE id = ?', [origin.id]);
        await refreshStock(config, origin.org_code, origin.item_code, origin.destination_code);
      }
    }
    await dbRun(config, 'DELETE FROM bm_expense WHERE id = ? AND org_code = ?', [formData.get('id'), ocode]);
    await refreshStock(config, ocode, rec.item_code, rec.destination_code);
  }
  revalidatePath('/bm/expense');
  revalidatePath('/bm/income');
  redirectWithMsg('/bm/expense', 'Устгагдлаа');
}

export async function createSalesAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const item_id = parseInt(formData.get('item_id') as string);
  const qty = parseFloat(formData.get('qty') as string);
  const price = parseFloat(formData.get('price') as string);
  const item = await dbGet<{ current_qty: number }>(config, 'SELECT current_qty FROM bm_items WHERE id = ? AND org_id = ?', [item_id, user.org_code]);
  if (!item || item.current_qty < qty) redirectWithMsg('/bm/sales', 'Үлдэгдэл хүрэлцэхгүй байна');
  await dbRun(config, 'INSERT INTO bm_sales (org_id, doc_no, doc_date, item_id, qty, price, total, customer, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)', [user.org_code, formData.get('doc_no'), formData.get('doc_date'), item_id, qty, price, qty * price, formData.get('customer'), formData.get('note'), user.id]);
  await refreshStockById(config, item_id);
  revalidatePath('/bm/sales');
  redirectWithMsg('/bm/sales', 'Борлуулалт бүртгэгдлээ');
}

export async function deleteSalesAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const rec = await dbGet<{ item_id: number }>(config, 'SELECT item_id FROM bm_sales WHERE id = ? AND org_id = ?', [formData.get('id'), user.org_code]);
  if (rec) {
    await dbRun(config, 'DELETE FROM bm_sales WHERE id = ? AND org_id = ?', [formData.get('id'), user.org_code]);
    await refreshStockById(config, rec.item_id);
  }
  revalidatePath('/bm/sales');
  redirectWithMsg('/bm/sales', 'Устгагдлаа');
}

export async function createTransferAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  await dbRun(config, 'INSERT INTO bm_transfers (org_id, doc_no, doc_date, item_id, qty, from_keeper, to_keeper, note, created_by) VALUES (?,?,?,?,?,?,?,?,?)', [user.org_code, formData.get('doc_no'), formData.get('doc_date'), formData.get('item_id'), parseFloat(formData.get('qty') as string), formData.get('from_keeper'), formData.get('to_keeper'), formData.get('note'), user.id]);
  revalidatePath('/bm/transfer');
  redirectWithMsg('/bm/transfer', 'Шилжүүлэг бүртгэгдлээ');
}

export async function deleteTransferAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  await dbRun(config, 'DELETE FROM bm_transfers WHERE id = ? AND org_id = ?', [formData.get('id'), user.org_code]);
  revalidatePath('/bm/transfer');
  redirectWithMsg('/bm/transfer', 'Устгагдлаа');
}

export async function createInventoryAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const item_id = parseInt(formData.get('item_id') as string);
  const item = await dbGet<{ current_qty: number }>(config, 'SELECT current_qty FROM bm_items WHERE id = ? AND org_id = ?', [item_id, user.org_code]);
  if (!item) return redirectWithMsg('/bm/inventory', 'Бараа олдсонгүй');
  const bookQty = item.current_qty;
  const actualQty = parseFloat(formData.get('actual_qty') as string);
  const diff = actualQty - bookQty;
  await dbRun(config, 'INSERT INTO bm_inventory (org_id, doc_no, doc_date, item_id, book_qty, actual_qty, diff_qty, note, created_by) VALUES (?,?,?,?,?,?,?,?,?)', [user.org_code, formData.get('doc_no'), formData.get('doc_date'), item_id, bookQty, actualQty, diff, formData.get('note'), user.id]);
  if (diff !== 0) await dbRun(config, 'UPDATE bm_items SET current_qty = ? WHERE id = ?', [actualQty, item_id]);
  revalidatePath('/bm/inventory');
  redirectWithMsg('/bm/inventory', 'Тооллого бүртгэгдлээ');
}

export async function deleteInventoryAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  await dbRun(config, 'DELETE FROM bm_inventory WHERE id = ? AND org_id = ?', [formData.get('id'), user.org_code]);
  revalidatePath('/bm/inventory');
  redirectWithMsg('/bm/inventory', 'Устгагдлаа');
}

export async function createLoadingAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const item_id = parseInt(formData.get('item_id') as string);
  const qty = parseFloat(formData.get('qty') as string);
  const type = formData.get('type') as string;

  if (type === 'unload') {
    const item = await dbGet<{ current_qty: number }>(config, 'SELECT current_qty FROM bm_items WHERE id = ? AND org_id = ?', [item_id, user.org_code]);
    if (!item || item.current_qty < qty) redirectWithMsg('/bm/loading', 'Үлдэгдэл хүрэлцэхгүй байна');
  }

  if (useFirebird()) {
    await dbRun(config, 'INSERT INTO bm_loading (org_id, doc_no, doc_date, item_id, qty, load_type, vehicle, driver, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)', [user.org_code, formData.get('doc_no'), formData.get('doc_date'), item_id, qty, type, formData.get('vehicle'), formData.get('driver'), formData.get('note'), user.id]);
  } else {
    await dbRun(config, 'INSERT INTO bm_loading (org_id, doc_no, doc_date, item_id, qty, type, vehicle, driver, note, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)', [user.org_code, formData.get('doc_no'), formData.get('doc_date'), item_id, qty, type, formData.get('vehicle'), formData.get('driver'), formData.get('note'), user.id]);
  }

  await refreshStockById(config, item_id);
  revalidatePath('/bm/loading');
  redirectWithMsg('/bm/loading', 'Бүртгэгдлээ');
}

export async function deleteLoadingAction(formData: FormData) {
  const user = await requireUser();
  const config = await getDbConfig();
  const rec = await dbGet<{ item_id: number }>(config, 'SELECT item_id FROM bm_loading WHERE id = ? AND org_id = ?', [formData.get('id'), user.org_code]);
  if (rec) {
    await dbRun(config, 'DELETE FROM bm_loading WHERE id = ? AND org_id = ?', [formData.get('id'), user.org_code]);
    await refreshStockById(config, rec.item_id);
  }
  revalidatePath('/bm/loading');
  redirectWithMsg('/bm/loading', 'Устгагдлаа');
}

export { nextDocNo };
