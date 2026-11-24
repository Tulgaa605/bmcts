import Header from '@/components/Header';
import Alert from '@/components/Alert';
import IncomeGrid from '@/components/IncomeGrid';
import IncomeModal from '@/components/IncomeModal';
import { getDbConfig, requireUser, today } from '@/lib/auth';
import { dbAll, nextDocNo } from '@/lib/db';

export default async function IncomePage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const user = await requireUser();
  const config = await getDbConfig();
  const { msg } = await searchParams;
  const ocode = user.org_code;
  const records = await dbAll<{
    id: number;
    doc_no: string;
    doc_date: string;
    org_code: string | null;
    dest_code: string | null;
    source_destination_code: string | null;
    item_code: string;
    item_name: string;
    unit: string;
    qty: number;
    price: number;
    total: number;
    supplier: string;
  }>(config, `
    SELECT i.id, i.doc_no, i.doc_date, i.org_code, i.dest_code, i.source_destination_code,
      i.item_code, b.name as item_name, b.unit,
      i.qty, i.price, i.total, i.supplier
    FROM bm_income i
    JOIN v_bm_items b ON b.org_code = i.org_code AND b.code = i.item_code
      AND b.destination_code = COALESCE(i.dest_code, i.org_code)
    WHERE i.org_code = ? ORDER BY i.doc_date DESC, i.id DESC`, [ocode]);
  const items = await dbAll<{ id: number; code: string; name: string; unit: string }>(
    config,
    'SELECT id, code, name, unit FROM v_bm_items WHERE org_code = ? ORDER BY code',
    [ocode]
  );
  const docNo = await nextDocNo(config, 'ORL', ocode);

  return (
    <>
      <Header user={user} activeMenu="bm" dbConnection={config?.label} />
      <div className="page-wrap">
        <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="page-title">БМ орлогын бүртгэл</h2>
            <p className="page-subtitle">org_code, dest_code, itemprice.code-оор бүртгэнэ</p>
          </div>
          <div className="self-end sm:self-auto">
            <IncomeModal docNo={docNo} today={today()} items={items} />
          </div>
        </div>
        <Alert message={msg} />

        <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
          <IncomeGrid rows={records} />
        </div>
      </div>
    </>
  );
}
