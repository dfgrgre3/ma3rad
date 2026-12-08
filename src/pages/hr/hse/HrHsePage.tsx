import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, ClipboardList, Eye, EyeOff,
  HardHat, Plus, Printer, Send, ShieldAlert, Stethoscope, UserCheck, X,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import {
  HrHseService,
  type MedicalFitnessRecord,
  type PpeRecord,
  type WorkIncident,
} from '../../../services/domains/hr/HrHseService';
import { createRoutedHrHseService } from '../../../services/domains/hr/hrLanOps';

type Tab = 'medical' | 'incidents' | 'ppe';

const FITNESS_LABELS: Record<MedicalFitnessRecord['fitnessStatus'], string> = {
  FIT: 'لائق',
  FIT_WITH_RESTRICTIONS: 'لائق بقيود',
  TEMPORARILY_UNFIT: 'غير لائق مؤقتاً',
  UNFIT: 'غير لائق',
};
const FITNESS_COLORS: Record<MedicalFitnessRecord['fitnessStatus'], string> = {
  FIT: 'bg-success/10 text-success',
  FIT_WITH_RESTRICTIONS: 'bg-warning/10 text-warning',
  TEMPORARILY_UNFIT: 'bg-warning-soft text-warning',
  UNFIT: 'bg-danger/10 text-danger',
};
const SEVERITY_LABELS: Record<WorkIncident['injurySeverity'], string> = {
  MINOR: 'بسيطة', MODERATE: 'متوسطة', SERIOUS: 'خطيرة', CRITICAL: 'حرجة', FATAL: 'وفاة',
};
const SEVERITY_COLORS: Record<WorkIncident['injurySeverity'], string> = {
  MINOR: 'bg-success/10 text-success', MODERATE: 'bg-warning/10 text-warning',
  SERIOUS: 'bg-warning-soft text-warning', CRITICAL: 'bg-danger/10 text-danger', FATAL: 'bg-black text-white',
};
const PPE_STATUS_LABELS: Record<PpeRecord['status'], string> = {
  ISSUED: 'تم التسليم', RETURNED: 'مُرتجع', REPLACEMENT_REQUESTED: 'طلب استبدال', EXPIRED: 'منتهية الصلاحية',
};

const today = () => new Date().toISOString().slice(0, 10);
const nowDT = () => new Date().toISOString().slice(0, 16);

const routedHrHseService = createRoutedHrHseService();

