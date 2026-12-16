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
import type { ReportFrequency, ReportRun, ReportRunData, ReportSchedule, ReportDelivery, ReportTemplate, ReportFormat } from '../../../services/domains/restaurant/RestaurantScheduledReportService';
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
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [users, setUsers] = useState<{ id: string; fullName: string }[]>([]);
  const [templates, setTemplates] = useState<ReportTemplate[]>([]);
  const [deliveries, setDeliveries] = useState<ReportDelivery[]>([]);
  const [selBranches, setSelBranches] = useState<string[]>([]);
  const [selRecipients, setSelRecipients] = useState<string[]>([]);
  const [emails, setEmails] = useState('');
  const [formats, setFormats] = useState<ReportFormat[]>(['EXCEL', 'CSV']);
  const [runTime, setRunTime] = useState('');
  const [timezone, setTimezone] = useState('');
  const [retentionDays, setRetentionDays] = useState(90);
  const [canSensitive, setCanSensitive] = useState(true);
  const [templateId, setTemplateId] = useState('');
  const [tplName, setTplName] = useState('');

  const load = useCallback(() => {
    try { setSchedules(service.getSchedules()); setRuns(service.getRuns(50)); }
    catch (e) { toast.error('تعذر تحميل التقارير المجدولة', e instanceof Error ? e.message : undefined); }
    finally { setLoading(false); }
    try { setBranches(service.getBranches()); } catch { setBranches([]); }
    try { setUsers(service.getAssignableRecipients()); } catch { setUsers([]); }
    try { setTemplates(service.getTemplates()); } catch { setTemplates([]); }
    try { setDeliveries(service.getDeliveries()); } catch { setDeliveries([]); }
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
            <label className="text-sm">الفروع (فارغ = الفرع الحالي)<br />
              <span className="mt-1 flex flex-wrap gap-1">{branches.map((b) => <label key={b.id} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={selBranches.includes(b.id)} onChange={(e) => setSelBranches(e.target.checked ? [...selBranches, b.id] : selBranches.filter((x) => x !== b.id))} />{b.name}</label>)}</span>
            </label>
            <label className="text-sm">المستلمون (داخل النظام)<br />
              <span className="mt-1 flex flex-wrap gap-1">{users.map((u) => <label key={u.id} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={selRecipients.includes(u.id)} onChange={(e) => setSelRecipients(e.target.checked ? [...selRecipients, u.id] : selRecipients.filter((x) => x !== u.id))} />{u.fullName}</label>)}</span>
            </label>
            <label className="text-sm">بريد المستلمين (افصل بفاصلة)<br /><input className={selectCls} value={emails} onChange={(e) => setEmails(e.target.value)} placeholder="a@x.com, b@y.com" /></label>
            <label className="text-sm">التنسيقات<br />
              <span className="mt-1 flex gap-2">{(['PDF', 'EXCEL', 'CSV'] as ReportFormat[]).map((f) => <label key={f} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={formats.includes(f)} onChange={(e) => setFormats(e.target.checked ? [...formats, f] : formats.filter((x) => x !== f))} />{f}</label>)}</span>
            </label>
            <label className="text-sm">وقت الإنتاج<br /><input type="time" className={selectCls} value={runTime} onChange={(e) => setRunTime(e.target.value)} /></label>
            <label className="text-sm">المنطقة الزمنية<br /><input className={selectCls} value={timezone} onChange={(e) => setTimezone(e.target.value)} placeholder="Africa/Cairo" /></label>
            <label className="text-sm">الاحتفاظ (يوم)<br /><input type="number" min={1} className={`${selectCls} w-20`} value={retentionDays} onChange={(e) => setRetentionDays(Number(e.target.value) || 90)} /></label>
            <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={canSensitive} onChange={(e) => setCanSensitive(e.target.checked)} />عرض البيانات الحساسة للمستلمين</label>
            <label className="text-sm">القالب<br />
              <select className={selectCls} value={templateId} onChange={(e) => setTemplateId(e.target.value)}><option value="">بدون قالب</option>{templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select>
            </label>
            <label className="text-sm">قالب جديد<br /><span className="flex gap-1"><input className={selectCls} value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="اسم القالب" /><Button size="sm" variant="secondary" disabled={!tplName.trim()} onClick={() => act(() => service.saveTemplate({ name: tplName, formats }), 'حُفظ القالب')}>حفظ قالب</Button></span></label>
            <Button onClick={() => act(() => service.saveSchedule({ reportKey, frequency, branchIds: selBranches, recipients: selRecipients, emails: emails.split(',').map((e) => e.trim()).filter(Boolean), formats, runTime: runTime || null, timezone: timezone || null, templateId: templateId || null, retentionDays, canViewSensitive: canSensitive }), 'تمت إضافة الجدولة')}>إضافة جدولة</Button>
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
      <Card>
        <div className="flex items-center gap-2 p-3 font-semibold">سجل تسليم التقارير (إثبات النجاح/الفشل)
          <Button size="sm" variant="secondary" onClick={() => act(() => service.retryFailedDeliveries(), 'أُعيدت محاولة التسليمات المعلقة')}>إعادة محاولة المعلّق/الفاشل</Button>
          <Button size="sm" variant="secondary" onClick={() => act(() => service.purgeExpiredRuns(), 'حُذفت النسخ المنتهية الاحتفاظ')}>تنظيف المنتهي الاحتفاظ</Button>
        </div>
        <table className="w-full text-sm">
          <thead><tr className="text-right"><th className="p-2">المستلم</th><th>القناة</th><th>التنسيق</th><th>الحالة</th><th>المحاولات</th><th>آخر خطأ</th><th>وقت الإرسال</th></tr></thead>
          <tbody>
            {deliveries.length === 0 && <tr><td colSpan={7} className="p-4 text-center text-muted">لا تسليمات بعد — حدّد مستلمين في الجدولة ثم شغّلها.</td></tr>}
            {deliveries.map((d) => (
              <tr key={d.id} className="border-t">
                <td className="p-2">{d.recipientRef}</td><td>{d.channel === 'EMAIL' ? 'بريد' : 'داخل النظام'}</td><td>{d.format}</td>
                <td><span className={d.status === 'SENT' ? 'font-bold text-success' : d.status === 'FAILED' ? 'font-bold text-danger' : 'text-warning'}>{d.status === 'SENT' ? 'أُرسل' : d.status === 'FAILED' ? 'فشل' : 'بانتظار الإرسال'}</span></td>
                <td>{d.attempts}</td><td className="text-xs text-muted">{d.lastError ?? '—'}</td><td>{d.sentAt ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="p-3 text-[11px] text-muted">التسليم الداخلي يُثبت فورًا بحفظ النسخة للمستلم. البريد يُصفّى في الطابور لحين توفر ناقل SMTP في البيئة — حالته ومحاولاته موثقة هنا ولا يُدّعى إرساله قبل حدوثه.</p>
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
