import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, ClipboardCheck, PackageX, Plus, ShieldAlert, Timer, Wrench, XCircle } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import type { QmsDashboard } from '../../../../services/domains/operations/QmsService';
import type { QmsTabId } from '../QualityHubPage';
import type { InspectionStage, InspectionResult } from '../../../../services/domains/operations/QualityHubService';

const STAGE_LABEL: Record<InspectionStage, string> = {
  IQC: 'وارد', IN_PROCESS: 'أثناء الإنتاج', FINAL: 'نهائي', DELIVERY: 'تسليم',
};

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
  onNavigate: (tab: QmsTabId) => void;
}

export const DashboardTab: React.FC<Props> = ({ services, refreshKey, onNavigate }) => {
  const { qms, legacy } = services;
  const [dash, setDash] = useState<QmsDashboard | null>(null);
  const [inspections, setInspections] = useState<any[]>([]);
  const [form, setForm] = useState({ stage: 'IQC' as InspectionStage, itemName: '', reference: '', result: 'PASS' as InspectionResult, notes: '' });

  useEffect(() => {
    try { setDash(qms.getDashboard()); } catch { setDash(null); }
    try { setInspections(legacy.getInspections()); } catch { setInspections([]); }
  }, [qms, legacy, refreshKey]);

  const addQuick = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.itemName.trim()) return;
    await legacy.addInspection({
      stage: form.stage, itemName: form.itemName.trim(),
      reference: form.reference.trim() || '—', result: form.result,
      notes: form.notes.trim() || '—',
    });
    setInspections(legacy.getInspections());
    setForm({ stage: 'IQC', itemName: '', reference: '', result: 'PASS', notes: '' });
  };

  const kpis = useMemo(() => dash ? [
    { label: 'نسبة القبول', value: dash.acceptanceRate === null ? '—' : `${dash.acceptanceRate}%`, icon: CheckCircle2, cls: 'text-success' },
    { label: 'نسبة الرفض', value: dash.rejectionRate === null ? '—' : `${dash.rejectionRate}%`, icon: XCircle, cls: 'text-danger' },
    { label: 'حالات عدم المطابقة', value: dash.openNcCount, icon: ShieldAlert, cls: 'text-warning' },
    { label: 'فحوصات منتظرة', value: dash.pendingInspections, icon: Timer, cls: 'text-primary' },
    { label: 'تشغيلات محجوزة', value: dash.heldBatches, icon: PackageX, cls: 'text-danger' },
    { label: 'CAPA مفتوحة', value: dash.openCapas, icon: Wrench, cls: 'text-warning' },
    { label: 'تنبيهات المعايرة', value: dash.calibrationAlerts, icon: AlertTriangle, cls: 'text-warning' },
    { label: 'إجمالي الفحوصات', value: dash.totalChecks, icon: ClipboardCheck, cls: 'text-ink' },
  ] : [], [dash]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button onClick={() => onNavigate('incoming')} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
          <Plus className="h-3.5 w-3.5" /> فحص جديد
        </button>
        <button onClick={() => onNavigate('nc')} className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink-secondary hover:bg-surface-muted">
          <ShieldAlert className="h-3.5 w-3.5" /> حالات عدم المطابقة
        </button>
        <button onClick={() => onNavigate('dashboard')} className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink-secondary hover:bg-surface-muted">
          تقارير الجودة
        </button>
        <button onClick={() => onNavigate('capa')} className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink-secondary hover:bg-surface-muted">
          متابعة الإجراءات التصحيحية
        </button>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-[2px] border border-line bg-surface p-3">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>{k.label}</span>
              <k.icon className={`h-4 w-4 ${k.cls}`} />
            </div>
            <div className={`mt-1 text-2xl font-black ${k.cls}`}>{k.value}</div>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Top defect reasons */}
        <section className="rounded-[2px] border border-line bg-surface p-3">
          <h3 className="mb-2 text-sm font-bold text-ink">أسباب العيوب الأكثر تكرارًا</h3>
          {!dash || dash.topDefects.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted">لا توجد عيوب مسجلة بعد.</p>
          ) : (
            <ul className="space-y-1.5">
              {dash.topDefects.map((d) => (
                <li key={d.code} className="flex items-center justify-between rounded border border-line px-3 py-2 text-xs">
                  <span className="font-bold">{d.code} — {d.name}</span>
                  <span className="font-mono font-bold text-danger">{d.quantity}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Supplier inspection results */}
        <section className="rounded-[2px] border border-line bg-surface p-3">
          <h3 className="mb-2 text-sm font-bold text-ink">نتائج فحص الموردين</h3>
          {!dash || dash.supplierResults.length === 0 ? (
            <p className="py-6 text-center text-xs text-muted">لا توجد فحوصات وارد مكتملة بعد.</p>
          ) : (
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line text-[11px] text-ink-secondary">
                <tr><th className="py-1.5">المورد</th><th className="py-1.5">إجمالي</th><th className="py-1.5">قبول</th><th className="py-1.5">مشروط</th><th className="py-1.5">رفض</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {dash.supplierResults.map((s) => (
                  <tr key={s.supplier}>
                    <td className="py-1.5 font-bold">{s.supplier}</td>
                    <td className="py-1.5 text-center">{s.total}</td>
                    <td className="py-1.5 text-center text-success">{s.passed}</td>
                    <td className="py-1.5 text-center text-warning">{s.conditional}</td>
                    <td className="py-1.5 text-center text-danger">{s.failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {/* Quick inspection + recent log */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form onSubmit={addQuick} className="grid grid-cols-2 gap-2 rounded-[2px] border border-line bg-surface p-3 sm:grid-cols-6">
          <select value={form.stage} onChange={(e) => setForm((f) => ({ ...f, stage: e.target.value as InspectionStage }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
            {Object.entries(STAGE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input required placeholder="الصنف / المنتج" value={form.itemName} onChange={(e) => setForm((f) => ({ ...f, itemName: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="المرجع" value={form.reference} onChange={(e) => setForm((f) => ({ ...f, reference: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <select value={form.result} onChange={(e) => setForm((f) => ({ ...f, result: e.target.value as InspectionResult }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
            <option value="PASS">مقبول</option>
            <option value="CONDITIONAL">مقبول بشروط</option>
            <option value="FAIL">مرفوض</option>
          </select>
          <input placeholder="ملاحظات" value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
            <Plus className="h-3.5 w-3.5" /> تسجيل
          </button>
        </form>

        <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
              <tr><th className="px-3 py-2">الكود</th><th className="px-3 py-2">المرحلة</th><th className="px-3 py-2">الصنف</th><th className="px-3 py-2">النتيجة</th><th className="px-3 py-2">التاريخ</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {inspections.slice(0, 8).map((i) => (
                <tr key={i.id}>
                  <td className="px-3 py-2 font-mono font-bold text-primary">{i.code}</td>
                  <td className="px-3 py-2">{STAGE_LABEL[i.stage as InspectionStage] || i.stage}</td>
                  <td className="px-3 py-2 font-bold">{i.itemName}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${i.result === 'PASS' ? 'bg-success-soft text-success' : i.result === 'FAIL' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>
                      {i.result === 'PASS' ? 'مقبول' : i.result === 'FAIL' ? 'مرفوض' : 'مشروط'}
                    </span>
                  </td>
                  <td className="px-3 py-2 font-mono text-muted">{i.date}</td>
                </tr>
              ))}
              {inspections.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-muted">لا توجد فحوصات مسجلة.</td></tr>}
            </tbody>
          </table>
        </section>
      </div>

      <button onClick={() => onNavigate('inprocess')} className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
        <ArrowLeft className="h-3.5 w-3.5" /> متابعة الفحوصات المعلقة في التصنيع
      </button>
    </div>
  );
};
