import React, { useEffect, useMemo, useState } from 'react';
import { Wallet, Play, Square, ArrowDownToLine, ArrowUpFromLine } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { CashierService } from '../../../services/domains/finance/CashierService';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import type { CashRegister, CashShift } from '../../../types/treasury/cash';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const dtFmt = new Intl.DateTimeFormat('ar-EG', { dateStyle: 'short', timeStyle: 'short' });

interface OpenForm { registerId: string; openingBalance: number }
interface CloseForm { shift: CashShift; actualEndingCash: number; notes: string; blind: boolean; denominationJson: string; managerName: string; differenceReason: string; approvalId: string }
interface MoveForm { shiftId: string; direction: 'IN' | 'OUT'; amount: number; notes: string }

export const RestaurantShiftsPage: React.FC = () => {
  const toast = useToast();
  const cashier = useMemo(() => new CashierService(), []);
  const restaurantService = useMemo(() => new RestaurantService(), []);
  const [loading, setLoading] = useState(true);
  const [registers, setRegisters] = useState<CashRegister[]>([]);
  const [shifts, setShifts] = useState<CashShift[]>([]);
  const [openForm, setOpenForm] = useState<OpenForm | null>(null);
  const [closeForm, setCloseForm] = useState<CloseForm | null>(null);
  const [moveForm, setMoveForm] = useState<MoveForm | null>(null);
  const [tipsTotal, setTipsTotal] = useState<number>(() => {
    try { return JSON.parse(localStorage.getItem('restaurant_tips_pooling_v1') || '{}').tipsTotal ?? 0; } catch { return 0; }
  });
  const [waitersPct, setWaitersPct] = useState<number>(() => {
    try { return JSON.parse(localStorage.getItem('restaurant_tips_pooling_v1') || '{}').waitersPct ?? 70; } catch { return 70; }
  });
  const [waitersCount, setWaitersCount] = useState<number>(() => {
    try { return JSON.parse(localStorage.getItem('restaurant_tips_pooling_v1') || '{}').waitersCount ?? 2; } catch { return 2; }
  });
  const [kitchenCount, setKitchenCount] = useState<number>(() => {
    try { return JSON.parse(localStorage.getItem('restaurant_tips_pooling_v1') || '{}').kitchenCount ?? 2; } catch { return 2; }
  });

  const saveTipsConfig = (patch: { tipsTotal?: number; waitersPct?: number; waitersCount?: number; kitchenCount?: number }) => {
    const next = { tipsTotal, waitersPct, waitersCount, kitchenCount, ...patch };
    try { localStorage.setItem('restaurant_tips_pooling_v1', JSON.stringify(next)); } catch { /* ignore */ }
  };

  const recordTipsDistribution = () => {
    if (tipsTotal <= 0) { toast.error('أدخل إجمالي الإكراميات أولاً'); return; }
    const waitersShare = (tipsTotal * waitersPct) / 100;
    const kitchenShare = (tipsTotal * (100 - waitersPct)) / 100;
    const entry = {
      id: `tips_${Date.now()}`,
      at: new Date().toISOString(),
      shiftId: activeShifts[0]?.id ?? null,
      tipsTotal,
      waitersPct,
      waitersCount,
      kitchenCount,
      waitersShare,
      kitchenShare,
      perWaiter: waitersShare / waitersCount,
      perKitchen: kitchenShare / kitchenCount,
    };
    try {
      const prev = JSON.parse(localStorage.getItem('restaurant_tips_history_v1') || '[]');
      localStorage.setItem('restaurant_tips_history_v1', JSON.stringify([entry, ...prev].slice(0, 50)));
      toast.success('تم حفظ سجل توزيع الإكراميات');
    } catch {
      toast.error('تعذر حفظ سجل توزيع الإكراميات');
    }
  };
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'CLOSED'>('ALL');

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      setRegisters(cashier.getAllRegisters().filter((r) => r.isActive));
      setShifts(cashier.getRecentShifts(50));
    } catch (e: any) {
      toast.error('تعذر تحميل الورديات', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const activeShifts = shifts.filter((s) => s.status === 'OPEN');
  const actor = AuthService.getCurrentUser?.() ?? null;

  const openShift = () => {
    if (!openForm) return;
    setBusy(true);
    try {
      const userId = actor?.id;
      if (!userId) throw new Error('يجب تسجيل الدخول');
      cashier.openShift(openForm.registerId, userId, openForm.openingBalance);
      toast.success('تم فتح الوردية');
      setOpenForm(null); load();
    } catch (e: any) { toast.error('تعذر فتح الوردية', e?.message); }
    finally { setBusy(false); }
  };

  const closeShift = () => {
    if (!closeForm) return;
    // Block closing while restaurant operations on this branch are still open.
    if (closeForm.shift.branchId) {
      try {
        const openOrders = restaurantService.getOpenOrders();
        if (openOrders.length) {
          toast.error(`يوجد ${openOrders.length} طلبات مطعم مفتوحة على الفرع — لا يمكن إغلاق الوردية قبل إغلاقها.`);
          return;
        }
      } catch { /* guard is best-effort */ }
    }
    setBusy(true);
    try {
      cashier.closeShift(
        closeForm.shift.id,
        closeForm.blind ? null : closeForm.actualEndingCash,
        closeForm.notes,
        actor?.id ?? 'usr_admin',
        closeForm.blind || !closeForm.denominationJson.trim()
          ? null
          : (JSON.parse(closeForm.denominationJson) as Record<string, number>),
        closeForm.managerName.trim() || undefined,
        closeForm.differenceReason.trim() || undefined,
        closeForm.approvalId.trim() || undefined,
      );
      toast.success('تم إغلاق الوردية');
      setCloseForm(null); load();
    } catch (e: any) { toast.error('تعذر إغلاق الوردية', e?.message); }
    finally { setBusy(false); }
  };

  const recordMove = () => {
    if (!moveForm) return;
    setBusy(true);
    try {
      cashier.recordCashMovement(moveForm.shiftId, moveForm.direction, moveForm.amount, moveForm.notes);
      toast.success('تم تسجيل الحركة');
      setMoveForm(null); load();
    } catch (e: any) { toast.error('تعذر التسجيل', e?.message); }
    finally { setBusy(false); }
  };

  const shownShifts = shifts.filter((s) => statusFilter === 'ALL' || (statusFilter === 'OPEN' ? s.status === 'OPEN' : s.status !== 'OPEN'));

  const columns: DataTableColumn<CashShift>[] = [
    { key: 'num', header: 'رقم الوردية', render: (s) => <span className="font-mono">{s.shiftNumber}</span> },
    { key: 'register', header: 'الخزينة', render: (s) => s.registerName ?? '—' },
    { key: 'user', header: 'الكاشير', render: (s) => s.userName },
    { key: 'opened', header: 'فُتحت', render: (s) => dtFmt.format(new Date(s.openedAt)) },
    { key: 'opening', header: 'افتتاحي', render: (s) => currency.format(s.openingBalance) },
    { key: 'sales', header: 'مبيعات نقدية', render: (s) => currency.format(s.totalSalesCash ?? 0) },
    { key: 'expected', header: 'المتوقع', render: (s) => currency.format(s.expectedEndingCash ?? 0) },
    { key: 'actual', header: 'الفعلي', render: (s) => s.actualEndingCash != null ? currency.format(s.actualEndingCash) : '—' },
    { key: 'diff', header: 'الفرق', render: (s) => s.cashDifference != null ? (
      <span className={s.cashDifference < 0 ? 'text-danger font-bold' : s.cashDifference > 0 ? 'text-success font-bold' : ''}>
        {currency.format(s.cashDifference)}
      </span>
    ) : '—' },
    { key: 'status', header: 'الحالة', render: (s) => <span className={`rounded-full px-2 py-0.5 text-xs ${s.status === 'OPEN' ? 'bg-success-soft text-success' : 'bg-surface-muted'}`}>{s.status === 'OPEN' ? 'مفتوحة' : 'مغلقة'}</span> },
    {
      key: 'actions', header: '', render: (s) => s.status === 'OPEN' ? (
        <div className="flex gap-1">
          <Button size="sm" variant="secondary" leadingIcon={<ArrowDownToLine size={13} />} onClick={() => setMoveForm({ shiftId: s.id, direction: 'IN', amount: 0, notes: '' })}>إيداع</Button>
          <Button size="sm" variant="secondary" leadingIcon={<ArrowUpFromLine size={13} />} onClick={() => setMoveForm({ shiftId: s.id, direction: 'OUT', amount: 0, notes: '' })}>سحب</Button>
          <Button size="sm" variant="primary" leadingIcon={<Square size={13} />} onClick={() => setCloseForm({ shift: s, actualEndingCash: s.expectedEndingCash ?? 0, notes: '', blind: false, denominationJson: '', managerName: '', differenceReason: '', approvalId: '' })}>إغلاق</Button>
        </div>
      ) : null,
    },
  ];

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="ورديات الكاشير" description="فتح وإغلاق ورديات الصناديق وعدّ النقدية"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <select className="rounded-lg border px-2 py-1 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
              <option value="ALL">كل الورديات</option>
              <option value="OPEN">مفتوحة</option>
              <option value="CLOSED">مغلقة</option>
            </select>
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="ورديات الكاشير" fileName="restaurant-shifts"
              columns={[{ key: 'num', label: 'رقم الوردية' }, { key: 'register', label: 'الخزينة' }, { key: 'user', label: 'الكاشير' }, { key: 'opened', label: 'فُتحت' },
                { key: 'opening', label: 'افتتاحي', type: 'number' }, { key: 'sales', label: 'مبيعات نقدية', type: 'number' }, { key: 'expected', label: 'المتوقع', type: 'number' },
                { key: 'actual', label: 'الفعلي', type: 'number' }, { key: 'diff', label: 'الفرق', type: 'number' }, { key: 'status', label: 'الحالة' }]}
              rows={shownShifts.map((s) => ({ num: s.shiftNumber, register: s.registerName ?? '', user: s.userName, opened: dtFmt.format(new Date(s.openedAt)),
                opening: s.openingBalance, sales: s.totalSalesCash ?? 0, expected: s.expectedEndingCash ?? 0, actual: s.actualEndingCash ?? '', diff: s.cashDifference ?? '',
                status: s.status === 'OPEN' ? 'مفتوحة' : 'مغلقة' }))}
            />
            <Button variant="primary" leadingIcon={<Play size={16} />} onClick={() => setOpenForm({ registerId: registers[0]?.id ?? '', openingBalance: cashier.getSuggestedOpeningBalance(registers[0]?.id ?? '') })}>فتح وردية</Button>
          </div>
        )} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatCard label="ورديات مفتوحة" value={activeShifts.length} icon={<Wallet size={18} />} tone={activeShifts.length ? 'warning' : 'default'} />
        <StatCard label="خزائن نشطة" value={registers.length} />
        <StatCard label="إجمالي المبيعات النقدية (مفتوحة)" value={currency.format(activeShifts.reduce((s, x) => s + (x.totalSalesCash ?? 0), 0))} />
      </div>

      {/* Tips Pooling */}
      <Card className="p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold">توزيع الإكراميات (Tips Pooling)</h3>
          <div className="flex items-center gap-2">
            <span className="text-xs text-[var(--cerami-muted)]">حساب نصيب الصالة والمطبخ في نهاية الوردية</span>
            <Button size="sm" variant="secondary" onClick={recordTipsDistribution}>حفظ التوزيع</Button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <label className="text-xs">
            <span className="mb-1 block font-medium">إجمالي الإكراميات</span>
            <input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={tipsTotal} onChange={(e) => { const v = Math.max(0, Number(e.target.value)); setTipsTotal(v); saveTipsConfig({ tipsTotal: v }); }} />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium">نسبة الصالة / الويترز (%)</span>
            <input type="number" min={0} max={100} className="w-full rounded-lg border px-2 py-1.5" value={waitersPct} onChange={(e) => { const v = Math.min(100, Math.max(0, Number(e.target.value))); setWaitersPct(v); saveTipsConfig({ waitersPct: v }); }} />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium">عدد الويترز</span>
            <input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={waitersCount} onChange={(e) => { const v = Math.max(1, Number(e.target.value)); setWaitersCount(v); saveTipsConfig({ waitersCount: v }); }} />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium">عدد طاقم المطبخ</span>
            <input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={kitchenCount} onChange={(e) => { const v = Math.max(1, Number(e.target.value)); setKitchenCount(v); saveTipsConfig({ kitchenCount: v }); }} />
          </label>
        </div>
        {tipsTotal > 0 && (
          <div className="mt-3 flex flex-wrap gap-4 rounded-xl bg-[var(--cerami-surface-2)] p-3 text-xs">
            <div>نصيب الصالة ({waitersPct}%): <b>{currency.format((tipsTotal * waitersPct) / 100)}</b> — للفرد: <b className="text-primary">{currency.format(((tipsTotal * waitersPct) / 100) / waitersCount)}</b></div>
            <div>نصيب المطبخ ({100 - waitersPct}%): <b>{currency.format((tipsTotal * (100 - waitersPct)) / 100)}</b> — للفرد: <b className="text-primary">{currency.format(((tipsTotal * (100 - waitersPct)) / 100) / kitchenCount)}</b></div>
          </div>
        )}
      </Card>

      <Card className="p-4">
        {loading ? <LoadingState /> : (
          <DataTable ariaLabel="ورديات الكاشير" columns={columns} rows={shownShifts} rowKey={(s) => s.id}
            emptyTitle="لا توجد ورديات" emptyDescription="افتح أول وردية لبدء العمل" />
        )}
      </Card>

      <Modal open={!!openForm} onClose={() => setOpenForm(null)} title="فتح وردية" size="sm"
        footer={<><Button variant="secondary" onClick={() => setOpenForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={openShift}>فتح</Button></>}>
        {openForm && (
          <div className="space-y-3">
            <FormField label="الخزينة" required>
              <select className="w-full rounded-lg border px-2 py-1.5" value={openForm.registerId} onChange={(e) => setOpenForm({ ...openForm, registerId: e.target.value, openingBalance: cashier.getSuggestedOpeningBalance(e.target.value) })}>
                {registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </FormField>
            <FormField label="الرصيد الافتتاحي" hint="يُقترح رصيد آخر إغلاق للخزينة">
              <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={openForm.openingBalance} onChange={(e) => setOpenForm({ ...openForm, openingBalance: Number(e.target.value) })} />
            </FormField>
          </div>
        )}
      </Modal>

      <Modal open={!!closeForm} onClose={() => setCloseForm(null)} title={`إغلاق وردية ${closeForm?.shift.shiftNumber ?? ''}`} size="sm"
        footer={<><Button variant="secondary" onClick={() => setCloseForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={closeShift}>إغلاق الوردية</Button></>}>
        {closeForm && (
          <div className="space-y-3">
            <div className="rounded-lg bg-[var(--cerami-surface-2)] p-3 text-sm space-y-1">
              <div className="flex justify-between"><span>الرصيد المتوقع</span><b>{closeForm.blind ? '— (وهمي)' : currency.format(closeForm.shift.expectedEndingCash ?? 0)}</b></div>
              <div className="flex justify-between"><span>مبيعات نقدية</span><b>{currency.format(closeForm.shift.totalSalesCash ?? 0)}</b></div>
            </div>
            {closeForm.blind ? (
              <p className="rounded-lg bg-[var(--cerami-surface-2)] px-3 py-2 text-[11px] font-bold text-ink-secondary">
                وضع الإغلاق الظاهري: لا يُظهر المبلغ المتوقع ولا يُدخل العد النقدي.
              </p>
            ) : (
              <>
                <FormField label="النقد الفعلي بعد العد" required>
                  <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={closeForm.actualEndingCash} onChange={(e) => setCloseForm({ ...closeForm, actualEndingCash: Number(e.target.value) })} />
                </FormField>
              </>
            )}
            <FormField label="عدّ فئات النقد (JSON — اختياري)">
              <textarea
                className="h-20 w-full rounded-lg border px-2 py-1.5 font-mono text-xs"
                dir="ltr"
                placeholder='{"200": 2, "100": 5, "50": 1}'
                value={closeForm.denominationJson}
                onChange={(e) => setCloseForm({ ...closeForm, denominationJson: e.target.value })}
              />
            </FormField>
            <FormField label="ملاحظات الإغلاق"><input className="w-full rounded-lg border px-2 py-1.5" value={closeForm.notes} onChange={(e) => setCloseForm({ ...closeForm, notes: e.target.value })} /></FormField>
            <FormField label="مدير الاعتماد (اختياري)"><input className="w-full rounded-lg border px-2 py-1.5" value={closeForm.managerName} onChange={(e) => setCloseForm({ ...closeForm, managerName: e.target.value })} placeholder="اسم المدير الذي يُعتمد عن الفرق" /></FormField>
            <FormField label="سبب الفرق (عجز / زيادة)"><input className="w-full rounded-lg border px-2 py-1.5" value={closeForm.differenceReason} onChange={(e) => setCloseForm({ ...closeForm, differenceReason: e.target.value })} placeholder="فرق بسبب …" /></FormField>
            <FormField label="معرّف اعتماد المدير"><input className="w-full rounded-lg border px-2 py-1.5" value={closeForm.approvalId} onChange={(e) => setCloseForm({ ...closeForm, approvalId: e.target.value })} placeholder="معرّف موافقة التسويات" /></FormField>
            <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold">
              <input type="checkbox" checked={closeForm.blind} onChange={(e) => setCloseForm({ ...closeForm, blind: e.target.checked })} />
              إغلاق بلا عدّ نقدي (إخفاء المتوقع قبل العد)
            </label>
          </div>
        )}
      </Modal>

      <Modal open={!!moveForm} onClose={() => setMoveForm(null)} title={moveForm?.direction === 'IN' ? 'إيداع نقدي' : 'سحب نقدي'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setMoveForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={recordMove}>تسجيل</Button></>}>
        {moveForm && (
          <div className="space-y-3">
            <FormField label="المبلغ" required><input type="number" min={0.01} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={moveForm.amount} onChange={(e) => setMoveForm({ ...moveForm, amount: Number(e.target.value) })} /></FormField>
            <FormField label="السبب"><input className="w-full rounded-lg border px-2 py-1.5" value={moveForm.notes} onChange={(e) => setMoveForm({ ...moveForm, notes: e.target.value })} placeholder="تغذية صحن، مصروفات…" /></FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};
