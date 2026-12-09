import React from 'react';
import type { RestaurantServiceMode } from '../../../../services/domains/restaurant/types';
import {
  ORDER_TYPE_PROFILES, PAYMENT_POLICY_LABELS, SERVICE_MODE_LABELS, type OrderTypeField,
} from '../../../../services/domains/restaurant/restaurantConstants';
import { fmt, type PosTypeDetailsDraft } from '../posShared';

interface Props {
  mode: RestaurantServiceMode;
  details: PosTypeDetailsDraft;
  onChange: (patch: Partial<PosTypeDetailsDraft>) => void;
  orderTotal: number;
}

const input = 'mt-0.5 w-full rounded-lg border border-line px-2 py-1 text-xs';
const label = 'text-[11px] font-bold text-ink-secondary';

const READY_LABELS: Record<PosTypeDetailsDraft['readyStatus'], string> = {
  PREPARING: 'قيد التحضير', READY: 'جاهز للاستلام', HANDED_OVER: 'تم التسليم',
};

/** Fields specific to the selected order type (pickup time, vehicle, room, catering event…). */
export const PosOrderTypeFields: React.FC<Props> = ({ mode, details, onChange, orderTotal }) => {
  const profile = ORDER_TYPE_PROFILES[mode];
  const has = (f: OrderTypeField) => profile.fields.includes(f);
  const star = (f: OrderTypeField) => (profile.required.includes(f) ? ' *' : '');
  const remaining = Math.max(0, orderTotal - (details.deposit || 0));

  return (
    <div className="space-y-1.5 rounded-lg border border-line bg-surface-sunken p-2">
      <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold text-ink-secondary">
        <span className="rounded-full bg-primary px-2 py-0.5 text-white">{SERVICE_MODE_LABELS[mode]}</span>
        <span>{PAYMENT_POLICY_LABELS[profile.paymentPolicy]}</span>
        <span>· {profile.serviceCharge ? 'رسوم خدمة' : 'بدون رسوم خدمة'}</span>
        <span>· {profile.tax ? 'ضريبة' : 'بدون ضريبة'}</span>
        {profile.packaging && <span>· تغليف</span>}
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {has('scheduledAt') && (
          <label className={`${label} col-span-2`}>{(profile.scheduledLabel ?? 'الموعد') + star('scheduledAt')}
            <input type="datetime-local" className={input} value={details.scheduledAt} onChange={(e) => onChange({ scheduledAt: e.target.value })} />
          </label>
        )}
        {has('vehicleInfo') && (
          <label className={`${label} col-span-2`}>{(mode === 'DRIVE_THRU' ? 'رقم السيارة / مسار الخدمة' : 'بيانات السيارة (رقم / لون / موديل)') + star('vehicleInfo')}
            <input className={input} value={details.vehicleInfo} onChange={(e) => onChange({ vehicleInfo: e.target.value })} />
          </label>
        )}
        {has('roomNumber') && (
          <label className={label}>رقم الغرفة{star('roomNumber')}
            <input className={input} value={details.roomNumber} onChange={(e) => onChange({ roomNumber: e.target.value })} />
          </label>
        )}
        {has('eventGuests') && (
          <label className={label}>عدد الأشخاص{star('eventGuests')}
            <input type="number" min={1} className={input} value={details.eventGuests || ''} onChange={(e) => onChange({ eventGuests: Math.max(0, Number(e.target.value) || 0) })} />
          </label>
        )}
        {has('deposit') && (
          <>
            <label className={label}>العربون
              <input type="number" min={0} step="0.01" className={input} value={details.deposit || ''} onChange={(e) => onChange({ deposit: Math.max(0, Number(e.target.value) || 0) })} />
            </label>
            <div className="flex items-end pb-1 text-[11px] font-bold text-ink-secondary">المتبقي: {fmt(remaining)}</div>
          </>
        )}
        {has('readyStatus') && (
          <label className={`${label} col-span-2`}>حالة الجاهزية
            <select className={input} value={details.readyStatus} onChange={(e) => onChange({ readyStatus: e.target.value as PosTypeDetailsDraft['readyStatus'] })}>
              {(Object.keys(READY_LABELS) as Array<PosTypeDetailsDraft['readyStatus']>).map((k) => <option key={k} value={k}>{READY_LABELS[k]}</option>)}
            </select>
          </label>
        )}
        {has('packagingNotes') && (
          <label className={`${label} col-span-2`}>ملاحظات التغليف
            <input className={input} value={details.packagingNotes} onChange={(e) => onChange({ packagingNotes: e.target.value })} />
          </label>
        )}
        {has('packagingNotes') && (
          <label className={label}>رسوم التغليف
            <input type="number" min={0} step="0.01" className={input} value={details.packagingFee || ''} onChange={(e) => onChange({ packagingFee: Math.max(0, Number(e.target.value) || 0) })} />
          </label>
        )}
        {(has('delivery')) && (
          <label className={`${label} col-span-2`}>تعليمات التوصيل
            <input className={input} value={details.deliveryInstructions} onChange={(e) => onChange({ deliveryInstructions: e.target.value })} />
          </label>
        )}
      </div>
    </div>
  );
};
