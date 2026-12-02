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
import { AuthService } from '../../../services/domains/auth/AuthService';
import type { CashRegister, CashShift } from '../../../types/treasury/cash';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const dtFmt = new Intl.DateTimeFormat('ar-EG', { dateStyle: 'short', timeStyle: 'short' });

interface OpenForm { registerId: string; openingBalance: number }
interface CloseForm { shift: CashShift; actualEndingCash: number; notes: string }
interface MoveForm { shiftId: string; direction: 'IN' | 'OUT'; amount: number; notes: string }

export const RestaurantShiftsPage: React.FC = () => {
  const toast = useToast();
  const cashier = useMemo(() => new CashierService(), []);
  const [loading, setLoading] = useState(true);
  const [registers, setRegisters] = useState<CashRegister[]>([]);
  const [shifts, setShifts] = useState<CashShift[]>([]);
  const [openForm, setOpenForm] = useState<OpenForm | null>(null);
  const [closeForm, setCloseForm] = useState<CloseForm | null>(null);
  const [moveForm, setMoveForm] = useState<MoveForm | null>(null);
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
    setBusy(true);
    try {
      cashier.closeShift(closeForm.shift.id, closeForm.actualEndingCash, closeForm.notes);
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
          <Button size="sm" variant="primary" leadingIcon={<Square size={13} />} onClick={() => setCloseForm({ shift: s, actualEndingCash: s.expectedEndingCash ?? 0, notes: '' })}>إغلاق</Button>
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
              <div className="flex justify-between"><span>الرصيد المتوقع</span><b>{currency.format(closeForm.shift.expectedEndingCash ?? 0)}</b></div>
            </div>
            <FormField label="النقد الفعلي بعد العد" required>
              <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={closeForm.actualEndingCash} onChange={(e) => setCloseForm({ ...closeForm, actualEndingCash: Number(e.target.value) })} />
            </FormField>
            <FormField label="ملاحظات الإغلاق"><input className="w-full rounded-lg border px-2 py-1.5" value={closeForm.notes} onChange={(e) => setCloseForm({ ...closeForm, notes: e.target.value })} /></FormField>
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
