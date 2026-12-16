import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, CheckCircle2, ClipboardList, Clock, Cog,
  FileWarning, PackageX, Plus, Wrench, Zap,
} from 'lucide-react';
import type { CmmsService, CmmsDashboard, CmmsBreakdown } from '../../../../services/domains/operations/CmmsService';
import type { CmmsTabId } from '../MaintenanceHubPage';

import type { RoutedCmmsService } from '../../../../services/domains/operations/cmmsLanOps';
interface Props {
  service: RoutedCmmsService;
  refreshKey: number;
  onChanged: () => void;
  onNavigate: (tab: CmmsTabId) => void;
}

const fmtHours = (h: number | null) =>
  h == null ? '—' : `${h.toFixed(1)} ساعة`;

const SEV_CLS: Record<string, string> = {
  CRITICAL: 'bg-danger-soft text-danger', HIGH: 'bg-warning-soft text-warning',
  MEDIUM: 'bg-info/10 text-info', LOW: 'bg-surface-muted text-muted',
};

export const CmmsDashboardTab: React.FC<Props> = ({ service, refreshKey, onNavigate }) => {
  const [dash, setDash] = useState<CmmsDashboard | null>(null);
  const [breakdowns, setBreakdowns] = useState<CmmsBreakdown[]>([]);

  const reload = useCallback(() => {
    try { setDash(service.getDashboard()); } catch { setDash(null); }
    try { setBreakdowns(service.getDashboardBreakdowns(8)); } catch { setBreakdowns([]); }
  }, [service]);

  useEffect(() => { reload(); }, [reload, refreshKey]);

  const kpis = dash ? [
    { label: 'ماكينات عاملة', value: dash.machinesActive, icon: Cog, cls: 'text-success' },
    { label: 'ماكينات متوقفة', value: dash.machinesDown, icon: AlertTriangle, cls: 'text-danger' },
    { label: 'أعطال مفتوحة', value: dash.openBreakdowns, icon: FileWarning, cls: 'text-warning' },
    { label: 'أعطال حرجة', value: dash.criticalBreakdowns, icon: Zap, cls: 'text-danger' },
    { label: 'أوامر صيانة جديدة', value: dash.newWorkOrders, icon: ClipboardList, cls: 'text-primary' },
    { label: 'صيانة وقائية مستحقة', value: dash.pmOverdue + dash.pmDueSoon, icon: Clock, cls: 'text-warning' },
    { label: 'قطع غيار منخفضة', value: dash.lowStockParts, icon: PackageX, cls: 'text-warning' },
    { label: 'تكلفة الصيانة (30 يوم)', value: `${Math.round(dash.maintenanceCost30d).toLocaleString('ar-EG')}`, icon: Wrench, cls: 'text-primary' },
    { label: 'MTTR — متوسط زمن الإصلاح', value: fmtHours(dash.mttrHours), icon: CheckCircle2, cls: 'text-info' },
    { label: 'MTBF — متوسط الزمن بين الأعطال', value: fmtHours(dash.mtbfHours), icon: Clock, cls: 'text-info' },
  ] : [];

  return (
    <div className="space-y-4">
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-[2px] border border-line bg-surface p-3">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>{k.label}</span>
              <k.icon className={`h-4 w-4 ${k.cls}`} />
            </div>
            <div className={`mt-1 text-xl font-black ${k.cls}`}>{k.value}</div>
          </div>
        ))}
      </section>

      <section className="flex flex-wrap gap-2">
        <button type="button" onClick={() => onNavigate('breakdowns')}
          className="inline-flex items-center gap-1 rounded bg-danger px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
          <Plus className="h-3.5 w-3.5" /> بلاغ عطل
        </button>
        <button type="button" onClick={() => onNavigate('workorders')}
          className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90">
          <Plus className="h-3.5 w-3.5" /> طلب صيانة
        </button>
        <button type="button" onClick={() => onNavigate('workorders')}
          className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted">
          <Wrench className="h-3.5 w-3.5" /> إنشاء أمر صيانة
        </button>
        <button type="button" onClick={() => onNavigate('pm')}
          className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted">
          <Clock className="h-3.5 w-3.5" /> جدول الصيانة الوقائية
        </button>
        <button type="button" onClick={() => onNavigate('breakdowns')}
          className="inline-flex items-center gap-1 rounded border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink hover:bg-surface-muted">
          <FileWarning className="h-3.5 w-3.5" /> تقارير الأعطال
        </button>
      </section>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line bg-surface-muted px-3 py-2">
          <h3 className="text-xs font-bold text-ink">أحدث بلاغات الأعطال</h3>
          <button type="button" onClick={() => onNavigate('breakdowns')}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-primary hover:underline">
            عرض الكل <ArrowLeft className="h-3 w-3" />
          </button>
        </div>
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">رقم البلاغ</th>
              <th className="px-3 py-2 font-bold">المعدة</th>
              <th className="px-3 py-2 font-bold">النوع</th>
              <th className="px-3 py-2 font-bold">الخطورة</th>
              <th className="px-3 py-2 font-bold">الحالة</th>
              <th className="px-3 py-2 font-bold">المُبلّغ</th>
              <th className="px-3 py-2 font-bold">التاريخ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {breakdowns.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">لا توجد أعطال مفتوحة — المصنع يعمل بكفاءة.</td></tr>
            ) : breakdowns.map((b) => (
              <tr key={b.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2.5 font-mono font-bold text-primary">{b.reportNumber}</td>
                <td className="px-3 py-2.5 font-bold">{b.assetName || b.workCenterName || '—'}</td>
                <td className="px-3 py-2.5">{b.faultType || '—'}</td>
                <td className="px-3 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${SEV_CLS[b.severity] || SEV_CLS.MEDIUM}`}>{b.severity}</span>
                </td>
                <td className="px-3 py-2.5">
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    b.status === 'IN_PROGRESS' ? 'bg-info/10 text-info'
                    : b.status === 'CONVERTED' ? 'bg-primary/10 text-primary'
                    : b.status === 'CLOSED' ? 'bg-success-soft text-success'
                    : 'bg-warning-soft text-warning'}`}>
                    {b.status === 'OPEN' ? 'مفتوح' : b.status === 'ASSIGNED' ? 'مُسند' : b.status === 'IN_PROGRESS' ? 'قيد المعالجة' : b.status === 'CONVERTED' ? 'محوّل لأمر' : b.status === 'CLOSED' ? 'مغلق' : b.status}
                  </span>
                </td>
                <td className="px-3 py-2.5">{b.reporterName || '—'}</td>
                <td className="px-3 py-2.5 font-mono text-muted">{b.reportedAt?.slice(0, 16).replace('T', ' ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};

export default CmmsDashboardTab;
