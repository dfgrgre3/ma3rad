import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { createRoutedEmployeeService } from '../../../services/domains/hr/hrLanOps';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import type { PayrollRun, PayrollRunItem } from '../../../services/domains/hr/EmployeeService/types';

const money = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const RUN_STATUS: Record<string, string> = { DRAFT: 'مسودة', APPROVED: 'معتمد', PAID: 'مصروف', CLOSED: 'مغلق' };

interface Props { month: string; canManage: boolean; canApprove: boolean; onChanged: () => void }

/** مسير رواتب الفرع: احتساب، اعتماد، صرف/ترحيل للحسابات، إغلاق، وكشف راتب الموظف — عبر خدمة HR نفسها. */
const slipRows = (i: PayrollRunItem) => ([
  ['الراتب الأساسي', i.baseAmount], [`عمل إضافي (${i.overtimeMinutes} د)`, i.overtimeAmount], ['مكافآت', i.bonusAmount],
  ['عمولات وإكراميات', i.commissionAmount], ['بدلات', i.allowanceAmount],
  ['خصم غياب/تأخير', -i.attendanceDeductionAmount], ['خصومات يدوية', -i.manualDeductionAmount], ['سلف', -i.advanceAmount],
  ['أقساط قروض', -i.loanDeductionAmount], ['تأمينات (حصة الموظف)', -i.socialInsuranceEmployeeShare], ['ضريبة', -i.taxAmount],
] as Array<[string, number]>).filter(([, amount]) => amount !== 0).map(([item, amount]) => ({ item, amount }))
  .concat([{ item: 'صافي المستحق', amount: i.netAmount }]);

