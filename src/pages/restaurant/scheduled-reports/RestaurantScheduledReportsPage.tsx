import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Play, Trash2, Eye, Power } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import type { ReportFrequency, ReportRun, ReportRunData, ReportSchedule } from '../../../services/domains/restaurant/RestaurantScheduledReportService';
import { createRoutedRestaurantScheduledReportService } from '../../../services/domains/restaurant/restaurantScheduledReportLanOps';

const FREQ: Record<ReportFrequency, string> = { DAILY: 'يومي', WEEKLY: 'أسبوعي', MONTHLY: 'شهري' };
const selectCls = 'rounded-lg border bg-surface px-3 py-2 text-sm';

export const RestaurantScheduledReportsPage: React.FC = () => {
  const toast = useToast();
  const canManage = usePermission()('restaurant.settings.manage');
  const service = useMemo(() => createRoutedRestaurantScheduledReportService(), []);
  const catalog = useMemo(() => service.getCatalog(), [service]);
  const [schedules, setSchedules] = useState<ReportSchedule[]>([]);
  const [runs, setRuns] = useState<ReportRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [reportKey, setReportKey] = useState('');
  const [frequency, setFrequency] = useState<ReportFrequency>('DAILY');
  const [open, setOpen] = useState<ReportRunData | null>(null);

  const load = useCallback(() => {
    try { setSchedules(service.getSchedules()); setRuns(service.getRuns(50)); }
    catch (e) { toast.error('تعذر تحميل التقارير المجدولة', e instanceof Error ? e.message : undefined); }
    finally { setLoading(false); }
  }, [service, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!reportKey && catalog[0]) setReportKey(catalog[0].key); }, [catalog, reportKey]);

  const act = async (fn: () => Promise<unknown> | unknown, ok: string) => {
    try { await fn(); toast.success(ok); load(); } catch (e) { toast.error('تعذر التنفيذ', e instanceof Error ? e.message : undefined); }
  };
  const view = (id: string) => { try { setOpen(service.getRun(id)); } catch (e) { toast.error('تعذر فتح التقرير', e instanceof Error ? e.message : undefined); } };

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-4" dir="rtl">
      <PageHeader title="التقارير المجدولة" description="تُنفَّذ تلقائيًا أثناء فتح البرنامج ويُحفظ ناتجها كنسخة ثابتة للمراجعة والتصدير." />
      {canManage && (
        <Card>
          <div className="flex flex-wrap items-end gap-3 p-4">
            <label className="text-sm">التقرير<br />
              <select className={selectCls} value={reportKey} onChange={(e) => setReportKey(e.target.value)}>
                {catalog.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
              </select>
            </label>
            <label className="text-sm">التكرار<br />
              <select className={selectCls} value={frequency} onChange={(e) => setFrequency(e.target.value as ReportFrequency)}>
                {(Object.keys(FREQ) as ReportFrequency[]).map((f) => <option key={f} value={f}>{FREQ[f]}</option>)}
              </select>
            </label>
            <Button onClick={() => act(() => service.saveSchedule({ reportKey, frequency }), 'تمت إضافة الجدولة')}>إضافة جدولة</Button>
            <Button variant="secondary" onClick={async () => { try { const n = await service.runDue(); toast.success(n ? `أُنتج ${n} تقرير` : 'لا توجد تقارير مستحقة'); load(); } catch (e) { toast.error('تعذر التشغيل', e instanceof Error ? e.message : undefined); } }}>تشغيل المستحق الآن</Button>
          </div>
        </Card>
      )}
      <Card>
        <table className="w-full text-sm">
          <thead><tr className="text-right"><th className="p-2">التقرير</th><th>التكرار</th><th>التشغيل القادم</th><th>آخر تشغيل</th><th>الحالة</th><th /></tr></thead>
          <tbody>
            {schedules.length === 0 && <tr><td colSpan={6} className="p-4 text-center text-muted">لا توجد جداول بعد.</td></tr>}
            {schedules.map((s) => (
              <tr key={s.id} className="border-t">
                <td className="p-2">{s.title}</td><td>{FREQ[s.frequency]}</td><td>{s.nextRunDate}</td><td>{s.lastRunAt ?? '—'}</td>
                <td>{s.isActive ? 'نشطة' : 'موقوفة'}</td>
                <td className="flex gap-1 p-2">
                  <Button size="sm" variant="secondary" title="تشغيل الآن" onClick={() => act(() => service.runNow(s.id), 'تم إنتاج التقرير')}><Play size={14} /></Button>
                  {canManage && <Button size="sm" variant="secondary" title="إيقاف/تفعيل" onClick={() => act(() => service.setScheduleActive(s.id, !s.isActive), 'تم التحديث')}><Power size={14} /></Button>}
                  {canManage && <Button size="sm" variant="secondary" title="حذف" onClick={() => act(() => service.deleteSchedule(s.id), 'تم الحذف')}><Trash2 size={14} /></Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Card>
        <div className="p-3 font-semibold">آخر التقارير المنتَجة</div>
        <table className="w-full text-sm">
          <thead><tr className="text-right"><th className="p-2">التقرير</th><th>الفترة</th><th>الصفوف</th><th>وقت الإنتاج</th><th /></tr></thead>
          <tbody>
            {runs.length === 0 && <tr><td colSpan={5} className="p-4 text-center text-muted">لم يُنتَج أي تقرير بعد.</td></tr>}
            {runs.map((r) => (
              <tr key={r.id} className="border-t">
                <td className="p-2">{r.title}</td><td>{r.periodFrom} → {r.periodTo}</td><td>{r.rowCount}</td><td>{r.generatedAt}</td>
                <td className="p-2"><Button size="sm" variant="secondary" onClick={() => view(r.id)}><Eye size={14} /> عرض</Button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      {open && (
        <Modal open size="lg" onClose={() => setOpen(null)} title={`${open.title} (${open.periodFrom} → ${open.periodTo})`}>
          <div className="space-y-3">
            <RestaurantExportBar title={open.title} subtitle={`${open.periodFrom} → ${open.periodTo}`} fileName={`scheduled-${open.reportKey}-${open.periodTo}`}
              columns={open.columns} rows={open.rows} />
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-right">{open.columns.map((c) => <th key={c.key} className="p-2">{c.label}</th>)}</tr></thead>
                <tbody>{open.rows.map((row, i) => <tr key={i} className="border-t">{open.columns.map((c) => <td key={c.key} className="p-2">{String(row[c.key] ?? '')}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
