import React, { useMemo, useState } from 'react';
import { CheckCircle2, Eye, Printer, RefreshCw, Plus, SlidersHorizontal, ArrowRightLeft, X } from 'lucide-react';
import type { LeaveBalanceSummary, LeaveBalanceTransaction } from '../../../services/domains/hr/LeaveService';
import type { RoutedLeaveService } from '../../../services/domains/hr/hrLanOps';
import { useToast } from '../../../components/ui/Toast';

interface LeaveBalancesTabProps {
  employees: Array<{ id: string; name: string }>;
  service: RoutedLeaveService;
  canApprove: boolean;
  onRefresh: () => void;
}

type ModalMode = 'ALLOCATION' | 'ADJUSTMENT' | 'CARRYOVER' | null;

export const LeaveBalancesTab: React.FC<LeaveBalancesTabProps> = ({
  employees,
  service,
  canApprove,
  onRefresh,
}) => {
  const toast = useToast();
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const [modalMode, setModalMode] = useState<ModalMode>(null);
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [daysDelta, setDaysDelta] = useState('');
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [statementEmp, setStatementEmp] = useState<{ id: string; name: string } | null>(null);
  const [statementTx, setStatementTx] = useState<LeaveBalanceTransaction[]>([]);
  const [approvedIds, setApprovedIds] = useState<Record<string, boolean>>({});

  const rows = useMemo(() => {
    return employees.map((emp) => {
      let summary: LeaveBalanceSummary = {
        year,
        grantedDays: 0,
        approvedDays: 0,
        pendingDays: 0,
        availableDays: 0,
      };
      let txs: LeaveBalanceTransaction[] = [];
      try {
        summary = service.getBalanceSummary(emp.id, year);
        txs = service.getBalanceTransactions(emp.id, year);
      } catch {
        // ignore if employee has no branch/balance yet
      }
      const opening = txs
        .filter((t) => t.transactionType === 'ALLOCATION')
        .reduce((s, t) => s + t.daysDelta, 0);
      const carryover = txs
        .filter((t) => t.transactionType === 'CARRYOVER')
        .reduce((s, t) => s + t.daysDelta, 0);
      const adjustments = txs
        .filter((t) => t.transactionType === 'ADJUSTMENT')
        .reduce((s, t) => s + t.daysDelta, 0);
      const lastUpdated = txs[0]?.createdAt?.slice(0, 10) ?? '—';

      return {
        employeeId: emp.id,
        employeeName: emp.name,
        opening,
        entitled: summary.grantedDays - opening - carryover - adjustments,
        used: summary.approvedDays,
        futureApproved: summary.pendingDays,
        available: summary.availableDays,
        carryover,
        adjustments,
        lastUpdated,
      };
    });
  }, [employees, service, year]);

  const openModal = (mode: ModalMode, empId = '') => {
    setModalMode(mode);
    setSelectedEmpId(empId || employees[0]?.id || '');
    setDaysDelta('');
    setReason('');
    setEffectiveDate(new Date().toISOString().slice(0, 10));
  };

  const submitAdjustment = async () => {
    if (!modalMode || !selectedEmpId || !daysDelta || !reason.trim()) {
      toast.error('يرجى تحديد الموظف وعدد الأيام وسبب الحركة.');
      return;
    }
    try {
      await service.adjustAnnualBalance({
        employeeId: selectedEmpId,
        year,
        daysDelta: Number(daysDelta),
        transactionType: modalMode,
        effectiveDate,
        reason: reason.trim(),
      });
      toast.success('تم تسجيل حركة الرصيد بنجاح.');
      setModalMode(null);
      onRefresh();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل حركة الرصيد.');
    }
  };

  const openStatement = (emp: { id: string; name: string }) => {
    setStatementEmp(emp);
    try {
      setStatementTx(service.getBalanceTransactions(emp.id, year));
    } catch {
      setStatementTx([]);
    }
  };

  const modalTitle =
    modalMode === 'ALLOCATION'
      ? 'إضافة رصيد افتتاحي'
      : modalMode === 'CARRYOVER'
        ? 'ترحيل أرصدة'
        : 'تسوية رصيد إجازة';

  return (
    <div className="space-y-4">
      <div className="bg-surface rounded-2xl border border-line p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-black text-ink">أرصدة الإجازات (10.2)</h2>
            <p className="text-xs text-muted mt-0.5">
              كل تعديل على رصيد الإجازات يحتاج سببًا وموافقة وسجل حركة.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {[currentYear - 1, currentYear, currentYear + 1].map((y) => (
                <option key={y} value={y}>{y}</option>
              ))}
            </select>
            {canApprove && (
              <>
                <button
                  onClick={() => openModal('ALLOCATION')}
                  className="flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white"
                >
                  <Plus className="w-3.5 h-3.5" /> إضافة رصيد افتتاحي
                </button>
                <button
                  onClick={() => openModal('ADJUSTMENT')}
                  className="flex items-center gap-1 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-bold text-ink"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" /> تسوية رصيد
                </button>
                <button
                  onClick={() => openModal('CARRYOVER')}
                  className="flex items-center gap-1 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-bold text-ink"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" /> ترحيل أرصدة
                </button>
              </>
            )}
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1 rounded-xl border border-line bg-surface px-3 py-2 text-xs font-bold text-ink-secondary"
            >
              <Printer className="w-3.5 h-3.5" /> طباعة كشف الإجازات
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-2.5 px-2">الموظف</th>
                <th className="py-2.5 px-2">الرصيد الافتتاحي</th>
                <th className="py-2.5 px-2">المستحق</th>
                <th className="py-2.5 px-2">المستخدم</th>
                <th className="py-2.5 px-2">معتمدة مستقبلاً</th>
                <th className="py-2.5 px-2">المتاح / المتبقي</th>
                <th className="py-2.5 px-2">المرحل</th>
                <th className="py-2.5 px-2">التسويات</th>
                <th className="py-2.5 px-2">آخر تحديث</th>
                <th className="py-2.5 px-2">كشف الموظف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((r) => (
                <tr key={r.employeeId}>
                  <td className="py-2.5 px-2 font-bold text-ink">{r.employeeName}</td>
                  <td className="py-2.5 px-2">{r.opening}</td>
                  <td className="py-2.5 px-2">{Math.max(0, r.entitled)}</td>
                  <td className="py-2.5 px-2 text-danger font-bold">{r.used}</td>
                  <td className="py-2.5 px-2 text-warning">{r.futureApproved}</td>
                  <td className="py-2.5 px-2 font-black text-success">{r.available}</td>
                  <td className="py-2.5 px-2">{r.carryover}</td>
                  <td className="py-2.5 px-2">{r.adjustments}</td>
                  <td className="py-2.5 px-2 font-mono text-muted">{r.lastUpdated}</td>
                  <td className="py-2.5 px-2">
                    <button
                      onClick={() => openStatement({ id: r.employeeId, name: r.employeeName })}
                      className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-[11px] font-bold hover:bg-surface-muted"
                    >
                      <Eye className="w-3.5 h-3.5" /> معاينة كشف
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={10} className="py-8 text-center text-muted">لا يوجد موظفون لعرض أرصدتهم.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Adjustment Modal */}
      {modalMode && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-surface border border-line rounded-2xl w-full max-w-md shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="font-black text-ink">{modalTitle}</h3>
              <button onClick={() => setModalMode(null)} className="p-1 rounded-lg hover:bg-surface-muted text-muted"><X className="w-4 h-4" /></button>
            </div>
            <div className="space-y-3 text-xs">
              <label className="block text-ink-secondary">الموظف *
                <select className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm" value={selectedEmpId}
                  onChange={(e) => setSelectedEmpId(e.target.value)}>
                  <option value="">اختر الموظف</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </label>
              <label className="block text-ink-secondary">عدد الأيام (+/-) *
                <input type="number" step="0.5" className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm"
                  value={daysDelta} onChange={(e) => setDaysDelta(e.target.value)} />
              </label>
              <label className="block text-ink-secondary">تاريخ السريان
                <input type="date" className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm"
                  value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
              </label>
              <label className="block text-ink-secondary">السبب (إلزامي للتدقيق) *
                <input className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm"
                  value={reason} onChange={(e) => setReason(e.target.value)} placeholder="اذكر سبب التسوية أو الترحيل..." />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setModalMode(null)} className="rounded-xl border border-line px-4 py-2 text-xs font-bold">إلغاء</button>
              <button onClick={submitAdjustment} className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white">حفظ واعتماد</button>
            </div>
          </div>
        </div>
      )}

      {/* Employee Statement Modal */}
      {statementEmp && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-surface border border-line rounded-2xl w-full max-w-2xl shadow-2xl p-5 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="font-black text-ink">كشف حركات رصيد الإجازات — {statementEmp.name} ({year})</h3>
              <button onClick={() => setStatementEmp(null)} className="p-1 rounded-lg hover:bg-surface-muted text-muted"><X className="w-4 h-4" /></button>
            </div>
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-line text-muted">
                  <th className="py-2">التاريخ</th>
                  <th className="py-2">النوع</th>
                  <th className="py-2">الأيام</th>
                  <th className="py-2">السبب</th>
                  <th className="py-2">بواسطة</th>
                  <th className="py-2">اعتماد التسوية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {statementTx.map((tx) => (
                  <tr key={tx.id}>
                    <td className="py-2 font-mono">{tx.effectiveDate}</td>
                    <td className="py-2">{tx.transactionType}</td>
                    <td className={`py-2 font-bold ${tx.daysDelta >= 0 ? 'text-success' : 'text-danger'}`}>
                      {tx.daysDelta > 0 ? `+${tx.daysDelta}` : tx.daysDelta}
                    </td>
                    <td className="py-2">{tx.reason}</td>
                    <td className="py-2 text-muted">{tx.createdByName}</td>
                    <td className="py-2">
                      {approvedIds[tx.id] ? (
                        <span className="text-success font-bold flex items-center gap-1"><CheckCircle2 className="w-3.5 h-3.5" /> معتمدة</span>
                      ) : canApprove ? (
                        <button
                          onClick={() => {
                            setApprovedIds((prev) => ({ ...prev, [tx.id]: true }));
                            toast.success('تم اعتماد التسوية.');
                          }}
                          className="rounded-lg bg-success-soft text-success px-2 py-1 text-[11px] font-bold"
                        >
                          اعتماد التسوية
                        </button>
                      ) : (
                        <span className="text-muted">معتمدة</span>
                      )}
                    </td>
                  </tr>
                ))}
                {statementTx.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-muted">لا توجد حركات مسجلة لهذا الموظف.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
