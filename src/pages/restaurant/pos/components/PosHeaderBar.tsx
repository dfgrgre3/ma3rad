import React from 'react';
import {
  Banknote, ClipboardList, FilePlus2, MonitorSmartphone, PauseCircle, User, Wallet,
} from 'lucide-react';
import type { Customer } from '../../../../types/parties';
import type { CashShift } from '../../../../types/treasury/cash';
import type { RestaurantServiceMode } from '../../../../services/domains/restaurant/types';
import { MODE_LABELS } from '../posShared';

interface PosHeaderBarProps {
  orderNumber: string | null;
  orderStatus: string | null;
  cashierName: string;
  branchName: string;
  shift: CashShift | null;
  mode: RestaurantServiceMode;
  enabledModes: Record<RestaurantServiceMode, boolean>;
  onModeChange: (mode: RestaurantServiceMode) => void;
  online: boolean;
  customers: Customer[];
  customerId: string;
  onCustomerChange: (id: string) => void;
  heldCount: number;
  openOrdersCount: number;
  onNewOrder: () => void;
  onOpenPending: () => void;
  onOpenDrawer: () => void;
  customerDisplayOpen: boolean;
  onToggleCustomerDisplay: () => void;
}

const chip = 'inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-bold text-ink-secondary';
const actionBtn = 'flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-bold text-ink transition hover:border-primary hover:text-primary';

export const PosHeaderBar: React.FC<PosHeaderBarProps> = (props) => {
  const modes = (Object.keys(MODE_LABELS) as RestaurantServiceMode[]).filter((m) => props.enabledModes[m]);
  return (
    <div className="shrink-0 space-y-1.5 border-b border-line bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        {/* Order identity */}
        <div className={`flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-black ${props.orderNumber ? 'bg-primary text-white' : 'bg-surface-sunken text-ink-secondary border border-line'}`}>
          <ClipboardList size={15} />
          {props.orderNumber ? `طلب ${props.orderNumber}` : 'طلب جديد'}
          {props.orderStatus === 'OPEN' && <span className="rounded-full bg-white/25 px-1.5 text-[10px]">مفتوح</span>}
        </div>
        <span className={chip}><User size={12} /> {props.cashierName || '—'}</span>
        {props.branchName && <span className={chip}>{props.branchName}</span>}
        <span className={chip}>
          <Wallet size={12} />
          {props.shift ? `وردية ${props.shift.shiftNumber}` : 'بدون وردية'}
        </span>
        {/* Connection */}
        <span className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold ${props.online ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${props.online ? 'bg-success-soft0' : 'bg-danger-soft0'}`} />
          {props.online ? 'متصل' : 'غير متصل'}
        </span>
        {/* Order type */}
        <div className="flex items-center gap-1" role="group" aria-label="نوع الطلب">
          {modes.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => props.onModeChange(m)}
              aria-pressed={props.mode === m}
              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition ${props.mode === m ? 'bg-primary text-white' : 'bg-surface-sunken text-ink-secondary hover:text-ink'}`}
            >
              {MODE_LABELS[m]}
            </button>
          ))}
        </div>
        {/* Customer */}
        <select
          value={props.customerId}
          onChange={(e) => props.onCustomerChange(e.target.value)}
          aria-label="اختيار العميل"
          className="min-h-8 max-w-44 rounded-lg border border-line bg-surface px-2 text-[11px] font-bold text-ink"
        >
          <option value="">اختر العميل…</option>
          {props.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" onClick={props.onNewOrder} className={actionBtn} title="طلب جديد">
          <FilePlus2 size={13} /> طلب جديد
        </button>
        <button type="button" onClick={props.onOpenPending} className={`relative ${actionBtn}`} title="الطلبات المعلقة والمفتوحة">
          <PauseCircle size={13} />
          الطلبات المعلقة
          {(props.heldCount + props.openOrdersCount) > 0 && (
            <span className="absolute -top-1.5 -left-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-warning px-1 text-[9px] font-black text-ink">
              {props.heldCount + props.openOrdersCount}
            </span>
          )}
        </button>
        <button type="button" onClick={props.onOpenDrawer} className={actionBtn} title="فتح درج النقدية">
          <Banknote size={13} /> فتح الدرج
        </button>
        <button
          type="button"
          onClick={props.onToggleCustomerDisplay}
          aria-pressed={props.customerDisplayOpen}
          className={props.customerDisplayOpen
            ? 'flex items-center gap-1.5 rounded-lg border border-primary bg-primary px-2.5 py-1.5 text-[11px] font-bold text-white transition'
            : actionBtn}
          title="شاشة العميل (شاشة ثانية)"
        >
          <MonitorSmartphone size={13} /> شاشة العميل
        </button>
      </div>
    </div>
  );
};
