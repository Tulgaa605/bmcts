import Header from '@/components/Header';
import Alert from '@/components/Alert';
import ExpenseModal from '@/components/ExpenseModal';
import ExpenseHistory from '@/components/ExpenseHistory';
import { getDbConfig, requireUser } from '@/lib/auth';
import { dbAll, LIVE_CURRENT_QTY, nextDocNo } from '@/lib/db';

export default async function ExpensePage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const user = await requireUser();
  const config = await getDbConfig();
  const { msg } = await searchParams;
  const ocode = user.org_code;
  const records = await dbAll<{ id: number; doc_no: string; doc_date: string; item_code: string; item_name: string; unit: string; qty: number; price: number; total: number; purpose: string; dest_code: string | null; is_return: number | null }>(config, `
    SELECT e.id, e.doc_no, e.doc_date, e.item_code, b.name as item_name, b.unit,
      e.qty, e.price, e.total, e.purpose, e.dest_code, e.is_return
    FROM bm_expense e
    JOIN v_bm_items b ON b.org_code = e.org_code AND b.code = e.item_code
      AND b.destination_code = COALESCE(e.destination_code, e.org_code)
    WHERE e.org_code = ? ORDER BY e.doc_date DESC, e.id DESC`, [ocode]);
  const items = await dbAll<{ id: number; code: string; name: string; unit: string; destination_code: string | null; initial_qty: number; current_qty: number; price: number }>(
    config,
    `SELECT v.id, v.code, v.name, v.unit, v.destination_code, v.initial_qty, ${LIVE_CURRENT_QTY} AS current_qty, v.initial_price as price FROM v_bm_items v WHERE v.org_code = ? ORDER BY v.code`,
    [ocode]
  );
  const orgs = await dbAll<{ id: number; name: string; code: string | null }>(
    config,
    'SELECT id, name, code FROM organizations WHERE code != ? ORDER BY name',
    [ocode]
  );
  const destinations = await dbAll<{ id: number; kind: string; name: string; code: string | null }>(
    config,
    'SELECT id, kind, name, code FROM bm_destinations ORDER BY kind, name'
  );
  const docNo = await nextDocNo(config, 'ZAR', ocode);

  return (
    <>
      <Header user={user} activeMenu="bm" dbConnection={config?.label} />
      <div className="page-wrap">
        <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="page-title">Бараа материалын зарлага</h2>
            <p className="page-subtitle">Хаашаа сонгоод шилжүүлнэ. Үлдэгдэл буцаахад орлого биш, эцсийн үлдэгдэл нэмэгдэнэ</p>
          </div>
          <div className="self-end sm:self-auto">
            <ExpenseModal docNo={docNo} items={items} orgs={orgs} destinations={destinations} />
          </div>
        </div>

        <Alert message={msg} />

        {items.length === 0 && (
          <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Эхлээд «БМ нэр, эхний үлдэгдэл бүртгэл» дээр бараа нэмнэ үү.
          </p>
        )}

        {items.length > 0 && (
          <div className="mb-4 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-100 px-4 py-3">
              <h3 className="text-sm font-bold text-gray-700">Үлдэгдэл</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead>
                  <tr className="bg-slate-50 text-left text-xs uppercase tracking-wide text-gray-500">
                    <th className="px-4 py-3">itemprice.code</th>
                    <th className="px-4 py-3">Бараа</th>
                    <th className="px-4 py-3">Нэгж</th>
                    <th className="px-4 py-3">destination_code</th>
                    <th className="px-4 py-3 text-right">Эхний үлдэгдэл</th>
                    <th className="px-4 py-3 text-right">Эцсийн үлдэгдэл</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {items.map((i) => (
                    <tr key={i.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2 font-mono text-xs">{i.code}</td>
                      <td className="px-4 py-2">{i.name}</td>
                      <td className="px-4 py-2 text-gray-600">{i.unit || 'ш'}</td>
                      <td className="px-4 py-2 font-mono text-xs text-gray-500">{i.destination_code || '—'}</td>
                      <td className="px-4 py-2 text-right">{Number(i.initial_qty) || 0}</td>
                      <td className="px-4 py-2 text-right font-semibold text-nebo-primary">{Number(i.current_qty) || 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <ExpenseHistory records={records} />
      </div>
    </>
  );
}
