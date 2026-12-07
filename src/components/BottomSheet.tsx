'use client';

import { useEffect, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { backdropVariants, sheetVariants } from '../ui/motion';

type Props = {
  title: string;
  onClose: () => void;
  children: ReactNode;
};

export default function BottomSheet({ title, onClose, children }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
      <motion.button
        type="button"
        aria-label="Close"
        onClick={onClose}
        variants={backdropVariants}
        initial="initial"
        animate="enter"
        exit="exit"
        className="absolute inset-0 cursor-pointer bg-canvas/75"
      />
      <motion.div
        variants={sheetVariants}
        initial="initial"
        animate="enter"
        exit="exit"
        className="absolute inset-x-0 bottom-0 mx-auto flex max-h-[86dvh] w-full max-w-3xl flex-col border-t border-ink/40 bg-panel pb-[env(safe-area-inset-bottom)] sm:bottom-4 sm:border"
      >
        <div className="flex justify-center pt-2.5">
          <div className="h-[2px] w-10 bg-line" aria-hidden="true" />
        </div>
        <div className="flex items-center justify-between border-b border-line px-5 pb-3 pt-2">
          <h2 className="display text-[1.45rem]">{title}</h2>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm">
            Done
          </button>
        </div>
        <div className="overflow-y-auto">{children}</div>
      </motion.div>
    </div>
  );
}