export const StaffPayrollPanel: React.FC<Props> = ({ month, canManage, canApprove, onChanged }) => {
  const toast = useToast();
  const service = useMemo(() => createRoutedEmployeeService(), []);
  const [run, setRun] = useState<PayrollRun | null>(null);
  const [slip, setSlip] = useState<PayrollRunItem | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [options, setOptions] = useState<ReturnType<typeof EmployeeService.getPayrollPayoutOptions> | null>(null);
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    try { setRun(EmployeeService.getPayrollRun(month)); } catch { setRun(null); }
  }, [month]);
  useEffect(load, [load]);

  const act = async (ok: string, fail: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); toast.success(ok); load(); onChanged(); }
    catch (e) { toast.error(fail, e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };

  const openPay = () => {
    try {
      const o = EmployeeService.getPayrollPayoutOptions();
      setOptions(o);
      setSource(o.registers[0] ? `R:${o.registers[0].id}` : o.bankAccounts[0] ? `B:${o.bankAccounts[0].id}` : '');
      setPayOpen(true);
    } catch (e) { toast.error('تعذر تحميل مصادر الصرف', e instanceof Error ? e.message : String(e)); }
  };

  const pay = () => run && act('تم صرف الرواتب وترحيلها للحسابات', 'تعذر الصرف', async () => {
    await service.payPayrollRun(run.id, source.startsWith('R:') ? { defaultRegisterId: source.slice(2) } : { defaultBankAccountId: source.slice(2) });
    setPayOpen(false);
  });

  const total = run?.items.reduce((s, i) => s + i.netAmount, 0) ?? 0;
  const line = (label: string, value: number, sign = '') => value ? (
    <div className="flex justify-between border-b border-line py-1"><span>{label}</span><b>{sign}{money.format(value)}</b></div>
  ) : null;

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-bold">مسير الرواتب — {month} {run && <span className="rounded bg-surface-muted px-2 py-0.5 text-xs">{RUN_STATUS[run.status] ?? run.status}</span>}</div>
        <div className="flex flex-wrap items-center gap-2">
          {run && (
            <RestaurantExportBar title={`مسير رواتب المطعم — ${month}`} subtitle={RUN_STATUS[run.status] ?? run.status} fileName={`restaurant-payroll-${month}`}
              columns={[{ key: 'name', label: 'الموظف' }, { key: 'base', label: 'الأساسي', type: 'number' }, { key: 'overtime', label: 'إضافي', type: 'number' },
                { key: 'commission', label: 'عمولات/إكراميات', type: 'number' }, { key: 'deductions', label: 'الخصومات', type: 'number' }, { key: 'net', label: 'الصافي', type: 'number' }]}
              rows={run.items.map((i) => ({ name: i.employeeName, base: i.baseAmount, overtime: i.overtimeAmount, commission: i.commissionAmount,
                deductions: i.attendanceDeductionAmount + i.manualDeductionAmount + i.advanceAmount + i.loanDeductionAmount + i.taxAmount + i.socialInsuranceEmployeeShare, net: i.netAmount }))}
              kpis={[{ label: 'إجمالي صافي المستحق', value: money.format(total) }]} />
          )}
          {canManage && (!run || run.status === 'DRAFT') && <Button size="sm" variant="secondary" loading={busy} onClick={() => void act('تم احتساب المسير', 'تعذر الاحتساب', () => service.calculatePayrollRun(month))}>{run ? 'إعادة الاحتساب' : 'احتساب المسير'}</Button>}
          {canApprove && run?.status === 'DRAFT' && <Button size="sm" variant="primary" loading={busy} onClick={() => void act('تم اعتماد المسير', 'تعذر الاعتماد', () => service.approvePayrollRun(run.id))}>اعتماد</Button>}
          {canApprove && run?.status === 'APPROVED' && <Button size="sm" variant="primary" onClick={openPay}>صرف وترحيل للحسابات</Button>}
          {canApprove && run?.status === 'PAID' && <Button size="sm" variant="secondary" loading={busy} onClick={() => void act('تم إغلاق المسير', 'تعذر الإغلاق', () => service.closePayrollRun(run.id))}>إغلاق</Button>}
        </div>
      </div>
      {!run ? <p className="text-xs text-ink-secondary">لا يوجد مسير لهذا الشهر. اضغط «احتساب المسير» لإنشائه من الحضور والعمولات والإكراميات المعلّقة.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-right text-sm">
            <thead className="bg-surface-muted text-ink-secondary"><tr>
              <th className="px-3 py-2">الموظف</th><th className="px-3 py-2">الأساسي</th><th className="px-3 py-2">إضافي</th>
              <th className="px-3 py-2">عمولات/إكراميات</th><th className="px-3 py-2">الخصومات</th><th className="px-3 py-2">الصافي</th><th className="px-3 py-2" />
            </tr></thead>
            <tbody className="divide-y divide-line">
              {run.items.map((i) => (
                <tr key={i.id}>
                  <td className="px-3 py-2 font-medium">{i.employeeName}</td>
                  <td className="px-3 py-2">{money.format(i.baseAmount)}</td>
                  <td className="px-3 py-2">{money.format(i.overtimeAmount)}</td>
                  <td className="px-3 py-2">{money.format(i.commissionAmount)}</td>
                  <td className="px-3 py-2">{money.format(i.attendanceDeductionAmount + i.manualDeductionAmount + i.advanceAmount + i.loanDeductionAmount + i.taxAmount + i.socialInsuranceEmployeeShare)}</td>
                  <td className="px-3 py-2 font-bold">{money.format(i.netAmount)}</td>
                  <td className="px-3 py-2"><Button size="sm" variant="ghost" onClick={() => setSlip(i)}>كشف الراتب</Button></td>
                </tr>
              ))}
              <tr className="bg-surface-muted font-bold"><td className="px-3 py-2" colSpan={5}>إجمالي صافي المستحق</td><td className="px-3 py-2" colSpan={2}>{money.format(total)}</td></tr>
            </tbody>
          </table>
        </div>
      )}

      <Modal open={!!slip} onClose={() => setSlip(null)} title={`كشف راتب — ${slip?.employeeName ?? ''} (${month})`} size="md"
        footer={slip ? (
          <div className="flex gap-2">
            <RestaurantExportBar title={`كشف راتب — ${slip.employeeName}`} subtitle={month} fileName={`payslip-${slip.employeeId}-${month}`}
              columns={[{ key: 'item', label: 'البند' }, { key: 'amount', label: 'المبلغ', type: 'number' }]}
              rows={slipRows(slip)} kpis={[{ label: 'صافي المستحق', value: money.format(slip.netAmount) }]} />
            <Button variant="secondary" onClick={() => window.print()}>طباعة</Button>
          </div>
        ) : undefined}>
        {slip && (
          <div className="space-y-0.5 text-sm">
            {line('الراتب الأساسي', slip.baseAmount)}
            {line(`عمل إضافي (${slip.overtimeMinutes} د)`, slip.overtimeAmount, '+')}
            {line('مكافآت', slip.bonusAmount, '+')}
            {line('عمولات وإكراميات', slip.commissionAmount, '+')}
            {line('بدلات', slip.allowanceAmount, '+')}
            {line(`خصم غياب/تأخير (${slip.absentDays} يوم، ${slip.lateMinutes} د)`, slip.attendanceDeductionAmount, '−')}
            {line('خصومات يدوية', slip.manualDeductionAmount, '−')}
            {line('سلف', slip.advanceAmount, '−')}
            {line('أقساط قروض', slip.loanDeductionAmount, '−')}
            {line('تأمينات (حصة الموظف)', slip.socialInsuranceEmployeeShare, '−')}
            {line('ضريبة', slip.taxAmount, '−')}
            <div className="flex justify-between pt-2 text-base"><span>صافي المستحق</span><b>{money.format(slip.netAmount)}</b></div>
            {slip.warnings.length > 0 && <p className="pt-2 text-xs text-warning">{slip.warnings.join(' — ')}</p>}
          </div>
        )}
      </Modal>

      <Modal open={payOpen} onClose={() => setPayOpen(false)} title="صرف الرواتب" size="sm"
        footer={<><Button variant="secondary" onClick={() => setPayOpen(false)}>إلغاء</Button><Button variant="primary" loading={busy} disabled={!source} onClick={() => void pay()}>تأكيد الصرف</Button></>}>
        <label className="block text-sm">مصدر الصرف (يُرحَّل للحسابات تلقائيًا)
          <select className="mt-1 w-full rounded-lg border bg-white px-3 py-2" value={source} onChange={(e) => setSource(e.target.value)}>
            {options?.registers.map((r) => <option key={r.id} value={`R:${r.id}`}>خزينة — {r.name} ({money.format(r.currentBalance)})</option>)}
            {options?.bankAccounts.map((b) => <option key={b.id} value={`B:${b.id}`}>بنك — {b.accountName} ({money.format(b.currentBalance)})</option>)}
          </select>
        </label>
        <p className="mt-2 text-xs text-ink-secondary">إجمالي الصرف: {money.format(total)}</p>
      </Modal>
    </Card>
  );
};
