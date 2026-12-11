import React from 'react';

export const Btn: React.FC<{ onClick: () => void; tone: 'slate'; children: React.ReactNode }> = ({ onClick, tone, children }) => {
  const styles: Record<string, string> = { slate: 'bg-surface-sunken hover:bg-surface-sunken text-ink border-line' };
  return <button onClick={onClick} className={`px-3 py-1.5 border rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${styles[tone]}`}>{children}</button>;
};
