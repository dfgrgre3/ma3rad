import React, { useEffect, useState } from 'react';
import {
  Banknote, Bell, ChefHat, ClipboardList, FilePlus2, Lock, MonitorSmartphone, PauseCircle, Printer, Store, User, UserCog, Wallet,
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
  restaurantName?: string;
  terminalId?: string;
  roleName?: string;
  printerName?: string;
  kitchenOk?: boolean;
  noticeCount?: number;
  noticeDanger?: boolean;
  branches?: Array<{ id: string; name: string }>;
  branchId?: string;
  onBranchChange?: (id: string) => void;
  onOpenMenu?: () => void;
  onOpenShift?: () => void;
  onOpenNotices?: () => void;
  onLock?: () => void;
  onSwitchUser?: () => void;
}

const useClock = () => {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  return now;
};

const chip = 'inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1 text-[11px] font-bold text-ink-secondary';
const actionBtn = 'flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-bold text-ink transition hover:border-primary hover:text-primary';

export const PosHeaderBar: React.FC<PosHeaderBarProps> = (props) => {
  const now = useClock();
  const modes = (Object.keys(MODE_LABELS) as RestaurantServiceMode[]).filter((m) => props.enabledModes[m]);
  return (
    <div className="shrink-0 space-y-1.5 border-b border-line bg-surface px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <button type="button" onClick={props.onOpenMenu} className={actionBtn} title="القائمة الرئيسية">
          <Store size={13} /> {props.restaurantName || 'المطعم'}
        </button>
        {/* Order identity */}
        <div className={`flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-black ${props.orderNumber ? 'bg-primary text-white' : 'bg-surface-sunken text-ink-secondary border border-line'}`}>
          <ClipboardList size={15} />
          {props.orderNumber ? `طلب ${props.orderNumber}` : 'طلب جديد'}
          {props.orderStatus === 'OPEN' && <span className="rounded-full bg-white/25 px-1.5 text-[10px]">مفتوح</span>}
        </div>
        <span className={chip}><User size={12} /> {props.cashierName || '—'}{props.roleName ? ` · ${props.roleName}` : ''}</span>
        {props.branches && props.branches.length > 1 && props.onBranchChange ? (
          <select
            value={props.branchId}
            onChange={(e) => props.onBranchChange?.(e.target.value)}
            aria-label="اختيار الفرع"
            className="min-h-8 rounded-lg border border-line bg-surface px-2 text-[11px] font-bold text-ink"
          >
            {props.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        ) : (props.branchName && <span className={chip}>{props.branchName}</span>)}
        {props.terminalId && <span className={chip} title="Terminal ID">جهاز {props.terminalId}</span>}
        <button type="button" onClick={props.onOpenShift} className={actionBtn} title="تفاصيل الوردية">
          <Wallet size={12} />
          {props.shift ? `وردية ${props.shift.shiftNumber}` : 'بدون وردية'}
        </button>
        <span className={chip} dir="ltr">
          {now.toLocaleDateString('ar-EG')} {now.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}
        </span>
        <span className={`${chip} ${props.printerName ? '' : 'text-danger'}`} title={props.printerName || 'لا توجد طابعة مضبوطة'}>
          <Printer size={12} /> {props.printerName ? 'الطابعة متصلة' : 'الطابعة غير مضبوطة'}
        </span>
        <span className={`${chip} ${props.kitchenOk === false ? 'text-danger' : ''}`}>
          <ChefHat size={12} /> {props.kitchenOk === false ? 'مشكلة بالمطبخ' : 'المطبخ متصل'}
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
        <button type="button" onClick={props.onOpenNotices} className={`relative ${actionBtn}`} title="الإشعارات">
          <Bell size={13} /> الإشعارات
          {!!props.noticeCount && (
            <span className={`absolute -top-1.5 -left-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[9px] font-black text-white ${props.noticeDanger ? 'bg-danger' : 'bg-warning'}`}>
              {props.noticeCount}
            </span>
          )}
        </button>
        <button type="button" onClick={props.onLock} className={actionBtn} title="قفل الشاشة">
          <Lock size={13} /> قفل
        </button>
        <button type="button" onClick={props.onSwitchUser} className={actionBtn} title="تبديل المستخدم">
          <UserCog size={13} /> تبديل المستخدم
        </button>
      </div>
    </div>
  );
};
