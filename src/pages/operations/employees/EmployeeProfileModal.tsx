import React, { useState } from 'react';
import {
  ArrowRightLeft,
  Award,
  Bell,
  Briefcase,
  Calendar,
  Clock,
  DollarSign,
  Edit3,
  FileText,
  History,
  PauseCircle,
  Plus,
  Printer,
  ShieldAlert,
  User,
  UserX,
  X,
} from 'lucide-react';
import { STATUS_LABELS, type Employee, type FinancialTransaction } from '../../../types/hr/employeesPage';
import { fmtCurrency } from './helpers';

interface EmployeeProfileModalProps {
  employee: Employee | null;
  transactions: FinancialTransaction[];
  canManageEmployees: boolean;
  onClose: () => void;
  onEdit: (emp: Employee) => void;
  onAddTransaction: (empId: string) => void;
  onQuickAction: (emp: Employee, action: 'TRANSFER' | 'ROLE' | 'SUSPEND' | 'TERMINATE' | 'PRINT_CARD' | 'PRINT_FILE' | 'NOTIFY') => void;
}

type ProfileSection =
  | 'overview'
  | 'personal'
  | 'job'
  | 'documents'
  | 'attendance'
  | 'leave'
  | 'payroll'
  | 'training'
  | 'discipline'
  | 'history';

const SECTIONS: Array<{ id: ProfileSection; label: string; icon: React.ReactNode }> = [
  { id: 'overview', label: 'الملخص العام', icon: <User className="w-4 h-4" /> },
  { id: 'personal', label: 'البيانات الشخصية', icon: <User className="w-4 h-4" /> },
  { id: 'job', label: 'البيانات الوظيفية', icon: <Briefcase className="w-4 h-4" /> },
  { id: 'documents', label: 'العقود والمستندات', icon: <FileText className="w-4 h-4" /> },
  { id: 'attendance', label: 'الحضور والانصراف', icon: <Clock className="w-4 h-4" /> },
  { id: 'leave', label: 'الإجازات', icon: <Calendar className="w-4 h-4" /> },
  { id: 'payroll', label: 'الرواتب', icon: <DollarSign className="w-4 h-4" /> },
  { id: 'training', label: 'التدريب والتقييم', icon: <Award className="w-4 h-4" /> },
  { id: 'discipline', label: 'الجزاءات والمكافآت', icon: <ShieldAlert className="w-4 h-4" /> },
  { id: 'history', label: 'السجل التاريخي', icon: <History className="w-4 h-4" /> },
];

