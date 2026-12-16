import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Check, Trash2 } from 'lucide-react';
import { useSavedFilters } from '../../hooks/useSavedFilters';

interface SavedFiltersMenuProps<T extends Record<string, unknown>> {
  /** localStorage scope — normally the page route, e.g. '/quotations'. */
  scope: string;
  /** Snapshot of the page's current filter state. */
  getFilters: () => T;
  /** Apply a saved preset back into the page's filter state. */
  onApply: (filters: T) => void;
}

/**
 * «حفظ فلاتر المستخدم المفضلة» — named filter presets stored per page in
 * localStorage (see useSavedFilters). Renders a compact dropdown button.
 */
export function SavedFiltersMenu<T extends Record<string, unknown>>({
  scope, getFilters, onApply,
}: SavedFiltersMenuProps<T>) {
  const { saved, save, remove } = useSavedFilters<T>(scope);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const doSave = () => {
    save(name, getFilters());
    setName('');
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-1.5 px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold text-ink-secondary hover:bg-surface-sunken transition"
        title="الفلاتر المحفوظة"
      >
        <Bookmark className="w-3.5 h-3.5" />
        فلاتر
        {saved.length > 0 && (
          <span className="text-[9px] bg-primary/10 text-primary px-1.5 rounded-full">{saved.length}</span>
        )}
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1 z-40 w-64 bg-surface border border-line rounded-xl shadow-xl p-3 space-y-2">
          <div className="flex items-center gap-1.5">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); doSave(); } }}
              placeholder="اسم الفلتر..."
              className="flex-1 px-2.5 py-1.5 bg-surface-muted border border-line rounded-lg text-xs"
            />
            <button
              type="button"
              onClick={doSave}
              disabled={!name.trim()}
              className="px-2.5 py-1.5 bg-primary text-white rounded-lg text-[10px] font-bold disabled:opacity-40"
            >
              حفظ
            </button>
          </div>

          {saved.length === 0 ? (
            <div className="py-4 text-center text-[11px] text-muted">لا توجد فلاتر محفوظة بعد.</div>
          ) : (
            <div className="max-h-56 overflow-y-auto space-y-1">
              {saved.map((item) => (
                <div key={item.name} className="flex items-center gap-1 group">
                  <button
                    type="button"
                    onClick={() => { onApply(item.filters); setOpen(false); }}
                    className="flex-1 flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs font-bold text-ink hover:bg-surface-muted text-right"
                  >
                    <Check className="w-3 h-3 text-success shrink-0" />
                    <span className="truncate">{item.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => remove(item.name)}
                    className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-danger-soft opacity-0 group-hover:opacity-100 transition"
                    title="حذف الفلتر"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default SavedFiltersMenu;
