import React from 'react';

export const AutoRefreshToggle: React.FC<{ value: boolean; onChange: (v: boolean) => void }> = ({ value, onChange }) => (
  <label className="flex items-center gap-1 text-xs text-muted">
    <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
    تحديث تلقائي
  </label>
);
