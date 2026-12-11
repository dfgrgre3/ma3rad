import React from 'react';
import { MonitorSmartphone, X } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { Button } from '../../../../components/ui/Button';
import { Modal } from '../../../../components/ui/Modal';
import { Field, Toggle, inputClass } from '../PlatformUI';
import type { FeatureFormState } from '../../PlatformPlanWizardPage/shared';

interface FeatureFlagModalProps {
  open: boolean;
  featureForm: FeatureFormState;
  setFeatureForm: Dispatch<SetStateAction<FeatureFormState>>;
  saving: boolean;
  canManage: boolean;
  onClose: () => void;
  onSave: () => void;
  onOpenPagePicker: () => void;
}

export const FeatureFlagModal: React.FC<FeatureFlagModalProps> = ({
  open,
  featureForm,
  setFeatureForm,
  saving,
  canManage,
  onClose,
  onSave,
  onOpenPagePicker,
}) => (
  <Modal
    open={open}
    onClose={onClose}
    title={featureForm.id ? 'تعديل الميزة' : 'ميزة جديدة'}
    description="عرّف الميزة ثم اختر الصفحات التي تملكها — الصفحات المختارة تُخفى عن الباقات التي لا تشمل الميزة."
    size="lg"
    busy={saving}
    footer={
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose} disabled={saving}>إلغاء</Button>
        <Button variant="primary" onClick={onSave} loading={saving} disabled={!canManage}>حفظ الميزة</Button>
      </div>
    }
  >
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="اسم الميزة" required>
        <input className={inputClass} value={featureForm.name} onChange={(event) => setFeatureForm({ ...featureForm, name: event.target.value })} />
      </Field>
      <Field label="الرمز البرمجي" required hint={featureForm.id ? 'لا يمكن تعديل الرمز' : 'مثال: sales.quick_invoice'}>
        <input
          dir="ltr"
          className={inputClass}
          value={featureForm.code}
          disabled={Boolean(featureForm.id)}
          onChange={(event) => setFeatureForm({ ...featureForm, code: event.target.value.toLowerCase() })}
        />
      </Field>
      <Field label="الفئة">
        <input className={inputClass} value={featureForm.category} onChange={(event) => setFeatureForm({ ...featureForm, category: event.target.value })} placeholder="مثال: مبيعات، تقارير" />
      </Field>
      <Field label="نسبة الإتاحة (%)">
        <input
          type="number"
          min={0}
          max={100}
          className={inputClass}
          value={featureForm.rolloutPercent}
          onChange={(event) => {
            const next = Number(event.target.value);
            setFeatureForm({ ...featureForm, rolloutPercent: Number.isFinite(next) ? Math.min(100, Math.max(0, next)) : 0 });
          }}
        />
      </Field>
      <Field label="الحد الأدنى لدرجة الخطة">
        <input className={inputClass} value={featureForm.minPlanTier} onChange={(event) => setFeatureForm({ ...featureForm, minPlanTier: event.target.value })} placeholder="PRO" />
      </Field>
      <Field label="الوصف" className="sm:col-span-2">
        <textarea rows={2} className={inputClass} value={featureForm.description} onChange={(event) => setFeatureForm({ ...featureForm, description: event.target.value })} />
      </Field>
    </div>

    <div className="mt-3 rounded-xl border border-line p-3">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[12px] font-bold text-ink">الصفحات التي تملكها الميزة</p>
        <Button variant="secondary" size="sm" onClick={onOpenPagePicker} leadingIcon={<MonitorSmartphone className="h-3.5 w-3.5" />}>
          اختيار الصفحات ({featureForm.pagePaths.length})
        </Button>
      </div>
      {featureForm.pagePaths.length === 0 ? (
        <p className="text-[11px] text-muted">لم تُسنَد صفحات بعد — الميزة سارية على مستوى القدرات فقط.</p>
      ) : (
        <div className="flex flex-wrap gap-1">
          {featureForm.pagePaths.map((path) => (
            <span key={path} className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 font-mono text-[10px] text-primary" dir="ltr">
              {path}
              <button
                type="button"
                onClick={() => setFeatureForm({ ...featureForm, pagePaths: featureForm.pagePaths.filter((item) => item !== path) })}
                className="text-primary hover:text-danger"
                aria-label={`إزالة ${path}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>

    <div className="mt-3 flex items-center justify-between rounded-xl border border-line px-3 py-2">
      <div>
        <p className="text-[12px] font-bold text-ink">حالات الميزة</p>
        <p className="text-[10.5px] text-muted">بيئة الاختبار تحصرها على مجموعات التجربة قبل الإطلاق.</p>
      </div>
      <div className="flex items-center gap-4">
        <Toggle checked={featureForm.isStagingOnly} onChange={(value) => setFeatureForm({ ...featureForm, isStagingOnly: value })} label="Staging" />
        <Toggle checked={featureForm.isEnabled} onChange={(value) => setFeatureForm({ ...featureForm, isEnabled: value })} label="مفعّلة" />
      </div>
    </div>
  </Modal>
);
