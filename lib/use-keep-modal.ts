'use client';

import { useEffect, useState } from 'react';

export function useKeepModal(id: string) {
  const key = `bm-modal:${id}`;
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(sessionStorage.getItem(key) === '1');
  }, [key]);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, [open]);

  function openModal() {
    sessionStorage.setItem(key, '1');
    setOpen(true);
  }

  function closeModal() {
    sessionStorage.removeItem(key);
    setOpen(false);
  }

  return { open, openModal, closeModal };
}
