import React from 'react';

export const ModalActions: React.FC<{ busy: boolean; onCancel: () => void; submitLabel: string }> = ({ busy, onCancel, submitLabel }) => (
  <div className="flex justify-end gap-2 border-t border-line pt-3">
    <button type="button" onClick={onCancel} className="rounded-xl bg-surface-sunken px-4 py-2 text-xs font-bold text-ink ">إلغاء</button>
    <button type="submit" disabled={busy} className="rounded-xl bg-primary hover:bg-primary px-5 py-2 text-xs font-bold text-white disabled:opacity-50">
      {busy ? 'جارٍ...' : submitLabel}
    </button>
  </div>
);
