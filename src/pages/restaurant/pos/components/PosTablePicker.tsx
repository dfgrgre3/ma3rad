import React from 'react';
import type { RestaurantTable } from '../../../../services/domains/restaurant/types';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';
import { Armchair } from 'lucide-react';

interface PosTablePickerProps {
  open: boolean;
  tables: RestaurantTable[];
  currentTableId: string;
  onSelect: (tableId: string | null) => void;
  onClose: () => void;
}

export const PosTablePicker: React.FC<PosTablePickerProps> = (props) => {
  return (
    <Modal open={props.open} onClose={props.onClose} title="اختيار الطاولة" size="md">
      <div className="grid max-h-96 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
        <button
          type="button"
          onClick={() => props.onSelect(null)}
          className={`rounded-xl border p-3 text-xs font-bold transition ${!props.currentTableId ? 'border-primary bg-primary/5 text-primary' : 'border-line text-ink-secondary hover:border-primary'}`}
        >
          بدون طاولة
        </button>
        {props.tables.map((t) => {
          const active = props.currentTableId === t.id;
          const occupied = t.occupied && !active;
          return (
            <button
              key={t.id}
              type="button"
              disabled={occupied}
              onClick={() => props.onSelect(t.id)}
              className={`flex flex-col items-center gap-1 rounded-xl border p-3 text-xs font-bold transition ${active ? 'border-primary bg-primary/5 text-primary' : occupied ? 'cursor-not-allowed border-line opacity-40' : 'border-line text-ink hover:border-primary'}`}
            >
              <Armchair size={16} />
              {t.label ?? `طاولة ${t.tableNumber}`}
              <span className="text-[9px] font-normal text-[var(--cerami-muted)]">
                {t.sectionName ?? ''}{occupied ? ' — مشغولة' : ''}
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
