import React, { useEffect, useMemo, useState } from 'react';
import { Globe, Plus, RefreshCw, Link2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import type { RestaurantExternalOrder, RestaurantExternalStatus } from '../../../services/domains/restaurant/types';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';

const STATUS_LABEL: Record<RestaurantExternalStatus, string> = {
  NEW: 'جديد', ACCEPTED: 'مقبول', REJECTED: 'مرفوض', PREPARING: 'قيد التحضير',
  OUT_FOR_DELIVERY: 'في الطريق', DELIVERED: 'تم التسليم', CANCELLED: 'ملغي',
};

interface ImportForm { platform: string; externalRef: string; customerName: string; phone: string; address: string }

export const RestaurantExternalDeliveryPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => new RestaurantDeliveryService(), []);
  const [loading, setLoading] = useState(true);
  const [orders, setOrders] = useState<RestaurantExternalOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState<RestaurantExternalStatus | 'ALL'>('ALL');
  const [form, setForm] = useState<ImportForm | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try { setOrders(service.getExternalOrders(statusFilter)); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذر تحميل الطلبات الخارجية.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [statusFilter]);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const importOrder = () => {
    if (!form?.platform.trim() || !form.externalRef.trim()) { toast.error('المنصة والمرجع مطلوبان.'); return; }
    try {
      service.importExternalOrder({
        platform: form.platform.trim(), externalRef: form.externalRef.trim(),
        customerName: form.customerName || undefined, phone: form.phone || undefined,
        address: form.address || undefined,
      });
      toast.success('تم استيراد الطلب.');
      setForm(null);
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل الاستيراد.'); }
  };

  const setStatus = (o: RestaurantExternalOrder, status: RestaurantExternalStatus) => {
    try {
      service.updateExternalStatus(o.id, status);
      toast.success(`تم تحديث الحالة إلى: ${STATUS_LABEL[status]}.`);
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل التحديث.'); }
  };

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
        <select
          className="rounded-lg border px-2 py-1 text-[11px]"
          value={o.status}
          onChange={(e) => setStatus(o, e.target.value as RestaurantExternalStatus)}
        >
          {Object.entries(STATUS_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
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
            <Button size="sm" onClick={() => setForm({ platform: '', externalRef: '', customerName: '', phone: '', address: '' })}><Plus className="ml-1 h-4 w-4" />استيراد طلب</Button>
            <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-4 w-4" /></Button>
          </div>
        }
      />
      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}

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
          تُسجَّل الطلبات الواردة من منصات التوصيل هنا، وتُحدَّث حالتها لتُزامَن مع المنصة. الربط بالطلب الداخلي يتم عبر رقم الطلب.
        </p>
        <DataTable ariaLabel="الطلبات الخارجية" columns={columns} rows={shown} rowKey={(o) => o.id} emptyTitle="لا توجد طلبات خارجية" />
      </Card>

      <Modal open={!!form} onClose={() => setForm(null)} title="استيراد طلب خارجي" size="sm"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button><Button onClick={importOrder}>استيراد</Button></>}>
        {form && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="المنصة" required>
                <input className="w-full rounded-lg border px-2 py-1.5" placeholder="Talabat / HungerStation / Jahez" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })} />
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
          </div>
        )}
      </Modal>
    </div>
  );
};

export default RestaurantExternalDeliveryPage;
