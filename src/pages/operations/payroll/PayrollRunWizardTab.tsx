import React, { useState } from 'react';
import {
  Calendar, Clock, Briefcase, Coins, Calculator, AlertTriangle,
  CheckCircle2, LockKeyhole, ArrowLeft, ArrowRight, Play,
} from 'lucide-react';
import { PayrollRun } from '../../../services/domains/hr/EmployeeService';

interface PayrollRunWizardTabProps {
  period: string;
  onPeriodChange: (p: string) => void;
  run: PayrollRun | null;
  canManage: boolean;
  canApprove: boolean;
  onGenerateRun: () => void;
  onApproveRun: () => void;
  onOpenPayout: () => void;
  onCloseRun: () => void;
}

const STAGES = [
  { id: 1, title: 'اختيار فترة الرواتب', desc: 'تحديد الشهر والمصنع ومجموعة العاملين', icon: Calendar },
  { id: 2, title: 'سحب بيانات الحضور', desc: 'استيراد الأيام والساعات والغياب والإضافي المعتمد', icon: Clock },
  { id: 3, title: 'سحب التغيرات الوظيفية', desc: 'رواتب جديدة وترقيات ونقل وبدلات', icon: Briefcase },
  { id: 4, title: 'سحب الاستحقاقات والاستقطاعات', desc: 'الحوافز والسلف والجزاءات والأقساط', icon: Coins },
  { id: 5, title: 'احتساب المسير', desc: 'تطبيق القواعد المعتمدة على كل موظف', icon: Calculator },
  { id: 6, title: 'مراجعة الاستثناءات', desc: 'أخطاء الحساب والبيانات الناقصة والتغيرات غير المعتادة', icon: AlertTriangle },
  { id: 7, title: 'اعتماد الرواتب', desc: 'اعتماد المسؤولين وفق تسلسل الصلاحيات', icon: CheckCircle2 },
  { id: 8, title: 'الصرف والإقفال', desc: 'إصدار ملفات الدفع وكشوف الرواتب والقيود المالية', icon: LockKeyhole },
];

