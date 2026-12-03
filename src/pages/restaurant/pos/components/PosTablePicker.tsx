import React, { useState } from 'react';
import type { RestaurantTable } from '../../../../services/domains/restaurant/types';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';
import { Armchair, ArrowRightLeft, Merge } from 'lucide-react';

interface PosTablePickerProps {
  open: boolean;
  tables: RestaurantTable[];
  currentTableId: string;
  canMerge?: boolean;
  onSelect: (tableId: string | null) => void;
  onMerge?: (targetTableId: string) => void;
  onClose: () => void;
}

export const PosTablePicker: React.FC<PosTablePickerProps> = (props) => {
  const [actionMode, setActionMode] = useState<'ASSIGN' | 'MERGE'>('ASSIGN');

  return (
    <Modal open={props.open} onClose={props.onClose} title={actionMode === 'MERGE' ? 'دمج مع طاولة مشغولة' : 'اختيار / نقل الطاولة'} size="md">
      {props.canMerge && props.onMerge && (
        <div className="mb-3 flex gap-2">
          <button
            type="button"
            onClick={() => setActionMode('ASSIGN')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition ${actionMode === 'ASSIGN' ? 'border-primary bg-primary/10 text-primary' : 'border-line text-ink-secondary'}`}
          >
            <ArrowRightLeft size={14} /> تعيين / نقل لطاولة فارغة
          </button>
          <button
            type="button"
            onClick={() => setActionMode('MERGE')}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border py-2 text-xs font-bold transition ${actionMode === 'MERGE' ? 'border-primary bg-primary/10 text-primary' : 'border-line text-ink-secondary'}`}
          >
            <Merge size={14} /> دمج مع طاولة مشغولة
          </button>
        </div>
      )}
      <div className="grid max-h-96 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
        {actionMode === 'ASSIGN' && (
          <button
            type="button"
            onClick={() => props.onSelect(null)}
            className={`rounded-xl border p-3 text-xs font-bold transition ${!props.currentTableId ? 'border-primary bg-primary/5 text-primary' : 'border-line text-ink-secondary hover:border-primary'}`}
          >
            بدون طاولة
          </button>
        )}
        {props.tables.map((t) => {
          const active = props.currentTableId === t.id;
          const occupied = t.occupied && !active;
          const disabled = actionMode === 'ASSIGN' ? occupied : (!occupied || active);
          return (
            <button
              key={t.id}
              type="button"
              disabled={disabled}
              onClick={() => (actionMode === 'MERGE' ? props.onMerge?.(t.id) : props.onSelect(t.id))}
              className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-xs font-bold transition ${active ? 'border-primary bg-primary/5 text-primary' : disabled ? 'cursor-not-allowed border-line opacity-40' : 'border-line text-ink hover:border-primary'}`}
            >
              <Armchair size={16} />
              {t.label ?? `طاولة ${t.tableNumber}`}
              <span className="text-[9px] font-normal text-[var(--cerami-muted)]">
                {t.sectionName ?? ''}{occupied ? ' — مشغولة' : ' — متاحة'}
              </span>
            </button>
          );
        })}
        {props.tables.length === 0 && (
          <p className="col-span-full py-6 text-center text-xs text-[var(--cerami-muted)]">لا توجد طاولات — أضفها من صفحة الطاولات</p>
        )}
      </div>
      <div className="mt-3 flex justify-end">
        <Button variant="secondary" onClick={props.onClose}>إغلاق</Button>
      </div>
    </Modal>
  );
};
