'use client';

import ExpenseForm from '@/components/ExpenseForm';
import { useKeepModal } from '@/lib/use-keep-modal';

type Item = { id: number; code: string; name: string; unit: string; destination_code?: string | null; initial_qty: number; current_qty: number; price: number };
type OrgOpt = { id: number; name: string; code: string | null };
type DestOpt = { id: number; kind: string; name: string; code: string | null };

export default function ExpenseModal({
  docNo,
  items,
  orgs,
  destinations,
}: {
  docNo: string;
  items: Item[];
  orgs: OrgOpt[];
  destinations: DestOpt[];
}) {
  const { open, openModal, closeModal } = useKeepModal('expense');

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="rounded-lg bg-nebo-primary px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-nebo-dark"
      >
        Зарлага бүртгэх
      </button>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-4">
          <div className="absolute inset-0 bg-black/40" />
          <div className="relative z-[81] max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:max-w-3xl sm:rounded-2xl sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-gray-800">Зарлага бүртгэх</h3>
              <button
                type="button"
                onClick={closeModal}
                className="rounded-md border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:bg-slate-50"
              >
                Хаах
              </button>
            </div>
            <ExpenseForm docNo={docNo} items={items} orgs={orgs} destinations={destinations} />
          </div>
        </div>
      )}
    </>
  );
}
