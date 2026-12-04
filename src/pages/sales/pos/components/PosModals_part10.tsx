import React from 'react';
import { Keyboard } from 'lucide-react';
import { Modal } from './PosShared';
import { usePosActivityCopy } from '../../../../hooks/pages/sales/pos/usePosActivityCopy';
import type { PosActivityCopy } from '../../../../config/posActivityCopy';

const buildShortcuts = (copy: Pick<PosActivityCopy, 'invoiceLabel' | 'heldTitle' | 'cartTitle'>): Array<[string, string]> => [
  ['F1', 'عرض شاشة الاختصارات والمساعدة'],
  ['F2', 'البحث السريع عن منتج / تركيز حقل الباركود'],
  ['F3', 'البحث عن اختيار العميل'],
  ['F4', 'إدخال المبلغ المدفوع'],
  ['F5', 'تحديث قائمة المنتجات والأرصدة'],
  ['F6', 'التنقل بين طرق الدفع'],
  ['F7', `الانتقال إلى حقل خصم ${copy.invoiceLabel}`],
  ['F8', `تعليق ${copy.invoiceLabel} الحالية`],
  ['F9', `اعتماد وحفظ ${copy.invoiceLabel}`],
  ['F10', `فتح / إغلاق ${copy.heldTitle}`],
  ['Delete', `حذف المنتج المحدد من ${copy.cartTitle}`],
  ['+ / -', 'زيادة / تقليل كمية المنتج المحدد'],
  ['Esc', 'إغلاق النافذة الحالية'],
];

export const SHORTCUTS: Array<[string, string]> = buildShortcuts({
  invoiceLabel: 'الفاتورة', heldTitle: 'الفواتير المعلقة', cartTitle: 'السلة',
});

export const ShortcutsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const copy = usePosActivityCopy();
  return (
  <Modal title={copy.shortcutsTitle} icon={<Keyboard className="w-5 h-5" />} onClose={onClose}>
    <div className="space-y-1.5 text-xs">
      {buildShortcuts(copy).map(([key, desc]) => (
        <div key={key} className="flex items-center justify-between bg-surface border border-line rounded-lg px-3 py-2">
          <span className="text-ink">{desc}</span>
          <kbd className="font-mono bg-surface-sunken text-primary px-2 py-0.5 rounded text-[11px]">{key}</kbd>
        </div>
      ))}
    </div>
  </Modal>
  );
};
