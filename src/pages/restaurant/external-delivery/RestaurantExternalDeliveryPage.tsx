import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Upload, RefreshCw, Plus, Check, X, Link2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { createRoutedRestaurantDeliveryService } from '../../../services/domains/restaurant/restaurantDeliveryLanOps';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import {
  pullExternalDeliveryEvents,
  pushExternalDeliveryStatuses,
} from '../../../services/domains/restaurant/ExternalDeliverySyncClient';
import type {
  RestaurantExternalMenuMapping,
  RestaurantExternalOrder,
  RestaurantExternalStatus,
  RestaurantExternalSyncLogEntry,
} from '../../../services/domains/restaurant/types';

const money = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const inputCls = 'w-full rounded-lg border bg-surface px-3 py-2 text-sm';
const STATUS_LABEL: Record<string, string> = {
  NEW: 'جديد', ACCEPTED: 'مقبول', REJECTED: 'مرفوض', PREPARING: 'قيد التحضير',
  OUT_FOR_DELIVERY: 'مع المندوب', DELIVERED: 'تم التسليم', CANCELLED: 'ملغى',
};
const STATUS_COLOR: Record<string, string> = {
  NEW: 'bg-accent-soft text-accent-text', ACCEPTED: 'bg-accent-soft text-accent-text',
  PREPARING: 'bg-warning-soft text-warning', OUT_FOR_DELIVERY: 'bg-accent-soft text-accent-text',
  DELIVERED: 'bg-success-soft text-success', REJECTED: 'bg-danger-soft text-danger', CANCELLED: 'bg-danger-soft text-danger',
};
const LOG_STATUS_COLOR: Record<string, string> = {
  SENT: 'text-success', PENDING: 'text-warning', FAILED: 'text-danger',
};
const timeFmt = (iso: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso.includes('T') || iso.endsWith('Z') ? iso : `${iso.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString('ar-EG', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

type Tab = 'inbox' | 'log' | 'mapping';

/**
 * External-orders inbox: the in-app half of the delivery-platform integration.
 *
 * Inbox pulls the events the central server queued (Talabat/HungerStation/… and the
 * QR/online page), maps the platform item names to menu items, converts an accepted
 * order into an internal restaurant order so it reaches the kitchen and dispatch, and
 * pushes the order's status changes back to the platform with a retry log.
 */
export const RestaurantExternalDeliveryPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canManage = can('restaurant.delivery.manage');
  const canCreateOrder = can('restaurant.orders.create');
  const delivery = useMemo(() => createRoutedRestaurantDeliveryService(), []);
  const restaurant = useMemo(() => new RestaurantService(), []);
  const menu = useMemo(() => new RestaurantMenuService(), []);

  const [tab, setTab] = useState<Tab>('inbox');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'pull' | 'push' | null>(null);
  const [orders, setOrders] = useState<RestaurantExternalOrder[]>([]);
  const [log, setLog] = useState<RestaurantExternalSyncLogEntry[]>([]);
  const [mappings, setMappings] = useState<RestaurantExternalMenuMapping[]>([]);
  const [statusFilter, setStatusFilter] = useState<RestaurantExternalStatus | 'ALL'>('ALL');
  const [autoAccept, setAutoAccept] = useState(false);
  const [mappingForm, setMappingForm] = useState<{ platform: string; externalName: string; menuItemId: string } | null>(null);

  const menuItems = useMemo(() => {
    try { return menu.getMenuItems({}); } catch { return []; }
  }, [menu]);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setOrders(delivery.getExternalOrders(statusFilter === 'ALL' ? undefined : statusFilter));
      setLog(delivery.getExternalSyncLog(undefined, 100));
      setMappings(delivery.getExternalMenuMappings());
    } catch (e) {
      toast.error('تعذر تحميل الطلبات الخارجية', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [delivery, statusFilter, toast]);

  useEffect(() => { load(); }, [load]);

  const pull = async () => {
    setBusy('pull');
    try {
      const result = await pullExternalDeliveryEvents({ autoAccept });
      load();
      const summary = `تم استيراد ${result.imported} طلب${result.accepted ? ` وقبول ${result.accepted}` : ''}${result.failed ? ` — فشل ${result.failed}` : ''}.`;
      if (result.failed > 0 || result.errors.length > 0) toast.error(summary, result.errors.slice(0, 2).join(' • '));
      else toast.success(summary);
    } catch (e) {
      toast.error('تعذر سحب أحداث المنصات', e instanceof Error ? e.message : undefined);
    } finally { setBusy(null); }
  };

  const push = async () => {
    setBusy('push');
    try {
      const result = await pushExternalDeliveryStatuses(50);
      load();
      const summary = `تم إرسال ${result.sent} تحديث حالة${result.failed ? ` — فشل ${result.failed}` : ''}.`;
      if (result.failed > 0 || result.errors.length > 0) toast.error(summary, result.errors.slice(0, 2).join(' • '));
      else toast.success(summary);
    } catch (e) {
      toast.error('تعذر إرسال تحديثات الحالة', e instanceof Error ? e.message : undefined);
    } finally { setBusy(null); }
  };

  const accept = async (order: RestaurantExternalOrder) => {
    try {
      await routeRestaurant(restaurant, 'acceptExternalOrder', order.id, {});
      toast.success(`تم تحويل طلب ${order.externalRef} إلى طلب داخلي.`);
      load();
    } catch (e) {
      toast.error('تعذر قبول الطلب', e instanceof Error ? e.message : undefined);
    }
  };

  const reject = async (order: RestaurantExternalOrder) => {
    try {
      await delivery.updateExternalStatus(order.id, 'REJECTED');
      toast.success('تم رفض الطلب الخارجي.');
      load();
    } catch (e) {
      toast.error('تعذر رفض الطلب', e instanceof Error ? e.message : undefined);
    }
  };

  const confirmPush = async (order: RestaurantExternalOrder) => {
    try {
      await delivery.confirmExternalSync(order.id);
      toast.success('تم تأشير مزامنة الطلب كمُرسلة.');
      load();
    } catch (e) {
      toast.error('تعذر تأكيد المزامنة', e instanceof Error ? e.message : undefined);
    }
  };

  const saveMapping = async () => {
    if (!mappingForm) return;
    try {
      await delivery.saveExternalMenuMapping({ ...mappingForm, platform: mappingForm.platform.trim() });
      setMappingForm(null);
      load();
      toast.success('تم ربط الصنف.');
    } catch (e) {
      toast.error('تعذر ربط الصنف', e instanceof Error ? e.message : undefined);
    }
  };

  const deleteMapping = async (id: string) => {
    try { await delivery.deleteExternalMenuMapping(id); load(); }
    catch (e) { toast.error('تعذر حذف الربط', e instanceof Error ? e.message : undefined); }
  };

  const pending = orders.filter((o) => o.status === 'NEW').length;
  const accepted = orders.filter((o) => o.status === 'ACCEPTED').length;
  const failedPush = log.filter((l) => l.direction === 'OUT' && l.status === 'FAILED').length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="وارد الطلبات الخارجية"
        description="طلبات منصات التوصيل وقائمة QR في مكان واحد: اسحب الأحداث من المركز، اربط أصناف المنصة بأصناف المنيو، حوّل الطلب إلى طلب مطعم داخلي، وأرسل تحديثات الحالة مع سجل إعادة محاولة."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="طلبات جديدة" value={String(pending)} tone={pending ? 'warning' : 'success'} />
        <StatCard label="طلبات مقبولة" value={String(accepted)} tone="default" />
        <StatCard label="إرسال حالات فاشل" value={String(failedPush)} tone={failedPush ? 'danger' : 'success'} />
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={load} disabled={loading}>
            <RefreshCw size={16} /> تحديث
          </Button>
          <Button variant="primary" onClick={pull} disabled={busy !== null || !canManage}>
            <Download size={16} /> {busy === 'pull' ? 'جارٍ السحب…' : 'سحب طلبات المنصات'}
          </Button>
          <Button variant="secondary" onClick={push} disabled={busy !== null || !canManage}>
            <Upload size={16} /> {busy === 'push' ? 'جارٍ الإرسال…' : 'إرسال تحديثات الحالة'}
          </Button>
          <label className="flex items-center gap-1 text-xs text-muted">
            <input type="checkbox" checked={autoAccept} onChange={(e) => setAutoAccept(e.target.checked)} />
            قبول تلقائي بعد الاستيراد
          </label>
          <div className="ms-auto flex items-center gap-1">
            {(['inbox', 'log', 'mapping'] as const).map((key) => (
              <Button
                key={key}
                size="sm"
                variant={tab === key ? 'primary' : 'ghost'}
                onClick={() => setTab(key)}
              >
                {key === 'inbox' ? 'الوارد' : key === 'log' ? 'سجل المزامنة' : 'ربط الأصناف'}
              </Button>
            ))}
          </div>
        </div>
      </Card>

      {tab === 'inbox' && (
        <Card className="p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <select className={`${inputCls} max-w-40`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as RestaurantExternalStatus | 'ALL')}>
              <option value="ALL">كل الحالات</option>
              {(['NEW', 'ACCEPTED', 'REJECTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'] as const).map((s) => (
                <option key={s} value={s}>{STATUS_LABEL[s]}</option>
              ))}
            </select>
            <span className="text-xs text-muted">{orders.length} طلب</span>
          </div>
          {loading ? <LoadingState /> : orders.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted">
              لا توجد طلبات خارجية. اضبط تكامل التوصيل في الإعدادات ثم اسحب الطلبات من المركز.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-right text-xs text-muted">
                    <th className="p-1.5">المنصة</th><th>المرجع</th><th>العميل</th><th>الأصناف</th>
                    <th>الإجمالي</th><th>الحالة</th><th>الطلب الداخلي</th><th />
                  </tr>
                </thead>
                <tbody>
                  {orders.map((o) => (
                    <tr key={o.id} className="border-t align-top">
                      <td className="p-1.5 font-medium">{o.platform}</td>
                      <td className="text-xs" dir="ltr">{o.externalRef}</td>
                      <td>
                        <div>{o.customerName ?? '—'}</div>
                        {o.phone && <div className="text-xs text-muted" dir="ltr">{o.phone}</div>}
                        {o.address && <div className="max-w-52 truncate text-xs text-muted">{o.address}</div>}
                      </td>
                      <td className="max-w-64 text-xs text-muted">{o.itemsSummary ?? '— لا أصناف مرتبطة'}</td>
                      <td className="whitespace-nowrap">{money.format(o.total)} {o.currency}</td>
                      <td>
                        <span className={`rounded px-2 py-0.5 text-xs ${STATUS_COLOR[o.status] ?? 'bg-surface'}`}>
                          {STATUS_LABEL[o.status] ?? o.status}
                        </span>
                        {o.syncError && <div className="mt-1 max-w-40 truncate text-[11px] text-danger">{o.syncError}</div>}
                      </td>
                      <td className="text-xs">{o.restaurantOrderId ? 'مرتبط' : '—'}</td>
                      <td>
                        <div className="flex flex-wrap justify-end gap-1">
                          {!o.restaurantOrderId && o.status !== 'CANCELLED' && o.status !== 'REJECTED' && (
                            <>
                              <Button size="sm" variant="primary" disabled={!canCreateOrder} onClick={() => accept(o)}>
                                <Check size={14} /> قبول وتحويل
                              </Button>
                              <Button size="sm" variant="ghost" disabled={!canManage} onClick={() => reject(o)}>
                                <X size={14} /> رفض
                              </Button>
                            </>
                          )}
                          {o.restaurantOrderId && !o.syncedAt && (
                            <Button size="sm" variant="secondary" disabled={!canManage} onClick={() => confirmPush(o)}>
                              تأكيد الإرسال
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'log' && (
        <Card className="p-4">
          {loading ? <LoadingState /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-right text-xs text-muted">
                    <th className="p-1.5">الوقت</th><th>المنصة</th><th>المرجع</th><th>الاتجاه</th>
                    <th>الإجراء</th><th>الحالة</th><th>المحاولات</th><th>الخطأ</th>
                  </tr>
                </thead>
                <tbody>
                  {log.map((entry) => (
                    <tr key={entry.id} className="border-t">
                      <td className="p-1.5 text-xs">{timeFmt(entry.createdAt)}</td>
                      <td>{entry.platform}</td>
                      <td className="text-xs" dir="ltr">{entry.externalRef ?? '—'}</td>
                      <td className="text-xs">{entry.direction === 'IN' ? 'وارد' : 'صادر'}</td>
                      <td className="text-xs" dir="ltr">{entry.action}</td>
                      <td className={`text-xs font-medium ${LOG_STATUS_COLOR[entry.status] ?? ''}`}>{entry.status}</td>
                      <td className="text-xs">{entry.attempts}</td>
                      <td className="max-w-64 truncate text-xs text-danger">{entry.error ?? ''}</td>
                    </tr>
                  ))}
                  {log.length === 0 && <tr><td colSpan={8} className="p-6 text-center text-sm text-muted">لا يوجد سجل مزامنة بعد.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {tab === 'mapping' && (
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <p className="text-xs text-muted">
              ربط اسم الصنف في المنصة بصنف المنيو يمنع فشل التحويل، ويُستخدم قبل المطابقة بالاسم.
            </p>
            <Button size="sm" variant="primary" disabled={!canManage} onClick={() => setMappingForm({ platform: '', externalName: '', menuItemId: '' })}>
              <Plus size={14} /> إضافة ربط
            </Button>
          </div>
          {loading ? <LoadingState /> : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-right text-xs text-muted"><th className="p-1.5">المنصة</th><th>اسم المنصة</th><th>صنف المنيو</th><th /></tr>
              </thead>
              <tbody>
                {mappings.map((m) => (
                  <tr key={m.id} className="border-t">
                    <td className="p-1.5">{m.platform}</td>
                    <td>{m.externalName}</td>
                    <td>{m.menuItemName ?? '—'}</td>
                    <td className="text-end">
                      <Button size="sm" variant="ghost" disabled={!canManage} onClick={() => deleteMapping(m.id)}>
                        <X size={14} />
                      </Button>
                    </td>
                  </tr>
                ))}
                {mappings.length === 0 && (
                  <tr><td colSpan={4} className="p-6 text-center text-sm text-muted">لا توجد روابط — أضف ربطًا لكل صنف خارجي.</td></tr>
                )}
              </tbody>
            </table>
          )}
        </Card>
      )}

      {mappingForm && (
        <Modal open title="ربط صنف منصة بصنف منيو" onClose={() => setMappingForm(null)}>
          <div className="space-y-3">
            <FormField label="المنصة" required>
              <input className={inputCls} value={mappingForm.platform} placeholder="TALABAT"
                onChange={(e) => setMappingForm({ ...mappingForm, platform: e.target.value })} />
            </FormField>
            <FormField label="اسم الصنف في المنصة" required>
              <input className={inputCls} value={mappingForm.externalName}
                onChange={(e) => setMappingForm({ ...mappingForm, externalName: e.target.value })} />
            </FormField>
            <FormField label="صنف المنيو" required>
              <select className={inputCls} value={mappingForm.menuItemId}
                onChange={(e) => setMappingForm({ ...mappingForm, menuItemId: e.target.value })}>
                <option value="">اختر صنفًا…</option>
                {menuItems.map((item) => (
                  <option key={item.id} value={item.id}>{item.productName}</option>
                ))}
              </select>
            </FormField>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setMappingForm(null)}>إلغاء</Button>
              <Button variant="primary" onClick={saveMapping} disabled={!mappingForm.platform.trim() || !mappingForm.externalName.trim() || !mappingForm.menuItemId}>
                <Link2 size={14} /> ربط
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
