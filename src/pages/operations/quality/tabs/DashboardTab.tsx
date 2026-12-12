import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, ClipboardCheck, PackageX, Plus, ShieldAlert, Timer, Wrench, XCircle } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import type { QmsDashboard } from '../../../../services/domains/operations/QmsService';
import type { QmsTabId } from '../QualityHubPage';
const STAGE_LABEL: Record<string, string> = {
  IQC: 'وارد', IN_PROCESS: 'أثناء الإنتاج', FINAL: 'نهائي', DELIVERY: 'تسليم',
};

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
  onNavigate: (tab: QmsTabId) => void;
}

export const DashboardTab: React.FC<Props> = ({ services, refreshKey, onNavigate }) => {
  const { qms } = services;
  const [dash, setDash] = useState<QmsDashboard | null>(null);

  useEffect(() => {
    try { setDash(qms.getDashboard()); } catch { setDash(null); }
  }, [qms, refreshKey]);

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

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <button onClick={() => onNavigate('incoming')} className="rounded-[2px] border border-line bg-surface p-4 text-right text-xs font-bold text-ink hover:bg-surface-muted">
          فحص الخامات الواردة
        </button>
        <button onClick={() => onNavigate('inprocess')} className="rounded-[2px] border border-line bg-surface p-4 text-right text-xs font-bold text-ink hover:bg-surface-muted">
          الفحص أثناء التصنيع
        </button>
        <button onClick={() => onNavigate('final')} className="rounded-[2px] border border-line bg-surface p-4 text-right text-xs font-bold text-ink hover:bg-surface-muted">
          الفحص النهائي والإفراج
        </button>
      </div>

      <button onClick={() => onNavigate('inprocess')} className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline">
        <ArrowLeft className="h-3.5 w-3.5" /> متابعة الفحوصات المعلقة في التصنيع
      </button>
    </div>
  );
};
