import React from 'react';

export const ReturnInfo: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
  </div>
);
