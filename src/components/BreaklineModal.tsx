import React, { useEffect } from 'react';
import { BreaklineGame } from './BreaklineGame.tsx';

interface BreaklineModalProps {
  open: boolean;
  onClose: () => void;
}

export const BreaklineModal: React.FC<BreaklineModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Breakline"
      className="fixed inset-0 z-[90] flex flex-col justify-center bg-canvas/95 backdrop-blur-sm"
    >
      <div className="mx-auto flex w-full max-w-[1160px] flex-col gap-10 px-6 sm:px-10">
        <div className="flex items-baseline justify-between border-b border-line/60 pb-4">
          <div className="flex items-baseline gap-4">
            <h2 className="display text-3xl italic">Breakline</h2>
            <span className="font-mono text-[0.625rem] uppercase tracking-[0.08em] text-muted">
              Space · ↑ · Click
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-ghost btn-sm"
          >
            Close · Esc
          </button>
        </div>

        <BreaklineGame />
      </div>
    </div>
  );
};