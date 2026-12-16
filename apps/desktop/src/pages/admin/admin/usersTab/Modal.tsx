import React from 'react';

export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode }> = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/50 p-4 backdrop-blur-sm">
    <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-line bg-surface p-6 shadow-2xl">
      <div className="mb-4 flex items-center justify-between">
        <h3 className="text-base font-extrabold text-ink ">{title}</h3>
        <button onClick={onClose} className="rounded-lg px-2 py-1 text-muted hover:bg-surface-sunken dark:hover:bg-primary">✕</button>
      </div>
      {children}
    </div>
  </div>
);
