'use client';

import { createItemAction } from '@/actions/bm';
import { useKeepModal } from '@/lib/use-keep-modal';

export default function ItemModal() {
  const { open, openModal, closeModal } = useKeepModal('item');

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        className="rounded-lg bg-nebo-primary px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-nebo-dark"
      >
        Бараа нэмэх
      </button>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-end justify-center sm:items-center sm:p-4">
          <div className="absolute inset-0 bg-black/40" />
          <div className="relative z-[81] max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-2xl sm:max-w-2xl sm:rounded-2xl sm:p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-base font-bold text-gray-800">Бараа нэмэх</h3>
              <button
                type="button"
                onClick={closeModal}
                className="rounded-md border border-gray-200 px-3 py-1.5 text-sm text-gray-600 hover:bg-slate-50"
              >
                Хаах
              </button>
            </div>

            <form action={createItemAction} className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-500">Код *</label>
                  <input name="code" required className="input-field" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-500">Нэр *</label>
                  <input name="name" required className="input-field" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-500">Нэгж</label>
                  <input name="unit" defaultValue="ш" className="input-field" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-gray-500">Эхний үлдэгдэл</label>
                  <input name="initial_qty" type="number" step="0.01" min="0" defaultValue={0} className="input-field" />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold text-gray-500">Эхний үнэ</label>
                  <input name="initial_price" type="number" step="0.01" min="0" defaultValue={0} className="input-field" />
                </div>
              </div>
              <button type="submit" className="btn-primary">Хадгалах</button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
