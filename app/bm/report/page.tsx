import Header from '@/components/Header';
import { getDbConfig, requireUser, formatMoney } from '@/lib/auth';
import { dbAll, dbGet } from '@/lib/db';
import PrintButton from '@/components/PrintButton';
import YearFilter from '@/components/YearFilter';

export default async function ReportPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const user = await requireUser();
  const config = await getDbConfig();
  const params = await searchParams;
  const year = params.year || String(new Date().getFullYear());

  const rows = await dbAll<{
    item_code: string;
    item_name: string;
    unit: string;
    c1_too: number;
    c1_dun: number;
    or_too: number;
    or_dun: number;
    zar_too: number;
    zar_dun: number;
    c2_too: number;
    c2_dun: number;
  }>(
    config,
    'SELECT item_code, item_name, unit, c1_too, c1_dun, or_too, or_dun, zar_too, zar_dun, c2_too, c2_dun FROM bm_report WHERE org_code = ? ORDER BY item_code',
    [user.org_code]
  );

  const ocode = user.org_code;
  const incomeTotal = (await dbGet<{ t: number }>(config, "SELECT COALESCE(SUM(total),0) as t FROM bm_income WHERE org_code=? AND strftime('%Y',doc_date)=?", [ocode, year]))?.t || 0;
  const expenseTotal = (await dbGet<{ t: number }>(config, "SELECT COALESCE(SUM(total),0) as t FROM bm_expense WHERE org_code=? AND COALESCE(is_return,0)=0 AND strftime('%Y',doc_date)=?", [ocode, year]))?.t || 0;
  const returnTotal = (await dbGet<{ t: number }>(config, "SELECT COALESCE(SUM(total),0) as t FROM bm_expense WHERE org_code=? AND COALESCE(is_return,0)=1 AND strftime('%Y',doc_date)=?", [ocode, year]))?.t || 0;
  const totalValue = rows.reduce((s, r) => s + Number(r.c2_dun || 0), 0);

  return (
    <>
      <Header user={user} activeMenu="bm" dbConnection={config?.label} />
      <div className="page-wrap">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="page-title">БМ тайлан</h2>
          <div className="flex items-center gap-3 self-end sm:self-auto">
            <YearFilter year={year} />
            <PrintButton />
          </div>
        </div>
        <div className="mb-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          {[{ label: 'Нийт орлого', value: incomeTotal }, { label: 'Нийт зарлага', value: expenseTotal }, { label: 'Буцаан авсан', value: returnTotal }].map((c) => (
            <div key={c.label} className="card text-center">
              <div className="text-sm text-gray-500">{c.label}</div>
              <div className="mt-2 text-2xl font-bold text-nebo-primary">{formatMoney(c.value)}</div>
            </div>
          ))}
        </div>
        <div className="card overflow-x-auto">
          <h3 className="mb-3 text-sm font-semibold">Бараа материалын тайлан — эхний / орлого / зарлага / эцсийн</h3>
          {rows.length === 0 ? (
            <p className="py-8 text-center text-sm text-gray-400">Бараа алга.</p>
          ) : (
            <table className="w-full min-w-[860px] text-xs">
              <thead>
                <tr className="bg-nebo-primary text-white">
                  {['Код', 'Нэр', 'Нэгж', 'Эхний тоо', 'Эхний дүн', 'Орлого тоо', 'Орлого дүн', 'Зарлага тоо', 'Зарлага дүн', 'Эцсийн тоо', 'Эцсийн дүн'].map((h) => (
                    <th key={h} className="px-3 py-2 text-left">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.item_code} className="border-b hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono">{r.item_code}</td>
                    <td className="px-3 py-2">{r.item_name}</td>
                    <td className="px-3 py-2">{r.unit}</td>
                    <td className="px-3 py-2 text-right">{Number(r.c1_too)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(Number(r.c1_dun))}</td>
                    <td className="px-3 py-2 text-right">{Number(r.or_too)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(Number(r.or_dun))}</td>
                    <td className="px-3 py-2 text-right">{Number(r.zar_too)}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(Number(r.zar_dun))}</td>
                    <td className="px-3 py-2 text-right font-bold">{Number(r.c2_too)}</td>
                    <td className="px-3 py-2 text-right font-bold">{formatMoney(Number(r.c2_dun))}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 font-bold">
                  <td colSpan={10} className="px-3 py-2 text-right">Эцсийн дүн нийт:</td>
                  <td className="px-3 py-2 text-right">{formatMoney(totalValue)}</td>
                </tr>
              </tfoot>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
