import React from 'react';
import { Eye, EyeOff } from 'lucide-react';

export const Toggle: React.FC<{ checked: boolean; onChange: (value: boolean) => void; label?: string; disabled?: boolean }> = ({
  checked, onChange, label, disabled,
}) => (
  <button
    type="button"
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-bold transition disabled:opacity-40 ${
      checked
        ? 'border-success bg-success-soft text-success dark:bg-success/40 '
        : 'border-line bg-surface-sunken text-muted '
    }`}
    aria-pressed={checked}
  >
    {checked ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
    {label ?? (checked ? 'ظاهر' : 'مخفي')}
  </button>
);
