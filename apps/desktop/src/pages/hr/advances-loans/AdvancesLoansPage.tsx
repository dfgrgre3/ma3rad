import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote, CalendarClock, CheckCircle2, FileText, Landmark,
  Plus, Receipt, ShieldCheck, Wallet, X,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { StatCard } from '../../../components/ui/Card';
import {
  AdvancesLoansService,
  AdvanceStatus,
  HrAdvance,
  HrAdvanceInstallment,
  HrStaffLoan,
  HrStaffLoanInstallment,
  LoanStatus,
} from '../../../services/domains/hr/AdvancesLoansService';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { createRoutedAdvancesLoansService } from '../../../services/domains/hr/hrLanOps';
import { useTabPermissions } from '../../../hooks/domains/auth/useTabPermissions';

type Tab = 'advances' | 'loans';

const TAB_PERMISSIONS: Record<Tab, readonly string[]> = {
  advances: ['ui.employees.employees.view', 'employees.payroll.view', 'employees.payroll.manage'],
  loans: ['ui.employees.employees.view', 'employees.payroll.view', 'employees.payroll.manage'],
};

const todayStr = () => new Date().toISOString().slice(0, 10);
const fmt = (n: number) => Number(n || 0).toLocaleString('ar-EG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const advanceStatusLabel: Record<AdvanceStatus, string> = {
  PENDING: 'قيد الانتظار',
  MANAGER_APPROVED: 'موافقة المدير',
  HR_APPROVED: 'موافقة HR',
  FINANCE_APPROVED: 'موافقة المالية',
  DISBURSED: 'تم الصرف',
  ACTIVE: 'نشطة (قيد السداد)',
  SETTLED: 'مسددة بالكامل',
  CLOSED: 'منتهية',
  REJECTED: 'مرفوضة',
};

const loanStatusLabel: Record<LoanStatus, string> = {
  PENDING: 'قيد الانتظار',
  DISBURSED: 'تم الصرف',
  ACTIVE: 'نشط (قيد السداد)',
  SETTLED: 'مسدد بالكامل',
  CLOSED: 'منتهي',
};

const installmentStatusLabel: Record<string, string> = {
  PENDING: 'مستحق',
  PAID: 'مسدد',
  DEFERRED: 'مؤجل',
};

const routedAdvances = createRoutedAdvancesLoansService();

