import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Zap } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import type {
  CmmsService, CmmsUtilityMeter, CmmsUtilityReading, UtilityType,
} from '../../../../services/domains/operations/CmmsService';

import type { RoutedCmmsService } from '../../../../services/domains/operations/cmmsLanOps';
interface Props {
  service: RoutedCmmsService;
  refreshKey: number;
  onChanged: () => void;
}

const UTILITY_LABEL: Record<UtilityType, string> = {
  ELECTRICITY: 'كهرباء', GAS: 'غاز', WATER: 'مياه', COMPRESSED_AIR: 'هواء مضغوط', FUEL: 'وقود', OTHER: 'أخرى',
};
const UTILITY_UNITS: Record<UtilityType, string> = {
  ELECTRICITY: 'kWh', GAS: 'm³', WATER: 'm³', COMPRESSED_AIR: 'm³', FUEL: 'L', OTHER: 'وحدة',
};

interface Summary {
  rows: (CmmsUtilityReading & { machineName: string | null })[];
  totalConsumption: number;
  totalCost: number;
  producedQty: number;
  costPerUnit: number | null;
  byType: { utilityType: string; consumption: number; cost: number }[];
}

const emptyMeter = { meterCode: '', name: '', utilityType: 'ELECTRICITY' as UtilityType, workCenterId: '', location: '', unit: '', unitCost: '' };
const emptyReading = { meterId: '', readingDate: '', readingValue: '', unitCost: '', notes: '' };

