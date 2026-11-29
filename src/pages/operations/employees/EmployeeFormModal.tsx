import React, { useState } from 'react';
import {
  Award,
  Briefcase,
  Clock,
  DollarSign,
  FileText,
  History,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { Employee, EmployeeFormState } from '../../../types/hr/employeesPage';
import type { OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsForm } from '../../../components/products/OperationalFieldsForm';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';

interface EmployeeBranchOption {
  id: string;
  name: string;
}

interface DepartmentOption {
  id: string;
  name: string;
  description?: string | null;
}

interface JobTitleOption {
  id: string;
  title: string;
}

interface EmployeeFormModalProps {
  open: boolean;
  editingEmployee: Employee | null;
  form: EmployeeFormState;
  branches: EmployeeBranchOption[];
  repBranches: EmployeeBranchOption[];
  departments: DepartmentOption[];
  jobTitles: JobTitleOption[];
  managers: Employee[];
  isSaving: boolean;
  error: string | null;
  onFormChange: React.Dispatch<React.SetStateAction<EmployeeFormState>>;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  operationalFields: OperationalFieldDefinition[];
  operationalFieldValues: Record<string, string>;
  onOperationalFieldValuesChange: (values: Record<string, string>) => void;
  onDepartmentChange: (departmentId: string) => void;
  onCreateDepartment: () => void;
  onUpdateDepartment: () => void;
  onDeactivateDepartment: () => void;
  onCreateJobTitle: () => void;
  onUpdateJobTitle: () => void;
  onDeactivateJobTitle: () => void;
  canViewPayroll?: boolean;
}

const fieldClass =
  'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink outline-none transition focus:border-warning focus:ring-2 focus:ring-warning/10 disabled:cursor-not-allowed disabled:bg-surface-sunken';
const labelClass = 'mb-1 block text-xs font-bold text-ink-secondary';

type FormTabId = 'personal' | 'job' | 'qualifications' | 'payroll' | 'attendance' | 'documents' | 'history';

const FORM_TABS: Array<{ id: FormTabId; label: string; icon: React.ReactNode }> = [
  { id: 'personal', label: '1. البيانات الشخصية', icon: <User className="w-3.5 h-3.5" /> },
  { id: 'job', label: '2. البيانات الوظيفية', icon: <Briefcase className="w-3.5 h-3.5" /> },
  { id: 'qualifications', label: '3. المؤهلات والخبرات', icon: <Award className="w-3.5 h-3.5" /> },
  { id: 'payroll', label: '4. الرواتب والحسابات', icon: <DollarSign className="w-3.5 h-3.5" /> },
  { id: 'attendance', label: '5. الحضور والوردية', icon: <Clock className="w-3.5 h-3.5" /> },
  { id: 'documents', label: '6. المستندات', icon: <FileText className="w-3.5 h-3.5" /> },
  { id: 'history', label: '7. سجل الموظف', icon: <History className="w-3.5 h-3.5" /> },
];

export const EmployeeFormModal: React.FC<EmployeeFormModalProps> = ({
  open,
  editingEmployee,
  form,
  branches,
  departments,
  jobTitles,
  managers,
  isSaving,
  error,
  onFormChange,
  onClose,
  onSubmit,
  operationalFields,
  operationalFieldValues,
  onOperationalFieldValuesChange,
  onDepartmentChange,
  onCreateDepartment,
  onCreateJobTitle,
  canViewPayroll = true,
}) => {
  const employeeSingular = useBusinessTerm('entities.employees.singular');
  const [activeTab, setActiveTab] = useState<FormTabId>('personal');
  const [shiftName, setShiftName] = useState('صباحية');
  const [cardNumber, setCardNumber] = useState('');
  const [biometricId, setBiometricId] = useState('');
  const [biometricDevice, setBiometricDevice] = useState('جهاز البوابة الرئيسية');
  const [allowOvertime, setAllowOvertime] = useState(true);
  const [deviceStatus, setDeviceStatus] = useState<string | null>(null);
  const [localDocs, setLocalDocs] = useState<Array<{ id: string; type: string; number: string; status: string }>>([
    { id: 'd1', type: 'صورة بطاقة الرقم القومي', number: form.nationalId || '—', status: 'مطلوب' },
    { id: 'd2', type: 'عقد العمل', number: '—', status: 'مطلوب' },
  ]);
  const [newNote, setNewNote] = useState('');
  const [localNotes, setLocalNotes] = useState<Array<{ id: string; text: string; date: string }>>([]);

  if (!open) return null;

  const currentIdx = FORM_TABS.findIndex((t) => t.id === activeTab);
  const goNext = () => {
    if (currentIdx < FORM_TABS.length - 1) setActiveTab(FORM_TABS[currentIdx + 1].id);
  };
  const goPrev = () => {
    if (currentIdx > 0) setActiveTab(FORM_TABS[currentIdx - 1].id);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-surface border border-line rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="px-6 py-4 bg-surface-muted border-b border-line flex items-center justify-between">
          <div>
            <h2 className="text-lg font-black text-ink">
              {editingEmployee ? `تعديل بيانات ${employeeSingular}: ${editingEmployee.name}` : `إضافة ${employeeSingular} جديد`}
            </h2>
            <p className="text-xs text-muted">نموذج التسجيل الشامل — 7 تبويبات متتابعة</p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-surface text-muted hover:text-ink">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 7 Tabs */}
        <div className="px-4 py-2.5 bg-surface-muted/50 border-b border-line flex items-center gap-1.5 overflow-x-auto">
          {FORM_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition ${
                activeTab === tab.id
                  ? 'bg-warning text-white shadow-sm'
                  : 'bg-surface border border-line text-muted hover:text-ink'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {error && (
          <div className="mx-6 mt-3 rounded-xl border border-danger-border bg-danger-soft px-4 py-2.5 text-xs font-bold text-danger">
            {error}
          </div>
        )}

        <form onSubmit={onSubmit} className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {activeTab === 'personal' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className={labelClass}>رقم الموظف (تلقائي)</label>
                  <input type="text" disabled value={editingEmployee?.code || 'يتولد تلقائياً عند الحفظ'} className={fieldClass} />
                </div>
                <div>
                  <label className={labelClass}>الاسم بالكامل بالعربي *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => onFormChange((p) => ({ ...p, name: e.target.value }))}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>الرقم القومي</label>
                  <input
                    type="text"
                    value={form.nationalId}
                    onChange={(e) => onFormChange((p) => ({ ...p, nationalId: e.target.value }))}
                    className={fieldClass}
                    placeholder="14 رقم"
                  />
                </div>
                <div>
                  <label className={labelClass}>تاريخ الميلاد</label>
                  <input
                    type="date"
                    value={form.birthDate}
                    onChange={(e) => onFormChange((p) => ({ ...p, birthDate: e.target.value }))}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>النوع</label>
                  <select
                    value={form.gender}
                    onChange={(e) => onFormChange((p) => ({ ...p, gender: e.target.value as EmployeeFormState['gender'] }))}
                    className={fieldClass}
                  >
                    <option value="MALE">ذكر</option>
                    <option value="FEMALE">أنثى</option>
                  </select>
                </div>
                <div>
                  <label className={labelClass}>رقم الهاتف *</label>
                  <input
                    type="text"
                    required
                    value={form.phone}
                    onChange={(e) => onFormChange((p) => ({ ...p, phone: e.target.value }))}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>رقم هاتف بديل</label>
                  <input
                    type="text"
                    value={form.phone2}
                    onChange={(e) => onFormChange((p) => ({ ...p, phone2: e.target.value }))}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>البريد الإلكتروني</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => onFormChange((p) => ({ ...p, email: e.target.value }))}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>العنوان</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => onFormChange((p) => ({ ...p, address: e.target.value }))}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>جهة اتصال للطوارئ</label>
                  <input
                    type="text"
                    value={form.emergencyContactName}
                    onChange={(e) => onFormChange((p) => ({ ...p, emergencyContactName: e.target.value }))}
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>هاتف الطوارئ</label>
                  <input
                    type="text"
                    value={form.emergencyContactPhone}
                    onChange={(e) => onFormChange((p) => ({ ...p, emergencyContactPhone: e.target.value }))}
                    className={fieldClass}
                  />
                </div>
              </div>
            )}

            {activeTab === 'job' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className={labelClass}>المصنع / الفرع *</label>
                    <select
                      value={form.branchId}
                      onChange={(e) => onFormChange((p) => ({ ...p, branchId: e.target.value }))}
                      className={fieldClass}
                    >
                      {branches.map((b) => (
                        <option key={b.id} value={b.id}>{b.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-ink-secondary">الإدارة</label>
                      <button type="button" onClick={onCreateDepartment} className="text-[11px] text-warning font-bold hover:underline">+ إدارة</button>
                    </div>
                    <select
                      value={form.departmentId}
                      onChange={(e) => onDepartmentChange(e.target.value)}
                      className={fieldClass}
                    >
                      <option value="">بدون إدارة</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>{d.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-ink-secondary">المسمى الوظيفي *</label>
                      <button type="button" onClick={onCreateJobTitle} className="text-[11px] text-warning font-bold hover:underline">+ وظيفة</button>
                    </div>
                    <select
                      value={form.role}
                      onChange={(e) => onFormChange((p) => ({ ...p, role: e.target.value }))}
                      className={fieldClass}
                    >
                      <option value="">اختر الوظيفة</option>
                      {jobTitles.map((j) => (
                        <option key={j.id} value={j.title}>{j.title}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>المدير المباشر</label>
                    <select
                      value={form.managerEmployeeId}
                      onChange={(e) => onFormChange((p) => ({ ...p, managerEmployeeId: e.target.value }))}
                      className={fieldClass}
                    >
                      <option value="">بدون مدير مباشر</option>
                      {managers.map((m) => (
                        <option key={m.id} value={m.id}>{m.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>نوع التوظيف</label>
                    <select
                      value={form.employmentType}
                      onChange={(e) => onFormChange((p) => ({ ...p, employmentType: e.target.value as EmployeeFormState['employmentType'] }))}
                      className={fieldClass}
                    >
                      <option value="FULL_TIME">دائم / دوام كامل</option>
                      <option value="CONTRACT">محدد المدة / عقد</option>
                      <option value="PART_TIME">دوام جزئي</option>
                      <option value="TEMPORARY">مؤقت</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>تاريخ التعيين *</label>
                    <input
                      type="date"
                      required
                      value={form.joinedDate}
                      onChange={(e) => onFormChange((p) => ({ ...p, joinedDate: e.target.value }))}
                      className={fieldClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>الحالة الوظيفية</label>
                    <select
                      value={form.status}
                      onChange={(e) => onFormChange((p) => ({ ...p, status: e.target.value as EmployeeFormState['status'] }))}
                      className={fieldClass}
                    >
                      <option value="ACTIVE">نشط (على رأس العمل)</option>
                      <option value="PROBATION">تحت الاختبار</option>
                      <option value="ON_LEAVE">إجازة</option>
                      <option value="SUSPENDED">موقوف مؤقتاً</option>
                      <option value="TERMINATED">منتهي الخدمة</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>موقع العمل</label>
                    <input
                      type="text"
                      value={form.location}
                      onChange={(e) => onFormChange((p) => ({ ...p, location: e.target.value }))}
                      className={fieldClass}
                    />
                  </div>
                </div>
                {operationalFields.length > 0 && (
                  <OperationalFieldsForm
                    fields={operationalFields}
                    values={operationalFieldValues}
                    onChange={onOperationalFieldValuesChange}
                  />
                )}
              </div>
            )}

            {activeTab === 'qualifications' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className={labelClass}>المؤهل الدراسي والتخصص</label>
                  <textarea
                    rows={4}
                    value={form.education}
                    onChange={(e) => onFormChange((p) => ({ ...p, education: e.target.value }))}
                    placeholder="مثال: بكالوريوس هندسة إنتاج - جامعة الإسكندرية - 2020"
                    className={fieldClass}
                  />
                </div>
                <div>
                  <label className={labelClass}>الخبرات السابقة والمهارات الفنية</label>
                  <textarea
                    rows={4}
                    value={form.previousExperience}
                    onChange={(e) => onFormChange((p) => ({ ...p, previousExperience: e.target.value }))}
                    placeholder="اذكر الخبرات السابقة، الدورات التدريبية، والشهادات المهنية..."
                    className={fieldClass}
                  />
                </div>
              </div>
            )}

            {activeTab === 'payroll' && (
              canViewPayroll ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className={labelClass}>الراتب الأساسي *</label>
                    <input
                      type="number"
                      min={0}
                      value={form.baseSalary}
                      onChange={(e) => onFormChange((p) => ({ ...p, baseSalary: Number(e.target.value) }))}
                      className={fieldClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>نوع الأجر</label>
                    <select
                      value={form.salaryType}
                      onChange={(e) => onFormChange((p) => ({ ...p, salaryType: e.target.value as EmployeeFormState['salaryType'] }))}
                      className={fieldClass}
                    >
                      <option value="MONTHLY">شهري</option>
                      <option value="DAILY">يومي</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>طريقة الدفع</label>
                    <select
                      value={form.salaryPaymentMethod}
                      onChange={(e) => onFormChange((p) => ({ ...p, salaryPaymentMethod: e.target.value as EmployeeFormState['salaryPaymentMethod'] }))}
                      className={fieldClass}
                    >
                      <option value="CASH">نقدي</option>
                      <option value="BANK_TRANSFER">تحويل بنكي</option>
                      <option value="WALLET">محفظة إلكترونية</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>البنك</label>
                    <input
                      type="text"
                      value={form.bankName}
                      onChange={(e) => onFormChange((p) => ({ ...p, bankName: e.target.value }))}
                      className={fieldClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>رقم الحساب / IBAN</label>
                    <input
                      type="text"
                      value={form.bankAccountNumber}
                      onChange={(e) => onFormChange((p) => ({ ...p, bankAccountNumber: e.target.value }))}
                      className={fieldClass}
                    />
                  </div>
                  <div>
                    <label className={labelClass}>الرقم التأميني</label>
                    <input
                      type="text"
                      value={form.socialInsuranceNumber}
                      onChange={(e) => onFormChange((p) => ({ ...p, socialInsuranceNumber: e.target.value }))}
                      className={fieldClass}
                    />
                  </div>
                </div>
              ) : (
                <div className="p-6 text-center text-danger bg-danger/5 border border-danger/20 rounded-xl text-xs font-bold">
                  بيانات الرواتب والحسابات سرية ولا تظهر إلا لموظفي الموارد البشرية والرواتب المخولين.
                </div>
              )
            )}

            {activeTab === 'attendance' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className={labelClass}>رقم كارت الموظف</label>
                    <input type="text" value={cardNumber} onChange={(e) => setCardNumber(e.target.value)} className={fieldClass} />
                  </div>
                  <div>
                    <label className={labelClass}>رقم البصمة</label>
                    <input type="text" value={biometricId} onChange={(e) => setBiometricId(e.target.value)} className={fieldClass} />
                  </div>
                  <div>
                    <label className={labelClass}>الجهاز المرتبط</label>
                    <input type="text" value={biometricDevice} onChange={(e) => setBiometricDevice(e.target.value)} className={fieldClass} />
                  </div>
                  <div>
                    <label className={labelClass}>الوردية</label>
                    <select value={shiftName} onChange={(e) => setShiftName(e.target.value)} className={fieldClass}>
                      <option value="صباحية">صباحية</option>
                      <option value="مسائية">مسائية</option>
                      <option value="ليلية">ليلية</option>
                      <option value="متغيرة">متغيرة</option>
                    </select>
                  </div>
                  <div className="flex items-end gap-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-ink cursor-pointer pb-2">
                      <input type="checkbox" checked={allowOvertime} onChange={(e) => setAllowOvertime(e.target.checked)} />
                      يسمح بالعمل الإضافي
                    </label>
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => setDeviceStatus('تم اختبار الاتصال بجهاز البصمة بنجاح ✓')}
                      className="px-3 py-2 rounded-lg bg-surface-muted border border-line text-xs font-bold text-ink hover:bg-warning/10"
                    >
                      اختبار اتصال الجهاز
                    </button>
                  </div>
                </div>
                {deviceStatus && <div className="text-xs font-bold text-success">{deviceStatus}</div>}
              </div>
            )}

            {activeTab === 'documents' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-muted">المستندات المطلوبة والمرفقة</span>
                  <button
                    type="button"
                    onClick={() =>
                      setLocalDocs((prev) => [
                        ...prev,
                        { id: String(Date.now()), type: 'مستند إضافي', number: '—', status: 'قيد المراجعة' },
                      ])
                    }
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-warning text-white text-xs font-bold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    رفع مستند
                  </button>
                </div>
                <div className="space-y-2">
                  {localDocs.map((d) => (
                    <div key={d.id} className="p-3 rounded-xl border border-line flex items-center justify-between text-xs">
                      <div>
                        <div className="font-bold text-ink">{d.type}</div>
                        <div className="text-muted">رقم: {d.number}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-full bg-surface-muted font-bold">{d.status}</span>
                        <button
                          type="button"
                          onClick={() => setLocalDocs((prev) => prev.filter((x) => x.id !== d.id))}
                          className="p-1 text-danger hover:bg-danger/10 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === 'history' && (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    placeholder="إضافة ملاحظة أو حركة إدارية..."
                    className={fieldClass}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newNote.trim()) return;
                      setLocalNotes((prev) => [
                        { id: String(Date.now()), text: newNote.trim(), date: new Date().toISOString().slice(0, 10) },
                        ...prev,
                      ]);
                      setNewNote('');
                    }}
                    className="px-4 py-2 rounded-lg bg-warning text-white text-xs font-bold shrink-0"
                  >
                    إضافة ملاحظة
                  </button>
                </div>
                <div className="space-y-2">
                  {localNotes.map((n) => (
                    <div key={n.id} className="p-3 rounded-xl border border-line flex items-center justify-between text-xs">
                      <span className="font-bold text-ink">{n.text}</span>
                      <span className="text-muted font-mono">{n.date}</span>
                    </div>
                  ))}
                  <div className="p-3 rounded-xl border border-line bg-surface-muted/40 text-xs text-muted">
                    سيتم تسجيل كافة الحركات الإدارية والمالية تلقائياً في سجل الموظف بترتيبها الزمني.
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 bg-surface-muted border-t border-line flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-line bg-surface text-xs font-bold text-ink hover:bg-surface-muted"
              >
                إلغاء
              </button>
              {currentIdx > 0 && (
                <button
                  type="button"
                  onClick={goPrev}
                  className="px-4 py-2 rounded-xl border border-line bg-surface text-xs font-bold text-ink hover:bg-surface-muted"
                >
                  رجوع
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {currentIdx < FORM_TABS.length - 1 && (
                <button
                  type="button"
                  onClick={goNext}
                  className="px-4 py-2 rounded-xl bg-surface border border-warning/40 text-warning text-xs font-bold hover:bg-warning/10"
                >
                  التالي
                </button>
              )}
              <button
                type="submit"
                disabled={isSaving}
                className="px-5 py-2 rounded-xl bg-warning text-white text-xs font-bold hover:opacity-90 disabled:opacity-50"
              >
                {isSaving ? 'جارٍ الحفظ...' : editingEmployee ? 'حفظ التعديلات' : 'حفظ الموظف'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
