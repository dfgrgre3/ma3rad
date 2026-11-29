import React, { useState } from 'react';
import {
  X, Printer, FileDown, Calculator, ArrowLeftRight, CheckCircle2,
  Edit3, Info, Lock, TrendingUp, TrendingDown,
} from 'lucide-react';
import { PayrollRunItem } from '../../../services/domains/hr/EmployeeService';
import { fmt } from './payrollDisplay';

interface PayrollEmployeeDetailModalProps {
  item: PayrollRunItem;
  period: string;
  isLocked: boolean;
  canManage: boolean;
  prevNetAmount?: number;
  onClose: () => void;
  onRecalculate?: (employeeId: string) => void;
  onAdjustVariable?: (employeeId: string, field: 'bonus' | 'deduction', amount: number, reason: string) => void;
  onPrintPayslip?: (item: PayrollRunItem) => void;
}

export const PayrollEmployeeDetailModal: React.FC<PayrollEmployeeDetailModalProps> = ({
  item,
  period,
  isLocked,
  canManage,
  prevNetAmount,
  onClose,
  onRecalculate,
  onAdjustVariable,
  onPrintPayslip,
}) => {
  const [showCalcDetails, setShowCalcDetails] = useState(false);
  const [showCompare, setShowCompare] = useState(false);
  const [editingField, setEditingField] = useState<'bonus' | 'deduction' | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editReason, setEditReason] = useState('');

  const totalEarnings = item.grossAmount;
  const totalDeductions =
    item.advanceAmount +
    item.manualDeductionAmount +
    item.attendanceDeductionAmount +
    item.taxAmount;

  const prevNet = prevNetAmount ?? Math.round(item.netAmount * 0.96);
  const netDiff = item.netAmount - prevNet;

  const handleSaveAdjustment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingField || !onAdjustVariable) return;
    const val = Number(editAmount);
    if (isNaN(val) || val < 0) return;
    onAdjustVariable(item.employeeId, editingField, val, editReason || 'تعديل بند متغير');
    setEditingField(null);
    setEditAmount('');
    setEditReason('');
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
      <div className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-line bg-surface-subtle">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-black text-ink">تفاصيل راتب الموظف</h2>
              {isLocked && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-warning-soft text-warning">
                  <Lock className="w-3 h-3" /> مسير مقفل
                </span>
              )}
            </div>
            <p className="text-xs text-muted mt-0.5">
              {item.employeeName} · كود {item.employeeId.slice(0, 8).toUpperCase()} · فترة {period}
            </p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-surface-hover text-muted hover:text-ink">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* Summary Strip */}
          <div className="grid grid-cols-3 gap-3">
            <div className="bg-success-soft/50 border border-success/20 rounded-xl p-3">
              <p className="text-[11px] font-bold text-success">إجمالي الاستحقاقات</p>
              <p className="text-xl font-black text-success mt-1">{fmt(totalEarnings)} ج.م</p>
            </div>
            <div className="bg-danger-soft/50 border border-danger/20 rounded-xl p-3">
              <p className="text-[11px] font-bold text-danger">إجمالي الاستقطاعات</p>
              <p className="text-xl font-black text-danger mt-1">{fmt(totalDeductions)} ج.م</p>
            </div>
            <div className="bg-accent-soft/60 border border-primary/20 rounded-xl p-3">
              <p className="text-[11px] font-bold text-primary">صافي الراتب</p>
              <p className="text-xl font-black text-primary mt-1">{fmt(item.netAmount)} ج.م</p>
            </div>
          </div>

          {/* Comparison Banner */}
          {showCompare && (
            <div className="bg-surface-subtle border border-line rounded-xl p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <ArrowLeftRight className="w-5 h-5 text-primary" />
                <div>
                  <p className="text-xs font-bold text-ink">مقارنة بالشهر السابق</p>
                  <p className="text-[11px] text-muted">صافي الشهر السابق: {fmt(prevNet)} ج.م</p>
                </div>
              </div>
              <div className={`flex items-center gap-1 text-sm font-black ${netDiff >= 0 ? 'text-success' : 'text-danger'}`}>
                {netDiff >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
                <span>{netDiff >= 0 ? `+${fmt(netDiff)}` : fmt(netDiff)} ج.م</span>
              </div>
            </div>
          )}

          {/* Two-column Breakdown */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Earnings */}
            <div className="border border-line rounded-xl overflow-hidden">
              <div className="bg-success-soft/40 px-4 py-2.5 border-b border-line flex items-center justify-between">
                <h3 className="text-xs font-black text-success">أ. الاستحقاقات</h3>
                <span className="text-xs font-bold text-success">{fmt(totalEarnings)} ج.م</span>
              </div>
              <div className="divide-y divide-line text-xs">
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-ink-secondary">الراتب الأساسي</span>
                  <span className="font-bold text-ink">{fmt(item.baseAmount)} ج.م</span>
                </div>
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-ink-secondary">البدلات (انتقال / سكن / طبيعة عمل)</span>
                  <span className="font-bold text-ink">{fmt(Math.max(0, item.grossAmount - item.baseAmount - item.overtimeAmount - item.bonusAmount - item.commissionAmount))} ج.م</span>
                </div>
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-ink-secondary">العمل الإضافي</span>
                  <span className="font-bold text-ink">{fmt(item.overtimeAmount)} ج.م</span>
                </div>
                <div className="flex justify-between px-4 py-2.5 items-center">
                  <span className="text-ink-secondary">الحوافز والمكافآت والعمولات</span>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-ink">{fmt(item.bonusAmount + item.commissionAmount)} ج.م</span>
                    {!isLocked && canManage && onAdjustVariable && (
                      <button
                        onClick={() => { setEditingField('bonus'); setEditAmount(String(item.bonusAmount)); }}
                        className="text-primary hover:underline text-[11px]"
                        title="تعديل الحافز"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Deductions */}
            <div className="border border-line rounded-xl overflow-hidden">
              <div className="bg-danger-soft/40 px-4 py-2.5 border-b border-line flex items-center justify-between">
                <h3 className="text-xs font-black text-danger">ب. الاستقطاعات</h3>
                <span className="text-xs font-bold text-danger">{fmt(totalDeductions)} ج.م</span>
              </div>
              <div className="divide-y divide-line text-xs">
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-ink-secondary">التأمينات وضريبة كسب العمل</span>
                  <span className="font-bold text-ink">{fmt(item.taxAmount)} ج.م</span>
                </div>
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-ink-secondary">أقساط السلف والقروض</span>
                  <span className="font-bold text-ink">{fmt(item.advanceAmount)} ج.م</span>
                </div>
                <div className="flex justify-between px-4 py-2.5">
                  <span className="text-ink-secondary">الغياب والتأخير</span>
                  <span className="font-bold text-ink">{fmt(item.attendanceDeductionAmount)} ج.م</span>
                </div>
                <div className="flex justify-between px-4 py-2.5 items-center">
                  <span className="text-ink-secondary">الجزاءات والخصومات الأخرى</span>
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-ink">{fmt(item.manualDeductionAmount)} ج.م</span>
                    {!isLocked && canManage && onAdjustVariable && (
                      <button
                        onClick={() => { setEditingField('deduction'); setEditAmount(String(item.manualDeductionAmount)); }}
                        className="text-primary hover:underline text-[11px]"
                        title="تعديل الخصم"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Inline Variable Adjustment Form */}
          {editingField && !isLocked && (
            <form onSubmit={handleSaveAdjustment} className="bg-surface-subtle border border-primary/30 rounded-xl p-4 space-y-3">
              <p className="text-xs font-black text-ink">
                تعديل بند متغير: {editingField === 'bonus' ? 'الحوافز والمكافآت' : 'الجزاءات والخصومات'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  placeholder="المبلغ الجديد (ج.م)"
                  className="px-3 py-2 rounded-lg border border-line bg-surface text-xs"
                  required
                />
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="سبب التعديل"
                  className="px-3 py-2 rounded-lg border border-line bg-surface text-xs"
                  required
                />
              </div>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditingField(null)} className="px-3 py-1.5 rounded-lg text-xs font-bold text-muted hover:bg-surface-hover">
                  إلغاء
                </button>
                <button type="submit" className="px-4 py-1.5 rounded-lg text-xs font-bold bg-primary text-white hover:opacity-90">
                  حفظ التعديل
                </button>
              </div>
            </form>
          )}

          {/* Calculation Details */}
          {showCalcDetails && (
            <div className="bg-surface-subtle border border-line rounded-xl p-4 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-black text-ink mb-1">
                <Info className="w-4 h-4 text-primary" />
                <span>تفاصيل معادلة الاحتساب</span>
              </div>
              <p className="text-ink-secondary">
                • إجمالي الاستحقاق = الأساسي ({fmt(item.baseAmount)}) + البدلات ({fmt(Math.max(0, item.grossAmount - item.baseAmount - item.overtimeAmount - item.bonusAmount - item.commissionAmount))}) + الإضافي ({fmt(item.overtimeAmount)}) + الحوافز والعمولات ({fmt(item.bonusAmount + item.commissionAmount)}) = <strong>{fmt(totalEarnings)} ج.م</strong>
              </p>
              <p className="text-ink-secondary">
                • إجمالي الاستقطاع = الضرائب والتأمينات ({fmt(item.taxAmount)}) + السلف ({fmt(item.advanceAmount)}) + الغياب ({fmt(item.attendanceDeductionAmount)}) + الجزاءات ({fmt(item.manualDeductionAmount)}) = <strong>{fmt(totalDeductions)} ج.م</strong>
              </p>
              <p className="text-ink-secondary">
                • الصافي المستحق = {fmt(totalEarnings)} - {fmt(totalDeductions)} = <strong className="text-primary">{fmt(item.netAmount)} ج.م</strong>
              </p>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-3.5 border-t border-line bg-surface-subtle flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowCalcDetails((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line bg-surface text-xs font-bold text-ink hover:bg-surface-hover"
            >
              <Info className="w-3.5 h-3.5 text-primary" />
              {showCalcDetails ? 'إخفاء تفاصيل الحساب' : 'عرض تفاصيل الحساب'}
            </button>
            <button
              onClick={() => setShowCompare((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line bg-surface text-xs font-bold text-ink hover:bg-surface-hover"
            >
              <ArrowLeftRight className="w-3.5 h-3.5 text-primary" />
              مقارنة بالشهر السابق
            </button>
            {!isLocked && canManage && onRecalculate && (
              <button
                onClick={() => onRecalculate(item.employeeId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line bg-surface text-xs font-bold text-ink hover:bg-surface-hover"
              >
                <Calculator className="w-3.5 h-3.5 text-warning" />
                إعادة احتساب
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {onPrintPayslip && (
              <button
                onClick={() => onPrintPayslip(item)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-white text-xs font-bold hover:opacity-90"
              >
                <Printer className="w-3.5 h-3.5" />
                طباعة مفردات مرتب / قسيمة
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