export const UtilitiesTab: React.FC<Props> = ({ service, refreshKey, onChanged }) => {
  const [meters, setMeters] = useState<CmmsUtilityMeter[]>([]);
  const [modal, setModal] = useState<'none' | 'meter' | 'reading'>('none');
  const [meterForm, setMeterForm] = useState(emptyMeter);
  const [readingForm, setReadingForm] = useState(emptyReading);
  const [machines, setMachines] = useState<{ id: string; name: string; workCenterId: string | null }[]>([]);
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date(); d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [summary, setSummary] = useState<Summary | null>(null);

  const reload = useCallback(() => {
    try { setMeters(service.listUtilityMeters()); } catch { setMeters([]); }
    try {
      setMachines(service.listAssets().map((a) => ({
        id: a.id.startsWith('wc-') ? (a.workCenterId || a.id) : a.id,
        name: a.name, workCenterId: a.workCenterId,
      })));
    } catch { setMachines([]); }
    try { setSummary(service.getUtilityConsumption(fromDate, toDate)); } catch { setSummary(null); }
  }, [service, fromDate, toDate]);

  useEffect(() => { reload(); }, [reload, refreshKey]);

  const saveMeter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!meterForm.meterCode.trim() || !meterForm.name.trim()) return;
    const m = machines.find((x) => x.id === meterForm.workCenterId);
    await service.createUtilityMeter({
      meterCode: meterForm.meterCode, name: meterForm.name,
      utilityType: meterForm.utilityType,
      workCenterId: m?.workCenterId || meterForm.workCenterId || null,
      location: meterForm.location || undefined,
      unit: meterForm.unit || UTILITY_UNITS[meterForm.utilityType],
      unitCost: meterForm.unitCost === '' ? undefined : Number(meterForm.unitCost),
    });
    setModal('none'); setMeterForm(emptyMeter); onChanged();
  };

  const saveReading = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!readingForm.meterId || readingForm.readingValue === '') return;
    await service.recordUtilityReading({
      meterId: readingForm.meterId, readingDate: readingForm.readingDate || new Date().toISOString().slice(0, 10),
      readingValue: Number(readingForm.readingValue),
      unitCost: readingForm.unitCost === '' ? undefined : Number(readingForm.unitCost),
      notes: readingForm.notes || undefined,
    });
    setModal('none'); setReadingForm(emptyReading); onChanged();
  };

  return (
    <div className="space-y-4">
      <section className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <span>من</span>
          <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)}
            className="rounded border border-line bg-surface-muted px-2 py-1.5" />
          <span>إلى</span>
          <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)}
            className="rounded border border-line bg-surface-muted px-2 py-1.5" />
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => { setReadingForm(emptyReading); setModal('reading'); }}
            className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted">
            <Zap className="h-3.5 w-3.5" /> إدخال قراءة
          </button>
          <button type="button" onClick={() => { setMeterForm(emptyMeter); setModal('meter'); }}
            className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
            <Plus className="h-3.5 w-3.5" /> إضافة عداد
          </button>
        </div>
      </section>

      {summary && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-[2px] border border-line bg-surface p-3">
            <div className="text-xs text-muted">إجمالي الاستهلاك</div>
            <div className="mt-1 text-xl font-black text-ink">{summary.totalConsumption.toLocaleString('ar-EG')}</div>
          </div>
          <div className="rounded-[2px] border border-line bg-surface p-3">
            <div className="text-xs text-muted">إجمالي التكلفة</div>
            <div className="mt-1 text-xl font-black text-primary">{summary.totalCost.toLocaleString('ar-EG')}</div>
          </div>
          <div className="rounded-[2px] border border-line bg-surface p-3">
            <div className="text-xs text-muted">الإنتاج (وحدة)</div>
            <div className="mt-1 text-xl font-black text-ink">{summary.producedQty.toLocaleString('ar-EG')}</div>
          </div>
          <div className="rounded-[2px] border border-line bg-surface p-3">
            <div className="text-xs text-muted">تكلفة الاستهلاك للوحدة المنتجة</div>
            <div className="mt-1 text-xl font-black text-warning">
              {summary.costPerUnit == null ? '—' : summary.costPerUnit.toLocaleString('ar-EG', { maximumFractionDigits: 2 })}
            </div>
          </div>
        </section>
      )}

      {summary && summary.byType.length > 0 && (
        <section className="flex flex-wrap gap-2">
          {summary.byType.map((t) => (
            <span key={t.utilityType} className="rounded-full border border-line bg-surface px-3 py-1 text-[11px] font-bold text-ink">
              {UTILITY_LABEL[t.utilityType as UtilityType] || t.utilityType}: {t.consumption.toLocaleString('ar-EG')} — {t.cost.toLocaleString('ar-EG')}
            </span>
          ))}
        </section>
      )}

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">كود العداد</th>
              <th className="px-3 py-2 font-bold">الاسم</th>
              <th className="px-3 py-2 font-bold">النوع</th>
              <th className="px-3 py-2 font-bold">الماكينة / الخط</th>
              <th className="px-3 py-2 font-bold">الموقع</th>
              <th className="px-3 py-2 font-bold">الوحدة</th>
              <th className="px-3 py-2 font-bold">تكلفة الوحدة</th>
              <th className="px-3 py-2 font-bold">آخر قراءة</th>
              <th className="px-3 py-2 font-bold">تاريخ آخر قراءة</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {meters.length === 0 ? (
              <tr><td colSpan={9} className="px-3 py-8 text-center text-muted">لا توجد عدادات مسجلة — أضف عداداً لكل ماكينة/خط.</td></tr>
            ) : meters.map((m) => (
              <tr key={m.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2.5 font-mono font-bold text-primary">{m.meterCode}</td>
                <td className="px-3 py-2.5 font-bold">{m.name}</td>
                <td className="px-3 py-2.5">{UTILITY_LABEL[m.utilityType]}</td>
                <td className="px-3 py-2.5">{m.workCenterName || m.assetName || '—'}</td>
                <td className="px-3 py-2.5">{m.location || '—'}</td>
                <td className="px-3 py-2.5">{m.unit}</td>
                <td className="px-3 py-2.5">{m.unitCost.toLocaleString('ar-EG')}</td>
                <td className="px-3 py-2.5 font-mono">{m.lastReading ?? '—'}</td>
                <td className="px-3 py-2.5 font-mono text-muted">{m.lastReadingDate || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {summary && summary.rows.length > 0 && (
        <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
          <div className="border-b border-line bg-surface-muted px-3 py-2 text-xs font-bold">القراءات في الفترة</div>
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">التاريخ</th>
                <th className="px-3 py-2 font-bold">العداد</th>
                <th className="px-3 py-2 font-bold">الماكينة</th>
                <th className="px-3 py-2 font-bold">القراءة</th>
                <th className="px-3 py-2 font-bold">الاستهلاك</th>
                <th className="px-3 py-2 font-bold">التكلفة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {summary.rows.slice(0, 100).map((r) => (
                <tr key={r.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2 font-mono">{r.readingDate}</td>
                  <td className="px-3 py-2">{r.meterCode} — {r.meterName}</td>
                  <td className="px-3 py-2">{r.machineName || '—'}</td>
                  <td className="px-3 py-2 font-mono">{r.readingValue.toLocaleString('ar-EG')}</td>
                  <td className="px-3 py-2 font-bold">{r.consumption.toLocaleString('ar-EG')}</td>
                  <td className="px-3 py-2 font-bold text-primary">{r.totalCost.toLocaleString('ar-EG')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* Meter form */}
      <Modal open={modal === 'meter'} onClose={() => setModal('none')} title="إضافة عداد">
        <form onSubmit={saveMeter} className="grid grid-cols-2 gap-3 text-xs">
          <label className="flex flex-col gap-1">كود العداد *
            <input required value={meterForm.meterCode} onChange={(e) => setMeterForm({ ...meterForm, meterCode: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" /></label>
          <label className="flex flex-col gap-1">اسم العداد *
            <input required value={meterForm.name} onChange={(e) => setMeterForm({ ...meterForm, name: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" /></label>
          <label className="flex flex-col gap-1">نوع المرفق
            <select value={meterForm.utilityType} onChange={(e) => setMeterForm({ ...meterForm, utilityType: e.target.value as UtilityType, unit: UTILITY_UNITS[e.target.value as UtilityType] })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              {Object.entries(UTILITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>
          <label className="flex flex-col gap-1">الماكينة / الخط
            <select value={meterForm.workCenterId} onChange={(e) => setMeterForm({ ...meterForm, workCenterId: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— عام / بدون —</option>
              {machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </select></label>
          <label className="flex flex-col gap-1">الموقع
            <input value={meterForm.location} onChange={(e) => setMeterForm({ ...meterForm, location: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" /></label>
          <label className="flex flex-col gap-1">الوحدة
            <input value={meterForm.unit} onChange={(e) => setMeterForm({ ...meterForm, unit: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" /></label>
          <label className="col-span-2 flex flex-col gap-1">تكلفة الوحدة (سعر kWh مثلاً)
            <input type="number" min={0} step="any" value={meterForm.unitCost} onChange={(e) => setMeterForm({ ...meterForm, unitCost: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" /></label>
          <div className="col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setModal('none')} className="rounded border border-line px-3 py-1.5 font-bold">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 font-bold text-white">حفظ العداد</button>
          </div>
        </form>
      </Modal>

      {/* Reading form */}
      <Modal open={modal === 'reading'} onClose={() => setModal('none')} title="إدخال قراءة عداد">
        <form onSubmit={saveReading} className="grid grid-cols-2 gap-3 text-xs">
          <label className="col-span-2 flex flex-col gap-1">العداد *
            <select required value={readingForm.meterId} onChange={(e) => setReadingForm({ ...readingForm, meterId: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2 py-1.5">
              <option value="">— اختر —</option>
              {meters.filter((m) => m.isActive).map((m) => <option key={m.id} value={m.id}>{m.meterCode} — {m.name}</option>)}
            </select></label>
          <label className="flex flex-col gap-1">تاريخ القراءة
            <input type="date" value={readingForm.readingDate} onChange={(e) => setReadingForm({ ...readingForm, readingDate: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" /></label>
          <label className="flex flex-col gap-1">قيمة العداد *
            <input required type="number" min={0} step="any" value={readingForm.readingValue} onChange={(e) => setReadingForm({ ...readingForm, readingValue: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" /></label>
          <label className="col-span-2 flex flex-col gap-1">تكلفة الوحدة (اختياري — يُستخدم سعر العداد افتراضياً)
            <input type="number" min={0} step="any" value={readingForm.unitCost} onChange={(e) => setReadingForm({ ...readingForm, unitCost: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" /></label>
          <label className="col-span-2 flex flex-col gap-1">ملاحظات
            <input value={readingForm.notes} onChange={(e) => setReadingForm({ ...readingForm, notes: e.target.value })}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5" /></label>
          <div className="col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setModal('none')} className="rounded border border-line px-3 py-1.5 font-bold">إلغاء</button>
            <button type="submit" className="rounded bg-primary px-4 py-1.5 font-bold text-white">حفظ القراءة</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default UtilitiesTab;
