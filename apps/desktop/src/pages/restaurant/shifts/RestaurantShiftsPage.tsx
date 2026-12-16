import React, { useEffect, useMemo, useRef, useState } from 'react';
import { restaurantSettingsRouted } from '../../../services/domains/restaurant/restaurantSettingsRouted';
import { Wallet, Play, Square, ArrowDownToLine, ArrowUpFromLine, Receipt, Calculator, Printer } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { CASH_COUNTER_KIND_LABEL } from '../../../types/treasury/cash';
import { createRoutedCashierService } from '../../../services/domains/finance/financeLanOps';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import {
  restaurantSettingsService,
  RESTAURANT_TIPS_POOLING_DEFAULTS,
  type RestaurantTipsPoolingConfig,
} from '../../../services/domains/restaurant/RestaurantSettingsService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { FinanceEnterpriseService } from '../../../services/domains/finance/FinanceEnterpriseService';
import type { ExpenseCategory } from '../../../types/treasury/cash';
import type { CashRegister, CashShift } from '../../../types/treasury/cash';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { TipsDistributionPanel } from './TipsDistributionPanel';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const dtFmt = new Intl.DateTimeFormat('ar-EG', { dateStyle: 'short', timeStyle: 'short' });

interface OpenForm { registerId: string; openingBalance: number }
interface CloseForm { shift: CashShift; actualEndingCash: number; notes: string; blind: boolean; denominationJson: string; managerName: string; differenceReason: string; approvalId: string }
interface MoveForm { shiftId: string; direction: 'IN' | 'OUT'; amount: number; notes: string; counterKind: 'BANK' | 'SAFE' | 'OTHER' }
interface ExpenseForm { shiftId: string; registerId: string; category: string; amount: number; description: string; recipient: string; costCenterId: string; attachment: string | null; attachmentName: string | null }
interface CountForm { shiftId: string; counted: number; notes: string; blind: boolean; result: { expected: number; difference: number } | null }
interface ReconState { shift: CashShift; data: { ok: boolean; issues: string[]; cashSalesRecorded: number; cashSalesPayments: number; cardSalesRecorded: number; cardSalesPayments: number; transferSalesRecorded: number; transferSalesPayments: number; billedOrders: number; openOrders: number; pendingRecipeDeductions: number }; providerCard: string }