export const PayrollRunWizardTab: React.FC<PayrollRunWizardTabProps> = ({
  period,
  onPeriodChange,
  run,
  canManage,
  canApprove,
  onGenerateRun,
  onApproveRun,
  onOpenPayout,
  onCloseRun,
}) => {
  const [activeStage, setActiveStage] = useState(1);
  const [branchGroup, setBranchGroup] = useState('ALL');
  const [empGroup, setEmpGroup] = useState('ALL');
  const [pulledAttendance, setPulledAttendance] = useState(false);
  const [pulledChanges, setPulledChanges] = useState(false);
  const [pulledVarItems, setPulledVarItems] = useState(false);

  const exceptions = (run?.items ?? []).filter(
    (item) => item.netAmount <= 0 || item.attendanceDeductionAmount > item.baseAmount * 0.25 || item.baseAmount === 0,
  );

  return (
    <div className="space-y-4">
      {/* Stepper */}
      <div className="bg-surface rounded-2xl border border-line p-4 overflow-x-auto">
        <div className="flex items-center gap-2 min-w-max">
          {STAGES.map((stage) => {
            const Icon = stage.icon;
            const isCurrent = activeStage === stage.id;
            const isDone = activeStage > stage.id || (stage.id === 8 && run?.status === 'CLOSED');
            return (
              <button
                key={stage.id}
                onClick={() => setActiveStage(stage.id)}
                className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-right transition-all ${
                  isCurrent
                    ? 'border-primary bg-accent-soft text-primary'
                    : isDone
                      ? 'border-success/30 bg-success-soft/40 text-success'
                      : 'border-line bg-surface-subtle text-ink-secondary hover:bg-surface-hover'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <div>
                  <p className="text-[11px] font-black">{stage.id}. {stage.title}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Stage Content */}
      <div className="bg-surface rounded-2xl border border-line p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-line pb-3">
          <div>
            <h3 className="text-base font-black text-ink">
              المرحلة {activeStage}: {STAGES[activeStage - 1].title}
            </h3>
            <p className="text-xs text-muted mt-0.5">{STAGES[activeStage - 1].desc}</p>
          </div>
          <span className="text-xs font-bold px-3 py-1 rounded-full bg-surface-subtle text-ink-secondary">
            الفترة: {period}
          </span>
        </div>

        {activeStage === 1 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-bold text-ink-secondary mb-1">شهر الرواتب</label>
              <input
                type="month"
                value={period}
                onChange={(e) => onPeriodChange(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-line bg-surface"
              />
            </div>
            <div>
              <label className="block font-bold text-ink-secondary mb-1">المصنع / الفرع</label>
              <select value={branchGroup} onChange={(e) => setBranchGroup(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-line bg-surface">
                <option value="ALL">جميع المصانع والفروع</option>
                <option value="MAIN_FACTORY">المصنع الرئيسي</option>
                <option value="SHOWROOM">المعرض والإدارة</option>
              </select>
            </div>
            <div>
              <label className="block font-bold text-ink-secondary mb-1">مجموعة العاملين</label>
              <select value={empGroup} onChange={(e) => setEmpGroup(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-line bg-surface">
                <option value="ALL">جميع العاملين</option>
                <option value="DIRECT">عمالة مباشرة (إنتاج)</option>
                <option value="INDIRECT">عمالة غير مباشرة (إداري)</option>
              </select>
            </div>
          </div>
        )}

        {activeStage === 2 && (
          <div className="space-y-3 text-xs">
            <p className="text-ink-secondary">سحب سجلات الحضور والانصراف، ساعات العمل الإضافي المعتمدة، وأيام الغياب والتأخير للفترة {period}.</p>
            <button
              onClick={() => setPulledAttendance(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white font-bold hover:opacity-90"
            >
              <Play className="w-4 h-4" />
              {pulledAttendance ? 'تم سحب بيانات الحضور بنجاح' : 'سحب بيانات الحضور والانصراف'}
            </button>
          </div>
        )}

        {activeStage === 3 && (
          <div className="space-y-3 text-xs">
            <p className="text-ink-secondary">مزامنة العقود الجديدة، الترقيات، تعديلات الرواتب الأساسية، والبدلات السارية خلال {period}.</p>
            <button
              onClick={() => setPulledChanges(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white font-bold hover:opacity-90"
            >
              <Play className="w-4 h-4" />
              {pulledChanges ? 'تم سحب التغيرات الوظيفية' : 'سحب التغيرات الوظيفية والعقود'}
            </button>
          </div>
        )}

        {activeStage === 4 && (
          <div className="space-y-3 text-xs">
            <p className="text-ink-secondary">استيراد الحوافز المعتمدة، أقساط السلف والقروض المستحقة، والجزاءات الإدارية المعتمدة.</p>
            <button
              onClick={() => setPulledVarItems(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white font-bold hover:opacity-90"
            >
              <Play className="w-4 h-4" />
              {pulledVarItems ? 'تم سحب الاستحقاقات والاستقطاعات' : 'سحب الحوافز والسلف والجزاءات'}
            </button>
          </div>
        )}

        {activeStage === 5 && (
          <div className="space-y-3 text-xs">
            <p className="text-ink-secondary">تشغيل محرك احتساب الرواتب وتطبيق قواعد الضرائب والتأمينات والمعادلات على جميع الموظفين.</p>
            {canManage && (
              <button
                onClick={onGenerateRun}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white font-bold hover:opacity-90"
              >
                <Calculator className="w-4 h-4" />
                {run ? 'إعادة احتساب المسير' : 'احتساب مسير الرواتب الآن'}
              </button>
            )}
          </div>
        )}

        {activeStage === 6 && (
          <div className="space-y-3 text-xs">
            <p className="font-bold text-ink">الحالات التي تحتاج مراجعة ({exceptions.length}):</p>
            {exceptions.length === 0 ? (
              <div className="p-4 rounded-xl bg-success-soft/50 text-success font-bold">
                لا توجد استثناءات أو أخطاء حسابية في المسير الحالي.
              </div>
            ) : (
              <div className="divide-y divide-line border border-line rounded-xl">
                {exceptions.map((ex) => (
                  <div key={ex.employeeId} className="p-3 flex items-center justify-between">
                    <span className="font-bold text-ink">{ex.employeeName}</span>
                    <span className="text-danger font-bold">صافي: {ex.netAmount} ج.م · خصم حضور: {ex.attendanceDeductionAmount} ج.م</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeStage === 7 && (
          <div className="space-y-3 text-xs">
            <p className="text-ink-secondary">اعتماد مسير الرواتب من المسؤولين وفق تسلسل الصلاحيات قبل الصرف.</p>
            {canApprove && run?.status === 'DRAFT' ? (
              <button
                onClick={onApproveRun}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-success text-white font-bold hover:opacity-90"
              >
                <CheckCircle2 className="w-4 h-4" />
                اعتماد مسير الرواتب
              </button>
            ) : (
              <p className="font-bold text-primary">حالة المسير الحالية: {run?.status ?? 'لم يتم الاحتساب بعد'}</p>
            )}
          </div>
        )}

        {activeStage === 8 && (
          <div className="flex flex-wrap gap-3 text-xs">
            {canManage && run?.status === 'APPROVED' && (
              <button onClick={onOpenPayout} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white font-bold">
                صرف الرواتب وإصدار ملف الدفع
              </button>
            )}
            {canApprove && run?.status === 'PAID' && (
              <button onClick={onCloseRun} className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-warning text-white font-bold">
                <LockKeyhole className="w-4 h-4" />
                إقفال دورة الرواتب نهائياً
              </button>
            )}
            {run?.status === 'CLOSED' && (
              <div className="p-3 rounded-xl bg-surface-subtle border border-line font-bold text-ink">
                تم صرف وإقفال دورة الرواتب بنجاح.
              </div>
            )}
          </div>
        )}

        {/* Navigation */}
        <div className="flex items-center justify-between pt-4 border-t border-line">
          <button
            disabled={activeStage === 1}
            onClick={() => setActiveStage((s) => Math.max(1, s - 1))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line text-xs font-bold disabled:opacity-40"
          >
            <ArrowRight className="w-4 h-4" /> المرحلة السابقة
          </button>
          <button
            disabled={activeStage === 8}
            onClick={() => setActiveStage((s) => Math.min(8, s + 1))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold disabled:opacity-40"
          >
            المرحلة التالية <ArrowLeft className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