export const EmployeeProfileModal: React.FC<EmployeeProfileModalProps> = ({
  employee,
  transactions,
  canManageEmployees,
  onClose,
  onEdit,
  onAddTransaction,
  onQuickAction,
}) => {
  const [activeSection, setActiveSection] = useState<ProfileSection>('overview');

  if (!employee) return null;

  const st = STATUS_LABELS[employee.status];
  const empTxs = transactions.filter((t) => t.employeeId === employee.id);
  const initials = employee.name.split(' ').slice(0, 2).map((w) => w[0]).join('');

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-surface border border-line rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Top Profile Header */}
        <div className="p-5 bg-surface-muted border-b border-line space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              {employee.photoUrl ? (
                <img src={employee.photoUrl} alt={employee.name} className="w-16 h-16 rounded-2xl object-cover border border-line" />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-warning/15 text-warning font-black text-xl flex items-center justify-center border border-warning/30">
                  {initials}
                </div>
              )}
              <div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h2 className="text-xl font-black text-ink">{employee.name}</h2>
                  <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold border ${st.color}`}>{st.label}</span>
                </div>
                <div className="text-xs font-bold text-muted mt-1">
                  {employee.code} · {employee.role}
                </div>
                <div className="flex flex-wrap items-center gap-4 mt-2 text-xs text-muted">
                  <span><strong className="text-ink">الإدارة:</strong> {employee.departmentName || '—'}</span>
                  <span><strong className="text-ink">المصنع:</strong> {employee.location}</span>
                  <span><strong className="text-ink">تاريخ التعيين:</strong> {employee.joinedDate}</span>
                  <span><strong className="text-ink">الوردية:</strong> {employee.shiftName || 'صباحية'}</span>
                </div>
              </div>
            </div>

            <button onClick={onClose} className="p-2 rounded-xl hover:bg-surface text-muted hover:text-ink transition">
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Top Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-line/70">
            {canManageEmployees && (
              <>
                <button
                  type="button"
                  onClick={() => onEdit(employee)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-white text-xs font-bold hover:opacity-90"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  تعديل البيانات
                </button>
                <button
                  type="button"
                  onClick={() => onAddTransaction(employee.id)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-warning text-white text-xs font-bold hover:opacity-90"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة حركة
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAction(employee, 'TRANSFER')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-line text-ink text-xs font-bold hover:bg-surface-muted"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" />
                  نقل موظف
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAction(employee, 'SUSPEND')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-line text-danger text-xs font-bold hover:bg-danger/10"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                  تعليق التعاملات
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAction(employee, 'TERMINATE')}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs font-bold hover:bg-danger/20"
                >
                  <UserX className="w-3.5 h-3.5" />
                  بدء إنهاء الخدمة
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => onQuickAction(employee, 'PRINT_CARD')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-line text-ink text-xs font-bold hover:bg-surface-muted"
            >
              <Printer className="w-3.5 h-3.5" />
              طباعة بطاقة
            </button>
            <button
              type="button"
              onClick={() => onQuickAction(employee, 'NOTIFY')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface border border-line text-ink text-xs font-bold hover:bg-surface-muted"
            >
              <Bell className="w-3.5 h-3.5" />
              إرسال إشعار
            </button>
          </div>
        </div>

        {/* Body: Sidebar + Content */}
        <div className="flex-1 flex overflow-hidden">
          <aside className="w-56 border-l border-line bg-surface-muted/50 p-3 space-y-1 overflow-y-auto shrink-0">
            {SECTIONS.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-bold transition text-right ${
                  activeSection === sec.id
                    ? 'bg-warning text-white shadow-sm'
                    : 'text-muted hover:bg-surface hover:text-ink'
                }`}
              >
                {sec.icon}
                <span>{sec.label}</span>
              </button>
            ))}
          </aside>

          <main className="flex-1 p-6 overflow-y-auto space-y-5 text-xs">
            {activeSection === 'overview' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl border border-line bg-surface-muted/40 space-y-1.5">
                  <div className="text-muted font-bold">بيانات التواصل</div>
                  <div className="text-ink font-bold">الهاتف: {employee.phone}</div>
                  <div className="text-muted">البريد: {employee.email || '—'}</div>
                  <div className="text-muted">العنوان: {employee.address || '—'}</div>
                </div>
                <div className="p-4 rounded-xl border border-line bg-surface-muted/40 space-y-1.5">
                  <div className="text-muted font-bold">الوضع الوظيفي</div>
                  <div className="text-ink font-bold">الوظيفة: {employee.role}</div>
                  <div className="text-muted">المدير المباشر: {employee.managerName || '—'}</div>
                  <div className="text-muted">مركز التكلفة: {employee.costCenterName || '—'}</div>
                </div>
                <div className="p-4 rounded-xl border border-line bg-surface-muted/40 space-y-1.5">
                  <div className="text-muted font-bold">ملخص مالي</div>
                  <div className="text-ink font-bold">
                    الراتب الأساسي: {canManageEmployees ? fmtCurrency(employee.baseSalary) : 'سري'}
                  </div>
                  <div className="text-muted">عدد الحركات المالية: {empTxs.length}</div>
                  <div className="text-muted">المستندات المرفقة: {employee.documents?.length || 0}</div>
                </div>
              </div>
            )}

            {activeSection === 'personal' && (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <InfoItem label="الاسم بالعربي" value={employee.name} />
                <InfoItem label="الاسم بالإنجليزي" value={employee.nameEn} />
                <InfoItem label="الرقم القومي" value={employee.nationalId} />
                <InfoItem label="تاريخ الميلاد" value={employee.birthDate} />
                <InfoItem label="الجنسية" value={employee.nationality || 'مصري'} />
                <InfoItem label="المحافظة" value={employee.governorate} />
                <InfoItem label="العنوان" value={employee.address} />
                <InfoItem label="الهاتف" value={employee.phone} />
                <InfoItem label="هاتف بديل" value={employee.phone2} />
                <InfoItem label="البريد الإلكتروني" value={employee.email} />
                <InfoItem label="جهة اتصال الطوارئ" value={employee.emergencyContactName} />
                <InfoItem label="هاتف الطوارئ" value={employee.emergencyContactPhone} />
              </div>
            )}

            {activeSection === 'job' && (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <InfoItem label="الشركة" value={employee.companyName || 'الشركة الرئيسية'} />
                <InfoItem label="المصنع" value={employee.location} />
                <InfoItem label="الإدارة" value={employee.departmentName} />
                <InfoItem label="القسم" value={employee.sectionName} />
                <InfoItem label="الوحدة الفرعية" value={employee.subUnit} />
                <InfoItem label="المسمى الوظيفي" value={employee.role} />
                <InfoItem label="الدرجة الوظيفية" value={employee.jobGradeName} />
                <InfoItem label="المدير المباشر" value={employee.managerName} />
                <InfoItem label="مركز التكلفة" value={employee.costCenterName} />
                <InfoItem label="خط الإنتاج" value={employee.productionLine} />
                <InfoItem label="تاريخ التعيين" value={employee.joinedDate} />
                <InfoItem label="الوردية الافتراضية" value={employee.shiftName || 'صباحية'} />
              </div>
            )}

            {activeSection === 'documents' && (
              <div className="space-y-2">
                {!employee.documents?.length ? (
                  <div className="p-6 text-center text-muted border border-dashed border-line rounded-xl">لا توجد مستندات مسجلة لهذا الموظف بعد.</div>
                ) : (
                  employee.documents.map((doc) => (
                    <div key={doc.id} className="p-3 rounded-xl border border-line flex items-center justify-between">
                      <div>
                        <div className="font-bold text-ink">{doc.docType} ({doc.docNumber})</div>
                        <div className="text-muted">إصدار: {doc.issueDate} · انتهاء: {doc.expiryDate || '—'}</div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-surface-muted font-bold">{doc.reviewStatus}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {activeSection === 'attendance' && (
              <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                <InfoItem label="رقم الكارت" value={employee.cardNumber} />
                <InfoItem label="رقم البصمة" value={employee.biometricId} />
                <InfoItem label="الجهاز المرتبط" value={employee.biometricDevice} />
                <InfoItem label="الوردية" value={employee.shiftName || 'صباحية'} />
                <InfoItem label="مواعيد العمل" value={employee.workHours || '08:00 - 16:00'} />
                <InfoItem label="فترة السماح (دقيقة)" value={String(employee.gracePeriodMinutes ?? 15)} />
              </div>
            )}

            {activeSection === 'payroll' && (
              canManageEmployees ? (
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <InfoItem label="الراتب الأساسي" value={fmtCurrency(employee.baseSalary)} />
                  <InfoItem label="نوع الأجر" value={employee.salaryType === 'MONTHLY' ? 'شهري' : 'يومي'} />
                  <InfoItem label="طريقة الدفع" value={employee.salaryPaymentMethod || 'CASH'} />
                  <InfoItem label="البنك" value={employee.bankName} />
                  <InfoItem label="رقم الحساب / IBAN" value={employee.bankAccountNumber} />
                  <InfoItem label="الرقم التأميني" value={employee.socialInsuranceNumber} />
                </div>
              ) : (
                <div className="p-6 text-center text-danger bg-danger/5 border border-danger/20 rounded-xl font-bold">
                  بيانات الرواتب سرية ومخصصة لموظفي الموارد البشرية والرواتب المخولين فقط.
                </div>
              )
            )}

            {(activeSection === 'leave' || activeSection === 'training' || activeSection === 'discipline') && (
              <div className="p-6 text-center text-muted border border-dashed border-line rounded-xl">
                يتم سحب بيانات هذا القسم تلقائياً من شاشات النظام المرتبطة بالموظف ({employee.name}).
              </div>
            )}

            {activeSection === 'history' && (
              <div className="space-y-2.5">
                {!employee.timelineEvents?.length ? (
                  <div className="p-4 rounded-xl border border-line bg-surface-muted/40">
                    <div className="font-bold text-ink">تم تعيين الموظف</div>
                    <div className="text-muted">بتاريخ {employee.joinedDate} في {employee.location}</div>
                  </div>
                ) : (
                  employee.timelineEvents.map((ev) => (
                    <div key={ev.id} className="p-3 rounded-xl border border-line flex items-start justify-between">
                      <div>
                        <div className="font-bold text-ink">{ev.title}</div>
                        <div className="text-muted">{ev.description}</div>
                      </div>
                      <div className="text-muted font-mono">{ev.date}</div>
                    </div>
                  ))
                )}
              </div>
            )}
          </main>
        </div>
      </div>
    </div>
  );
};

const InfoItem: React.FC<{ label: string; value?: string | null }> = ({ label, value }) => (
  <div className="p-3 rounded-xl border border-line bg-surface-muted/30">
    <div className="text-[11px] text-muted font-bold mb-1">{label}</div>
    <div className="text-xs font-extrabold text-ink">{value || '—'}</div>
  </div>
);
