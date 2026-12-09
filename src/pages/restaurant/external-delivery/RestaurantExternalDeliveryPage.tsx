import React, { useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { localDateString } from '../../../utils/shared/date';
import { Globe, Plus, RefreshCw, Link2, Trash2, Upload } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import { pullDeliveryWebhookEvents } from '../../../services/domains/restaurant/RestaurantDeliveryWebhookClient';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import type {
  RestaurantExternalMenuMapping, RestaurantExternalOrder, RestaurantExternalStatus,
  RestaurantExternalSyncLogEntry, RestaurantMenuItem,
} from '../../../services/domains/restaurant/types';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { processPendingSyncUpdates } from '../../../services/domains/restaurant/delivery/DeliverySyncWorker';
// Import adapters to register them
import '../../../services/domains/restaurant/delivery';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';
import { createRoutedRestaurantDeliveryService } from '../../../services/domains/restaurant/restaurantDeliveryLanOps';

const STATUS_LABEL: Record<RestaurantExternalStatus, string> = {
  NEW: 'جديد', ACCEPTED: 'مقبول', REJECTED: 'مرفوض', PREPARING: 'قيد التحضير',
  OUT_FOR_DELIVERY: 'في الطريق', DELIVERED: 'تم التسليم', CANCELLED: 'ملغي',
};

interface ImportForm { platform: string; externalRef: string; customerName: string; phone: string; address: string; itemsJson: string }
interface MappingForm { platform: string; externalName: string; menuItemId: string }

type Tab = 'ORDERS' | 'MAPPINGS' | 'SYNC' | 'COMMISSION';

const TAB_LABEL: Record<Tab, string> = {
  ORDERS: 'الطلبات', MAPPINGS: 'ربط الأصناف', SYNC: 'سجل المزامنة', COMMISSION: 'تقرير العمولات',
};

const SYNC_STATUS_LABEL: Record<RestaurantExternalSyncLogEntry['status'], string> = {
  PENDING: 'قيد الانتظار', SENT: 'تم الإرسال', FAILED: 'فشل',
};

const today = () => localDateString();
const monthAgo = () => { const d = new Date(); d.setDate(d.getDate() - 30); return localDateString(d); };

export const RestaurantExternalDeliveryPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantDeliveryService(), []);
  const restaurantService = useMemo(() => new RestaurantService(), []);
  const can = usePermission();
  const canAccept = can('restaurant.orders.create');
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<RestaurantExternalOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState<RestaurantExternalStatus | 'ALL'>('ALL');
  const [form, setForm] = useState<ImportForm | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('ORDERS');
  const [mappings, setMappings] = useState<RestaurantExternalMenuMapping[]>([]);
  const [menuItems, setMenuItems] = useState<RestaurantMenuItem[]>([]);
  const [mappingForm, setMappingForm] = useState<MappingForm | null>(null);
  const [syncLog, setSyncLog] = useState<RestaurantExternalSyncLogEntry[]>([]);
  const [syncPlatform, setSyncPlatform] = useState('ALL');
  const [reportFrom, setReportFrom] = useState(monthAgo());
  const [reportTo, setReportTo] = useState(today());
  const [report, setReport] = useState<Array<{ platform: string; orderCount: number; gross: number; commission: number; fees: number; net: number }>>([]);

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try { setOrders(service.getExternalOrders(statusFilter)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذر تحميل الطلبات الخارجية.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [statusFilter]);
  // Auto-pull platform webhook events every 60s (silent).
  useEffect(() => {
    const t = setInterval(() => void pullFromPlatforms(true), 60000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);
  // A guest placed an order on the public online page — show it immediately.
  useEffect(() => {
    const onOnline = () => { load(true); toast.success('طلب أونلاين جديد', 'بانتظار القبول أو الرفض'); };
    window.addEventListener('restaurant:online-order', onOnline);
    return () => window.removeEventListener('restaurant:online-order', onOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter]);

  const importOrder = async () => {
    if (!form?.platform.trim() || !form.externalRef.trim()) { toast.error('المنصة والمرجع مطلوبان.'); return; }
    try {
      await service.importExternalOrder({
        platform: form.platform.trim(), externalRef: form.externalRef.trim(),
        customerName: form.customerName || undefined, phone: form.phone || undefined,
        address: form.address || undefined, itemsJson: form.itemsJson.trim() || undefined,
      });
      toast.success('تم استيراد الطلب.');
      setForm(null);
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل الاستيراد.'); }
  };

  const setStatus = async (o: RestaurantExternalOrder, status: RestaurantExternalStatus) => {
    try {
      await service.updateExternalStatus(o.id, status);
      toast.success(`تم تحديث الحالة إلى: ${STATUS_LABEL[status]}.`);
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل التحديث.'); }
  };

  const acceptOrder = async (o: RestaurantExternalOrder) => {
    try {
      const created = await routeRestaurant(restaurantService, 'acceptExternalOrder', o.id);
      toast.success(`تم تحويل الطلب إلى طلب مطعم ${created.orderNumber}.`);
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل تحويل الطلب.'); }
  };

  const [pulling, setPulling] = useState(false);

  const pullFromPlatforms = async (silent = false) => {
    if (!silent) setPulling(true);
    try {
      const r = await pullDeliveryWebhookEvents();
      if (!silent) {
        if (r.imported > 0) toast.success(`تم استيراد ${r.imported} طلب من المنصات${r.autoAccepted ? ` — قُبل ${r.autoAccepted} تلقائياً` : ''}.`);
        else if (r.errors.length === 0) toast.info('لا توجد طلبات جديدة من المنصات.');
        r.errors.forEach((err) => toast.error(err));
      }
      if (r.imported > 0 || !silent) load(silent ? true : undefined);
    } catch (e) {
      if (!silent) toast.error(e instanceof Error ? e.message : 'فشل سحب طلبات المنصات.');
    } finally {
      if (!silent) setPulling(false);
    }
  };

  const queueSync = async (o: RestaurantExternalOrder) => {
    try {
      await service.queueExternalStatusUpdate(o.id);
      toast.success('تمت إضافة تحديث الحالة إلى طابور المزامنة.');
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل جدولة المزامنة.'); }
  };

  const [syncing, setSyncing] = useState(false);

  const processSyncQueue = async () => {
    setSyncing(true);
    try {
      const result = await processPendingSyncUpdates({ maxEntries: 50, maxAttempts: 3, delayBetweenCalls: 1000 });
      if (result.processed === 0) {
        toast.info('لا توجد تحديثات معلقة للمزامنة.');
      } else {
        toast.success(`تمت معالجة ${result.processed} تحديث: ${result.succeeded} نجح، ${result.failed} فشل.`);
        result.errors.forEach((err) => toast.error(`${err.platform}/${err.externalRef}: ${err.error}`));
      }
      loadSyncLog();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'فشلت معالجة طابور المزامنة.');
    } finally {
      setSyncing(false);
    }
  };

  const loadMappings = () => {
    try {
      setMappings(service.getExternalMenuMappings());
      setMenuItems(new RestaurantMenuService().getMenuItems({ includeHidden: true }));
    } catch (e) { toast.error(e instanceof Error ? e.message : 'تعذر تحميل الربط.'); }
  };

  const saveMapping = async () => {
    if (!mappingForm?.platform.trim() || !mappingForm.externalName.trim() || !mappingForm.menuItemId) {
      toast.error('المنصة واسم الصنف الخارجي وصنف القائمة مطلوبة.');
      return;
    }
    try {
      await service.saveExternalMenuMapping({
        platform: mappingForm.platform.trim(),
        externalName: mappingForm.externalName.trim(),
        menuItemId: mappingForm.menuItemId,
      });
      toast.success('تم حفظ الربط.');
      setMappingForm(null);
      loadMappings();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل حفظ الربط.'); }
  };

  const deleteMapping = async (m: RestaurantExternalMenuMapping) => {
    try {
      await service.deleteExternalMenuMapping(m.id);
      toast.success('تم حذف الربط.');
      loadMappings();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل حذف الربط.'); }
  };

  const loadSyncLog = () => {
    try { setSyncLog(service.getExternalSyncLog(syncPlatform === 'ALL' ? undefined : syncPlatform, 200)); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'تعذر تحميل سجل المزامنة.'); }
  };

  const loadReport = () => {
    try { setReport(service.getExternalCommissionReport(reportFrom, reportTo)); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'تعذر تحميل التقرير.'); }
  };

  useEffect(() => {
    if (tab === 'MAPPINGS' && mappings.length === 0 && menuItems.length === 0) loadMappings();
    if (tab === 'SYNC' && syncLog.length === 0) loadSyncLog();
    if (tab === 'COMMISSION' && report.length === 0) loadReport();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => { if (tab === 'SYNC') loadSyncLog(); }, [syncPlatform]); // eslint-disable-line react-hooks/exhaustive-deps

  const columns: DataTableColumn<RestaurantExternalOrder>[] = [
    { key: 'platform', header: 'المنصة', render: (o) => <span className="font-extrabold">{o.platform}</span> },
    { key: 'ref', header: 'المرجع', render: (o) => <span className="font-mono text-[11px]">{o.externalRef}</span> },
    { key: 'customer', header: 'العميل', render: (o) => `${o.customerName ?? '—'}${o.phone ? ` · ${o.phone}` : ''}` },
    { key: 'items', header: 'الأصناف', render: (o) => <span className="text-xs">{o.itemsSummary ?? '—'}</span> },
    { key: 'status', header: 'الحالة', render: (o) => STATUS_LABEL[o.status] },
    { key: 'linked', header: 'مرتبط', render: (o) => (o.restaurantOrderId ? <Link2 className="h-4 w-4 text-success" /> : '—') },
    { key: 'date', header: 'التاريخ', render: (o) => new Date(o.createdAt).toLocaleString('ar-EG') },
    {
      key: 'actions', header: '', render: (o) => (
        <div className="flex items-center gap-2">
          <select
            className="rounded-lg border px-2 py-1 text-[11px]"
            value={o.status}
            onChange={(e) => setStatus(o, e.target.value as RestaurantExternalStatus)}
          >
            {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          {can('restaurant.delivery.manage') && (
            <Button size="sm" variant="ghost" iconOnly title="إعادة جدولة مزامنة الحالة للمنصة" leadingIcon={<RefreshCw size={13} />} onClick={() => queueSync(o)} />
          )}
          {canAccept && !o.restaurantOrderId && o.status !== 'CANCELLED' && o.status !== 'REJECTED' && (
            <Button size="sm" variant="secondary" onClick={() => acceptOrder(o)} title="تحويل إلى طلب مطعم داخلي">تحويل لطلب</Button>
          )}
        </div>
      ),
    },
  ];

  const [search, setSearch] = useState('');
  const [platformFilter, setPlatformFilter] = useState('ALL');
  const platforms = useMemo(() => [...new Set(orders.map((o) => o.platform))].sort(), [orders]);
  const shown = useMemo(() => orders.filter((o) => {
    if (platformFilter !== 'ALL' && o.platform !== platformFilter) return false;
    const q = search.trim().toLowerCase();
    return !q || `${o.externalRef} ${o.customerName ?? ''} ${o.phone ?? ''} ${o.itemsSummary ?? ''}`.toLowerCase().includes(q);
  }), [orders, platformFilter, search]);
  const byPlatform = useMemo(() => {
    const map = new Map<string, { count: number; linked: number }>();
    orders.forEach((o) => {
      const cur = map.get(o.platform) ?? { count: 0, linked: 0 };
      cur.count += 1;
      if (o.restaurantOrderId) cur.linked += 1;
      map.set(o.platform, cur);
    });
    return [...map.entries()];
  }, [orders]);

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <RestaurantTabStrip group="delivery" />
      <PageHeader
        title="طلبات التوصيل الخارجية"
        description="داشبورد تكامل Talabat / HungerStation — استيراد ومزامنة الحالات"
        icon={<Globe className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input className="rounded-lg border px-2 py-1 text-xs" placeholder="بحث: مرجع / عميل / هاتف" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="rounded-lg border px-2 py-1 text-xs" value={platformFilter} onChange={(e) => setPlatformFilter(e.target.value)}>
              <option value="ALL">كل المنصات</option>
              {platforms.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="طلبات التوصيل الخارجية" fileName="restaurant-external-orders"
              columns={[{ key: 'platform', label: 'المنصة' }, { key: 'ref', label: 'المرجع' }, { key: 'customer', label: 'العميل' }, { key: 'phone', label: 'الهاتف' },
                { key: 'items', label: 'الأصناف' }, { key: 'status', label: 'الحالة' }, { key: 'linked', label: 'مرتبط' }, { key: 'date', label: 'التاريخ' }]}
              rows={shown.map((o) => ({ platform: o.platform, ref: o.externalRef, customer: o.customerName ?? '', phone: o.phone ?? '', items: o.itemsSummary ?? '',
                status: STATUS_LABEL[o.status], linked: o.restaurantOrderId ? 'نعم' : 'لا', date: new Date(o.createdAt).toLocaleString('ar-EG') }))}
            />
            <select className="rounded-lg border px-2 py-1 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)}>
              <option value="ALL">كل الحالات</option>
              {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {can('restaurant.delivery.manage') && (
              <Button size="sm" variant="secondary" loading={pulling} onClick={() => void pullFromPlatforms()} title="سحب طلبات المنصات الواردة عبر Webhook من Central Server">
                <RefreshCw className="ml-1 h-4 w-4" />سحب من المنصات
              </Button>
            )}
            <Button size="sm" onClick={() => setForm({ platform: '', externalRef: '', customerName: '', phone: '', address: '', itemsJson: '' })}><Plus className="ml-1 h-4 w-4" />استيراد طلب</Button>
            <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-4 w-4" /></Button>
          </div>
        }
      />
      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}

      <div className="flex flex-wrap gap-1 rounded-xl border bg-surface p-1">
        {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={`flex-1 rounded-lg px-3 py-1.5 text-xs font-bold transition ${tab === t ? 'bg-[var(--cerami-primary)] text-white' : 'text-muted hover:bg-surface-muted'}`}
          >
            {TAB_LABEL[t]}
          </button>
        ))}
      </div>

      {tab === 'ORDERS' && (<>
      {byPlatform.length > 0 && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {byPlatform.map(([name, v]) => (
            <Card key={name}>
              <div className="text-[11px] text-muted">{name}</div>
              <div className="text-xl font-extrabold">{v.count}</div>
              <div className="text-[10px] text-muted">مرتبط بطلب داخلي: {v.linked}</div>
            </Card>
          ))}
        </div>
      )}

      <Card>
        <p className="mb-3 text-[11px] text-muted">
          تُسجَّل الطلبات الواردة من منصات التوصيل هنا، وتُحدَّث حالتها لتُزامَن مع المنصة. زر «تحويل لطلب» يُنشئ طلب مطعم داخليًا ويربطه بالطلب الخارجي ليمر عبر المطبخ والتوصيل.
        </p>
        <DataTable ariaLabel="الطلبات الخارجية" columns={columns} rows={shown} rowKey={(o) => o.id} emptyTitle="لا توجد طلبات خارجية" />
      </Card>
      </>)}

      {tab === 'MAPPINGS' && (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <p className="text-[11px] text-muted">اربط أسماء أصناف المنصات الخارجية بأصناف المنيو — تُستخدم عند استيراد الطلبات ومطابقة الأصناف تلقائياً.</p>
            {can('restaurant.delivery.manage') && (
              <Button size="sm" onClick={() => setMappingForm({ platform: '', externalName: '', menuItemId: '' })}><Plus className="ml-1 h-4 w-4" />ربط جديد</Button>
            )}
          </div>
          <DataTable<RestaurantExternalMenuMapping>
            ariaLabel="ربط أصناف المنصات"
            columns={[
              { key: 'platform', header: 'المنصة', render: (m) => <span className="font-extrabold">{m.platform}</span> },
              { key: 'external', header: 'اسم الصنف الخارجي', render: (m) => m.externalName },
              { key: 'item', header: 'صنف المنيو', render: (m) => m.menuItemName ?? m.menuItemId },
              { key: 'branch', header: 'الفرع', render: (m) => m.branchId ?? 'الكل' },
              {
                key: 'actions', header: '', render: (m) => can('restaurant.delivery.manage') ? (
                  <Button size="sm" variant="ghost" iconOnly title="حذف الربط" leadingIcon={<Trash2 size={13} className="text-danger" />} onClick={() => deleteMapping(m)} />
                ) : null,
              },
            ]}
            rows={mappings}
            rowKey={(m) => m.id}
            emptyTitle="لا توجد روابط بعد"
            emptyDescription="أضف ربطاً بين اسم صنف المنصة وصنف المنيو."
          />
        </Card>
      )}

      {tab === 'SYNC' && (
        <Card>
          <div className="mb-3 flex items-center justify-between gap-2">
            <p className="text-[11px] text-muted">سجل تحديثات الحالات المُرسلة للمنصات — التحديثات تبقى «قيد الانتظار» حتى تأكيد الإرسال من طبقة التكامل.</p>
            <div className="flex items-center gap-2">
              {can('restaurant.delivery.manage') && (
                <Button size="sm" variant="secondary" loading={syncing} onClick={() => void processSyncQueue()} title="معالجة طابور المزامنة وإرسال التحديثات المعلقة للمنصات">
                  <Upload className="ml-1 h-4 w-4" />معالجة الطابور
                </Button>
              )}
              <select className="rounded-lg border px-2 py-1 text-xs" value={syncPlatform} onChange={(e) => setSyncPlatform(e.target.value)}>
                <option value="ALL">كل المنصات</option>
                {[...new Set(syncLog.map((l) => l.platform))].sort().map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
          </div>
          <DataTable<RestaurantExternalSyncLogEntry>
            ariaLabel="سجل مزامنة التوصيل"
            columns={[
              { key: 'date', header: 'الوقت', render: (l) => new Date(l.createdAt).toLocaleString('ar-EG') },
              { key: 'platform', header: 'المنصة', render: (l) => l.platform },
              { key: 'ref', header: 'المرجع', render: (l) => <span className="font-mono text-[11px]">{l.externalRef ?? '—'}</span> },
              { key: 'dir', header: 'الاتجاه', render: (l) => (l.direction === 'IN' ? 'وارد' : 'صادر') },
              { key: 'action', header: 'الإجراء', render: (l) => l.action },
              { key: 'status', header: 'الحالة', render: (l) => SYNC_STATUS_LABEL[l.status] },
              { key: 'attempts', header: 'المحاولات', render: (l) => l.attempts },
              { key: 'error', header: 'الخطأ', render: (l) => <span className="text-[10px] text-danger">{l.error ?? '—'}</span> },
            ]}
            rows={syncLog}
            rowKey={(l) => l.id}
            emptyTitle="لا توجد سجلات مزامنة"
          />
        </Card>
      )}

      {tab === 'COMMISSION' && (
        <Card>
          <div className="mb-3 flex flex-wrap items-end gap-2">
            <FormField label="من"><input type="date" className="rounded-lg border px-2 py-1 text-xs" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} /></FormField>
            <FormField label="إلى"><input type="date" className="rounded-lg border px-2 py-1 text-xs" value={reportTo} onChange={(e) => setReportTo(e.target.value)} /></FormField>
            <Button size="sm" variant="secondary" onClick={loadReport}><RefreshCw className="h-4 w-4" /> تحديث</Button>
          </div>
          <DataTable
            ariaLabel="تقرير عمولات المنصات"
            columns={[
              { key: 'platform', header: 'المنصة', render: (r: any) => <span className="font-extrabold">{r.platform}</span> },
              { key: 'count', header: 'الطلبات', render: (r: any) => r.orderCount },
              { key: 'gross', header: 'الإجمالي', render: (r: any) => `${r.gross.toFixed(2)}` },
              { key: 'commission', header: 'العمولة', render: (r: any) => `${r.commission.toFixed(2)}` },
              { key: 'fees', header: 'الرسوم', render: (r: any) => `${r.fees.toFixed(2)}` },
              { key: 'net', header: 'الصافي', render: (r: any) => <b>{r.net.toFixed(2)}</b> },
            ]}
            rows={report}
            rowKey={(r: any) => r.platform}
            emptyTitle="لا توجد طلبات في الفترة"
          />
        </Card>
      )}

      <Modal open={!!mappingForm} onClose={() => setMappingForm(null)} title="ربط صنف منصة بأصناف المنيو" size="sm"
        footer={<><Button variant="secondary" onClick={() => setMappingForm(null)}>إلغاء</Button><Button onClick={saveMapping}>حفظ</Button></>}>
        {mappingForm && (
          <div className="space-y-3">
            <FormField label="المنصة" required>
              <input className="w-full rounded-lg border px-2 py-1.5" placeholder="Talabat / HungerStation" value={mappingForm.platform} onChange={(e) => setMappingForm({ ...mappingForm, platform: e.target.value })} />
            </FormField>
            <FormField label="اسم الصنف في المنصة" required>
              <input className="w-full rounded-lg border px-2 py-1.5" placeholder="كما يظهر في قائمة المنصة" value={mappingForm.externalName} onChange={(e) => setMappingForm({ ...mappingForm, externalName: e.target.value })} />
            </FormField>
            <FormField label="صنف المنيو" required>
              <select className="w-full rounded-lg border px-2 py-1.5" value={mappingForm.menuItemId} onChange={(e) => setMappingForm({ ...mappingForm, menuItemId: e.target.value })}>
                <option value="">— اختر —</option>
                {menuItems.map((mi) => <option key={mi.id} value={mi.id}>{mi.productName}</option>)}
              </select>
            </FormField>
          </div>
        )}
      </Modal>

      <Modal open={!!form} onClose={() => setForm(null)} title="استيراد طلب خارجي" size="sm"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button><Button onClick={importOrder}>استيراد</Button></>}>
        {form && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="المنصة" required>
                <input className="w-full rounded-lg border px-2 py-1.5" placeholder="Talabat / HungerStation" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })} />
              </FormField>
              <FormField label="المرجع الخارجي" required>
                <input className="w-full rounded-lg border px-2 py-1.5" value={form.externalRef} onChange={(e) => setForm({ ...form, externalRef: e.target.value })} />
              </FormField>
            </div>
            <FormField label="اسم العميل">
              <input className="w-full rounded-lg border px-2 py-1.5" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
            </FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="الهاتف">
                <input className="w-full rounded-lg border px-2 py-1.5" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </FormField>
              <FormField label="العنوان">
                <input className="w-full rounded-lg border px-2 py-1.5" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
              </FormField>
            </div>
            <FormField
              label="أصناف الطلب (JSON)"
              hint='مثال: [{"name":"برجر","quantity":2}] أو [{"productId":"prd_1","quantity":1}] — تُطابق الأسماء مع منيو الفرع عند التحويل.'
            >
              <textarea
                className="h-24 w-full rounded-lg border px-2 py-1.5 font-mono text-xs"
                dir="ltr"
                placeholder='[{"name":"برجر لحم","quantity":2,"notes":"بدون بصل"}]'
                value={form.itemsJson}
                onChange={(e) => setForm({ ...form, itemsJson: e.target.value })}
              />
            </FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};

export default RestaurantExternalDeliveryPage;
