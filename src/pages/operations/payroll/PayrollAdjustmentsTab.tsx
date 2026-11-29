import React, { useState } from 'react';
import { Lock, Plus, CheckCircle2, XCircle, FileWarning } from 'lucide-react';
import { Employee } from '../../../services/domains/hr/EmployeeService';
import { useToast } from '../../../components/ui/Toast';
import { fmt } from './payrollDisplay';

export interface PayrollAdjustmentRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  period: string;
  elementName: string;
  adjustmentType: 'EARNING' | 'DEDUCTION';
  amount: number;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  targetCorrectionPeriod: string;
}

interface PayrollAdjustmentsTabProps {
  employees: Employee[];
  period: string;
  canManage: boolean;
  canApprove: boolean;
}

export const PayrollAdjustmentsTab: React.FC<PayrollAdjustmentsTabProps> = ({
  employees,
  period,
  canManage,
  canApprove,
}) => {
  const toast = useToast();
  const [requests, setRequests] = useState<PayrollAdjustmentRequest[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [empId, setEmpId] = useState(employees[0]?.id ?? '');
  const [elementName, setElementName] = useState('فرق عمل إضافي');
  const [adjType, setAdjType] = useState<'EARNING' | 'DEDUCTION'>('EARNING');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((x) => x.id === empId);
    if (!emp || !(Number(amount) > 0)) {
      toast.warning('يرجى اختيار الموظف وإدخال مبلغ صحيح.');
      return;
    }
    const newReq: PayrollAdjustmentRequest = {
      id: `adj-${Date.now()}`,
      employeeId: emp.id,
      employeeName: emp.name,
      period,
      elementName,
      adjustmentType: adjType,
      amount: Number(amount),
      reason,
      status: 'PENDING',
      createdAt: new Date().toISOString().slice(0, 10),
      targetCorrectionPeriod: 'الدورة القادمة',
    };
    setRequests((prev) => [newReq, ...prev]);
    setShowForm(false);
    setAmount('');
    setReason('');
    toast.success('تم إنشاء طلب التسوية بنجاح دون المساس بالمسير المغلق.');
  };

  const updateStatus = (id: string, status: 'APPROVED' | 'REJECTED') => {
    setRequests((prev) => prev.map((r) => r.id === id ? { ...r, status } : r));
    toast.success(status === 'APPROVED' ? 'تم اعتماد التسوية وإنشاء حركة تصحيحية.' : 'تم رفض طلب التسوية.');
  };

  return (
    <div className="space-y-4">
      <div className="bg-warning-soft/50 border border-warning/30 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Lock className="w-5 h-5 text-warning shrink-0" />
          <div className="text-xs">
            <p className="font-black text-ink">سياسة منع التعديل على المسيرات المعتمدة والمقفلة</p>
            <p className="text-ink-secondary mt-0.5">
              بمجرد اعتماد مسير الرواتب وإقفاله، لا يتم تعديل البيانات الأصلية. أي خطأ يُعالج عبر طلب تسوية ينشئ حركة تصحيحية في الفترة المناسبة.
            </p>
          </div>
        </div>
        {canManage && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:opacity-90"
          >
            <Plus className="w-4 h-4" />
            إنشاء طلب تسوية
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={handleCreate} className="bg-surface rounded-2xl border border-line p-5 space-y-3 text-xs">
          <h3 className="text-sm font-black text-ink">طلب تسوية رواتب جديد</h3>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select value={empId} onChange={(e) => setEmpId(e.target.value)} className="px-3 py-2 rounded-xl border border-line bg-surface" required>
              <option value="">اختر الموظف...</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>{emp.name}</option>
              ))}
            </select>
            <input value={elementName} onChange={(e) => setElementName(e.target.value)} placeholder="البند (مثال: بدل / إضافي / خصم)" className="px-3 py-2 rounded-xl border border-line bg-surface" required />
            <select value={adjType} onChange={(e) => setAdjType(e.target.value as 'EARNING' | 'DEDUCTION')} className="px-3 py-2 rounded-xl border border-line bg-surface">
              <option value="EARNING">تسوية استحقاق (+)</option>
              <option value="DEDUCTION">تسوية استقطاع (-)</option>
            </select>
            <input type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="المبلغ (ج.م)" className="px-3 py-2 rounded-xl border border-line bg-surface" required />
          </div>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب التعديل والتسوية (إلزامي)" className="w-full px-3 py-2 rounded-xl border border-line bg-surface" required />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-3 py-1.5 rounded-lg text-muted font-bold">إلغاء</button>
            <button type="submit" className="px-4 py-1.5 rounded-lg bg-primary text-white font-bold">إرسال للاعتماد</button>
          </div>
        </form>
      )}

      <div className="bg-surface rounded-2xl border border-line overflow-hidden">
        {requests.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted flex flex-col items-center gap-2">
            <FileWarning className="w-8 h-8 text-muted/60" />
            <span>لا توجد طلبات تسوية مسجلة حالياً.</span>
          </div>
        ) : (
          <table className="w-full text-right text-xs">
            <thead className="bg-surface-subtle border-b border-line font-bold text-ink-secondary">
              <tr>
                <th className="px-4 py-3">الموظف</th>
                <th className="px-4 py-3">الفترة</th>
                <th className="px-4 py-3">البند</th>
                <th className="px-4 py-3">المبلغ</th>
                <th className="px-4 py-3">السبب</th>
                <th className="px-4 py-3">الحالة</th>
                <th className="px-4 py-3">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {requests.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3 font-bold text-ink">{r.employeeName}</td>
                  <td className="px-4 py-3">{r.period}</td>
                  <td className="px-4 py-3">{r.elementName}</td>
                  <td className={`px-4 py-3 font-bold ${r.adjustmentType === 'EARNING' ? 'text-success' : 'text-danger'}`}>
                    {r.adjustmentType === 'EARNING' ? '+' : '-'}{fmt(r.amount)} ج.م
                  </td>
                  <td className="px-4 py-3 text-ink-secondary">{r.reason}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      r.status === 'APPROVED' ? 'bg-success-soft text-success' : r.status === 'REJECTED' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'
                    }`}>
                      {r.status === 'APPROVED' ? 'معتمدة (حركة تصحيحية)' : r.status === 'REJECTED' ? 'مرفوضة' : 'بانتظار الاعتماد'}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {r.status === 'PENDING' && canApprove && (
                      <div className="flex items-center gap-1.5">
                        <button onClick={() => updateStatus(r.id, 'APPROVED')} className="p-1 text-success hover:bg-surface-hover rounded" title="اعتماد التسوية">
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                        <button onClick={() => updateStatus(r.id, 'REJECTED')} className="p-1 text-danger hover:bg-surface-hover rounded" title="رفض">
                          <XCircle className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
