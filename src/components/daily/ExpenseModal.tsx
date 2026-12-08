import React, { useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { createRoutedCashierService } from '../../services/domains/finance/financeLanOps';
import { useToast } from '../ui/Toast';
import type { PaymentType } from '../../types';
import { useExpenseCategories } from '../../hooks/domains/daily/useExpenseCategories';
import { LoadErrorNotice, ModalShell } from './DailyModalShared';
import { useRegisters } from '../../hooks/domains/daily/useRegisters';
import { input, label } from './DailyModalUtils';
import { useActivityElements } from '../../hooks/domains/config/useActivityUi';

export const ExpenseModal: React.FC<{ initial?: any; onClose: () => void; onSaved: () => void }> = ({ initial, onClose, onSaved }) => {
  const toast = useToast();
  const el = useActivityElements('/daily/expenses');
  const L = (id: string, fallback: string) => el[id]?.label ?? fallback;
  const { categories, error: categoriesError } = useExpenseCategories();
  const { registers, error: registersError } = useRegisters();
  const listsError = categoriesError || registersError;
  const [form, setForm] = useState({
    category: initial?.category || categories[0]?.name || '',
    amount: initial ? String(initial.amount) : '',
    description: initial?.description || '',
    recipient: initial?.recipient || '',
    paymentType: (initial?.paymentType || 'CASH') as PaymentType,
    registerId: initial?.registerId || '',
  });
  const [saving, setSaving] = useState(false);
  const [attachment, setAttachment] = useState<{ data: string; name: string } | null>(initial?.attachment ? { data: initial.attachment, name: initial.attachmentName || 'مرفق' } : null);
  const onFile = (file?: File) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) { toast.error('المرفق أكبر من 2 ميجابايت'); return; }
    const reader = new FileReader();
    reader.onload = () => setAttachment({ data: String(reader.result), name: file.name });
    reader.readAsDataURL(file);
  };

  useEffect(() => {
    if (!form.category && categories.length) {
      setForm((current) => ({ ...current, category: categories[0].name }));
    }
  }, [categories, form.category]);

  useEffect(() => {
    if (!form.registerId && registers.length) {
      setForm((current) => ({ ...current, registerId: registers[0].id }));
    }
  }, [registers, form.registerId]);

  const save = async () => {
    if (saving) return;
    const amount = Number(form.amount);
    if (!form.category || !form.description.trim()) { toast.error('اختر البند واكتب البيان'); return; }
    if (!Number.isFinite(amount) || amount <= 0) { toast.error('أدخل مبلغًا صحيحًا'); return; }
    if (!form.registerId) { toast.error('اختر الخزينة'); return; }
    setSaving(true);
    try {
      const service = createRoutedCashierService();
      if (initial?.id) {
        await service.updateExpense(initial.id, {
          category: form.category, amount, description: form.description,
          recipient: form.recipient, paymentType: form.paymentType, registerId: form.registerId,
        });
        toast.success('تم تعديل المصروف');
      } else {
        await service.addExpense(form.category, amount, form.description, form.registerId, undefined, form.paymentType, form.recipient, undefined, { attachment: attachment?.data ?? null, attachmentName: attachment?.name ?? null });
        toast.success('تم تسجيل المصروف');
      }
      onSaved();
      onClose();
    } catch (e: any) {
      toast.error(e?.message || 'تعذر حفظ المصروف');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={initial ? L('em-title-edit', 'تعديل مصروف') : L('em-title-add', 'إضافة مصروف')} subtitle={L('em-subtitle', 'يُخصم المصروف النقدي من الخزينة المحددة')} onClose={onClose} busy={saving}>
      <div className="space-y-3">
        {listsError && <LoadErrorNotice message={listsError} />}
        {!categoriesError && categories.length === 0 && <LoadErrorNotice message={L('em-no-categories', 'لا توجد بنود مصروفات مهيأة.')} />}
        {!registersError && registers.length === 0 && <LoadErrorNotice message={L('em-no-registers', 'لا توجد خزائن نشطة للاختيار.')} />}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label htmlFor="expense-category" className={label}>{L('em-category', 'البند')} *</label>
            <select id="expense-category" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className={input} disabled={Boolean(categoriesError) || categories.length === 0}>
              {categories.map((c: any) => <option key={c.id} value={c.name}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="expense-amount" className={label}>{L('em-amount', 'المبلغ')} *</label>
            <input id="expense-amount" type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className={input} />
          </div>
        </div>
        <div>
          <label htmlFor="expense-description" className={label}>{L('em-desc', 'البيان')} *</label>
          <input id="expense-description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={input} />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="expense-recipient" className={label}>{L('em-recipient', 'المستفيد')}</label>
            <input id="expense-recipient" value={form.recipient} onChange={(e) => setForm({ ...form, recipient: e.target.value })} className={input} />
          </div>
          <div>
            <label htmlFor="expense-payment-type" className={label}>{L('em-paytype', 'طريقة الدفع')}</label>
            <select id="expense-payment-type" value={form.paymentType} onChange={(e) => setForm({ ...form, paymentType: e.target.value as PaymentType })} className={input}>
              <option value="CASH">نقدي</option>
              <option value="BANK_TRANSFER">بنكي</option>
            </select>
          </div>
          <div>
            <label htmlFor="expense-register" className={label}>{L('em-register', 'الخزينة')}</label>
            <select id="expense-register" value={form.registerId} onChange={(e) => setForm({ ...form, registerId: e.target.value })} className={input} disabled={Boolean(registersError) || registers.length === 0}>
              <option value="">{L('em-register-all', 'اختر الخزينة')}</option>
              {registers.map((r: any) => <option key={r.id} value={r.id}>{r.name}{r.branchName ? ` — ${r.branchName}` : ''}</option>)}
            </select>
          </div>
        </div>
        {!initial?.id && (
          <div>
            <label htmlFor="expense-attachment" className={label}>{L('em-attachment', 'إرفاق مستند (فاتورة/إيصال — حتى 2 ميجابايت)')}</label>
            <input id="expense-attachment" type="file" accept="image/*,application/pdf" onChange={(e) => onFile(e.target.files?.[0])} className="text-sm" />
            {attachment && <p className="mt-1 text-xs text-muted">{attachment.name} <button type="button" className="text-danger underline" onClick={() => setAttachment(null)}>{L('em-remove', 'إزالة')}</button></p>}
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} disabled={saving} className="px-4 py-2 text-sm font-semibold text-ink-secondary rounded-lg hover:bg-surface-sunken disabled:opacity-50">إلغاء</button>
          <button type="button" onClick={save} disabled={saving || Boolean(listsError) || categories.length === 0 || registers.length === 0} className="flex items-center gap-1.5 px-5 py-2 bg-danger text-white rounded-lg text-sm font-bold hover:bg-danger disabled:opacity-50">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {L('em-save', 'حفظ')}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
