import React, { useCallback, useEffect, useState } from 'react';
import {
  Award, Calculator, CheckCircle2, Factory, Gift, Play, Plus, Printer, Send, Sliders, X,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import {
  HrIncentivesService,
  INCENTIVE_TYPE_LABELS,
  type BonusRecord,
  type DistributionRule,
  type IncentiveCalculation,
  type IncentiveProgram,
  type IncentiveType,
} from '../../../services/domains/hr/HrIncentivesService';
import { createRoutedHrIncentivesService } from '../../../services/domains/hr/hrLanOps';

type MainTab = 'incentives' | 'bonuses';

const DISTRIBUTION_LABELS: Record<DistributionRule, string> = {
  EQUAL: 'توزيع متساوٍ على المشاركين',
  BY_HOURS: 'حسب ساعات العمل على الخط',
  BY_ROLE_WEIGHT: 'حسب وزن الدور الوظيفي',
  BY_INDIVIDUAL_OUTPUT: 'حسب الإنتاج الفردي',
};

const CALC_STATUS_LABELS: Record<IncentiveCalculation['status'], string> = {
  CALCULATED: 'تم الاحتساب',
  REVIEWED: 'تمت المراجعة',
  SUPERVISOR_APPROVED: 'اعتماد المشرف',
  PRODUCTION_APPROVED: 'اعتماد مدير الإنتاج',
  HR_APPROVED: 'اعتماد HR',
  SENT_TO_PAYROLL: 'تم الإرسال للرواتب',
};

const BONUS_STATUS_LABELS: Record<BonusRecord['disbursementStatus'], string> = {
  DRAFT: 'مسودة',
  PENDING_APPROVAL: 'بانتظار الموافقة',
  APPROVED: 'معتمدة',
  REJECTED: 'مرفوضة',
  SENT_TO_PAYROLL: 'مرسلة للرواتب',
  PAID: 'تم الصرف',
};

const routedHrIncentivesService = createRoutedHrIncentivesService();

export const HrIncentivesPage: React.FC = () => {
  const toast = useToast();
  const [tab, setTab] = useState<MainTab>('incentives');
  const [programs, setPrograms] = useState<IncentiveProgram[]>([]);
  const [calculations, setCalculations] = useState<IncentiveCalculation[]>([]);
  const [bonuses, setBonuses] = useState<BonusRecord[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [error, setError] = useState<string | null>(null);

  // Modals
  const [showProgramModal, setShowProgramModal] = useState(false);
  const [showFormulaModal, setShowFormulaModal] = useState<IncentiveProgram | null>(null);
  const [showBonusModal, setShowBonusModal] = useState(false);

  // Program form
  const [programForm, setProgramForm] = useState({
    name: '',
    incentiveType: 'PRODUCTION' as IncentiveType,
    period: 'شهري',
    targetDepartment: 'الإنتاج',
    eligibleJobs: 'مشغلي خطوط الإنتاج',
    eligibilityConditions: 'تحقيق 100% من الهدف الإنتاجي بدون غياب غير مبرر',
    calculationMethod: 'معادلة مرتبطة بالإنتاج والجودة والتوقفات',
    formulaExpression: '(actual - target) * 2 * (quality / 100) - (downtime * 1.5)',
    maxLimit: '5000',
    disbursementBarriers: 'وجود جزاء إداري نافذ أو نسبة مرفوضات أعلى من 5%',
    approvers: 'مشرف الوردية -> مدير الإنتاج -> HR',
    distributionRule: 'EQUAL' as DistributionRule,
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  });

  // Formula test state
  const [formulaText, setFormulaText] = useState('(actual - target) * 2 * (quality / 100) - (downtime * 1.5)');
  const [testInputs, setTestInputs] = useState({
    target: '10000',
    actual: '10500',
    good: '10300',
    rejected: '200',
    quality: '98',
    downtime: '30',
  });
  const [testResult, setTestResult] = useState<number | null>(null);

  // Production pull & calculation form
  const [selectedProgramId, setSelectedProgramId] = useState('');
  const [prodForm, setProdForm] = useState({
    shiftName: 'الوردية الصباحية',
    productionLine: 'خط إنتاج 1',
    targetUnits: '10000',
    actualUnits: '10500',
    goodUnits: '10300',
    rejectedUnits: '200',
    qualityRate: '98',
    downtimeMinutes: '30',
    participantCount: '5',
  });

  // Bonus form
  const [bonusForm, setBonusForm] = useState({
    employeeId: '',
    bonusType: 'مكافأة تميز',
    reason: '',
    amount: '1000',
    grantingAuthority: 'الإدارة العليا',
    dueDate: new Date().toISOString().slice(0, 10),
  });

  const load = useCallback(() => {
    setError(null);
    try {
      const progs = HrIncentivesService.getPrograms();
      setPrograms(progs);
      if (!selectedProgramId && progs.length > 0) setSelectedProgramId(progs[0].id);
      setCalculations(HrIncentivesService.getCalculations());
      setBonuses(HrIncentivesService.getBonuses());
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل بيانات الحوافز والمكافآت');
    }
  }, [selectedProgramId]);

  useEffect(() => {
    load();
    EmployeeService.getAllAsync().then((emps) => setEmployees(emps.map((e) => ({ id: e.id, name: e.name }))));
  }, [load]);

  const handleCreateProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await routedHrIncentivesService.createProgram({
        ...programForm,
        maxLimit: Number(programForm.maxLimit) || 0,
      });
      setSelectedProgramId(created.id);
      setShowProgramModal(false);
      toast.success('تم إنشاء برنامج الحوافز بنجاح');
      load();
    } catch (err: any) {
      toast.error(err?.message || 'فشل إنشاء البرنامج');
    }
  };

  const handlePullProductionData = () => {
    setProdForm({
      shiftName: 'الوردية الصباحية',
      productionLine: 'خط إنتاج 1',
      targetUnits: '10000',
      actualUnits: '10500',
      goodUnits: '10350',
      rejectedUnits: '150',
      qualityRate: '98.5',
      downtimeMinutes: '25',
      participantCount: '6',
    });
    toast.success('تم سحب بيانات الإنتاج والجودة والتوقفات للوردية');
  };

  const handleCalculateIncentive = async () => {
    const program = programs.find((p) => p.id === selectedProgramId);
    if (!program) {
      toast.error('يرجى اختيار برنامج حوافز أولاً');
      return;
    }
    try {
      await routedHrIncentivesService.createCalculation({
        program,
        shiftName: prodForm.shiftName,
        productionLine: prodForm.productionLine,
        targetUnits: Number(prodForm.targetUnits) || 0,
        actualUnits: Number(prodForm.actualUnits) || 0,
        goodUnits: Number(prodForm.goodUnits) || 0,
        rejectedUnits: Number(prodForm.rejectedUnits) || 0,
        qualityRate: Number(prodForm.qualityRate) || 100,
        downtimeMinutes: Number(prodForm.downtimeMinutes) || 0,
        participantCount: Number(prodForm.participantCount) || 1,
      });
      toast.success('تم احتساب الحوافز وتوزيعها على المشاركين');
      load();
    } catch (err: any) {
      toast.error(err?.message || 'فشل احتساب الحوافز');
    }
  };

  const handleTestFormula = () => {
    const res = HrIncentivesService.evaluateFormula(
      formulaText,
      {
        target: Number(testInputs.target) || 0,
        actual: Number(testInputs.actual) || 0,
        good: Number(testInputs.good) || 0,
        rejected: Number(testInputs.rejected) || 0,
        quality: Number(testInputs.quality) || 0,
        downtime: Number(testInputs.downtime) || 0,
      },
      showFormulaModal?.maxLimit || 0
    );
    setTestResult(res);
  };

  const handleSaveFormula = async () => {
    if (!showFormulaModal) return;
    await routedHrIncentivesService.updateFormula(showFormulaModal.id, formulaText);
    setShowFormulaModal(null);
    toast.success('تم حفظ المعادلة');
    load();
  };

  const handleCreateBonus = async (e: React.FormEvent) => {
    e.preventDefault();
    const emp = employees.find((x) => x.id === bonusForm.employeeId);
    if (!emp) {
      toast.error('يرجى اختيار الموظف');
      return;
    }
    await routedHrIncentivesService.createBonus({
      employeeId: emp.id,
      employeeName: emp.name,
      bonusType: bonusForm.bonusType,
      reason: bonusForm.reason,
      amount: Number(bonusForm.amount) || 0,
      grantingAuthority: bonusForm.grantingAuthority,
      dueDate: bonusForm.dueDate,
    });
    setShowBonusModal(false);
    toast.success('تمت إضافة المكافأة');
    load();
  };

  const handlePrintBonus = (b: BonusRecord) => {
    const win = window.open('', '_blank', 'width=700,height=500');
    if (!win) return;
    win.document.write(`
      <html dir="rtl" lang="ar"><head><title>قرار صرف مكافأة</title></head>
      <body style="font-family: sans-serif; padding: 32px;">
        <h2>قرار صرف مكافأة إدارية</h2>
        <p><strong>اسم الموظف:</strong> ${b.employeeName}</p>
        <p><strong>نوع المكافأة:</strong> ${b.bonusType}</p>
        <p><strong>القيمة:</strong> ${b.amount} ج.م</p>
        <p><strong>السبب:</strong> ${b.reason}</p>
        <p><strong>الجهة المانحة:</strong> ${b.grantingAuthority}</p>
        <p><strong>تاريخ الاستحقاق:</strong> ${b.dueDate}</p>
        <p><strong>حالة الصرف:</strong> ${BONUS_STATUS_LABELS[b.disbursementStatus]}</p>
      </body></html>
    `);
    win.document.close();
    win.print();
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden" dir="rtl">
      <div className="bg-surface border-b border-line px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          icon={<Award className="h-5 w-5" />}
          title="إدارة الحوافز والمكافآت"
          description="فصل حوافز الإنتاج والجودة والورديات عن المكافآت الإدارية وربطها بالرواتب"
        />
        <div className="flex items-center gap-2">
          <button
            onClick={() => setTab('incentives')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold ${tab === 'incentives' ? 'bg-primary text-white' : 'border border-line bg-surface text-ink'}`}
          >
            <Factory className="h-4 w-4" /> شاشة الحوافز (Incentives)
          </button>
          <button
            onClick={() => setTab('bonuses')}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold ${tab === 'bonuses' ? 'bg-primary text-white' : 'border border-line bg-surface text-ink'}`}
          >
            <Gift className="h-4 w-4" /> شاشة المكافآت الإدارية
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-5">
        {error && <div className="rounded-xl bg-danger-soft border border-danger-border px-4 py-2.5 text-xs font-bold text-danger">{error}</div>}

        {tab === 'incentives' && (
          <div className="space-y-5">
            {/* Action Bar */}
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => setShowProgramModal(true)} className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">
                <Plus className="h-4 w-4" /> إنشاء برنامج حوافز
              </button>
              <button
                onClick={() => {
                  const prog = programs.find((p) => p.id === selectedProgramId);
                  if (!prog) return toast.error('اختر برنامجاً أولاً');
                  setFormulaText(prog.formulaExpression);
                  setTestResult(null);
                  setShowFormulaModal(prog);
                }}
                className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold"
              >
                <Sliders className="h-4 w-4" /> إعداد واختبار المعادلة
              </button>
              <button onClick={handlePullProductionData} className="flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold">
                <Factory className="h-4 w-4" /> سحب بيانات الإنتاج
              </button>
              <button onClick={handleCalculateIncentive} className="flex items-center gap-1.5 rounded-lg bg-success px-3 py-2 text-xs font-bold text-white">
                <Calculator className="h-4 w-4" /> احتساب الحوافز
              </button>
            </div>

            {/* Programs List */}
            <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
              <h3 className="text-sm font-bold">برامج وقواعد الحوافز</h3>
              {programs.length === 0 ? (
                <p className="text-xs text-ink-muted">لا توجد برامج حوافز بعد. أنشئ برنامجاً جديداً للبدء.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {programs.map((p) => (
                    <div
                      key={p.id}
                      onClick={() => setSelectedProgramId(p.id)}
                      className={`cursor-pointer rounded-xl border p-3 text-xs space-y-1.5 transition ${selectedProgramId === p.id ? 'border-primary bg-primary/5' : 'border-line bg-surface-muted'}`}
                    >
                      <div className="flex items-center justify-between font-bold text-sm">
                        <span>{p.name}</span>
                        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] text-primary">{INCENTIVE_TYPE_LABELS[p.incentiveType]}</span>
                      </div>
                      <p className="text-ink-muted">القسم: {p.targetDepartment} | الوظائف: {p.eligibleJobs} | الفترة: {p.period}</p>
                      <p className="text-ink-muted">توزيع الحافز الجماعي: {DISTRIBUTION_LABELS[p.distributionRule]} | الحد الأقصى: {p.maxLimit} ج.م</p>
                      <p className="text-[11px] text-ink-muted">المعادلة: <code className="bg-surface px-1 rounded">{p.formulaExpression}</code></p>
                      <p className="text-[11px] text-ink-muted">من {p.startDate} إلى {p.endDate} | المعتمدون: {p.approvers}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Production & Quality Linkage */}
            <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
              <h3 className="text-sm font-bold">بيانات الإنتاج والجودة والتوقفات للوردية</h3>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-xs">
                <label className="space-y-1">
                  <span className="text-ink-muted">الوردية</span>
                  <input value={prodForm.shiftName} onChange={(e) => setProdForm({ ...prodForm, shiftName: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-1.5" />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-muted">خط الإنتاج</span>
                  <input value={prodForm.productionLine} onChange={(e) => setProdForm({ ...prodForm, productionLine: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-1.5" />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-muted">الهدف الإنتاجي</span>
                  <input type="number" value={prodForm.targetUnits} onChange={(e) => setProdForm({ ...prodForm, targetUnits: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-1.5" />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-muted">الإنتاج الفعلي</span>
                  <input type="number" value={prodForm.actualUnits} onChange={(e) => setProdForm({ ...prodForm, actualUnits: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-1.5" />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-muted">الإنتاج الجيد</span>
                  <input type="number" value={prodForm.goodUnits} onChange={(e) => setProdForm({ ...prodForm, goodUnits: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-1.5" />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-muted">المرفوضات</span>
                  <input type="number" value={prodForm.rejectedUnits} onChange={(e) => setProdForm({ ...prodForm, rejectedUnits: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-1.5" />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-muted">نسبة المطابقة %</span>
                  <input type="number" value={prodForm.qualityRate} onChange={(e) => setProdForm({ ...prodForm, qualityRate: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-1.5" />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-muted">وقت التوقف (دقيقة)</span>
                  <input type="number" value={prodForm.downtimeMinutes} onChange={(e) => setProdForm({ ...prodForm, downtimeMinutes: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-1.5" />
                </label>
                <label className="space-y-1">
                  <span className="text-ink-muted">عدد المشاركين</span>
                  <input type="number" value={prodForm.participantCount} onChange={(e) => setProdForm({ ...prodForm, participantCount: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-1.5" />
                </label>
              </div>
            </div>

            {/* Calculations & Approvals Table */}
            <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
              <h3 className="text-sm font-bold">نتائج احتساب الحوافز وسير الاعتمادات</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="border-b border-line text-ink-muted">
                    <tr>
                      <th className="py-2 px-2">البرنامج</th>
                      <th className="py-2 px-2">الوردية / الخط</th>
                      <th className="py-2 px-2">الهدف / الفعلي</th>
                      <th className="py-2 px-2">الجودة / التوقف</th>
                      <th className="py-2 px-2">الإجمالي / نصيب الفرد</th>
                      <th className="py-2 px-2">الحالة</th>
                      <th className="py-2 px-2">الإجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {calculations.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2 px-2 font-bold">{c.programName}</td>
                        <td className="py-2 px-2">{c.shiftName} - {c.productionLine}</td>
                        <td className="py-2 px-2">{c.targetUnits} / {c.actualUnits}</td>
                        <td className="py-2 px-2">{c.qualityRate}% / {c.downtimeMinutes} د</td>
                        <td className="py-2 px-2 font-bold text-success">{c.totalAmount} ج.م ({c.perEmployeeAmount} × {c.participantCount})</td>
                        <td className="py-2 px-2">{CALC_STATUS_LABELS[c.status]}</td>
                        <td className="py-2 px-2 flex flex-wrap gap-1">
                          {c.status === 'CALCULATED' && (
                            <button onClick={async () => { await routedHrIncentivesService.advanceCalculationStatus(c.id, 'REVIEWED'); load(); }} className="rounded bg-surface-muted border border-line px-2 py-1">مراجعة النتائج</button>
                          )}
                          {c.status === 'REVIEWED' && (
                            <button onClick={async () => { await routedHrIncentivesService.advanceCalculationStatus(c.id, 'SUPERVISOR_APPROVED'); load(); }} className="rounded bg-primary/10 text-primary px-2 py-1">اعتماد المشرف</button>
                          )}
                          {c.status === 'SUPERVISOR_APPROVED' && (
                            <button onClick={async () => { await routedHrIncentivesService.advanceCalculationStatus(c.id, 'PRODUCTION_APPROVED'); load(); }} className="rounded bg-primary/10 text-primary px-2 py-1">اعتماد مدير الإنتاج</button>
                          )}
                          {c.status === 'PRODUCTION_APPROVED' && (
                            <button onClick={async () => { await routedHrIncentivesService.advanceCalculationStatus(c.id, 'HR_APPROVED'); load(); }} className="rounded bg-success/10 text-success px-2 py-1">اعتماد HR</button>
                          )}
                          {c.status === 'HR_APPROVED' && (
                            <button onClick={async () => { await routedHrIncentivesService.advanceCalculationStatus(c.id, 'SENT_TO_PAYROLL'); load(); toast.success('تم إرسال الحافز للرواتب'); }} className="rounded bg-success text-white px-2 py-1 flex items-center gap-1"><Send className="h-3 w-3" /> إرسال للرواتب</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === 'bonuses' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">سجل المكافآت الإدارية (15.2)</h3>
              <button onClick={() => setShowBonusModal(true)} className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">
                <Plus className="h-4 w-4" /> إضافة مكافأة
              </button>
            </div>

            <div className="rounded-xl border border-line bg-surface p-4 overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="border-b border-line text-ink-muted">
                  <tr>
                    <th className="py-2 px-2">اسم الموظف</th>
                    <th className="py-2 px-2">نوع المكافأة</th>
                    <th className="py-2 px-2">السبب</th>
                    <th className="py-2 px-2">القيمة</th>
                    <th className="py-2 px-2">الجهة المانحة</th>
                    <th className="py-2 px-2">تاريخ الاستحقاق</th>
                    <th className="py-2 px-2">الموافقات</th>
                    <th className="py-2 px-2">حالة الصرف</th>
                    <th className="py-2 px-2">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {bonuses.map((b) => (
                    <tr key={b.id}>
                      <td className="py-2 px-2 font-bold">{b.employeeName}</td>
                      <td className="py-2 px-2">{b.bonusType}</td>
                      <td className="py-2 px-2">{b.reason}</td>
                      <td className="py-2 px-2 font-bold text-success">{b.amount} ج.م</td>
                      <td className="py-2 px-2">{b.grantingAuthority}</td>
                      <td className="py-2 px-2">{b.dueDate}</td>
                      <td className="py-2 px-2">{b.approvals}</td>
                      <td className="py-2 px-2">{BONUS_STATUS_LABELS[b.disbursementStatus]}</td>
                      <td className="py-2 px-2 flex flex-wrap gap-1">
                        {b.disbursementStatus === 'DRAFT' && (
                          <button onClick={async () => { await routedHrIncentivesService.updateBonusStatus(b.id, 'PENDING_APPROVAL'); load(); }} className="rounded bg-primary/10 text-primary px-2 py-1">إرسال للموافقة</button>
                        )}
                        {b.disbursementStatus === 'PENDING_APPROVAL' && (
                          <>
                            <button onClick={async () => { await routedHrIncentivesService.updateBonusStatus(b.id, 'APPROVED'); load(); }} className="rounded bg-success/10 text-success px-2 py-1 flex items-center gap-1"><CheckCircle2 className="h-3 w-3" /> اعتماد</button>
                            <button onClick={async () => { await routedHrIncentivesService.updateBonusStatus(b.id, 'REJECTED'); load(); }} className="rounded bg-danger/10 text-danger px-2 py-1">رفض</button>
                          </>
                        )}
                        {b.disbursementStatus === 'APPROVED' && (
                          <button onClick={async () => { await routedHrIncentivesService.updateBonusStatus(b.id, 'SENT_TO_PAYROLL'); load(); toast.success('تم الإرسال للرواتب'); }} className="rounded bg-success text-white px-2 py-1 flex items-center gap-1"><Send className="h-3 w-3" /> إرسال للرواتب</button>
                        )}
                        <button onClick={() => handlePrintBonus(b)} className="rounded border border-line px-2 py-1 flex items-center gap-1"><Printer className="h-3 w-3" /> طباعة قرار المكافأة</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Create Program Modal */}
      {showProgramModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreateProgram} className="w-full max-w-2xl rounded-2xl bg-surface p-5 space-y-3 max-h-[90vh] overflow-y-auto text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">إنشاء برنامج حوافز</h3>
              <button type="button" onClick={() => setShowProgramModal(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input required placeholder="اسم البرنامج" value={programForm.name} onChange={(e) => setProgramForm({ ...programForm, name: e.target.value })} className="rounded-lg border border-line px-3 py-2" />
              <select value={programForm.incentiveType} onChange={(e) => setProgramForm({ ...programForm, incentiveType: e.target.value as IncentiveType })} className="rounded-lg border border-line px-3 py-2">
                {Object.entries(INCENTIVE_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input placeholder="الفترة" value={programForm.period} onChange={(e) => setProgramForm({ ...programForm, period: e.target.value })} className="rounded-lg border border-line px-3 py-2" />
              <input placeholder="القسم المستهدف" value={programForm.targetDepartment} onChange={(e) => setProgramForm({ ...programForm, targetDepartment: e.target.value })} className="rounded-lg border border-line px-3 py-2" />
              <input placeholder="الوظائف المستحقة" value={programForm.eligibleJobs} onChange={(e) => setProgramForm({ ...programForm, eligibleJobs: e.target.value })} className="rounded-lg border border-line px-3 py-2" />
              <input type="number" placeholder="الحد الأقصى" value={programForm.maxLimit} onChange={(e) => setProgramForm({ ...programForm, maxLimit: e.target.value })} className="rounded-lg border border-line px-3 py-2" />
              <select value={programForm.distributionRule} onChange={(e) => setProgramForm({ ...programForm, distributionRule: e.target.value as DistributionRule })} className="rounded-lg border border-line px-3 py-2">
                {Object.entries(DISTRIBUTION_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <input placeholder="المعتمدون" value={programForm.approvers} onChange={(e) => setProgramForm({ ...programForm, approvers: e.target.value })} className="rounded-lg border border-line px-3 py-2" />
              <input type="date" value={programForm.startDate} onChange={(e) => setProgramForm({ ...programForm, startDate: e.target.value })} className="rounded-lg border border-line px-3 py-2" />
              <input type="date" value={programForm.endDate} onChange={(e) => setProgramForm({ ...programForm, endDate: e.target.value })} className="rounded-lg border border-line px-3 py-2" />
            </div>
            <input placeholder="شروط الاستحقاق" value={programForm.eligibilityConditions} onChange={(e) => setProgramForm({ ...programForm, eligibilityConditions: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2" />
            <input placeholder="موانع الصرف" value={programForm.disbursementBarriers} onChange={(e) => setProgramForm({ ...programForm, disbursementBarriers: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2" />
            <input placeholder="المعادلة" value={programForm.formulaExpression} onChange={(e) => setProgramForm({ ...programForm, formulaExpression: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowProgramModal(false)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button type="submit" className="rounded-lg bg-primary px-4 py-2 font-bold text-white">حفظ البرنامج</button>
            </div>
          </form>
        </div>
      )}

      {/* Formula Modal */}
      {showFormulaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">إعداد واختبار المعادلة: {showFormulaModal.name}</h3>
              <button onClick={() => setShowFormulaModal(null)}><X className="h-4 w-4" /></button>
            </div>
            <p className="text-ink-muted">المتغيرات المتاحة: <code>target, actual, good, rejected, quality, downtime</code></p>
            <input value={formulaText} onChange={(e) => setFormulaText(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2 font-mono" dir="ltr" />
            <div className="grid grid-cols-3 gap-2">
              <input type="number" placeholder="target" value={testInputs.target} onChange={(e) => setTestInputs({ ...testInputs, target: e.target.value })} className="rounded border border-line px-2 py-1" />
              <input type="number" placeholder="actual" value={testInputs.actual} onChange={(e) => setTestInputs({ ...testInputs, actual: e.target.value })} className="rounded border border-line px-2 py-1" />
              <input type="number" placeholder="quality" value={testInputs.quality} onChange={(e) => setTestInputs({ ...testInputs, quality: e.target.value })} className="rounded border border-line px-2 py-1" />
              <input type="number" placeholder="downtime" value={testInputs.downtime} onChange={(e) => setTestInputs({ ...testInputs, downtime: e.target.value })} className="rounded border border-line px-2 py-1" />
            </div>
            {testResult !== null && <div className="rounded-lg bg-success/10 text-success p-2 font-bold">نتيجة اختبار المعادلة: {testResult} ج.م</div>}
            <div className="flex justify-end gap-2">
              <button onClick={handleTestFormula} className="flex items-center gap-1 rounded-lg border border-line px-3 py-2 font-bold"><Play className="h-3.5 w-3.5" /> اختبار المعادلة</button>
              <button onClick={handleSaveFormula} className="rounded-lg bg-primary px-4 py-2 font-bold text-white">حفظ المعادلة</button>
            </div>
          </div>
        </div>
      )}

      {/* Create Bonus Modal */}
      {showBonusModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreateBonus} className="w-full max-w-md rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">إضافة مكافأة إدارية</h3>
              <button type="button" onClick={() => setShowBonusModal(false)}><X className="h-4 w-4" /></button>
            </div>
            <select required value={bonusForm.employeeId} onChange={(e) => setBonusForm({ ...bonusForm, employeeId: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2">
              <option value="">اختر الموظف...</option>
              {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
            </select>
            <select value={bonusForm.bonusType} onChange={(e) => setBonusForm({ ...bonusForm, bonusType: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2">
              <option value="مكافأة تميز">مكافأة تميز</option>
              <option value="مكافأة شهرية">مكافأة شهرية</option>
              <option value="مكافأة إنجاز مشروع">مكافأة إنجاز مشروع</option>
            </select>
            <input required placeholder="السبب" value={bonusForm.reason} onChange={(e) => setBonusForm({ ...bonusForm, reason: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2" />
            <input required type="number" placeholder="القيمة" value={bonusForm.amount} onChange={(e) => setBonusForm({ ...bonusForm, amount: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2" />
            <input required placeholder="الجهة المانحة" value={bonusForm.grantingAuthority} onChange={(e) => setBonusForm({ ...bonusForm, grantingAuthority: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2" />
            <input required type="date" value={bonusForm.dueDate} onChange={(e) => setBonusForm({ ...bonusForm, dueDate: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowBonusModal(false)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button type="submit" className="rounded-lg bg-primary px-4 py-2 font-bold text-white">حفظ المكافأة</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
