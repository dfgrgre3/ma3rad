import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, RefreshCw, X } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import { createRoutedRestaurantDeliveryService } from '../../../services/domains/restaurant/restaurantDeliveryLanOps';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import { notifyCloudOrderStatusChanged } from '../../../services/domains/restaurant/CloudOrderRelayService';
import type { RestaurantOnlineOrder, RestaurantOnlineOrderStatus } from '../../../services/domains/restaurant/types';
import { useToast } from '../../../components/ui/Toast';

const money = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const STATUS_LABEL: Record<RestaurantOnlineOrderStatus, string> = {
  NEW: 'جديد',
  ACCEPTED: 'مقبول',
  REJECTED: 'مرفوض',
  PREPARING: 'قيد التحضير',
  OUT_FOR_DELIVERY: 'مع المندوب',
  DELIVERED: 'تم التسليم',
  CANCELLED: 'ملغي',
};
const STATUS_COLOR: Record<RestaurantOnlineOrderStatus, string> = {
  NEW: 'bg-accent-soft text-accent-text',
  ACCEPTED: 'bg-accent-soft text-accent-text',
  REJECTED: 'bg-danger-soft text-danger',
  PREPARING: 'bg-warning-soft text-warning',
  OUT_FOR_DELIVERY: 'bg-accent-soft text-accent-text',
  DELIVERED: 'bg-success-soft text-success',
  CANCELLED: 'bg-danger-soft text-danger',
};

export const RestaurantOnlineOrdersPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canManage = can('restaurant.delivery.manage');
  const canCreateOrder = can('restaurant.orders.create');
  const delivery = useMemo(() => new RestaurantDeliveryService(), []);
  const routedDelivery = useMemo(() => createRoutedRestaurantDeliveryService(), []);
  const restaurant = useMemo(() => new RestaurantService(), []);
  const [allOrders, setAllOrders] = useState<RestaurantOnlineOrder[]>([]);
  const [statusFilter, setStatusFilter] = useState<RestaurantOnlineOrderStatus | 'ALL'>('NEW');
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setAllOrders(delivery.getOnlineOrders('ALL'));
    } catch (error) {
      toast.error('تعذر تحميل طلبات QR', error instanceof Error ? error.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [delivery, toast]);

  useEffect(() => { load(); }, [load]);

  const accept = async (order: RestaurantOnlineOrder) => {
    try {
      await routeRestaurant(restaurant, 'acceptOnlineOrder', order.id, {});
      notifyCloudOrderStatusChanged();
      toast.success(`تم تحويل طلب ${order.externalRef} إلى طلب مطعم.`);
      load();
    } catch (error) {
      toast.error('تعذر قبول الطلب', error instanceof Error ? error.message : undefined);
    }
  };

  const reject = async (order: RestaurantOnlineOrder) => {
    try {
      await routedDelivery.rejectOnlineOrder(order.id);
      notifyCloudOrderStatusChanged();
      toast.success('تم رفض طلب QR.');
      load();
    } catch (error) {
      toast.error('تعذر رفض الطلب', error instanceof Error ? error.message : undefined);
    }
  };

  const orders = statusFilter === 'ALL' ? allOrders : allOrders.filter((order) => order.status === statusFilter);
  const pending = allOrders.filter((order) => order.status === 'NEW').length;
  const accepted = allOrders.filter((order) => order.status === 'ACCEPTED').length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="طلبات QR الواردة"
        description="إدارة الطلبات المحلية التي يرسلها العملاء عبر قائمة QR. لا تشمل هذه الصفحة منصات التوصيل الخارجية."
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <StatCard label="طلبات جديدة" value={String(pending)} tone={pending ? 'warning' : 'success'} />
        <StatCard label="طلبات مقبولة" value={String(accepted)} tone="default" />
      </div>
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={load} disabled={loading}>
            <RefreshCw size={16} /> تحديث
          </Button>
          <select
            aria-label="حالة طلبات QR"
            className="rounded-lg border bg-surface px-3 py-2 text-sm"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as RestaurantOnlineOrderStatus | 'ALL')}
          >
            <option value="ALL">كل الحالات</option>
            {(Object.keys(STATUS_LABEL) as RestaurantOnlineOrderStatus[]).map((status) => (
              <option key={status} value={status}>{STATUS_LABEL[status]}</option>
            ))}
          </select>
          <span className="text-xs text-muted">{orders.length} طلب</span>
        </div>
        {loading ? <LoadingState /> : orders.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">لا توجد طلبات QR في هذه الحالة.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-right text-xs text-muted">
                  <th className="p-1.5">المرجع</th>
                  <th>العميل</th>
                  <th>الأصناف</th>
                  <th>الإجمالي</th>
                  <th>الحالة</th>
                  <th>الطلب الداخلي</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id} className="border-t align-top">
                    <td className="p-1.5 text-xs" dir="ltr">{order.externalRef}</td>
                    <td>
                      <div>{order.customerName ?? '—'}</div>
                      {order.phone && <div className="text-xs text-muted" dir="ltr">{order.phone}</div>}
                      {order.address && <div className="max-w-52 truncate text-xs text-muted">{order.address}</div>}
                    </td>
                    <td className="max-w-64 text-xs text-muted">{order.itemsSummary ?? '— لا توجد أصناف'}</td>
                    <td className="whitespace-nowrap">{money.format(order.total)}</td>
                    <td>
                      <span className={`rounded px-2 py-0.5 text-xs ${STATUS_COLOR[order.status]}`}>
                        {STATUS_LABEL[order.status]}
                      </span>
                    </td>
                    <td className="text-xs">{order.restaurantOrderId ? 'مرتبط' : '—'}</td>
                    <td>
                      {order.status === 'NEW' && (
                        <div className="flex flex-wrap justify-end gap-1">
                          <Button size="sm" variant="primary" disabled={!canCreateOrder} onClick={() => void accept(order)}>
                            <Check size={14} /> قبول وتحويل
                          </Button>
                          <Button size="sm" variant="ghost" disabled={!canManage} onClick={() => void reject(order)}>
                            <X size={14} /> رفض
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
