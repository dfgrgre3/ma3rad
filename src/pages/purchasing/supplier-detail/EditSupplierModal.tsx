import React from 'react';
import { Pencil } from 'lucide-react';
import { EditSupplierFormData } from '../../../types/purchasing/supplierDetailPage';
import type { OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsForm } from '../../../components/products/OperationalFieldsForm';

export interface EditSupplierModalProps {
  editFormData: EditSupplierFormData;
  onChange: (data: EditSupplierFormData) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  operationalFields: OperationalFieldDefinition[];
  operationalFieldValues: Record<string, string>;
  onOperationalFieldValuesChange: (values: Record<string, string>) => void;
}

export const EditSupplierModal: React.FC<EditSupplierModalProps> = ({
  editFormData,
  onChange,
  onClose,
  onSubmit,
  operationalFields,
  operationalFieldValues,
  onOperationalFieldValuesChange,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/60 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-surface p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <h3 className="font-extrabold text-base text-ink flex items-center gap-2">
            <Pencil className="w-4 h-4 text-primary" />
            <span>تعديل بيانات المورد</span>
          </h3>
          <button
            onClick={onClose}
            className="text-muted hover:text-ink-secondary font-bold"
          >
            ✕
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">اسم المورد *</label>
              <input
                type="text"
                required
                value={editFormData.name}
                onChange={(e) => onChange({ ...editFormData, name: e.target.value })}
                className="w-full rounded-xl border border-line px-3 py-2 text-xs font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">اسم الشركة / المصنع</label>
              <input
                type="text"
                value={editFormData.companyName}
                onChange={(e) => onChange({ ...editFormData, companyName: e.target.value })}
                className="w-full rounded-xl border border-line px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">الهاتف *</label>
              <input
                type="text"
                required
                value={editFormData.phone}
                onChange={(e) => onChange({ ...editFormData, phone: e.target.value })}
                className="w-full rounded-xl border border-line px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">البريد الإلكتروني</label>
              <input
                type="email"
                value={editFormData.email}
                onChange={(e) => onChange({ ...editFormData, email: e.target.value })}
                className="w-full rounded-xl border border-line px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">الرقم الضريبي</label>
              <input
                type="text"
                value={editFormData.taxNumber}
                onChange={(e) => onChange({ ...editFormData, taxNumber: e.target.value })}
                className="w-full rounded-xl border border-line px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">السجل التجاري</label>
              <input
                type="text"
                value={editFormData.commercialRecord}
                onChange={(e) => onChange({ ...editFormData, commercialRecord: e.target.value })}
                className="w-full rounded-xl border border-line px-3 py-2 text-xs font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">فترة السداد (بالأيام)</label>
              <input
                type="number"
                min="0"
                value={editFormData.paymentTermsDays}
                onChange={(e) => onChange({ ...editFormData, paymentTermsDays: Number(e.target.value) })}
                className="w-full rounded-xl border border-line px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">العنوان</label>
              <input
                type="text"
                value={editFormData.address}
                onChange={(e) => onChange({ ...editFormData, address: e.target.value })}
                className="w-full rounded-xl border border-line px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">جهة الاتصال</label>
              <input type="text" value={editFormData.contactPerson} onChange={(e) => onChange({ ...editFormData, contactPerson: e.target.value })} className="w-full rounded-xl border border-line px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">الموقع الإلكتروني</label>
              <input type="text" value={editFormData.website} onChange={(e) => onChange({ ...editFormData, website: e.target.value })} className="w-full rounded-xl border border-line px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">مدة التوريد (أيام)</label>
              <input type="number" min="0" value={editFormData.leadTimeDays} onChange={(e) => onChange({ ...editFormData, leadTimeDays: Number(e.target.value) || 0 })} className="w-full rounded-xl border border-line px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">تقييم الجودة (1-5)</label>
              <input type="number" min="0" max="5" value={editFormData.ratingQuality} onChange={(e) => onChange({ ...editFormData, ratingQuality: Number(e.target.value) || 0 })} className="w-full rounded-xl border border-line px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">تقييم التسليم (1-5)</label>
              <input type="number" min="0" max="5" value={editFormData.ratingDelivery} onChange={(e) => onChange({ ...editFormData, ratingDelivery: Number(e.target.value) || 0 })} className="w-full rounded-xl border border-line px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">البنك</label>
              <input type="text" value={editFormData.bankName} onChange={(e) => onChange({ ...editFormData, bankName: e.target.value })} className="w-full rounded-xl border border-line px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">رقم الحساب البنكي</label>
              <input type="text" value={editFormData.bankAccount} onChange={(e) => onChange({ ...editFormData, bankAccount: e.target.value })} className="w-full rounded-xl border border-line px-3 py-2 text-xs font-mono" />
            </div>
            <div>
              <label className="block text-xs font-bold text-ink-secondary mb-1">IBAN</label>
              <input type="text" value={editFormData.iban} onChange={(e) => onChange({ ...editFormData, iban: e.target.value })} className="w-full rounded-xl border border-line px-3 py-2 text-xs font-mono" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-bold text-ink-secondary mb-1">ملاحظات التقييم</label>
              <input type="text" value={editFormData.evaluationNotes} onChange={(e) => onChange({ ...editFormData, evaluationNotes: e.target.value })} className="w-full rounded-xl border border-line px-3 py-2 text-xs" />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-ink-secondary mb-1">ملاحظات</label>
            <textarea
              rows={2}
              value={editFormData.notes}
              onChange={(e) => onChange({ ...editFormData, notes: e.target.value })}
              className="w-full rounded-xl border border-line px-3 py-2 text-xs"
            />
          </div>
          <OperationalFieldsForm
            fields={operationalFields}
            values={operationalFieldValues}
            onChange={onOperationalFieldValuesChange}
            title="بيانات إضافية"
          />

          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-bold text-ink-secondary hover:bg-surface-sunken"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-bold text-white bg-primary hover:bg-primary shadow-md shadow-primary/20"
            >
              حفظ التعديلات
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
