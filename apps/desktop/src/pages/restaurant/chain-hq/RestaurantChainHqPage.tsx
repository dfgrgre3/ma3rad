import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Network, RefreshCw, Send, UploadCloud, AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  RestaurantChainHqService,
  type ChainEntityStatus,
  type RestaurantChainStatus,
  type SyncQueueStatus, type BranchConnectionStatus, type SyncConflictRow, type PolicyVersionRow,
  type ChangeRequestRow, type PublishWaveRow, type WaveVerification, type ComplianceReport,
} from '../../../services/domains/restaurant/RestaurantChainHqService';
import { FormField } from '../../../components/ui/FormField';

/** Central-server base URL (same resolution as the platform clients), portal appended. */
export function getChainPortalUrl(): string {
  let base = '';
  try {
    base = localStorage.getItem('central_server_url') || localStorage.getItem('VITE_CENTRAL_SERVER_URL') || '';
  } catch { /* ignore */ }
  if (!base) {
    const env = (import.meta as unknown as { env?: Record<string, string> })?.env;
    base = env?.VITE_CENTRAL_SERVER_URL || env?.CENTRAL_API_URL || '';
  }
  return `${(base || 'http://127.0.0.1:3001').replace(/\/$/, '')}/portal/`;
}

export const RestaurantChainHqPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const service = useMemo(() => new RestaurantChainHqService(), []);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<RestaurantChainStatus | null>(null);
  const [queue, setQueue] = useState<SyncQueueStatus | null>(null);
  const [connections, setConnections] = useState<BranchConnectionStatus[]>([]);
  const [conflicts, setConflicts] = useState<SyncConflictRow[]>([]);
  const [policyVersions, setPolicyVersions] = useState<PolicyVersionRow[]>([]);
  const [reqs, setReqs] = useState<ChangeRequestRow[]>([]);
  const [waves, setWaves] = useState<PublishWaveRow[]>([]);
  const [verification, setVerification] = useState<WaveVerification | null>(null);
  const [compliance, setCompliance] = useState<ComplianceReport | null>(null);
  const [permForm, setPermForm] = useState({ branchId: '', entityType: 'restaurant_menu_branch_price', canEditLocally: false, requiresApproval: true });
  const [waveForm, setWaveForm] = useState({ name: '', branchIds: [] as string[] });
  const [reqForm, setReqForm] = useState({ branchId: '', entityType: 'restaurant_menu_item', title: '', detail: '' });
  const canManage = can('restaurant.chain.manage');
  const act = async (fn: () => unknown, ok: string) => { setBusy(true); try { await fn(); toast.success(ok); load(); } catch (e) { toast.error('تعذرت العملية', e instanceof Error ? e.message : undefined); } finally { setBusy(false); } };

  const load = useCallback(() => {
    setLoading(true);
    try {
      setStatus(service.getStatus());
      try { setQueue(service.getSyncQueueStatus()); } catch { setQueue(null); }
      try { setConnections(service.getBranchConnections()); } catch { setConnections([]); }
      try { setConflicts(service.listConflicts()); } catch { setConflicts([]); }
      try { setPolicyVersions(service.getPolicyVersions()); } catch { setPolicyVersions([]); }
      try { setReqs(service.getChangeRequests()); } catch { setReqs([]); }
      try { setWaves(service.getPublishWaves()); } catch { setWaves([]); }
      try { setCompliance(service.getComplianceReport()); } catch { setCompliance(null); }
    } catch (e) {
      toast.error('تعذر تحميل حالة سلسلة المطاعم', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [service, toast]);

  useEffect(() => { load(); }, [load]);

  const publish = () => {
    if (!window.confirm('سيتم نشر المنيو والوصفات والإضافات وقوائم الأسعار الحالية إلى جميع فروع السلسلة عبر الخادم المركزي. متابعة؟')) return;
    setBusy(true);
    try {
      const result = service.publishMenu();
      const started = service.runSyncNow();
      toast.success(`تم نشر ${result.total} سجلًا إلى الفروع${result.products ? ` (منها ${result.products} منتجًا)` : ''}${started ? ' — بدأت المزامنة الآن' : ''}`);
      load();
    } catch (e) {
      toast.error('تعذر نشر بيانات السلسلة', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const publishWallet = () => {
    if (!window.confirm('سيتم نشر محفظة الولاء وبطاقات الهدايا الموحدة (الشرائح والأرصدة والحركات وبطاقات الهدايا وحركاتها) إلى جميع الفروع عبر الخادم المركزي، فتكون قابلة للاستخدام لحظيًا بين الفروع أثناء الاتصال. متابعة؟')) return;
    setBusy(true);
    try {
      const result = service.publishUnifiedWallet();
      const started = service.runSyncNow();
      toast.success(`نُشرت المحفظة الموحدة: ${result.total} سجلًا${started ? ' — بدأت المزامنة الآن' : ''}`);
      load();
    } catch (e) {
      toast.error('تعذر نشر المحفظة الموحدة', e instanceof Error ? e.message : undefined);
    } finally { setBusy(false); }
  };

  const syncNow = () => {
    try {
      const started = service.runSyncNow();
      if (started) toast.success('بدأت مزامنة الفروع الآن');
      else toast.error('المزامنة التلقائية غير متاحة في هذه الجلسة');
    } catch (e) {
      toast.error('تعذر بدء المزامنة', e instanceof Error ? e.message : undefined);
    }
  };

  const toggleEntity = (row: ChainEntityStatus) => {
    setBusy(true);
    try {
      service.setEntityPolicy(row.entityType, { enabled: !row.enabled });
      toast.success(`تم ${!row.enabled ? 'تفعيل' : 'تعطيل'} مزامنة: ${row.label}`);
      load();
    } catch (e) {
      toast.error('تعذر تحديث سياسة المزامنة', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const columns: DataTableColumn<ChainEntityStatus>[] = [
    { key: 'label', header: 'نوع البيانات', render: (r) => <span className="font-medium">{r.label}</span> },
    {
      key: 'enabled', header: 'الحالة', render: (r) => r.enabled
        ? <span className="inline-flex items-center gap-1 text-success"><CheckCircle2 size={14} /> مفعّلة</span>
        : <span className="inline-flex items-center gap-1 text-muted"><AlertTriangle size={14} /> معطلة</span>,
    },
    { key: 'localCount', header: 'سجلات محلية', render: (r) => String(r.localCount) },
    { key: 'publishedVersions', header: 'إصدارات منشورة', render: (r) => String(r.publishedVersions) },
    {
      key: 'actions', header: 'إجراء', render: (r) => (
        <Button
          size="sm"
          variant={r.enabled ? 'secondary' : 'primary'}
          disabled={!canManage || !status?.isHeadOffice || busy}
          title={!status?.isHeadOffice ? 'تغيير السياسات متاح من الجهاز المقرّ فقط' : undefined}
          onClick={() => toggleEntity(r)}
        >
          {r.enabled ? 'تعطيل' : 'تفعيل'}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="إدارة سلسلة المطاعم المركزية"
        description="نشر المنيو والفئات والإضافات ووصفات المكونات ومحطات المطبخ وقوائم الأسعار من جهاز المقرّ إلى جميع الفروع عبر الخادم المركزي، مع متابعة حالة كل نوع بيانات."
      />

      {status && !status.configured && (
        <Card className="border-warning/40 bg-warning/5 p-4">
          <div className="flex items-start gap-2 text-sm">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" />
            <div>
              <div className="font-bold">مزامنة الفروع غير مهيأة على هذا الجهاز</div>
              <div className="text-muted">
                اربط هذا الجهاز بالخادم المركزي من «مركز مزامنة الفروع والحسابات» حتى تصبح بيانات المطعم قابلة للنشر والاستلام بين الفروع.
                البيانات المحلية تعمل كالمعتاد دون مزامنة.
              </div>
            </div>
          </div>
        </Card>
      )}
      {status?.configured && !status.isHeadOffice && (
        <Card className="border-warning/40 bg-warning/5 p-4">
          <div className="flex items-start gap-2 text-sm">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" />
            <div>
              <div className="font-bold">هذا الجهاز فرع مستقبِل — النشر من المقرّ الرئيسي</div>
              <div className="text-muted">
                يستقبل هذا الجهاز تحديثات المنيو والوصفات والأسعار منشورةً من الجهاز المقرّ تلقائيًا. النشر وتغيير سياسات المزامنة متاحان من جهاز المقرّ فقط.
              </div>
            </div>
          </div>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="حالة الربط بالمركزي" value={loading ? '—' : status?.configured ? 'متصل' : 'غير مهيأ'} tone={status?.configured ? 'success' : 'warning'} />
        <StatCard label="دور هذا الجهاز" value={loading ? '—' : !status?.configured ? '—' : status.isHeadOffice ? 'المقرّ الرئيسي' : 'فرع'} tone="default" />
        <StatCard label="سجلات بيانات المطعم محليًا" value={loading ? '—' : String(status?.totals.localRows ?? 0)} tone="default" />
        <StatCard label="أحداث مزامنة معلقة / فاشلة" value={loading ? '—' : `${status?.totals.pending ?? 0} / ${status?.totals.failed ?? 0}`} tone={(status?.totals.failed ?? 0) > 0 ? 'danger' : 'default'} />
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" leadingIcon={<UploadCloud size={14} />} onClick={publish} disabled={busy || !canManage || !status?.configured || !status?.isHeadOffice}>
            نشر بيانات المنيو إلى الفروع
          </Button>
          <Button variant="secondary" leadingIcon={<UploadCloud size={14} />} onClick={publishWallet} disabled={busy || !canManage || !status?.configured}>
            نشر المحفظة الموحدة (ولاء وبطاقات هدايا)
          </Button>
          <Button variant="secondary" leadingIcon={<RefreshCw size={14} />} onClick={syncNow} disabled={busy || !status?.configured}>
            مزامنة الآن
          </Button>
          <Button variant="ghost" leadingIcon={<Send size={14} />} onClick={load} disabled={loading}>
            تحديث الحالة
          </Button>
          <Button
            variant="secondary"
            leadingIcon={<ExternalLink size={14} />}
            onClick={() => window.open(getChainPortalUrl(), '_blank')}
            title={getChainPortalUrl()}
          >
            فتح بوابة السلسلة في المتصفح
          </Button>
          {status && (
            <div className="mr-auto text-xs text-muted">
              آخر تحديث: {new Date(status.generatedAt).toLocaleTimeString('ar-EG')}
            </div>
          )}
        </div>
        <div className="mt-3 flex items-start gap-2 text-xs text-muted">
          <Network size={14} className="mt-0.5 shrink-0" />
          <span>
            النشر يرسل الصورة الحالية الكاملة (فئات، أصناف، إضافات ووصفاتها، محطات، أحجام، قنوات بيع، أسعار فروع،
            ظهور بالفروع، قوائم أسعار) والمنتجات المرتبطة بها. كما تُزامن المحفظة الموحدة عبر السلسلة:
            شرائح الولاء وأرصدة نقاط العملاء وحركاتها وبطاقات الهدايا وحركاتها، فتكون البطاقة/الرصيد قابلين
            للاستخدام في أي فرع فور اكتمال المزامنة أثناء الاتصال بالمركزي، وتُحفظ الأحداث في الطابور وتُرسل
            عند عودة الاتصال دون فقدان. تعديلات الفرع المحلية على بيانات المقرّ تصلها
            التحديثات المنشورة تلقائيًا عند اكتمال المزامنة. بوابة السلسلة (زر الفتح أعلاه) للعرض عن بُعد:
            ادخل إليها بمفتاح API الخاص بالمنشأة (pk_…) المُنشأ من ملف العميل ← تبويب «API العميل» في لوحة المنصة.
          </span>
        </div>
      </Card>

      <Card className="p-4">
        <div className="mb-3 font-bold">أنواع بيانات السلسلة وحالة مزامنتها</div>
        {loading ? <LoadingState /> : (
          <DataTable
            ariaLabel="أنواع بيانات سلسلة المطاعم"
            columns={columns}
            rows={status?.entities ?? []}
            rowKey={(r) => r.entityType}
            emptyTitle="لا توجد أنواع بيانات"
            emptyDescription="لم يتم العثور على أنواع بيانات مزامنة للمطعم."
          />
        )}
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 font-bold">فروع السلسلة المتاحة لهذا المستخدم</div>
          {loading ? <LoadingState /> : (
            <div className="flex flex-wrap gap-1.5">
              {(status?.branches ?? []).map((b) => (
                <span key={b.id} className="rounded-full border bg-surface-muted/40 px-3 py-1 text-xs font-medium">{b.name}</span>
              ))}
              {(status?.branches.length ?? 0) === 0 && <span className="text-sm text-muted">لا توجد فروع متاحة.</span>}
            </div>
          )}
        </Card>
        <Card className="p-4">
          <div className="mb-3 font-bold">آخر عمليات النشر</div>
          {loading ? <LoadingState /> : (status?.recentPublishes.length ?? 0) === 0 ? (
            <div className="text-sm text-muted">لا توجد عمليات نشر بعد من هذا الجهاز.</div>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {(status?.recentPublishes ?? []).map((p, i) => (
                <li key={i} className="flex items-center justify-between rounded border bg-surface-muted/40 px-3 py-1.5">
                  <span>{p.at ? new Date(p.at).toLocaleString('ar-EG') : '—'}</span>
                  <span className="text-muted">{p.total} سجلًا{p.products ? ` · ${p.products} منتجًا` : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2"><span className="font-bold">مراقبة طوابير المزامنة والتعارضات</span>
          {queue && <span className="text-xs text-muted">{queue.byStatus.map((s) => `${s.status}: ${s.count}`).join(' • ')}{queue.oldestPendingAgeMinutes !== null && ` — أقدم معلّقة منذ ${queue.oldestPendingAgeMinutes} دقيقة`}</span>}
          <Button size="sm" variant="secondary" disabled={!canManage || busy} onClick={() => act(() => service.retryFailedSync(), 'أُعيدت الأحداث الفاشلة للطابور')}>إعادة محاولة الفاشلة تلقائيًا</Button></div>
        {queue && queue.deadLetter.length > 0 && <p className="text-sm font-bold text-danger">{queue.deadLetter.length} حدث في صندوق الموتى — آخر خطأ: {queue.deadLetter[0].lastError ?? '—'}</p>}
        {conflicts.length === 0 ? <p className="text-sm text-muted">لا تعارضات مزامنة مفتوحة.</p> : (
          <ul className="space-y-1.5 text-sm">{conflicts.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-2 rounded border bg-warning/5 px-3 py-1.5">
              <span>{c.entityType} — {c.entityId} من فرع {c.sourceBranchId}: {c.reason}</span>
              <Button size="sm" variant="secondary" disabled={!canManage} onClick={() => act(() => service.resolveSyncConflict(c.id, 'KEEP_LOCAL'), 'حُل التعارض بالإبقاء على المحلي')}>إبقاء المحلي</Button>
              <Button size="sm" variant="secondary" disabled={!canManage} onClick={() => act(() => service.resolveSyncConflict(c.id, 'ACCEPT_REMOTE'), 'حُل التعارض بقبول الوارد')}>قبول الوارد</Button>
            </li>))}</ul>
        )}
      </Card>

      <Card className="p-4">
        <div className="mb-3 font-bold">آخر اتصال لكل فرع</div>
        <DataTable ariaLabel="اتصال الفروع" columns={[
          { key: 'b', header: 'الفرع', render: (r: BranchConnectionStatus) => <span className="font-medium">{r.branchName}</span> },
          { key: 'd', header: 'الجهاز', render: (r: BranchConnectionStatus) => r.deviceId ? `${r.deviceName ?? r.deviceId} (${r.status})` : <span className="text-warning">لا جهاز مسجل</span> },
          { key: 'lc', header: 'آخر اتصال', render: (r: BranchConnectionStatus) => r.lastContactAt ?? '—' },
          { key: 'ls', header: 'آخر مزامنة', render: (r: BranchConnectionStatus) => r.lastSyncAt ?? '—' },
        ]} rows={connections} rowKey={(r) => r.branchId} emptyTitle="لا فروع" emptyDescription="" />
      </Card>

      <Card className="space-y-4 p-4">
        <div className="font-bold">النشر على مراحل (موجات) والتحقق من الوصول والتطبيق</div>
        {canManage && <div className="flex flex-wrap items-end gap-2">
          <FormField label="اسم الموجة"><input className="rounded-lg border bg-surface px-3 py-2 text-sm" value={waveForm.name} onChange={(e) => setWaveForm({ ...waveForm, name: e.target.value })} /></FormField>
          <FormField label="الفروع المستهدفة"><span className="flex flex-wrap gap-1">{(status?.branches ?? []).map((b) => (
            <label key={b.id} className="flex items-center gap-1 text-xs"><input type="checkbox" checked={waveForm.branchIds.includes(b.id)} onChange={(e) => setWaveForm({ ...waveForm, branchIds: e.target.checked ? [...waveForm.branchIds, b.id] : waveForm.branchIds.filter((x) => x !== b.id) })} />{b.name}</label>))}</span></FormField>
          <Button size="sm" variant="primary" disabled={busy || !waveForm.name.trim() || !waveForm.branchIds.length} onClick={() => act(() => service.createPublishWave(waveForm), 'أُنشئت الموجة')}>إنشاء موجة</Button>
        </div>}
        <ul className="space-y-1.5 text-sm">{waves.map((w) => (
          <li key={w.id} className="flex flex-wrap items-center gap-2 rounded border bg-surface-muted/40 px-3 py-1.5">
            <span><b>{w.name}</b> — {w.status} • {w.branchIds.length} فرع{w.publishedAt ? ` • نُشرت ${w.publishedAt}` : ''}</span>
            {canManage && w.status === 'DRAFT' && <Button size="sm" variant="primary" disabled={busy} onClick={() => act(() => service.publishWave(w.id), 'نُشرت الموجة')}>نشر الموجة</Button>}
            <Button size="sm" variant="secondary" onClick={() => { try { setVerification(service.getWaveVerification(w.id)); } catch (e) { toast.error('تعذر التحقق', e instanceof Error ? e.message : undefined); } }}>التحقق من الاستلام</Button>
          </li>))}{!waves.length && <li className="text-muted">لا موجات نشر بعد.</li>}</ul>
        {verification && <div className="text-sm"><b>تحقق موجة «{verification.wave.name}»:</b> {verification.complete ? <span className="text-success">اكتملت لجميع الفروع</span> : <span className="text-warning">لم تستلم بعد: {verification.missingBranchIds.join('، ') || '—'}</span>}
          <ul className="mt-1 list-disc ps-5">{verification.branches.map((b) => <li key={b.branchId}>{b.branchName} — {b.received ? `استُلمت (${b.source === 'DEVICE_SYNC' ? 'مزامنة جهاز' : 'تأكيد يدوي'} ${b.receivedAt ?? ''})` : 'بانتظار الاستلام'} {canManage && !b.received && <Button size="sm" variant="secondary" onClick={() => act(() => service.markWaveBranchReceived(verification.wave.id, b.branchId), 'سُجل الاستلام')}>تسجيل استلام يدوي</Button>}</li>)}</ul></div>}
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="space-y-3 p-4">
          <div className="font-bold">إصدارات السياسات والرجوع للإصدار السابق</div>
          <ul className="space-y-1.5 text-sm">{policyVersions.slice(0, 10).map((v) => (
            <li key={v.id} className="flex flex-wrap items-center gap-2 rounded border bg-surface-muted/40 px-3 py-1.5">
              <span>{v.entityType} — {v.createdAt}{v.note ? ` (${v.note})` : ''}</span>
              {canManage && <Button size="sm" variant="secondary" disabled={busy} onClick={() => act(() => service.rollbackPolicy(v.entityType, v.id), 'تم الرجوع للإصدار السابق')}>رجوع لهذا الإصدار</Button>}
            </li>))}{!policyVersions.length && <li className="text-muted">لا إصدارات سياسات محفوظة بعد — تُحفظ تلقائيًا قبل كل تعديل.</li>}</ul>
        </Card>
        <Card className="space-y-3 p-4">
          <div className="font-bold">صلاحيات التعديل المحلي وطلبات الاعتماد</div>
          {canManage && <div className="flex flex-wrap items-end gap-2">
            <FormField label="الفرع"><select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={permForm.branchId} onChange={(e) => setPermForm({ ...permForm, branchId: e.target.value })}><option value="">اختر…</option>{(status?.branches ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></FormField>
            <FormField label="نوع البيانات"><select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={permForm.entityType} onChange={(e) => setPermForm({ ...permForm, entityType: e.target.value })}>{(status?.entities ?? []).map((e) => <option key={e.entityType} value={e.entityType}>{e.label}</option>)}</select></FormField>
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={permForm.canEditLocally} onChange={(e) => setPermForm({ ...permForm, canEditLocally: e.target.checked })} />يسمح بالتعديل محليًا</label>
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={permForm.requiresApproval} onChange={(e) => setPermForm({ ...permForm, requiresApproval: e.target.checked })} />يتطلب اعتماد المقر</label>
            <Button size="sm" variant="primary" disabled={busy || !permForm.branchId} onClick={() => act(() => service.setLocalPermission(permForm), 'حُفظت الصلاحية')}>حفظ</Button>
          </div>}
          <div className="flex flex-wrap items-end gap-2">
            <FormField label="طلب تعديل محلي — الفرع"><select className="rounded-lg border bg-surface px-3 py-2 text-sm" value={reqForm.branchId} onChange={(e) => setReqForm({ ...reqForm, branchId: e.target.value })}><option value="">اختر…</option>{(status?.branches ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></FormField>
            <FormField label="العنوان"><input className="rounded-lg border bg-surface px-3 py-2 text-sm" value={reqForm.title} onChange={(e) => setReqForm({ ...reqForm, title: e.target.value })} /></FormField>
            <Button size="sm" variant="secondary" disabled={busy || !reqForm.branchId || !reqForm.title.trim()} onClick={() => act(() => service.submitChangeRequest({ branchId: reqForm.branchId, entityType: reqForm.entityType, title: reqForm.title, detail: reqForm.detail || undefined }), 'أُرسل الطلب')}>إرسال طلب</Button>
          </div>
          <ul className="space-y-1.5 text-sm">{reqs.slice(0, 10).map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 rounded border bg-surface-muted/40 px-3 py-1.5">
              <span>{r.title} — {r.branchId} ({r.status})</span>
              {canManage && r.status === 'PENDING' && <><Button size="sm" variant="secondary" disabled={busy} onClick={() => act(() => service.decideChangeRequest(r.id, 'APPROVED'), 'اعتُمد الطلب')}>اعتماد</Button><Button size="sm" variant="secondary" disabled={busy} onClick={() => act(() => service.decideChangeRequest(r.id, 'REJECTED'), 'رُفض الطلب')}>رفض</Button></>}
            </li>))}{!reqs.length && <li className="text-muted">لا طلبات تعديل محلي.</li>}</ul>
        </Card>
      </div>

      <Card className="p-4">
        <div className="mb-3 font-bold">تقرير الالتزام بالمعايير المركزية واختلافات الفروع{compliance && <span className="text-xs text-muted"> ({compliance.entitiesManagedByHq} من {compliance.entitiesTotal} نوع بيانات مُدار مركزيًا)</span>}</div>
        <DataTable ariaLabel="الالتزام المركزي" columns={[
          { key: 'b', header: 'الفرع', render: (r: ComplianceReport['branches'][number]) => <span className="font-medium">{r.branchName}</span> },
          { key: 'bp', header: 'أسعار فروع محلية', render: (r: ComplianceReport['branches'][number]) => r.branchPriceOverrides },
          { key: 'pl', header: 'قوائم أسعار', render: (r: ComplianceReport['branches'][number]) => r.priceLists },
          { key: 'h', header: 'أصناف مخفية محليًا', render: (r: ComplianceReport['branches'][number]) => r.hiddenItems },
          { key: 'p', header: 'طلبات معلقة', render: (r: ComplianceReport['branches'][number]) => r.pendingChangeRequests },
          { key: 'v', header: 'مخالفات', render: (r: ComplianceReport['branches'][number]) => r.violations.length ? <span className="font-bold text-danger">{r.violations.join(' • ')}</span> : <span className="text-success">ملتزم</span> },
        ]} rows={compliance?.branches ?? []} rowKey={(r) => r.branchId} emptyTitle="لا بيانات" emptyDescription="" />
        <div className="mt-3 flex flex-wrap gap-2 text-sm"><b>تقارير موحدة:</b>{service.getUnifiedReportLinks().map((l) => <a key={l.path} href={l.path} title={l.description} className="rounded-full border bg-surface-muted/40 px-3 py-1 text-xs font-medium">{l.label}</a>)}</div>
      </Card>
    </div>
  );
};
