import React from 'react';
import type { RestaurantOrder } from '../../../services/domains/restaurant/types';
import { READY_STATUS_LABELS, tracksReadiness, type OrderReadyStatus } from '../../../services/domains/restaurant/restaurantConstants';

const TONE: Record<OrderReadyStatus, string> = {
  PREPARING: 'bg-warning/20 text-warning',
  READY: 'bg-success/20 text-success',
  HANDED_OVER: 'bg-surface-sunken text-ink-secondary',
};

const timeOf = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';

/** Customer-collection info + readiness state (pickup, curbside, drive-thru, room service, catering). */
export const OrderReadinessStrip: React.FC<{
  order: RestaurantOrder;
  onSet?: (status: OrderReadyStatus) => void;
}> = ({ order, onSet }) => {
  const t = order.typeDetails;
  const details = [
    t.scheduledAt && `الموعد ${timeOf(t.scheduledAt)}`,
    t.vehicleInfo && `سيارة: ${t.vehicleInfo}`,
    t.roomNumber && `غرفة ${t.roomNumber}`,
    t.eventGuests && `${t.eventGuests} شخص`,
    (order.guestName || t.vehicleInfo || t.roomNumber) && order.guestName && `العميل: ${order.guestName}`,
  ].filter(Boolean) as string[];
  const tracked = tracksReadiness(order.serviceMode);
  if (!tracked && details.length === 0) return null;
  const allDone = order.items.filter((i) => i.kitchenStatus !== 'VOID').every((i) => i.kitchenStatus === 'READY' || i.kitchenStatus === 'SERVED');

  return (
    <div className="mt-1 space-y-1 rounded-lg bg-surface-sunken px-2 py-1 text-[11px]">
      {details.length > 0 && <div className="text-ink-secondary">{details.join(' · ')}</div>}
      {tracked && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`rounded-full px-2 py-0.5 font-bold ${TONE[t.readyStatus]}`}>{READY_STATUS_LABELS[t.readyStatus]}</span>
          {onSet && t.readyStatus === 'PREPARING' && allDone && (
            <button type="button" className="rounded border border-success px-1.5 py-0.5 font-bold text-success" onClick={() => onSet('READY')}>إعلان الجاهزية</button>
          )}
          {onSet && t.readyStatus === 'READY' && (
            <>
              <button type="button" className="rounded border border-primary px-1.5 py-0.5 font-bold text-primary" onClick={() => onSet('HANDED_OVER')}>تم التسليم للعميل</button>
              <button type="button" className="rounded border border-line px-1.5 py-0.5" onClick={() => onSet('PREPARING')}>تراجع</button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
