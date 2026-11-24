import Header from '@/components/Header';
import Alert from '@/components/Alert';
import ItemsGrid from '@/components/ItemsGrid';
import ItemModal from '@/components/ItemModal';
import { getDbConfig, requireUser } from '@/lib/auth';
import { dbAll, LIVE_CURRENT_QTY } from '@/lib/db';

export default async function ItemsPage({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const user = await requireUser();
  const config = await getDbConfig();
  const { msg } = await searchParams;
  const items = await dbAll<{
    id: number;
    code: string;
    name: string;
    unit: string;
    destination_code: string | null;
    initial_qty: number;
    current_qty: number;
    initial_price: number;
  }>(
    config,
    `SELECT v.id, v.code, v.name, v.unit, v.destination_code, v.initial_qty, ${LIVE_CURRENT_QTY} AS current_qty, v.initial_price FROM v_bm_items v WHERE v.org_code = ? ORDER BY v.code`,
    [user.org_code]
  );

  return (
    <>
      <Header user={user} activeMenu="bm" dbConnection={config?.label} />
      <div className="page-wrap">
        <div className="mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="page-title">БМ нэр, эхний үлдэгдэл бүртгэл</h2>
            <p className="page-subtitle">itemname + itemprice + үлдэгдэл. Эцсийн = эхний + орлого − зарлага + буцаалт</p>
          </div>
          <div className="self-end sm:self-auto">
            <ItemModal />
          </div>
        </div>
        <Alert message={msg} />
        <div className="rounded-xl border border-gray-200 bg-white p-3 shadow-sm sm:p-5">
          <ItemsGrid rows={items} />
        </div>
      </div>
    </>
  );
}