export const AdvancesLoansPage: React.FC = () => {
  const [tab, setTab] = useState<Tab>('advances');
  const canTab = useTabPermissions<Tab>(TAB_PERMISSIONS);

  const [advances, setAdvances] = useState<HrAdvance[]>([]);
  const [loans, setLoans] = useState<HrStaffLoan[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; fullName: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [showAdvanceForm, setShowAdvanceForm] = useState(false);
  const [showLoanForm, setShowLoanForm] = useState(false);

  const [advForm, setAdvForm] = useState({
    employeeId: '',
    employeeName: '',
    requestDate: todayStr(),
    amount: '',
    reason: '',
    installmentsCount: '1',
    deductionStartDate: todayStr(),
  });

  const [loanForm, setLoanForm] = useState({
    employeeId: '',
    employeeName: '',
    principal: '',
    disbursementDate: todayStr(),
    termMonths: '12',
    interestRate: '0',
    notes: '',
  });

  const [statementAdvance, setStatementAdvance] = useState<HrAdvance | null>(null);
  const [advanceInstallments, setAdvanceInstallments] = useState<HrAdvanceInstallment[]>([]);
  const [scheduleLoan, setScheduleLoan] = useState<HrStaffLoan | null>(null);
  const [loanInstallments, setLoanInstallments] = useState<HrStaffLoanInstallment[]>([]);

  const load = useCallback(() => {
    if (!(['advances', 'loans'] as Tab[]).some(canTab)) return;
    setError(null);
    try {
      setAdvances(AdvancesLoansService.getAdvances());
      setLoans(AdvancesLoansService.getLoans());
      try {
        const empList = (EmployeeService as any).getAll?.() || (EmployeeService as any).list?.() || [];
        setEmployees(empList.map((e: any) => ({ id: e.id, fullName: e.fullName || e.name || e.id })));
      } catch {
        setEmployees([]);
      }
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل بيانات السلف والقروض.');
    }
  }, [canTab]);

  useEffect(() => {
    load();
  }, [load]);

  const runAction = async (fn: () => unknown, successMsg: string) => {
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(successMsg);
      load();
    } catch (e: any) {
      setError(e?.message || 'تعذر تنفيذ العملية.');
    }
  };

  const kpis = useMemo(() => {
    const activeAdvances = advances.filter((a) => !['SETTLED', 'CLOSED', 'REJECTED'].includes(a.status));
    const activeLoans = loans.filter((l) => !['SETTLED', 'CLOSED'].includes(l.status));
    const advancesRemaining = activeAdvances.reduce((s, a) => s + a.remainingBalance, 0);
    const loansRemaining = activeLoans.reduce((s, l) => s + l.remainingBalance, 0);
    const monthlyDue =
      activeAdvances.reduce((s, a) => s + a.installmentAmount, 0) +
      activeLoans.reduce((s, l) => s + l.installmentAmount, 0);
    return {
      activeAdvancesCount: activeAdvances.length,
      activeLoansCount: activeLoans.length,
      totalRemaining: advancesRemaining + loansRemaining,
      monthlyDue,
    };
  }, [advances, loans]);

  const computedAdvInstallment = useMemo(() => {
    const amt = Number(advForm.amount) || 0;
    const cnt = Math.max(1, Number(advForm.installmentsCount) || 1);
    return amt > 0 ? amt / cnt : 0;
  }, [advForm.amount, advForm.installmentsCount]);

  const computedLoanInstallment = useMemo(() => {
    const p = Number(loanForm.principal) || 0;
    const t = Math.max(1, Number(loanForm.termMonths) || 1);
    const r = Math.max(0, Number(loanForm.interestRate) || 0);
    return p > 0 ? (p + p * (r / 100)) / t : 0;
  }, [loanForm.principal, loanForm.termMonths, loanForm.interestRate]);

  const handleEmployeeSelect = (empId: string, target: 'adv' | 'loan') => {
    const emp = employees.find((e) => e.id === empId);
    if (target === 'adv') {
      setAdvForm((prev) => ({ ...prev, employeeId: empId, employeeName: emp?.fullName || empId }));
    } else {
      setLoanForm((prev) => ({ ...prev, employeeId: empId, employeeName: emp?.fullName || empId }));
    }
  };

  const openAdvanceStatement = (adv: HrAdvance) => {
    setStatementAdvance(adv);
    setAdvanceInstallments(AdvancesLoansService.getAdvanceInstallments(adv.id));
  };

  const openLoanSchedule = (loan: HrStaffLoan) => {
    setScheduleLoan(loan);
    setLoanInstallments(AdvancesLoansService.getLoanInstallments(loan.id));
  };

  return (
    <div className="space-y-6 p-4 md:p-6" dir="rtl">
      <PageHeader
        title="السلف والقروض"
        description="وحدة مستقلة لإدارة سلف الموظفين والقروض طويلة الأجل، متصلة بالاعتمادات والخزينة ومسير الرواتب وإنهاء الخدمة"
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setTab('advances');
                setShowAdvanceForm((v) => !v);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white shadow-sm hover:opacity-95"
            >
              <Plus className="h-4 w-4" />
              طلب سلفة
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('loans');
                setShowLoanForm((v) => !v);
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm font-bold text-text hover:bg-surface-alt"
            >
              <Landmark className="h-4 w-4" />
              إضافة قرض
            </button>
          </div>
        }
      />

      {error && (
        <div className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-sm font-medium text-danger">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-success/30 bg-success-soft px-4 py-3 text-sm font-medium text-success">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="السلف النشطة" value={kpis.activeAdvancesCount} icon={<Banknote className="h-5 w-5" />} />
        <StatCard label="القروض النشطة" value={kpis.activeLoansCount} icon={<Landmark className="h-5 w-5" />} />
        <StatCard label="إجمالي الرصيد المتبقي" value={`${fmt(kpis.totalRemaining)} ج.م`} icon={<Wallet className="h-5 w-5" />} tone="warning" />
        <StatCard label="الأقساط الشهرية المستحقة" value={`${fmt(kpis.monthlyDue)} ج.م`} icon={<CalendarClock className="h-5 w-5" />} tone="success" />
      </div>

      {/* Tabs */}
      <div className="flex gap-2 border-b border-border pb-2">
        <button
          type="button"
          onClick={() => setTab('advances')}
          className={`rounded-xl px-4 py-2 text-sm font-bold transition ${
            tab === 'advances' ? 'bg-primary text-white' : 'bg-surface-alt text-text-muted hover:text-text'
          }`}
        >
          شاشة السلف ({advances.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('loans')}
          className={`rounded-xl px-4 py-2 text-sm font-bold transition ${
            tab === 'loans' ? 'bg-primary text-white' : 'bg-surface-alt text-text-muted hover:text-text'
          }`}
        >
          شاشة القروض ({loans.length})
        </button>
      </div>

      {/* ADVANCES TAB */}
      {tab === 'advances' && (
        <div className="space-y-4">
          {showAdvanceForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  await routedAdvances.requestAdvance({
                    employeeId: advForm.employeeId,
                    employeeName: advForm.employeeName,
                    requestDate: advForm.requestDate,
                    amount: Number(advForm.amount),
                    reason: advForm.reason,
                    installmentsCount: Number(advForm.installmentsCount),
                    deductionStartDate: advForm.deductionStartDate,
                  });
                  setShowAdvanceForm(false);
                  setAdvForm({
                    employeeId: '',
                    employeeName: '',
                    requestDate: todayStr(),
                    amount: '',
                    reason: '',
                    installmentsCount: '1',
                    deductionStartDate: todayStr(),
                  });
                }, 'تم تقديم طلب السلفة وإرساله للاعتمادات.');
              }}
              className="rounded-2xl border border-border bg-surface p-4 shadow-sm"
            >
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-base font-bold text-text">طلب سلفة جديد</h3>
                <button type="button" onClick={() => setShowAdvanceForm(false)} className="text-text-muted hover:text-text">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">الموظف</label>
                  {employees.length > 0 ? (
                    <select
                      required
                      value={advForm.employeeId}
                      onChange={(e) => handleEmployeeSelect(e.target.value, 'adv')}
                      className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                    >
                      <option value="">اختر الموظف...</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.fullName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      required
                      placeholder="معرف أو اسم الموظف"
                      value={advForm.employeeId}
                      onChange={(e) => setAdvForm((p) => ({ ...p, employeeId: e.target.value, employeeName: e.target.value }))}
                      className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                    />
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">تاريخ الطلب</label>
                  <input
                    type="date"
                    required
                    value={advForm.requestDate}
                    onChange={(e) => setAdvForm((p) => ({ ...p, requestDate: e.target.value }))}
                    className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">قيمة السلفة</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={advForm.amount}
                    onChange={(e) => setAdvForm((p) => ({ ...p, amount: e.target.value }))}
                    className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">عدد الأقساط</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={advForm.installmentsCount}
                    onChange={(e) => setAdvForm((p) => ({ ...p, installmentsCount: e.target.value }))}
                    className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">بداية الخصم</label>
                  <input
                    type="date"
                    required
                    value={advForm.deductionStartDate}
                    onChange={(e) => setAdvForm((p) => ({ ...p, deductionStartDate: e.target.value }))}
                    className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">قيمة القسط التقديرية</label>
                  <input
                    readOnly
                    value={`${fmt(computedAdvInstallment)} ج.م`}
                    className="w-full rounded-xl border border-border bg-surface-alt px-3 py-2 text-sm font-bold"
                  />
                </div>
                <div className="md:col-span-3">
                  <label className="mb-1 block text-xs font-semibold text-text-muted">سبب السلفة</label>
                  <input
                    required
                    placeholder="مثال: ظروف عائلية طارئة"
                    value={advForm.reason}
                    onChange={(e) => setAdvForm((p) => ({ ...p, reason: e.target.value }))}
                    className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button type="submit" className="rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white">
                  حفظ وإرسال للاعتماد
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm">
            <table className="w-full min-w-[1100px] text-right text-sm">
              <thead className="border-b border-border bg-surface-alt text-xs font-bold text-text-muted">
                <tr>
                  <th className="px-3 py-3">رقم السلفة</th>
                  <th className="px-3 py-3">الموظف</th>
                  <th className="px-3 py-3">تاريخ الطلب</th>
                  <th className="px-3 py-3">قيمة السلفة</th>
                  <th className="px-3 py-3">سبب السلفة</th>
                  <th className="px-3 py-3">عدد الأقساط</th>
                  <th className="px-3 py-3">قيمة القسط</th>
                  <th className="px-3 py-3">بداية الخصم</th>
                  <th className="px-3 py-3">الرصيد المتبقي</th>
                  <th className="px-3 py-3">حالة السلفة</th>
                  <th className="px-3 py-3">الموظف المعتمد</th>
                  <th className="px-3 py-3">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {advances.length === 0 ? (
                  <tr>
                    <td colSpan={12} className="px-4 py-8 text-center text-text-muted">
                      لا توجد سلف مسجلة حالياً. اضغط على "طلب سلفة" لإضافة سلفة جديدة.
                    </td>
                  </tr>
                ) : (
                  advances.map((adv) => (
                    <tr key={adv.id} className="hover:bg-surface-alt/50">
                      <td className="px-3 py-3 font-mono font-bold text-primary">{adv.advanceNumber}</td>
                      <td className="px-3 py-3 font-semibold">{adv.employeeName}</td>
                      <td className="px-3 py-3">{adv.requestDate}</td>
                      <td className="px-3 py-3 font-bold">{fmt(adv.amount)}</td>
                      <td className="px-3 py-3 max-w-[180px] truncate" title={adv.reason}>{adv.reason}</td>
                      <td className="px-3 py-3">{adv.installmentsCount}</td>
                      <td className="px-3 py-3">{fmt(adv.installmentAmount)}</td>
                      <td className="px-3 py-3">{adv.deductionStartDate}</td>
                      <td className="px-3 py-3 font-bold text-warning">{fmt(adv.remainingBalance)}</td>
                      <td className="px-3 py-3">
                        <span className="inline-flex rounded-full bg-surface-alt px-2.5 py-0.5 text-xs font-bold">
                          {advanceStatusLabel[adv.status] || adv.status}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs text-text-muted">{adv.approvedBy || '—'}</td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          {adv.status === 'PENDING' && (
                            <button
                              type="button"
                              onClick={() => runAction(() => routedAdvances.approveManager(adv.id), 'تمت موافقة المدير.')}
                              className="rounded-lg bg-surface-alt px-2 py-1 text-xs font-semibold hover:bg-primary/10"
                            >
                              موافقة المدير
                            </button>
                          )}
                          {(adv.status === 'PENDING' || adv.status === 'MANAGER_APPROVED') && (
                            <button
                              type="button"
                              onClick={() => runAction(() => routedAdvances.approveHr(adv.id), 'تمت موافقة HR.')}
                              className="rounded-lg bg-surface-alt px-2 py-1 text-xs font-semibold hover:bg-primary/10"
                            >
                              موافقة HR
                            </button>
                          )}
                          {['PENDING', 'MANAGER_APPROVED', 'HR_APPROVED'].includes(adv.status) && (
                            <button
                              type="button"
                              onClick={() => runAction(() => routedAdvances.approveFinance(adv.id), 'تمت موافقة المالية.')}
                              className="rounded-lg bg-surface-alt px-2 py-1 text-xs font-semibold hover:bg-primary/10"
                            >
                              موافقة المالية
                            </button>
                          )}
                          {!adv.disbursedAt && adv.status !== 'REJECTED' && (
                            <button
                              type="button"
                              onClick={() => runAction(() => routedAdvances.disburseAdvance(adv.id), 'تم صرف السلفة وترحيلها للخزينة وتوليد الأقساط.')}
                              className="rounded-lg bg-success-soft px-2 py-1 text-xs font-bold text-success"
                            >
                              صرف السلفة
                            </button>
                          )}
                          {adv.status === 'ACTIVE' && (
                            <>
                              <button
                                type="button"
                                onClick={() => runAction(() => routedAdvances.recordAdvanceInstallment(adv.id), 'تم تسجيل سداد القسط.')}
                                className="rounded-lg bg-primary/10 px-2 py-1 text-xs font-bold text-primary"
                              >
                                تسجيل قسط
                              </button>
                              <button
                                type="button"
                                onClick={() => runAction(() => routedAdvances.deferAdvanceInstallment(adv.id), 'تم تأجيل القسط شهراً.')}
                                className="rounded-lg bg-warning-soft px-2 py-1 text-xs font-bold text-warning"
                              >
                                تأجيل قسط
                              </button>
                              <button
                                type="button"
                                onClick={() => runAction(() => routedAdvances.earlySettleAdvance(adv.id), 'تمت التسوية المبكرة للسلفة.')}
                                className="rounded-lg bg-success-soft px-2 py-1 text-xs font-bold text-success"
                              >
                                تسوية مبكرة
                              </button>
                            </>
                          )}
                          {adv.status !== 'CLOSED' && (
                            <button
                              type="button"
                              onClick={() => runAction(() => routedAdvances.closeAdvance(adv.id), 'تم إنهاء السلفة.')}
                              className="rounded-lg border border-border px-2 py-1 text-xs font-semibold text-text-muted hover:text-text"
                            >
                              إنهاء السلفة
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openAdvanceStatement(adv)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold hover:bg-surface-alt"
                          >
                            <FileText className="h-3 w-3" />
                            كشف حساب
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* LOANS TAB */}
      {tab === 'loans' && (
        <div className="space-y-4">
          {showLoanForm && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                runAction(async () => {
                  await routedAdvances.createLoan({
                    employeeId: loanForm.employeeId,
                    employeeName: loanForm.employeeName,
                    principal: Number(loanForm.principal),
                    disbursementDate: loanForm.disbursementDate,
                    termMonths: Number(loanForm.termMonths),
                    interestRate: Number(loanForm.interestRate),
                    notes: loanForm.notes,
                  });
                  setShowLoanForm(false);
                  setLoanForm({
                    employeeId: '',
                    employeeName: '',
                    principal: '',
                    disbursementDate: todayStr(),
                    termMonths: '12',
                    interestRate: '0',
                    notes: '',
                  });
                }, 'تم إنشاء القرض وتوليد جدول الأقساط.');
              }}
              className="rounded-2xl border border-border bg-surface p-4 shadow-sm"
            >
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-base font-bold text-text">إضافة قرض موظف</h3>
                <button type="button" onClick={() => setShowLoanForm(false)} className="text-text-muted hover:text-text">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">الموظف</label>
                  {employees.length > 0 ? (
                    <select
                      required
                      value={loanForm.employeeId}
                      onChange={(e) => handleEmployeeSelect(e.target.value, 'loan')}
                      className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                    >
                      <option value="">اختر الموظف...</option>
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.fullName}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      required
                      placeholder="معرف أو اسم الموظف"
                      value={loanForm.employeeId}
                      onChange={(e) => setLoanForm((p) => ({ ...p, employeeId: e.target.value, employeeName: e.target.value }))}
                      className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                    />
                  )}
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">قيمة القرض</label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    required
                    value={loanForm.principal}
                    onChange={(e) => setLoanForm((p) => ({ ...p, principal: e.target.value }))}
                    className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">تاريخ الصرف</label>
                  <input
                    type="date"
                    required
                    value={loanForm.disbursementDate}
                    onChange={(e) => setLoanForm((p) => ({ ...p, disbursementDate: e.target.value }))}
                    className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">مدة السداد (أشهر)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={loanForm.termMonths}
                    onChange={(e) => setLoanForm((p) => ({ ...p, termMonths: e.target.value }))}
                    className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">الفائدة % (إن وجدت)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={loanForm.interestRate}
                    onChange={(e) => setLoanForm((p) => ({ ...p, interestRate: e.target.value }))}
                    className="w-full rounded-xl border border-border bg-bg px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-text-muted">قيمة كل قسط</label>
                  <input
                    readOnly
                    value={`${fmt(computedLoanInstallment)} ج.م`}
                    className="w-full rounded-xl border border-border bg-surface-alt px-3 py-2 text-sm font-bold"
                  />
                </div>
              </div>
              <div className="mt-4 flex justify-end">
                <button type="submit" className="rounded-xl bg-primary px-5 py-2 text-sm font-bold text-white">
                  حفظ وصرف القرض
                </button>
              </div>
            </form>
          )}

          <div className="overflow-x-auto rounded-2xl border border-border bg-surface shadow-sm">
            <table className="w-full min-w-[1000px] text-right text-sm">
              <thead className="border-b border-border bg-surface-alt text-xs font-bold text-text-muted">
                <tr>
                  <th className="px-3 py-3">رقم القرض</th>
                  <th className="px-3 py-3">الموظف</th>
                  <th className="px-3 py-3">قيمة القرض</th>
                  <th className="px-3 py-3">تاريخ الصرف</th>
                  <th className="px-3 py-3">مدة السداد</th>
                  <th className="px-3 py-3">الفائدة</th>
                  <th className="px-3 py-3">قيمة كل قسط</th>
                  <th className="px-3 py-3">المبلغ المسدد</th>
                  <th className="px-3 py-3">الرصيد المتبقي</th>
                  <th className="px-3 py-3">حالة القرض</th>
                  <th className="px-3 py-3">الإجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loans.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-8 text-center text-text-muted">
                      لا توجد قروض مسجلة حالياً.
                    </td>
                  </tr>
                ) : (
                  loans.map((loan) => (
                    <tr key={loan.id} className="hover:bg-surface-alt/50">
                      <td className="px-3 py-3 font-mono font-bold text-primary">{loan.loanNumber}</td>
                      <td className="px-3 py-3 font-semibold">{loan.employeeName}</td>
                      <td className="px-3 py-3 font-bold">{fmt(loan.principal)}</td>
                      <td className="px-3 py-3">{loan.disbursementDate}</td>
                      <td className="px-3 py-3">{loan.termMonths} شهر</td>
                      <td className="px-3 py-3">{loan.interestRate}%</td>
                      <td className="px-3 py-3">{fmt(loan.installmentAmount)}</td>
                      <td className="px-3 py-3 text-success font-bold">{fmt(loan.paidAmount)}</td>
                      <td className="px-3 py-3 text-warning font-bold">{fmt(loan.remainingBalance)}</td>
                      <td className="px-3 py-3">
                        <span className="inline-flex rounded-full bg-surface-alt px-2.5 py-0.5 text-xs font-bold">
                          {loanStatusLabel[loan.status] || loan.status}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-wrap gap-1">
                          <button
                            type="button"
                            onClick={() => openLoanSchedule(loan)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs font-semibold hover:bg-surface-alt"
                          >
                            <Receipt className="h-3 w-3" />
                            جدول الأقساط
                          </button>
                          {loan.status === 'ACTIVE' && (
                            <button
                              type="button"
                              onClick={() => runAction(() => routedAdvances.recordLoanInstallment(loan.id), 'تم تسجيل قسط القرض.')}
                              className="rounded-lg bg-primary/10 px-2 py-1 text-xs font-bold text-primary"
                            >
                              تسجيل قسط
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Advance Statement Modal */}
      {statementAdvance && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-surface p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold">كشف حساب سلفة: {statementAdvance.advanceNumber}</h3>
                <p className="text-xs text-text-muted">الموظف: {statementAdvance.employeeName} | المتبقي: {fmt(statementAdvance.remainingBalance)} ج.م</p>
              </div>
              <button type="button" onClick={() => setStatementAdvance(null)} className="rounded-lg p-1 hover:bg-surface-alt">
                <X className="h-5 w-5" />
              </button>
            </div>
            <table className="w-full text-right text-sm">
              <thead className="border-b border-border bg-surface-alt text-xs">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">تاريخ الاستحقاق</th>
                  <th className="px-3 py-2">القيمة</th>
                  <th className="px-3 py-2">المسدد</th>
                  <th className="px-3 py-2">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {advanceInstallments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-4 text-center text-text-muted">
                      لم يتم توليد أقساط بعد (تُولد عند صرف السلفة).
                    </td>
                  </tr>
                ) : (
                  advanceInstallments.map((inst) => (
                    <tr key={inst.id}>
                      <td className="px-3 py-2">{inst.installmentNumber}</td>
                      <td className="px-3 py-2">{inst.dueDate}</td>
                      <td className="px-3 py-2 font-bold">{fmt(inst.amount)}</td>
                      <td className="px-3 py-2 text-success">{fmt(inst.paidAmount)}</td>
                      <td className="px-3 py-2">{installmentStatusLabel[inst.status] || inst.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Loan Schedule Modal */}
      {scheduleLoan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-2xl bg-surface p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold">جدول أقساط القرض: {scheduleLoan.loanNumber}</h3>
                <p className="text-xs text-text-muted">
                  الموظف: {scheduleLoan.employeeName} | المسدد: {fmt(scheduleLoan.paidAmount)} | المتبقي: {fmt(scheduleLoan.remainingBalance)} ج.م
                </p>
              </div>
              <button type="button" onClick={() => setScheduleLoan(null)} className="rounded-lg p-1 hover:bg-surface-alt">
                <X className="h-5 w-5" />
              </button>
            </div>
            <table className="w-full text-right text-sm">
              <thead className="border-b border-border bg-surface-alt text-xs">
                <tr>
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">تاريخ الاستحقاق</th>
                  <th className="px-3 py-2">الأصل</th>
                  <th className="px-3 py-2">الفائدة</th>
                  <th className="px-3 py-2">إجمالي القسط</th>
                  <th className="px-3 py-2">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loanInstallments.map((inst) => (
                  <tr key={inst.id}>
                    <td className="px-3 py-2">{inst.installmentNumber}</td>
                    <td className="px-3 py-2">{inst.dueDate}</td>
                    <td className="px-3 py-2">{fmt(inst.principalPortion)}</td>
                    <td className="px-3 py-2">{fmt(inst.interestPortion)}</td>
                    <td className="px-3 py-2 font-bold">{fmt(inst.amount)}</td>
                    <td className="px-3 py-2">{installmentStatusLabel[inst.status] || inst.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
