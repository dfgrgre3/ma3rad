import React from 'react';

export function Summary({ icon: Icon, label, value, sub, accent }: { icon: React.ElementType; label: string; value: string; sub?: string; accent: 'teal' | 'amber' | 'blue' | 'rose' }) {
  const tones = { teal: 'text-success bg-success-soft', amber: 'text-warning bg-warning-soft', blue: 'text-primary bg-accent-soft', rose: 'text-danger bg-danger-soft' };
  return <article className="flex min-h-[104px] items-start gap-3 border border-line bg-surface p-4"><div className={`flex h-10 w-10 shrink-0 items-center justify-center ${tones[accent]}`}><Icon size={19} /></div><div className="min-w-0"><p className="text-xs font-semibold text-muted">{label}</p><p className="mt-1 text-2xl font-black text-ink">{value}</p>{sub && <p className="mt-1 truncate text-xs text-muted">{sub}</p>}</div></article>;
}