export const RestaurantShiftsPage: React.FC = () => {
  const toast = useToast();
  const cashier = useMemo(() => createRoutedCashierService(), []);
  const restaurantService = useMemo(() => new RestaurantService(), []);
  const [loading, setLoading] = useState(true);
  const [registers, setRegisters] = useState<CashRegister[]>([]);
  const [shifts, setShifts] = useState<CashShift[]>([]);
  const [openForm, setOpenForm] = useState<OpenForm | null>(null);
  const [closeForm, setCloseForm] = useState<CloseForm | null>(null);
  const [moveForm, setMoveForm] = useState<MoveForm | null>(null);
  const can = usePermission();
  const canApproveVariance = can('ui.cashier.cashier.approve_variance');
  const [expenseForm, setExpenseForm] = useState<ExpenseForm | null>(null);
  const [countForm, setCountForm] = useState<CountForm | null>(null);
  const [recon, setRecon] = useState<ReconState | null>(null);
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);
  const [costCenters, setCostCenters] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [tipsCfg, setTipsCfg] = useState<RestaurantTipsPoolingConfig>(() => {
    try { return restaurantSettingsService.getTipsPoolingConfig(); }
    catch { return RESTAURANT_TIPS_POOLING_DEFAULTS; }
  });
  const { tipsTotal, waitersPct, waitersCount, kitchenCount } = tipsCfg;

  const saveTipsConfig = async (patch: Partial<RestaurantTipsPoolingConfig>) => {
    const next = { ...tipsCfg, ...patch };
    setTipsCfg(next);
    try {
      await restaurantSettingsRouted.saveTipsPoolingConfig(next);
    } catch (e: any) {
      toast.error('تعذر حفظ إعدادات الإكراميات', e?.message);
    }
  };

  const recordTipsDistribution = async () => {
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
      await restaurantSettingsRouted.appendTipsDistribution(entry);
      toast.success('تم حفظ سجل توزيع الإكراميات');
    } catch (e: any) {
      toast.error('تعذر حفظ سجل توزيع الإكراميات', e?.message);
    }
  };
  const [busy, setBusy] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'OPEN' | 'CLOSED'>('ALL');
  const openingBalanceRequest = useRef(0);

  const load = async (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      const [registerRows, shiftRows] = await Promise.all([
        cashier.getAllRegistersAsync(),
        cashier.getRecentShiftsAsync(50),
      ]);
      setRegisters(registerRows.filter((r) => r.isActive));
      setShifts(shiftRows);
      try {
        const categoryRows = await cashier.getExpenseCategoriesAsync();
        setCategories((categoryRows as ExpenseCategory[]).filter((c) => c.is_restaurant));
      } catch (error) {
        toast.error('تعذر تحميل تصنيفات المصروفات', error instanceof Error ? error.message : undefined);
      }
      try { setCostCenters(new FinanceEnterpriseService().getCostCenters().map((c: any) => ({ id: c.id, code: c.code, name: c.name }))); } catch { /* no finance view permission */ }
    } catch (e: any) {
      toast.error('تعذر تحميل الورديات', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => { void load(true); }, 30000, false);

  const loadSuggestedOpeningBalance = async (registerId: string) => {
    if (!registerId) return;
    const request = ++openingBalanceRequest.current;
    try {
      const openingBalance = await cashier.getSuggestedOpeningBalanceAsync(registerId);
      setOpenForm((current) => request === openingBalanceRequest.current && current?.registerId === registerId
        ? { ...current, openingBalance }
        : current);
    } catch (e: any) {
      if (request === openingBalanceRequest.current) {
        toast.error('تعذر تحميل الرصيد الافتتاحي', e?.message);
      }
    }
  };

  const beginOpenShift = () => {
    const registerId = registers[0]?.id ?? '';
    setOpenForm({ registerId, openingBalance: 0 });
    void loadSuggestedOpeningBalance(registerId);
  };

  const changeOpenRegister = (registerId: string) => {
    setOpenForm((current) => current ? { ...current, registerId } : current);
    void loadSuggestedOpeningBalance(registerId);
  };

  const activeShifts = shifts.filter((s) => s.status === 'OPEN');
  const actor = AuthService.getCurrentUser?.() ?? null;

  const openShift = async () => {
    if (!openForm) return;
    setBusy(true);
    try {
      const userId = actor?.id;
      if (!userId) throw new Error('يجب تسجيل الدخول');
      await cashier.openShift(openForm.registerId, userId, openForm.openingBalance);
      toast.success('تم فتح الوردية');
      setOpenForm(null); void load();
    } catch (e: any) { toast.error('تعذر فتح الوردية', e?.message); }
    finally { setBusy(false); }
  };

  const closeShift = async () => {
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
      await cashier.closeShift(
        closeForm.shift.id,
        closeForm.actualEndingCash,
        closeForm.notes,
        actor?.id ?? 'usr_admin',
        !closeForm.denominationJson.trim()
          ? null
          : (JSON.parse(closeForm.denominationJson) as Record<string, number>),
        closeForm.managerName.trim() || undefined,
        closeForm.differenceReason.trim() || undefined,
        closeForm.approvalId.trim() || undefined,
      );
      toast.success('تم إغلاق الوردية');
      setCloseForm(null); void load();
    } catch (e: any) { toast.error('تعذر إغلاق الوردية', e?.message); }
    finally { setBusy(false); }
  };

  const recordMove = async () => {
    if (!moveForm) return;
    setBusy(true);
    try {
      await cashier.recordCashMovement(moveForm.shiftId, moveForm.direction, moveForm.amount, moveForm.notes, moveForm.counterKind);
      toast.success('تم تسجيل الحركة');
      setMoveForm(null); void load();
    } catch (e: any) { toast.error('تعذر التسجيل', e?.message); }
    finally { setBusy(false); }
  };

  const saveExpense = async () => {
    if (!expenseForm) return;
    setBusy(true);
    try {
      await cashier.addExpense(
        expenseForm.category, expenseForm.amount, expenseForm.description, expenseForm.registerId, expenseForm.shiftId,
        'CASH', expenseForm.recipient, actor?.id ?? 'usr_admin',
        { attachment: expenseForm.attachment, attachmentName: expenseForm.attachmentName, costCenterId: expenseForm.costCenterId || null, enforceReceipt: true },
      );
      toast.success('تم تسجيل المصروف النقدي وترحيله محاسبيًا');
      setExpenseForm(null); void load();
    } catch (e: any) { toast.error('تعذر تسجيل المصروف', e?.message); }
    finally { setBusy(false); }
  };

  const saveCount = async () => {
    if (!countForm) return;
    setBusy(true);
    try {
      const res = await cashier.recordCashCount(countForm.shiftId, countForm.counted, countForm.notes);
      setCountForm({ ...countForm, result: { expected: res.expected, difference: res.difference } });
      toast.success('تم تسجيل الجرد');
    } catch (e: any) { toast.error('تعذر تسجيل الجرد', e?.message); }
    finally { setBusy(false); }
  };

  const printShiftReport = async (s: CashShift) => {
    let moves: Awaited<ReturnType<typeof cashier.getCashMovementsAsync>>;
    let exps: Array<{ category: string; amount: number; description: string }>;
    try {
      [moves, exps] = await Promise.all([
        cashier.getCashMovementsAsync(s.id),
        cashier.getAllExpensesAsync().then((rows) => rows.filter((expense) => expense.shiftId === s.id)),
      ]);
    } catch (error) {
      toast.error('تعذر تحميل بيانات تقرير الوردية', error instanceof Error ? error.message : undefined);
      return;
    }
    const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
    const win = window.open('', '_blank', 'width=720,height=900');
    if (!win) { toast.error('تعذر فتح نافذة الطباعة'); return; }
    const row = (a: string, b: unknown) => `<tr><td>${esc(a)}</td><td style="text-align:left"><b>${esc(b)}</b></td></tr>`;
    win.document.write(`<html dir="rtl"><head><title>تقرير وردية ${esc(s.shiftNumber)}</title><style>body{font-family:Tahoma;padding:20px}table{width:100%;border-collapse:collapse;margin-bottom:14px}td,th{border-bottom:1px solid #ddd;padding:5px;font-size:13px;text-align:right}h3{margin:14px 0 6px}</style></head><body>
      <h2>تقرير الوردية ${esc(s.shiftNumber)}</h2>
      <table>${row('الكاشير', s.userName)}${row('الخزينة', s.registerName)}${row('فُتحت', dtFmt.format(new Date(s.openedAt)))}${row('أُغلقت', s.closedAt ? dtFmt.format(new Date(s.closedAt)) : '—')}
      ${row('رصيد الافتتاح', currency.format(s.openingBalance))}${row('مبيعات نقدية', currency.format(s.totalSalesCash ?? 0))}${row('مبيعات بطاقة', currency.format(s.totalSalesCard ?? 0))}
      ${row('مقبوضات عملاء', currency.format(s.totalCustomerPayments ?? 0))}${row('مدفوعات موردين', currency.format(s.totalSupplierPayments ?? 0))}${row('مصروفات نقدية', currency.format(s.totalExpenses ?? 0))}
      ${row('مرتجعات', currency.format(s.totalRefunds ?? 0))}${row('إيداعات', currency.format(s.cashInTotal ?? 0))}${row('سحوبات', currency.format(s.cashOutTotal ?? 0))}
      ${row('الرصيد المتوقع', currency.format(s.expectedEndingCash ?? 0))}${row('النقد الفعلي', s.actualEndingCash != null ? currency.format(s.actualEndingCash) : '—')}${row('فرق الصندوق', s.cashDifference != null ? currency.format(s.cashDifference) : '—')}
      ${s.differenceReason ? row('سبب الفرق', s.differenceReason) : ''}${s.approvalId ? row('اعتماد التسوية', String(s.approvalId).startsWith('direct:') ? 'صلاحية اعتماد مستقلة' : s.approvalId) : ''}</table>
      <h3>الحركات النقدية</h3><table>${moves.map((m) => `<tr><td>${m.direction === 'IN' ? 'إيداع' : 'سحب'}${m.counterKind && CASH_COUNTER_KIND_LABEL[m.counterKind] ? ` (${CASH_COUNTER_KIND_LABEL[m.counterKind]})` : ''}</td><td>${esc(m.notes ?? '')}</td><td>${currency.format(m.amount)}</td></tr>`).join('') || '<tr><td>لا توجد</td></tr>'}</table>
      <h3>المصروفات</h3><table>${exps.map((e) => `<tr><td>${esc(e.category)}</td><td>${esc(e.description)}</td><td>${currency.format(e.amount)}</td></tr>`).join('') || '<tr><td>لا توجد</td></tr>'}</table>
      <script>window.onload=function(){window.print();}</script></body></html>`);
    win.document.close();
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
          <Button size="sm" variant="ghost" iconOnly title="طباعة تقرير الوردية" leadingIcon={<Printer size={13} />} onClick={() => printShiftReport(s)} />
          <Button size="sm" variant="secondary" leadingIcon={<ArrowDownToLine size={13} />} onClick={() => setMoveForm({ shiftId: s.id, direction: 'IN', amount: 0, notes: '', counterKind: 'OTHER' })}>إيداع</Button>
          <Button size="sm" variant="secondary" leadingIcon={<ArrowUpFromLine size={13} />} onClick={() => setMoveForm({ shiftId: s.id, direction: 'OUT', amount: 0, notes: '', counterKind: 'BANK' })}>سحب</Button>
          <Button size="sm" variant="secondary" leadingIcon={<Receipt size={13} />} onClick={() => setExpenseForm({ shiftId: s.id, registerId: s.registerId, category: categories[0]?.name ?? '', amount: 0, description: '', recipient: '', costCenterId: '', attachment: null, attachmentName: null })}>مصروف</Button>
          <Button size="sm" variant="secondary" leadingIcon={<Calculator size={13} />} onClick={() => setCountForm({ shiftId: s.id, counted: 0, notes: '', blind: true, result: null })}>جرد</Button>
          <Button size="sm" variant="secondary" leadingIcon={<Receipt size={13} />} onClick={async () => { try { const data = await cashier.getRestaurantCloseReconciliation(s.id); setRecon({ shift: s, data, providerCard: '' }); } catch (e: any) { toast.error('تعذرت المطابقة', e?.message); } }}>مطابقة</Button>
          <Button size="sm" variant="primary" leadingIcon={<Square size={13} />} onClick={() => setCloseForm({ shift: s, actualEndingCash: 0, notes: '', blind: true, denominationJson: '', managerName: '', differenceReason: '', approvalId: '' })}>إغلاق</Button>
        </div>
      ) : (
        <Button size="sm" variant="ghost" leadingIcon={<Printer size={13} />} onClick={() => { void printShiftReport(s); }}>تقرير</Button>
      ),
    },
  ];

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="ورديات الكاشير والخزينة" description="فتح وردية برصيد افتتاحي مقترح من آخر إغلاق، نقدية متوقعة وإجماليات بكل وسيلة دفع، جرد أعمى دون كشف المتوقع، فرق بسبب إلزامي واعتماد مدير مستقل، منع إغلاق مع معاملات غير مكتملة، مطابقة مزود الدفع، وإقفال يومي وأداء كاشير — كل مبلغ مرتبط بفاتورة أو حركة أو مستند"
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
            <Button variant="primary" leadingIcon={<Play size={16} />} onClick={beginOpenShift}>فتح وردية</Button>
          </div>
        )} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatCard label="ورديات مفتوحة" value={activeShifts.length} icon={<Wallet size={18} />} tone={activeShifts.length ? 'warning' : 'default'} />
        <StatCard label="خزائن نشطة" value={registers.length} />
        <StatCard label="إجمالي المبيعات النقدية (مفتوحة)" value={currency.format(activeShifts.reduce((s, x) => s + (x.totalSalesCash ?? 0), 0))} />
      </div>

      <Card className="p-4">
        <h3 className="mb-2 text-sm font-bold">الإقفال اليومي وأداء الكاشير (من الورديات المعروضة)</h3>
        {(() => {
          const todayStr = new Date().toDateString();
          const closedToday = shifts.filter((s) => s.status !== 'OPEN' && s.closedAt && new Date(s.closedAt).toDateString() === todayStr);
          const netDiff = closedToday.reduce((sum, s) => sum + (s.cashDifference ?? 0), 0);
          const byCashier = new Map<string, { name: string; count: number; sales: number; shortages: number; overages: number; net: number }>();
          for (const s of shifts.filter((x) => x.status !== 'OPEN')) {
            const cur = byCashier.get(s.userName) ?? { name: s.userName, count: 0, sales: 0, shortages: 0, overages: 0, net: 0 };
            cur.count++; cur.sales += (s.totalSalesCash ?? 0) + (s.totalSalesCard ?? 0) + (s.totalSalesTransfer ?? 0);
            if ((s.cashDifference ?? 0) < 0) cur.shortages++; if ((s.cashDifference ?? 0) > 0) cur.overages++;
            cur.net += s.cashDifference ?? 0; byCashier.set(s.userName, cur);
          }
          return (
            <div className="space-y-2 text-sm">
              <p>ورديات أُغلقت اليوم: <b>{closedToday.length}</b> • صافي فروقها: <b className={netDiff < 0 ? 'text-danger' : netDiff > 0 ? 'text-success' : ''}>{currency.format(netDiff)}</b> • مبيعاتها النقدية: <b>{currency.format(closedToday.reduce((sum, s) => sum + (s.totalSalesCash ?? 0), 0))}</b></p>
              {[...byCashier.values()].length === 0 ? <p className="text-muted text-xs">لا ورديات مغلقة في القائمة الحالية.</p> : [...byCashier.values()].map((c) => (
                <p key={c.name} className="text-xs">• {c.name}: {c.count} وردية مغلقة • مبيعات {currency.format(c.sales)} • عجز ×{c.shortages} • زيادة ×{c.overages} • صافي <b className={c.net < 0 ? 'text-danger' : c.net > 0 ? 'text-success' : ''}>{currency.format(c.net)}</b></p>
              ))}
            </div>
          );
        })()}
      </Card>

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
            <input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={tipsTotal} onChange={(e) => { const v = Math.max(0, Number(e.target.value)); saveTipsConfig({ tipsTotal: v }); }} />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium">نسبة الصالة / الويترز (%)</span>
            <input type="number" min={0} max={100} className="w-full rounded-lg border px-2 py-1.5" value={waitersPct} onChange={(e) => { const v = Math.min(100, Math.max(0, Number(e.target.value))); saveTipsConfig({ waitersPct: v }); }} />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium">عدد الويترز</span>
            <input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={waitersCount} onChange={(e) => { const v = Math.max(1, Number(e.target.value)); saveTipsConfig({ waitersCount: v }); }} />
          </label>
          <label className="text-xs">
            <span className="mb-1 block font-medium">عدد طاقم المطبخ</span>
            <input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={kitchenCount} onChange={(e) => { const v = Math.max(1, Number(e.target.value)); saveTipsConfig({ kitchenCount: v }); }} />
          </label>
        </div>
        {tipsTotal > 0 && (
          <div className="mt-3 flex flex-wrap gap-4 rounded-xl bg-[var(--cerami-surface-2)] p-3 text-xs">
            <div>نصيب الصالة ({waitersPct}%): <b>{currency.format((tipsTotal * waitersPct) / 100)}</b> — للفرد: <b className="text-primary">{currency.format(((tipsTotal * waitersPct) / 100) / waitersCount)}</b></div>
            <div>نصيب المطبخ ({100 - waitersPct}%): <b>{currency.format((tipsTotal * (100 - waitersPct)) / 100)}</b> — للفرد: <b className="text-primary">{currency.format(((tipsTotal * (100 - waitersPct)) / 100) / kitchenCount)}</b></div>
          </div>
        )}
      </Card>

      <TipsDistributionPanel />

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
              <select className="w-full rounded-lg border px-2 py-1.5" value={openForm.registerId} onChange={(e) => changeOpenRegister(e.target.value)}>
                {registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </FormField>
            <FormField label="الرصيد الافتتاحي" hint="يُقترح رصيد آخر إغلاق للخزينة">
              <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={openForm.openingBalance} onChange={(e) => {
                openingBalanceRequest.current += 1;
                setOpenForm({ ...openForm, openingBalance: Number(e.target.value) });
              }} />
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
            {closeForm.blind && (
              <p className="rounded-lg bg-[var(--cerami-surface-2)] px-3 py-2 text-[11px] font-bold text-ink-secondary">
                جرد أعمى: عُدّ النقدية فعليًا دون رؤية المتوقع؛ يُحسب الفرق ويُعتمد عند الإغلاق.
              </p>
            )}
            <FormField label="النقد الفعلي بعد العد" required>
              <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={closeForm.actualEndingCash} onChange={(e) => setCloseForm({ ...closeForm, actualEndingCash: Number(e.target.value) })} />
            </FormField>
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
            <FormField label="سبب الفرق (عجز / زيادة)" hint="مطلوب عند وجود فرق بين المتوقع والفعلي"><input className="w-full rounded-lg border px-2 py-1.5" value={closeForm.differenceReason} onChange={(e) => setCloseForm({ ...closeForm, differenceReason: e.target.value })} placeholder="فرق بسبب …" /></FormField>
            {!closeForm.blind && closeForm.actualEndingCash !== (closeForm.shift.expectedEndingCash ?? 0) && (
              <div className="rounded-lg border border-warning-border bg-warning-soft p-2 text-xs text-warning">
                {canApproveVariance
                  ? 'لديك صلاحية «اعتماد تسوية فرق الصندوق» — ستُعتمد التسوية مباشرة وتُسجَّل باسمك ويُرحَّل الفرق محاسبيًا.'
                  : 'لا تملك صلاحية اعتماد فرق الصندوق. سيُسجَّل طلب موافقة يقرّره مستخدم آخر، ثم أعد الإغلاق وأدخل رقم الاعتماد.'}
              </div>
            )}
            {!canApproveVariance && (
              <FormField label="رقم اعتماد التسوية (بعد موافقة المدير)"><input className="w-full rounded-lg border px-2 py-1.5" value={closeForm.approvalId} onChange={(e) => setCloseForm({ ...closeForm, approvalId: e.target.value })} placeholder="apr_…" /></FormField>
            )}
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
            <FormField label={moveForm.direction === 'OUT' ? 'السبب (مطلوب)' : 'السبب'}><input className="w-full rounded-lg border px-2 py-1.5" value={moveForm.notes} onChange={(e) => setMoveForm({ ...moveForm, notes: e.target.value })} placeholder="تغذية صحن، توريد للخزنة…" /></FormField>
            <FormField label="الطرف المقابل" hint="«البنك» يُرحَّل محاسبيًا بين الصندوق وحساب البنك">
              <select className="w-full rounded-lg border px-2 py-1.5" value={moveForm.counterKind} onChange={(e) => setMoveForm({ ...moveForm, counterKind: e.target.value as MoveForm['counterKind'] })}>
                <option value="BANK">{moveForm.direction === 'OUT' ? 'إيداع في البنك' : 'سحب من البنك'}</option>
                <option value="SAFE">خزنة داخلية</option>
                <option value="OTHER">أخرى</option>
              </select>
            </FormField>
          </div>
        )}
      </Modal>

      <Modal open={!!expenseForm} onClose={() => setExpenseForm(null)} title="مصروف نقدي من الوردية" size="sm"
        footer={<><Button variant="secondary" onClick={() => setExpenseForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveExpense}>تسجيل</Button></>}>
        {expenseForm && (() => {
          const cat = categories.find((c) => c.name === expenseForm.category);
          return (
            <div className="space-y-3">
              <FormField label="التصنيف" required hint={cat?.account_code ? `يُرحَّل على الحساب ${cat.account_code}` : undefined}>
                <select className="w-full rounded-lg border px-2 py-1.5" value={expenseForm.category} onChange={(e) => setExpenseForm({ ...expenseForm, category: e.target.value })}>
                  {categories.map((c) => <option key={c.id} value={c.name}>{c.name}</option>)}
                </select>
              </FormField>
              <FormField label="المبلغ" required><input type="number" min={0.01} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={expenseForm.amount} onChange={(e) => setExpenseForm({ ...expenseForm, amount: Number(e.target.value) })} /></FormField>
              <FormField label="البيان" required><input className="w-full rounded-lg border px-2 py-1.5" value={expenseForm.description} onChange={(e) => setExpenseForm({ ...expenseForm, description: e.target.value })} /></FormField>
              <FormField label="المستفيد"><input className="w-full rounded-lg border px-2 py-1.5" value={expenseForm.recipient} onChange={(e) => setExpenseForm({ ...expenseForm, recipient: e.target.value })} /></FormField>
              <FormField label="مركز التكلفة" hint="الافتراضي: مركز تكلفة الفرع">
                <select className="w-full rounded-lg border px-2 py-1.5" value={expenseForm.costCenterId} onChange={(e) => setExpenseForm({ ...expenseForm, costCenterId: e.target.value })}>
                  <option value="">مركز تكلفة الفرع</option>
                  {costCenters.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}
                </select>
              </FormField>
              <FormField label={`مستند الإثبات${cat?.requires_receipt ? ' (مطلوب)' : ''}`}>
                <input type="file" accept="image/*,application/pdf" className="w-full text-xs"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) { setExpenseForm({ ...expenseForm, attachment: null, attachmentName: null }); return; }
                    if (f.size > 2_000_000) { toast.error('المرفق كبير (الحد 2 ميجابايت)'); return; }
                    const reader = new FileReader();
                    reader.onload = () => setExpenseForm((prev) => prev ? { ...prev, attachment: String(reader.result), attachmentName: f.name } : prev);
                    reader.readAsDataURL(f);
                  }} />
              </FormField>
              <p className="text-[11px] text-[var(--cerami-muted)]">قد يتطلب المصروف موافقة إذا تجاوز سقف سياسة الموافقات أو الحد اليومي.</p>
            </div>
          );
        })()}
      </Modal>

      <Modal open={!!recon} onClose={() => setRecon(null)} title={recon ? `مطابقة الوردية ${recon.shift.shiftNumber}` : ''} size="md"
        footer={<Button variant="secondary" onClick={() => setRecon(null)}>إغلاق</Button>}>
        {recon && (
          <div className="space-y-2 text-sm">
            <p>فواتير مطعم مفوترة: <b>{recon.data.billedOrders}</b> • طلبات مفتوحة: <b className={recon.data.openOrders ? 'text-danger' : ''}>{recon.data.openOrders}</b> • استهلاك وصفة فاشل: <b className={recon.data.pendingRecipeDeductions ? 'text-danger' : ''}>{recon.data.pendingRecipeDeductions}</b></p>
            <p>نقدي — مسجل بالوردية: <b>{currency.format(recon.data.cashSalesRecorded)}</b> مقابل دفعات الفواتير: <b>{currency.format(recon.data.cashSalesPayments)}</b></p>
            <p>بطاقة — مسجل: <b>{currency.format(recon.data.cardSalesRecorded)}</b> مقابل دفعات: <b>{currency.format(recon.data.cardSalesPayments)}</b></p>
            <p>تحويلات — مسجل: <b>{currency.format(recon.data.transferSalesRecorded)}</b> مقابل دفعات: <b>{currency.format(recon.data.transferSalesPayments)}</b></p>
            <FormField label="إجمالي البطاقة حسب تقرير مزود الدفع (تسوية المزود)" hint="قارنه بمجموع دفعات البطاقة أعلاه لكشف أي فرق تحصيل">
              <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={recon.providerCard} onChange={(e) => setRecon({ ...recon, providerCard: e.target.value })} />
            </FormField>
            {recon.providerCard !== '' && (
              <p className={Math.abs(Number(recon.providerCard) - recon.data.cardSalesPayments) > 0.005 ? 'font-bold text-danger' : 'font-bold text-success'}>
                فرق مزود الدفع: {currency.format(Number(recon.providerCard) - recon.data.cardSalesPayments)}
              </p>
            )}
            {recon.data.issues.length ? <div className="rounded bg-danger-soft p-2 text-danger text-xs">{recon.data.issues.map((i, ix) => <p key={ix}>⛔ {i}</p>)}<p className="mt-1">الإغلاق محظور حتى زوال هذه الموانع.</p></div> : <p className="text-success font-bold">المطابقة الداخلية سليمة ✓</p>}
          </div>
        )}
      </Modal>

      <Modal open={!!countForm} onClose={() => setCountForm(null)} title="جرد الصندوق (بدون إغلاق)" size="sm"
        footer={<><Button variant="secondary" onClick={() => setCountForm(null)}>إغلاق</Button><Button variant="primary" loading={busy} onClick={saveCount}>تسجيل الجرد</Button></>}>
        {countForm && (
          <div className="space-y-3">
            <FormField label="النقد المعدود" required><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={countForm.counted} onChange={(e) => setCountForm({ ...countForm, counted: Number(e.target.value), result: null })} /></FormField>
            <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-bold">
              <input type="checkbox" checked={countForm.blind} onChange={(e) => setCountForm({ ...countForm, blind: e.target.checked })} />
              جرد أعمى — لا يُكشف المتوقع قبل إدخال العد
            </label>
            <FormField label="ملاحظات"><input className="w-full rounded-lg border px-2 py-1.5" value={countForm.notes} onChange={(e) => setCountForm({ ...countForm, notes: e.target.value })} /></FormField>
            {countForm.result && (
              <div className="rounded-lg bg-[var(--cerami-surface-2)] p-3 text-sm">
                المتوقع: <b>{currency.format(countForm.result.expected)}</b> — الفرق:{' '}
                <b className={countForm.result.difference < 0 ? 'text-danger' : countForm.result.difference > 0 ? 'text-success' : ''}>{currency.format(countForm.result.difference)}</b>
                <div className="mt-1 text-[11px] text-[var(--cerami-muted)]">الجرد يُسجَّل في سجل المراجعة ولا يُرحَّل محاسبيًا إلا عند إغلاق الوردية.</div>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
