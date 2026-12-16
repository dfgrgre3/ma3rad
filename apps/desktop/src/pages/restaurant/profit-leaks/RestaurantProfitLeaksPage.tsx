import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, CheckCircle2, XCircle, Play, Settings2, FolderOpen, Paperclip } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { FormField } from '../../../components/ui/FormField';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { localDateString } from '../../../utils/shared/date';
import {
  LEAK_KIND_ROOT_CAUSE_SUGGESTION, LEAK_ROOT_CAUSE_LABEL, RestaurantProfitLeakService,
  type LeakCase, type LeakEffectiveness, type LeakEffectivenessReport, type LeakKind, type LeakRootCause, type LeakStatus, type LeakSummary, type LeakThresholds, type ProfitLeakAlert,
} from '../../../services/domains/restaurant/RestaurantProfitLeakService';
import { createRoutedRestaurantProfitLeakService } from '../../../services/domains/restaurant/restaurantOpsLanOps';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';

const KIND_LABEL: Record<LeakKind, string> = {
  CONSUMPTION_VARIANCE: 'انحراف استهلاك',
  UNUSUAL_WASTE: 'هالك غير معتاد',
  SUSPICIOUS_DISCOUNT: 'خصم مشبوه',
  SUSPICIOUS_RETURN: 'مرتجع مشبوه',
  MISSING_CONSUMPTION: 'خصم وصفة مفقود',
  CASH_DIFFERENCE: 'فرق صندوق',
  FREQUENT_CANCELLATIONS: 'إلغاءات متكررة',
  BELOW_COST_PRICE: 'بيع دون التكلفة',
  OVER_CONTRACT_PURCHASE: 'شراء فوق العقد',
};
const STATUS_LABEL: Record<LeakStatus, string> = {
  OPEN: 'مفتوح', ACKNOWLEDGED: 'قيد المعالجة', RESOLVED: 'معالج', DISMISSED: 'مستبعد',
};
const STATUS_CLASS: Record<LeakStatus, string> = {
  OPEN: 'bg-warning-soft text-warning',
  ACKNOWLEDGED: 'bg-primary/10 text-primary',
  RESOLVED: 'bg-success-soft text-success',
  DISMISSED: 'bg-muted/40 text-muted',
};
const SEVERITY_CLASS: Record<string, string> = {
  CRITICAL: 'bg-danger-soft text-danger', WARNING: 'bg-warning-soft text-warning', INFO: 'bg-muted/40 text-muted',
};
const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

export const RestaurantProfitLeaksPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canManage = can('restaurant.leaks.manage');
  const service = useMemo(() => createRoutedRestaurantProfitLeakService(), []);

  const [loading, setLoading] = useState(true);
  const [alerts, setAlerts] = useState<ProfitLeakAlert[]>([]);
  const [summary, setSummary] = useState<LeakSummary | null>(null);
  const [effectiveness, setEffectiveness] = useState<LeakEffectivenessReport | null>(null);
  const [caseEffectiveness, setCaseEffectiveness] = useState<LeakEffectiveness | null>(null);
  const [filters, setFilters] = useState({ kind: '' as LeakKind | '', status: '' as LeakStatus | '', dateFrom: '', dateTo: '', search: '' });
  const [period, setPeriod] = useState({ from: '', to: '' });
  const [thresholds, setThresholds] = useState<LeakThresholds | null>(null);
  const [thresholdsOpen, setThresholdsOpen] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [caseView, setCaseView] = useState<{ alert: ProfitLeakAlert; data: LeakCase } | null>(null);
  const [users, setUsers] = useState<Array<{ id: string; fullName: string }>>([]);
  const [caseForm, setCaseForm] = useState({ assignee: '', note: '', findings: '', decision: '', rootCause: '', file: null as { data: string; name: string } | null });

  const openCase = (alert: ProfitLeakAlert) => {
    try {
      setUsers(service.getAssignableUsers());
      setCaseView({ alert, data: service.getCase(alert.id) });
      setCaseForm({ assignee: '', note: '', findings: '', decision: '', rootCause: alert.rootCause ?? LEAK_KIND_ROOT_CAUSE_SUGGESTION[alert.kind], file: null });
      try { setCaseEffectiveness(service.measureEffectiveness(alert.id)); } catch { setCaseEffectiveness(null); }
    } catch (e) { toast.error('تعذر فتح ملف الحالة', e instanceof Error ? e.message : undefined); }
  };
  const caseAction = async (run: () => Promise<unknown>, ok: string) => {
    if (!caseView) return;
    try {
      await run(); toast.success(ok); load();
      setCaseView({ alert: caseView.alert, data: service.getCase(caseView.alert.id) });
      setCaseForm((f) => ({ ...f, note: '', findings: '', decision: '', file: null }));
      try { setCaseEffectiveness(service.measureEffectiveness(caseView.alert.id)); } catch { /* effectiveness optional */ }
    } catch (e) { toast.error('تعذر تنفيذ الإجراء', e instanceof Error ? e.message : undefined); }
  };
  const pickFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCaseForm((f) => ({ ...f, file: { data: String(reader.result), name: file.name } }));
    reader.readAsDataURL(file);
  };

  const load = useCallback(() => {
    setLoading(true);
    try {
      setAlerts(service.getAlerts({
        kind: filters.kind || undefined, status: filters.status || undefined,
        dateFrom: filters.dateFrom || undefined, dateTo: filters.dateTo || undefined,
        search: filters.search || undefined,
      }));
      const s = service.getSummary(filters.dateFrom || undefined, filters.dateTo || undefined);
      setSummary(s);
      try { setEffectiveness(service.getEffectivenessReport(filters.dateFrom || undefined, filters.dateTo || undefined)); } catch { setEffectiveness(null); }
      setThresholds(service.getThresholds());
    } catch (e) {
      toast.error('تعذر تحميل تنبيهات التسريب', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [service, filters.kind, filters.status, filters.dateFrom, filters.dateTo, filters.search, toast]);

  useEffect(() => { load(); }, [load]);

  const detect = async () => {
    setDetecting(true);
    try {
      const result = await service.runDetection(period.from || undefined, period.to || undefined);
      toast.success(`اكتمل الفحص: ${result.scanned} سجلاً، ${result.created} تنبيه جديد`);
      load();
    } catch (e) {
      toast.error('تعذر تشغيل الفحص', e instanceof Error ? e.message : undefined);
    } finally {
      setDetecting(false);
    }
  };

  const changeStatus = async (row: ProfitLeakAlert, status: LeakStatus) => {
    try {
      await service.updateStatus(row.id, status);
      toast.success('تم تحديث حالة التنبيه');
      load();
    } catch (e) {
      toast.error('تعذر تحديث التنبيه', e instanceof Error ? e.message : undefined);
    }
  };

  const saveThresholds = async () => {
    if (!thresholds) return;
    try {
      setThresholds(await service.setThresholds(thresholds));
      setThresholdsOpen(false);
      toast.success('تم حفظ عتبات الكشف');
    } catch (e) {
      toast.error('تعذر حفظ العتبات', e instanceof Error ? e.message : undefined);
    }
  };

  const exportColumns = [
    { key: 'number', label: 'رقم التنبيه' }, { key: 'kind', label: 'النوع' }, { key: 'severity', label: 'الخطورة' },
    { key: 'branch', label: 'الفرع' }, { key: 'employee', label: 'الموظف المرتبط' }, { key: 'supplier', label: 'المورد' },
    { key: 'amount', label: 'القيمة', type: 'number' as const }, { key: 'status', label: 'الحالة' },
    { key: 'rootCause', label: 'السبب الجذري' }, { key: 'createdAt', label: 'تاريخ الإنشاء' }, { key: 'resolvedAt', label: 'تاريخ الإغلاق' },
  ];
  const exportRows = (list: ProfitLeakAlert[]) => list.map((r) => ({
    number: r.alertNumber, kind: KIND_LABEL[r.kind], severity: r.severity, branch: r.branchId ?? '',
    employee: r.employeeId ?? '', supplier: r.supplierId ?? '', amount: r.currencyAmount,
    status: STATUS_LABEL[r.status], rootCause: r.rootCause ? LEAK_ROOT_CAUSE_LABEL[r.rootCause] : '',
    createdAt: r.createdAt, resolvedAt: r.resolvedAt ?? '',
  }));

  const columns: DataTableColumn<ProfitLeakAlert>[] = [
    { key: 'number', header: 'رقم التنبيه', render: (r) => <span className="font-mono text-xs">{r.alertNumber}</span> },
    { key: 'kind', header: 'النوع', render: (r) => <span className="font-medium">{KIND_LABEL[r.kind]}</span> },
    { key: 'severity', header: 'الخطورة', render: (r) => <span className={`rounded px-2 py-0.5 text-xs ${SEVERITY_CLASS[r.severity]}`}>{r.severity === 'CRITICAL' ? 'حرجة' : r.severity === 'WARNING' ? 'تحذير' : 'معلومة'}</span> },
    { key: 'title', header: 'الوصف', render: (r) => <div><div>{r.title}</div><div className="text-xs text-muted">{r.details}</div></div> },
    { key: 'variance', header: 'الانحراف', render: (r) => r.variancePct ? <span className={Math.abs(r.variancePct) >= r.thresholdValue ? 'font-bold text-danger' : ''}>{currency.format(r.variancePct)}%</span> : '—' },
    { key: 'amount', header: 'القيمة المقدّرة', render: (r) => currency.format(r.currencyAmount) },
    { key: 'status', header: 'الحالة', render: (r) => <span className={`rounded px-2 py-0.5 text-xs ${STATUS_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}</span> },
    { key: 'actions', header: '', render: (r) => canManage ? (
      <div className="flex gap-1">
        <Button size="sm" variant="ghost" iconOnly title="ملف التحقيق" leadingIcon={<FolderOpen size={14} />} onClick={() => openCase(r)} />
        {r.status === 'OPEN' && <Button size="sm" variant="secondary" onClick={() => changeStatus(r, 'ACKNOWLEDGED')}>استلام</Button>}
        {(r.status === 'OPEN' || r.status === 'ACKNOWLEDGED') && <>
          <Button size="sm" variant="primary" leadingIcon={<CheckCircle2 size={12} />} onClick={() => changeStatus(r, 'RESOLVED')}>معالج</Button>
          <Button size="sm" variant="ghost" leadingIcon={<XCircle size={12} />} onClick={() => changeStatus(r, 'DISMISSED')}>استبعاد</Button>
        </>}
      </div>
    ) : null },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="كاشف تسريب الأرباح"
        description="يقارن الاستهلاك النظري بالفعلي، ويكشف الهالك غير المعتاد والخصومات والمرتجعات المشبوهة — وكل كشف موثّق في سجل لا يمكن التلاعب به."
        actions={<RestaurantExportBar title="تنبيهات تسريب الأرباح" fileName="restaurant-profit-leaks" columns={exportColumns} rows={exportRows(alerts)} />}
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="تنبيهات مفتوحة" value={loading ? '—' : String(summary?.openCount ?? 0)} tone="warning" />
        <StatCard label="تنبيهات حرجة" value={loading ? '—' : String(summary?.criticalCount ?? 0)} tone="danger" />
        <StatCard label="الخسارة المقدّرة" value={loading ? '—' : currency.format(summary?.estimatedLoss ?? 0)} tone="danger" />
        <StatCard label="إجمالي التنبيهات" value={loading ? '—' : String(alerts.length)} tone="default" />
        <StatCard label="قيمة مُستردة/متجنبة (صافي)" value={loading ? '—' : currency.format(effectiveness?.netAvoidedValue ?? summary?.recoveredValue ?? 0)} icon={undefined} hint={effectiveness ? `إجمالي المعالج ${currency.format(effectiveness.recoveredValue)} — عاد منه ${currency.format(effectiveness.recurrenceValue)}` : undefined} />
        <StatCard label="نسبة الحل" value={loading ? '—' : `${summary?.resolutionRatePct ?? 0}%`} hint={summary?.avgResolutionDays != null ? `متوسط زمن الإغلاق ${summary.avgResolutionDays} يوم (${summary.resolvedCount}/${summary.resolvedCount + summary.dismissedCount + summary.openCount})` : undefined} />
        <StatCard label="خسارة مفتوحة حالية" value={loading ? '—' : currency.format(summary?.openLossValue ?? 0)} tone="warning" />
      </div>

      {effectiveness && effectiveness.byRootCause.length > 0 && (
        <Card className="space-y-2 p-3">
          <div className="text-sm font-semibold">الأسباب الجذرية للقضايا المعالجة</div>
          <div className="flex flex-wrap gap-2 text-xs">
            {effectiveness.byRootCause.map((r) => (
              <span key={r.rootCause} className="rounded-full bg-surface-muted px-2 py-1">
                {LEAK_ROOT_CAUSE_LABEL[r.rootCause]}: <b>{currency.format(r.value)}</b> ({r.count})
              </span>
            ))}
          </div>
          {effectiveness.byKind.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-muted"><th className="p-1 text-start">النوع</th><th className="p-1 text-start">معالج</th><th className="p-1 text-start">مسترد</th><th className="p-1 text-start">تكرار بعد الإغلاق</th><th className="p-1 text-start">الصافي</th></tr></thead>
                <tbody>
                  {effectiveness.byKind.map((k) => (
                    <tr key={k.kind} className="border-t">
                      <td className="p-1">{KIND_LABEL[k.kind]}</td><td className="p-1">{k.resolved}</td>
                      <td className="p-1">{currency.format(k.recovered)}</td><td className="p-1">{currency.format(k.recurrence)}</td>
                      <td className="p-1 font-semibold">{currency.format(k.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <div><FormField label="من تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.from} onChange={(e) => setPeriod({ ...period, from: e.target.value })} /></FormField></div>
          <div><FormField label="إلى تاريخ"><input type="date" className="rounded-lg border bg-surface px-3 py-2 text-sm" value={period.to} onChange={(e) => setPeriod({ ...period, to: e.target.value })} /></FormField></div>
          {canManage && <Button variant="primary" leadingIcon={<Play size={14} />} disabled={detecting} onClick={detect}>
            {detecting ? 'جارٍ الفحص…' : 'تشغيل الفحص'}
          </Button>}
          {canManage && <Button variant="secondary" leadingIcon={<Settings2 size={14} />} onClick={() => setThresholdsOpen(true)}>العتبات</Button>}
          <div className="mr-auto text-xs text-muted">افتراضي: آخر 30 يوم ({localDateString()})</div>
        </div>

        <div className="mb-3 flex flex-wrap items-end gap-3 border-t pt-3">
          <div className="min-w-[180px] flex-1">
            <FormField label="بحث في التنبيهات">
              <div className="flex items-center gap-2 rounded-lg border px-2">
                <Search size={14} />
                <input className="w-full bg-transparent py-2 text-sm outline-none" placeholder="رقم، عنوان، أو تفاصيل"
                  value={filters.search}
                  onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
              </div>
            </FormField>
          </div>
          <div>
            <FormField label="النوع">
              <select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={filters.kind} onChange={(e) => setFilters({ ...filters, kind: e.target.value as LeakKind | '' })}>
                <option value="">الكل</option>
                {(Object.keys(KIND_LABEL) as LeakKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </FormField>
          </div>
          <div>
            <FormField label="الحالة">
              <select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value as LeakStatus | '' })}>
                <option value="">الكل</option>
                {(Object.keys(STATUS_LABEL) as LeakStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            </FormField>
          </div>
          <Button variant="secondary" leadingIcon={<RefreshCw size={14} />} onClick={load}>تحديث</Button>
        </div>

        {loading ? <LoadingState /> : (
          <DataTable
            ariaLabel="تنبيهات تسريب الأرباح"
            columns={columns}
            rows={alerts}
            rowKey={(r) => r.id}
            emptyTitle="لا توجد تنبيهات"
            emptyDescription="لم يُكتشف أي تسريب في الفترة المحددة، أو لم يُشغّل الفحص بعد."
          />
        )}
      </Card>

      <Modal open={!!caseView} onClose={() => setCaseView(null)} title={`ملف التحقيق — ${caseView?.alert.alertNumber ?? ''}`} size="lg"
        footer={<Button variant="secondary" onClick={() => setCaseView(null)}>إغلاق</Button>}>
        {caseView && (() => {
          const closed = caseView.alert.status === 'RESOLVED' || caseView.alert.status === 'DISMISSED';
          const inputCls = 'w-full rounded-lg border bg-surface px-3 py-2 text-sm';
          return (
            <div className="space-y-3 text-sm">
              <div className="rounded-lg border bg-surface-muted/40 p-3">
                <div className="font-bold">{caseView.alert.title}</div>
                <div className="text-xs text-muted">{caseView.alert.details}</div>
                <div className="mt-1 text-xs">المسؤول الحالي: <b>{caseView.data.assigneeName ?? 'غير معيّن'}</b>{caseView.data.closurePending && <span className="mr-2 rounded bg-warning-soft px-2 py-0.5 text-warning">طلب إغلاق بانتظار الاعتماد</span>}</div>
                <div className="mt-1 grid grid-cols-2 gap-1 text-xs md:grid-cols-4">
                  <span>الفرع: <b>{caseView.alert.branchId ?? '—'}</b></span>
                  <span>الموظف المرتبط: <b>{caseView.alert.employeeId ?? '—'}</b></span>
                  <span>المورد: <b>{caseView.alert.supplierId ?? '—'}</b></span>
                  <span>السبب الجذري: <b>{caseView.alert.rootCause ? LEAK_ROOT_CAUSE_LABEL[caseView.alert.rootCause] : 'غير محدد'}</b></span>
                </div>
                {caseEffectiveness && caseEffectiveness.resolvedAt && (
                  <div className="mt-2 rounded-lg bg-surface p-2 text-xs">
                    <b>أثر الإجراء التصحيحي:</b>{' '}
                    {caseEffectiveness.verdict === 'IMPROVED' && <span className="font-bold text-success">تحسّن {caseEffectiveness.improvementPct}%</span>}
                    {caseEffectiveness.verdict === 'WORSENED' && <span className="font-bold text-danger">تفاقم {caseEffectiveness.improvementPct}%</span>}
                    {caseEffectiveness.verdict === 'UNCHANGED' && <span>لم يتغير جوهرياً ({caseEffectiveness.improvementPct}%)</span>}
                    {` — قبل ${currency.format(caseEffectiveness.beforeValue)}، بعد ${currency.format(caseEffectiveness.afterValue)} (ملاحظة ${caseEffectiveness.daysObserved} يوم، تكرارات ${caseEffectiveness.recurrenceAlerts} بقيمة ${currency.format(caseEffectiveness.recurrenceValue)})`}
                  </div>
                )}
              </div>
              <div className="max-h-56 space-y-2 overflow-auto">
                {caseView.data.events.length === 0 ? <div className="text-muted">لا توجد إجراءات بعد.</div> : caseView.data.events.map((e) => (
                  <div key={e.id} className="rounded border p-2">
                    <div className="flex justify-between text-xs text-muted"><span>{({ ASSIGN: 'تعيين', NOTE: 'ملاحظة', EVIDENCE: 'دليل', CLOSE_REQUEST: 'طلب إغلاق', CLOSE_APPROVED: 'اعتماد الإغلاق', CLOSE_REJECTED: 'رفض الإغلاق' } as const)[e.eventType]} · {e.actorName ?? '—'}</span><span>{new Date(e.createdAt).toLocaleString('ar-EG')}</span></div>
                    {e.eventType === 'ASSIGN' && <div>إلى: {e.assigneeName}</div>}
                    {e.body && <div>{e.body}</div>}
                    {e.attachment && <a className="flex items-center gap-1 text-xs text-primary" href={e.attachment} download={e.attachmentName ?? 'evidence'}><Paperclip size={12} /> {e.attachmentName}</a>}
                  </div>
                ))}
              </div>
              {!closed && (
                <>
                  <div className="flex items-end gap-2">
                    <div className="flex-1"><FormField label="تعيين مسؤول"><select className={inputCls} value={caseForm.assignee} onChange={(e) => setCaseForm({ ...caseForm, assignee: e.target.value })}><option value="">اختر…</option>{users.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}</select></FormField></div>
                    <Button variant="secondary" disabled={!caseForm.assignee} onClick={() => caseAction(() => service.assign(caseView.alert.id, caseForm.assignee), 'تم التعيين')}>تعيين</Button>
                  </div>
                  <FormField label="ملاحظة / دليل"><input className={inputCls} value={caseForm.note} onChange={(e) => setCaseForm({ ...caseForm, note: e.target.value })} /></FormField>
                  <div className="flex items-center gap-2">
                    <input type="file" onChange={(e) => pickFile(e.target.files?.[0])} />
                    <Button variant="secondary" disabled={!caseForm.note.trim() && !caseForm.file} onClick={() => caseAction(() => service.addNote(caseView.alert.id, caseForm.note, caseForm.file), 'تمت الإضافة')}>إضافة</Button>
                  </div>
                  {caseView.data.closurePending ? (
                    <div className="space-y-2 rounded-lg border p-2">
                      <FormField label="ملاحظة القرار (إلزامية عند الرفض)"><input className={inputCls} value={caseForm.decision} onChange={(e) => setCaseForm({ ...caseForm, decision: e.target.value })} /></FormField>
                      <div className="flex gap-2">
                        <Button variant="primary" onClick={() => caseAction(() => service.decideClosure(caseView.alert.id, true, caseForm.decision), 'أُغلقت الحالة')}>اعتماد الإغلاق</Button>
                        <Button variant="ghost" onClick={() => caseAction(() => service.decideClosure(caseView.alert.id, false, caseForm.decision), 'أُعيدت للتحقيق')}>رفض</Button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      <FormField label="السبب الجذري" hint={`المقترح حسب نوع التسريب: ${LEAK_ROOT_CAUSE_LABEL[LEAK_KIND_ROOT_CAUSE_SUGGESTION[caseView.alert.kind]]}`}>
                        <select className={inputCls} value={caseForm.rootCause} onChange={(e) => setCaseForm({ ...caseForm, rootCause: e.target.value })}>
                          <option value="">اختر السبب الجذري…</option>
                          {(Object.keys(LEAK_ROOT_CAUSE_LABEL) as LeakRootCause[]).map((rc) => <option key={rc} value={rc}>{LEAK_ROOT_CAUSE_LABEL[rc]}</option>)}
                        </select>
                      </FormField>
                      <div className="flex items-end gap-2">
                        <div className="flex-1"><FormField label="نتيجة التحقيق والإجراء التصحيحي (لطلب الإغلاق)"><input className={inputCls} value={caseForm.findings} onChange={(e) => setCaseForm({ ...caseForm, findings: e.target.value })} /></FormField></div>
                        <Button variant="primary" disabled={!caseForm.findings.trim()} onClick={() => caseAction(() => service.requestClosure(caseView.alert.id, caseForm.findings, (caseForm.rootCause || undefined) as LeakRootCause | undefined), 'أُرسل طلب الإغلاق للاعتماد')}>طلب إغلاق</Button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          );
        })()}
      </Modal>

      <Modal open={thresholdsOpen} onClose={() => setThresholdsOpen(false)} title="عتبات كشف التسريب" size="md">
        {thresholds && <div className="space-y-3">
          <FormField label="انحراف الاستهلاك المسموح (%)"><input type="number" min={0} step={0.5} className="w-full rounded-lg border px-3 py-2" value={thresholds.consumptionVariancePct} onChange={(e) => setThresholds({ ...thresholds, consumptionVariancePct: Number(e.target.value) })} /></FormField>
          <FormField label="نسبة الهالك القصوى من المبيعات (%)"><input type="number" min={0} step={0.5} className="w-full rounded-lg border px-3 py-2" value={thresholds.wasteValuePct} onChange={(e) => setThresholds({ ...thresholds, wasteValuePct: Number(e.target.value) })} /></FormField>
          <FormField label="الخصم المشبوه من قيمة الطلب (%)"><input type="number" min={0} step={1} className="w-full rounded-lg border px-3 py-2" value={thresholds.discountPct} onChange={(e) => setThresholds({ ...thresholds, discountPct: Number(e.target.value) })} /></FormField>
          <FormField label="المرتجع المشبوه بعد (ساعة)"><input type="number" min={0} step={1} className="w-full rounded-lg border px-3 py-2" value={thresholds.returnAfterHours} onChange={(e) => setThresholds({ ...thresholds, returnAfterHours: Number(e.target.value) })} /></FormField>
          <FormField label="فرق الصندوق المسموح (قيمة)"><input type="number" min={0} step={1} className="w-full rounded-lg border px-3 py-2" value={thresholds.cashDifferenceAmount} onChange={(e) => setThresholds({ ...thresholds, cashDifferenceAmount: Number(e.target.value) })} /></FormField>
          <FormField label="الإلغاءات المشبوهة لكل موظف (عدد)"><input type="number" min={1} step={1} className="w-full rounded-lg border px-3 py-2" value={thresholds.cancellationsPerUser} onChange={(e) => setThresholds({ ...thresholds, cancellationsPerUser: Number(e.target.value) })} /></FormField>
          <FormField label="أقل قيمة تنبيه"><input type="number" min={0} step={1} className="w-full rounded-lg border px-3 py-2" value={thresholds.minAlertAmount} onChange={(e) => setThresholds({ ...thresholds, minAlertAmount: Number(e.target.value) })} /></FormField>
          <FormField label="السماح بالبيع دون التكلفة (%)"><input type="number" min={0} step={0.5} className="w-full rounded-lg border px-3 py-2" value={thresholds.belowCostTolerancePct} onChange={(e) => setThresholds({ ...thresholds, belowCostTolerancePct: Number(e.target.value) })} /></FormField>
          <FormField label="تجاوز سعر العقد المسموح (%)"><input type="number" min={0} step={0.5} className="w-full rounded-lg border px-3 py-2" value={thresholds.contractPriceTolerancePct} onChange={(e) => setThresholds({ ...thresholds, contractPriceTolerancePct: Number(e.target.value) })} /></FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setThresholdsOpen(false)}>إلغاء</Button>
            <Button variant="primary" onClick={saveThresholds}>حفظ</Button>
          </div>
        </div>}
      </Modal>
    </div>
  );
};
