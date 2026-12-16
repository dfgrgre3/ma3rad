import React from 'react';
import { XCircle } from 'lucide-react';

export function ModalOverlay({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      {children}
    </div>
  );
}

export function ModalCard({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <section
      className={`max-h-[90vh] w-full ${wide ? 'max-w-4xl' : 'max-w-xl'} overflow-y-auto rounded-2xl bg-surface shadow-2xl`}
      role="dialog"
      aria-modal="true"
    >
      {children}
    </section>
  );
}

export function ModalHeader({ title, subtitle, onClose }: { title: string; subtitle?: string; onClose: () => void }) {
  return (
    <header className="sticky top-0 z-10 flex items-start justify-between border-b border-line bg-surface px-6 py-4">
      <div>
        <h2 className="font-bold text-ink">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
      </div>
      <button
        className="rounded-lg p-2 text-muted hover:bg-surface-sunken"
        onClick={onClose}
        aria-label="إغلاق"
      >
        <XCircle className="h-5 w-5" />
      </button>
    </header>
  );
}