export const HrHsePage: React.FC = () => {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('medical');
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);

  // Data
  const [medicalRecords, setMedicalRecords] = useState<MedicalFitnessRecord[]>([]);
  const [incidents, setIncidents] = useState<WorkIncident[]>([]);
  const [ppeRecords, setPpeRecords] = useState<PpeRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Privacy toggle — supervisor sees restrictions only, not diagnosis
  const [showRestrictionsOnly, setShowRestrictionsOnly] = useState(true);

  // Modals
  const [showMedModal, setShowMedModal] = useState(false);
  const [showIncidentModal, setShowIncidentModal] = useState(false);
  const [showInvestigationModal, setShowInvestigationModal] = useState<WorkIncident | null>(null);
  const [showPpeModal, setShowPpeModal] = useState(false);

  // Forms
  const [medForm, setMedForm] = useState({
    employeeId: '', examType: 'دوري', examDate: today(), examCenter: '',
    fitnessStatus: 'FIT' as MedicalFitnessRecord['fitnessStatus'],
    operationalRestrictions: '', nextExamDate: '',
  });
  const [incidentForm, setIncidentForm] = useState({
    injuredEmployeeId: '', factory: 'المصنع الرئيسي', location: '', department: '',
    machineOrEquipment: '', incidentDatetime: nowDT(), description: '', witnesses: '',
    injurySeverity: 'MINOR' as WorkIncident['injurySeverity'], firstAidActions: '',
  });
  const [investigationForm, setInvestigationForm] = useState({ result: '', corrective: '' });
  const [ppeForm, setPpeForm] = useState({
    employeeId: '', ppeType: 'خوذة الأمان', quantity: '1',
    deliveryDate: today(), replacementDate: '', expiryDate: '', inventoryItemId: '',
  });
  const [filterEmpId, setFilterEmpId] = useState('');

  const load = useCallback(() => {
    setError(null);
    try {
      setMedicalRecords(HrHseService.getMedicalFitness(filterEmpId || undefined));
      setIncidents(HrHseService.getIncidents());
      setPpeRecords(HrHseService.getPpe(filterEmpId || undefined));
    } catch (e: any) { setError(e?.message || 'تعذر تحميل بيانات الصحة المهنية'); }
  }, [filterEmpId]);

  useEffect(() => {
    load();
    EmployeeService.getAllAsync().then((emps) => setEmployees(emps.map((e) => ({ id: e.id, name: e.name }))));
  }, [load]);

  const empName = (id: string) => employees.find((e) => e.id === id)?.name || id;

  const handleCreateMedical = async (ev: React.FormEvent) => {
    ev.preventDefault();
    try {
      await routedHrHseService.createMedicalFitness({ ...medForm, nextExamDate: medForm.nextExamDate || undefined });
      setShowMedModal(false);
      toast.success('تم تسجيل فحص اللياقة المهنية');
      load();
    } catch (e: any) { toast.error(e?.message || 'فشل التسجيل'); }
  };

  const handleCreateIncident = async (ev: React.FormEvent) => {
    ev.preventDefault();
    try {
      await routedHrHseService.createIncident({
        ...incidentForm,
        machineOrEquipment: incidentForm.machineOrEquipment || undefined,
        witnesses: incidentForm.witnesses || undefined,
        firstAidActions: incidentForm.firstAidActions || undefined,
      });
      setShowIncidentModal(false);
      toast.success('تم تسجيل الحادث بنجاح');
      load();
    } catch (e: any) { toast.error(e?.message || 'فشل التسجيل'); }
  };

  const handleSaveInvestigation = async () => {
    if (!showInvestigationModal) return;
    await routedHrHseService.updateIncidentInvestigation(showInvestigationModal.id, investigationForm.result, investigationForm.corrective);
    setShowInvestigationModal(null);
    toast.success('تم تسجيل نتيجة التحقيق والإجراءات التصحيحية');
    load();
  };

  const handlePrintIncident = (inc: WorkIncident) => {
    const win = window.open('', '_blank', 'width=760,height=600');
    if (!win) return;
    win.document.write(`<html dir="rtl" lang="ar"><head><title>تقرير حادث ${inc.incidentNo}</title></head>
      <body style="font-family:sans-serif;padding:32px;">
        <h2>تقرير حادث عمل — ${inc.incidentNo}</h2>
        <p><strong>المصاب:</strong> ${empName(inc.injuredEmployeeId)}</p>
        <p><strong>المصنع / القسم:</strong> ${inc.factory} — ${inc.department}</p>
        <p><strong>المكان:</strong> ${inc.location}</p>
        <p><strong>التاريخ والوقت:</strong> ${inc.incidentDatetime}</p>
        <p><strong>درجة الإصابة:</strong> ${SEVERITY_LABELS[inc.injurySeverity]}</p>
        <p><strong>وصف الواقعة:</strong> ${inc.description}</p>
        <p><strong>الشهود:</strong> ${inc.witnesses}</p>
        <p><strong>الإسعافات الأولية:</strong> ${inc.firstAidActions}</p>
        <p><strong>نتيجة التحقيق:</strong> ${inc.investigationResult || '—'}</p>
        <p><strong>الإجراءات التصحيحية:</strong> ${inc.correctiveActions || '—'}</p>
        <p><strong>حالة المتابعة:</strong> ${inc.employeeFollowUpStatus}</p>
      </body></html>`);
    win.document.close(); win.print();
  };

  const handleCreatePpe = async (ev: React.FormEvent) => {
    ev.preventDefault();
    try {
      await routedHrHseService.createPpe({
        employeeId: ppeForm.employeeId,
        ppeType: ppeForm.ppeType,
        quantity: Number(ppeForm.quantity) || 1,
        deliveryDate: ppeForm.deliveryDate,
        replacementDate: ppeForm.replacementDate || undefined,
        expiryDate: ppeForm.expiryDate || undefined,
        inventoryItemId: ppeForm.inventoryItemId || undefined,
      });
      setShowPpeModal(false);
      toast.success('تم تسجيل صرف مهمات الوقاية وتحديث المخزون');
      load();
    } catch (e: any) { toast.error(e?.message || 'فشل التسجيل'); }
  };

  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: 'medical', label: 'الفحوصات الطبية واللياقة المهنية', icon: <Stethoscope className="h-4 w-4" /> },
    { id: 'incidents', label: 'إصابات العمل والحوادث', icon: <ShieldAlert className="h-4 w-4" /> },
    { id: 'ppe', label: 'مهمات الوقاية الشخصية (PPE)', icon: <HardHat className="h-4 w-4" /> },
  ];

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden" dir="rtl">
      {/* Header */}
      <div className="bg-surface border-b border-line px-6 pt-4 pb-3">
        <PageHeader
          icon={<HardHat className="h-5 w-5" />}
          title="الصحة المهنية والسلامة (HSE)"
          description="الفحوصات الطبية — إصابات العمل والتحقيقات — مهمات الوقاية الشخصية مع ربط المخازن"
        />
        <div className="flex flex-wrap gap-2 mt-3">
          {tabs.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold ${tab === t.id ? 'bg-primary text-white' : 'border border-line bg-surface text-ink'}`}>
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-4">
        {error && <div className="rounded-xl bg-danger-soft border border-danger-border px-4 py-2.5 text-xs font-bold text-danger">{error}</div>}

        {/* Filter */}
        <div className="flex items-center gap-2">
          <select value={filterEmpId} onChange={(e) => setFilterEmpId(e.target.value)} className="rounded-lg border border-line px-3 py-2 text-xs">
            <option value="">جميع الموظفين</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          <button onClick={load} className="rounded-lg bg-surface border border-line px-3 py-2 text-xs font-bold">تحديث</button>
        </div>

        {/* ── 18.1 Medical Fitness ── */}
        {tab === 'medical' && (
          <div className="space-y-4">
            {/* Privacy notice */}
            <div className="flex items-center justify-between rounded-xl border border-primary/20 bg-primary/5 px-4 py-2.5 text-xs">
              <span className="flex items-center gap-2 text-primary font-bold">
                <EyeOff className="h-4 w-4" />
                البيانات الطبية التفصيلية مقيدة. المشرف المباشر يرى القيود التشغيلية فقط دون التشخيصات.
              </span>
              <button onClick={() => setShowRestrictionsOnly((p) => !p)}
                className="flex items-center gap-1 rounded-lg border border-line bg-surface px-2.5 py-1 font-bold">
                {showRestrictionsOnly ? <><Eye className="h-3.5 w-3.5" /> عرض كامل (HR)</> : <><EyeOff className="h-3.5 w-3.5" /> عرض المشرف فقط</>}
              </button>
            </div>

            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">سجل الفحوصات الطبية واللياقة (18.1)</h3>
              <button onClick={() => setShowMedModal(true)}
                className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">
                <Plus className="h-4 w-4" /> تسجيل فحص
              </button>
            </div>

            <div className="rounded-xl border border-line bg-surface overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="border-b border-line text-ink-muted">
                  <tr>
                    <th className="py-2 px-3">الموظف</th>
                    <th className="py-2 px-3">نوع الكشف</th>
                    <th className="py-2 px-3">تاريخ الكشف</th>
                    <th className="py-2 px-3">جهة الفحص</th>
                    <th className="py-2 px-3">نتيجة اللياقة</th>
                    {!showRestrictionsOnly && <th className="py-2 px-3">القيود التشغيلية</th>}
                    <th className="py-2 px-3">إعادة الفحص</th>
                    <th className="py-2 px-3">الحالة</th>
                    <th className="py-2 px-3">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {medicalRecords.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 px-3 font-bold">{empName(r.employeeId)}</td>
                      <td className="py-2 px-3">{r.examType}</td>
                      <td className="py-2 px-3">{r.examDate}</td>
                      <td className="py-2 px-3">{r.examCenter}</td>
                      <td className="py-2 px-3">
                        <span className={`rounded-full px-2 py-0.5 font-bold ${FITNESS_COLORS[r.fitnessStatus]}`}>
                          {FITNESS_LABELS[r.fitnessStatus]}
                        </span>
                      </td>
                      {!showRestrictionsOnly && (
                        <td className="py-2 px-3 text-warning font-bold">{r.operationalRestrictions || '—'}</td>
                      )}
                      <td className="py-2 px-3">{r.nextExamDate || '—'}</td>
                      <td className="py-2 px-3">{r.reportStatus === 'APPROVED' ? 'معتمد' : r.reportStatus === 'UPLOADED' ? 'مرفوع' : 'بانتظار'}</td>
                      <td className="py-2 px-3 flex flex-wrap gap-1">
                        {r.reportStatus === 'PENDING' && (
                          <button onClick={async () => { await routedHrHseService.uploadFitnessReport(r.id); load(); toast.success('تم رفع التقرير'); }}
                            className="rounded bg-primary/10 text-primary px-2 py-1">رفع تقرير</button>
                        )}
                        {r.reportStatus === 'UPLOADED' && (
                          <button onClick={async () => { await routedHrHseService.approveFitness(r.id); load(); toast.success('تم اعتماد حالة اللياقة'); }}
                            className="rounded bg-success/10 text-success px-2 py-1 flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> اعتماد اللياقة
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {medicalRecords.length === 0 && (
                    <tr><td colSpan={8} className="py-10 text-center text-ink-muted">لا توجد سجلات فحص بعد</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── 18.2 Incidents ── */}
        {tab === 'incidents' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">سجل إصابات العمل والحوادث (18.2)</h3>
              <button onClick={() => setShowIncidentModal(true)}
                className="flex items-center gap-1.5 rounded-lg bg-danger px-3 py-2 text-xs font-bold text-white">
                <Plus className="h-4 w-4" /> تسجيل حادث
              </button>
            </div>

            <div className="rounded-xl border border-line bg-surface overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="border-b border-line text-ink-muted">
                  <tr>
                    <th className="py-2 px-3">رقم الحادث</th>
                    <th className="py-2 px-3">المصاب</th>
                    <th className="py-2 px-3">المصنع / القسم</th>
                    <th className="py-2 px-3">المكان / الماكينة</th>
                    <th className="py-2 px-3">التاريخ والوقت</th>
                    <th className="py-2 px-3">درجة الإصابة</th>
                    <th className="py-2 px-3">الحالة</th>
                    <th className="py-2 px-3">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {incidents.map((inc) => (
                    <tr key={inc.id}>
                      <td className="py-2 px-3 font-mono font-bold">{inc.incidentNo}</td>
                      <td className="py-2 px-3 font-bold">{empName(inc.injuredEmployeeId)}</td>
                      <td className="py-2 px-3">{inc.factory} / {inc.department}</td>
                      <td className="py-2 px-3">{inc.location}{inc.machineOrEquipment ? ` — ${inc.machineOrEquipment}` : ''}</td>
                      <td className="py-2 px-3">{inc.incidentDatetime.replace('T', ' ')}</td>
                      <td className="py-2 px-3">
                        <span className={`rounded-full px-2 py-0.5 font-bold ${SEVERITY_COLORS[inc.injurySeverity]}`}>
                          {SEVERITY_LABELS[inc.injurySeverity]}
                        </span>
                      </td>
                      <td className="py-2 px-3">{inc.status === 'OPEN' ? 'مفتوح' : inc.status === 'INVESTIGATING' ? 'قيد التحقيق' : 'مغلق'}</td>
                      <td className="py-2 px-3 flex flex-wrap gap-1">
                        <button onClick={() => { setInvestigationForm({ result: inc.investigationResult || '', corrective: inc.correctiveActions || '' }); setShowInvestigationModal(inc); }}
                          className="rounded bg-warning/10 text-warning px-2 py-1 flex items-center gap-1">
                          <ClipboardList className="h-3 w-3" /> إنشاء تحقيق
                        </button>
                        {inc.status !== 'CLOSED' && (
                          <button onClick={async () => { await routedHrHseService.closeIncident(inc.id); load(); toast.success('تم إغلاق التحقيق'); }}
                            className="rounded bg-success/10 text-success px-2 py-1">إغلاق</button>
                        )}
                        <button onClick={() => handlePrintIncident(inc)}
                          className="rounded border border-line px-2 py-1 flex items-center gap-1">
                          <Printer className="h-3 w-3" /> طباعة
                        </button>
                      </td>
                    </tr>
                  ))}
                  {incidents.length === 0 && (
                    <tr><td colSpan={8} className="py-10 text-center text-ink-muted">لا توجد حوادث مسجلة</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── 18.3 PPE ── */}
        {tab === 'ppe' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-warning/20 bg-warning/5 px-4 py-2.5 text-xs flex items-center gap-2 text-warning font-bold">
              <HardHat className="h-4 w-4 shrink-0" />
              كل صرف مهمات وقاية يُخصم تلقائياً من رصيد الصنف في المخزون ويُضاف لعهدة الموظف.
            </div>

            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">سجل مهمات الوقاية الشخصية — PPE (18.3)</h3>
              <button onClick={() => setShowPpeModal(true)}
                className="flex items-center gap-1.5 rounded-lg bg-warning px-3 py-2 text-xs font-bold text-white">
                <Plus className="h-4 w-4" /> طلب مهمات / صرف
              </button>
            </div>

            <div className="rounded-xl border border-line bg-surface overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="border-b border-line text-ink-muted">
                  <tr>
                    <th className="py-2 px-3">الموظف</th>
                    <th className="py-2 px-3">نوع المهمة</th>
                    <th className="py-2 px-3">الكمية</th>
                    <th className="py-2 px-3">تاريخ التسليم</th>
                    <th className="py-2 px-3">تاريخ الاستبدال</th>
                    <th className="py-2 px-3">تاريخ الانتهاء</th>
                    <th className="py-2 px-3">الحالة</th>
                    <th className="py-2 px-3">توقيع الاستلام</th>
                    <th className="py-2 px-3">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {ppeRecords.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 px-3 font-bold">{empName(p.employeeId)}</td>
                      <td className="py-2 px-3">{p.ppeType}</td>
                      <td className="py-2 px-3">{p.quantity}</td>
                      <td className="py-2 px-3">{p.deliveryDate}</td>
                      <td className="py-2 px-3">{p.replacementDate || '—'}</td>
                      <td className="py-2 px-3">{p.expiryDate || '—'}</td>
                      <td className="py-2 px-3">{PPE_STATUS_LABELS[p.status]}</td>
                      <td className="py-2 px-3">{p.receiptSignature || <span className="text-danger">غير موقع</span>}</td>
                      <td className="py-2 px-3 flex flex-wrap gap-1">
                        {!p.receiptSignature && (
                          <button onClick={async () => { await routedHrHseService.recordPpeReceipt(p.id, `وقّع ${empName(p.employeeId)}`); load(); toast.success('تم تسجيل استلام المهمة'); }}
                            className="rounded bg-success/10 text-success px-2 py-1 flex items-center gap-1">
                            <UserCheck className="h-3 w-3" /> تسجيل استلام
                          </button>
                        )}
                        {p.status === 'ISSUED' && (
                          <button onClick={async () => { await routedHrHseService.requestPpeReplacement(p.id); load(); toast.success('تم تقديم طلب الاستبدال'); }}
                            className="rounded bg-warning/10 text-warning px-2 py-1">طلب استبدال</button>
                        )}
                        {p.status !== 'RETURNED' && (
                          <button onClick={async () => { await routedHrHseService.returnPpe(p.id); load(); toast.info('تم تسجيل إرجاع المهمة'); }}
                            className="rounded border border-line px-2 py-1">إرجاع</button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {ppeRecords.length === 0 && (
                    <tr><td colSpan={9} className="py-10 text-center text-ink-muted">لا توجد سجلات مهمات وقاية</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ── Medical Modal ── */}
      {showMedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreateMedical} className="w-full max-w-lg rounded-2xl bg-surface p-5 space-y-3 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">تسجيل فحص لياقة مهنية (18.1)</h3>
              <button type="button" onClick={() => setShowMedModal(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-warning flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              التشخيصات الطبية التفصيلية تُحفظ في ملف مقيد. المشرف يرى القيود التشغيلية فقط.
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1">
                <label className="font-bold">الموظف</label>
                <select required value={medForm.employeeId} onChange={(e) => setMedForm({ ...medForm, employeeId: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2">
                  <option value="">اختر الموظف...</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-bold">نوع الكشف</label>
                <select value={medForm.examType} onChange={(e) => setMedForm({ ...medForm, examType: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2">
                  {['دوري', 'تعييني', 'عند الحادث', 'تخصصي'].map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-bold">تاريخ الكشف</label>
                <input type="date" required value={medForm.examDate} onChange={(e) => setMedForm({ ...medForm, examDate: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">جهة الفحص</label>
                <input placeholder="مستشفى / عيادة" value={medForm.examCenter} onChange={(e) => setMedForm({ ...medForm, examCenter: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">نتيجة اللياقة</label>
                <select value={medForm.fitnessStatus} onChange={(e) => setMedForm({ ...medForm, fitnessStatus: e.target.value as MedicalFitnessRecord['fitnessStatus'] })} className="w-full rounded-lg border border-line px-2.5 py-2">
                  {Object.entries(FITNESS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="col-span-2 space-y-1">
                <label className="font-bold">القيود التشغيلية (مرئية للمشرف)</label>
                <input placeholder="مثال: لا يعمل في الأماكن المرتفعة" value={medForm.operationalRestrictions} onChange={(e) => setMedForm({ ...medForm, operationalRestrictions: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">تاريخ إعادة الفحص</label>
                <input type="date" value={medForm.nextExamDate} onChange={(e) => setMedForm({ ...medForm, nextExamDate: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowMedModal(false)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button type="submit" className="rounded-lg bg-primary px-4 py-2 font-bold text-white">تسجيل الفحص</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Incident Modal ── */}
      {showIncidentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreateIncident} className="w-full max-w-xl rounded-2xl bg-surface p-5 space-y-3 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">تسجيل حادث عمل (18.2)</h3>
              <button type="button" onClick={() => setShowIncidentModal(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1">
                <label className="font-bold">المصاب</label>
                <select required value={incidentForm.injuredEmployeeId} onChange={(e) => setIncidentForm({ ...incidentForm, injuredEmployeeId: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2">
                  <option value="">اختر الموظف...</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-bold">المصنع</label>
                <input value={incidentForm.factory} onChange={(e) => setIncidentForm({ ...incidentForm, factory: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">القسم</label>
                <input value={incidentForm.department} onChange={(e) => setIncidentForm({ ...incidentForm, department: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">مكان الحادث</label>
                <input required value={incidentForm.location} onChange={(e) => setIncidentForm({ ...incidentForm, location: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">الماكينة / المعدة</label>
                <input value={incidentForm.machineOrEquipment} onChange={(e) => setIncidentForm({ ...incidentForm, machineOrEquipment: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">التاريخ والوقت</label>
                <input type="datetime-local" required value={incidentForm.incidentDatetime} onChange={(e) => setIncidentForm({ ...incidentForm, incidentDatetime: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">درجة الإصابة</label>
                <select value={incidentForm.injurySeverity} onChange={(e) => setIncidentForm({ ...incidentForm, injurySeverity: e.target.value as WorkIncident['injurySeverity'] })} className="w-full rounded-lg border border-line px-2.5 py-2">
                  {Object.entries(SEVERITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="col-span-2 space-y-1">
                <label className="font-bold">وصف الواقعة</label>
                <textarea required rows={2} value={incidentForm.description} onChange={(e) => setIncidentForm({ ...incidentForm, description: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">الشهود</label>
                <input value={incidentForm.witnesses} onChange={(e) => setIncidentForm({ ...incidentForm, witnesses: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">الإسعافات الأولية</label>
                <input value={incidentForm.firstAidActions} onChange={(e) => setIncidentForm({ ...incidentForm, firstAidActions: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowIncidentModal(false)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button type="submit" className="rounded-lg bg-danger px-4 py-2 font-bold text-white">تسجيل الحادث</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Investigation Modal ── */}
      {showInvestigationModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">تحقيق: {showInvestigationModal.incidentNo}</h3>
              <button onClick={() => setShowInvestigationModal(null)}><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-1">
              <label className="font-bold">نتيجة التحقيق</label>
              <textarea rows={3} value={investigationForm.result} onChange={(e) => setInvestigationForm({ ...investigationForm, result: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
            </div>
            <div className="space-y-1">
              <label className="font-bold">الإجراءات التصحيحية</label>
              <textarea rows={3} value={investigationForm.corrective} onChange={(e) => setInvestigationForm({ ...investigationForm, corrective: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowInvestigationModal(null)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button onClick={handleSaveInvestigation} className="rounded-lg bg-warning px-4 py-2 font-bold text-white flex items-center gap-1"><Send className="h-3.5 w-3.5" /> حفظ نتيجة التحقيق</button>
            </div>
          </div>
        </div>
      )}

      {/* ── PPE Modal ── */}
      {showPpeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreatePpe} className="w-full max-w-md rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">صرف مهمات وقاية (18.3)</h3>
              <button type="button" onClick={() => setShowPpeModal(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-1">
              <label className="font-bold">الموظف</label>
              <select required value={ppeForm.employeeId} onChange={(e) => setPpeForm({ ...ppeForm, employeeId: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2">
                <option value="">اختر الموظف...</option>
                {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="font-bold">نوع المهمة</label>
                <select value={ppeForm.ppeType} onChange={(e) => setPpeForm({ ...ppeForm, ppeType: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2">
                  {['خوذة الأمان', 'نظارة واقية', 'قفازات', 'حذاء الأمان', 'سترة عاكسة', 'كمامة', 'واقي أذن', 'حزام الأمان', 'بدلة واقية'].map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-bold">الكمية</label>
                <input type="number" min="1" value={ppeForm.quantity} onChange={(e) => setPpeForm({ ...ppeForm, quantity: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">تاريخ التسليم</label>
                <input type="date" value={ppeForm.deliveryDate} onChange={(e) => setPpeForm({ ...ppeForm, deliveryDate: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">تاريخ الاستبدال</label>
                <input type="date" value={ppeForm.replacementDate} onChange={(e) => setPpeForm({ ...ppeForm, replacementDate: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">تاريخ الانتهاء</label>
                <input type="date" value={ppeForm.expiryDate} onChange={(e) => setPpeForm({ ...ppeForm, expiryDate: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">كود الصنف في المخزن</label>
                <input placeholder="ربط بالمخزن (اختياري)" value={ppeForm.inventoryItemId} onChange={(e) => setPpeForm({ ...ppeForm, inventoryItemId: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowPpeModal(false)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button type="submit" className="rounded-lg bg-warning px-4 py-2 font-bold text-white">صرف من المخزن وتسجيل</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
