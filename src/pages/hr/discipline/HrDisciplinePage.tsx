import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, FileText, MessageSquare,
  Paperclip, Plus, Scale, ShieldAlert, Users, X,
} from 'lucide-react';
import { resolveActivitySubTabs } from '../../../config/activityElementSpec';
import { PageHeader } from '../../../components/ui/PageHeader';
import {
  HrDisciplineService,
  type HrViolation,
  type HrWarning,
  type HrPenalty,
  type HrComplaint,
  type HrAppeal,
  type HrAttachment,
} from '../../../services/domains/hr/HrDisciplineService';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { useTabPermissions } from '../../../hooks/domains/auth/useTabPermissions';
import { useToast } from '../../../components/ui/Toast';
import { createRoutedHrDisciplineService } from '../../../services/domains/hr/hrLanOps';

type Tab = 'violations' | 'warnings' | 'penalties' | 'complaints' | 'appeals' | 'attachments';

const TAB_PERMISSIONS: Record<Tab, readonly string[]> = {
  violations: ['hr.discipline.manage'],
  warnings: ['hr.discipline.manage'],
  penalties: ['hr.discipline.manage'],
  complaints: ['hr.discipline.manage'],
  appeals: ['hr.discipline.manage'],
  attachments: ['hr.discipline.manage'],
};

const TAB_META: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
  { id: 'violations', label: 'المخالفات', icon: <ShieldAlert className="h-4 w-4" /> },
  { id: 'warnings', label: 'الإنذارات', icon: <AlertTriangle className="h-4 w-4" /> },
  { id: 'penalties', label: 'الجزاءات', icon: <Scale className="h-4 w-4" /> },
  { id: 'complaints', label: 'الشكاوى', icon: <MessageSquare className="h-4 w-4" /> },
  { id: 'appeals', label: 'التظلمات', icon: <FileText className="h-4 w-4" /> },
  { id: 'attachments', label: 'المرفقات', icon: <Paperclip className="h-4 w-4" /> },
];

const SEVERITY_STYLES: Record<string, string> = {
  MINOR: 'bg-warning/10 text-warning border-warning/30',
  MODERATE: 'bg-warning-soft text-warning border-warning-border',
  SEVERE: 'bg-danger/10 text-danger border-danger/30',
  CRITICAL: 'bg-danger text-white border-danger',
};
const SEVERITY_LABELS: Record<string, string> = {
  MINOR: 'بسيطة',
  MODERATE: 'متوسطة',
  SEVERE: 'خطيرة',
  CRITICAL: 'حرجة',
};

const routedHrDisciplineService = createRoutedHrDisciplineService();

export const HrDisciplinePage: React.FC = () => {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('violations');
  const canTab = useTabPermissions<Tab>(TAB_PERMISSIONS);
  const anyTabAllowed = (['violations', 'warnings', 'penalties', 'complaints', 'appeals', 'attachments'] as Tab[]).some(canTab);

  const [violations, setViolations] = useState<HrViolation[]>([]);
  const [warnings, setWarnings] = useState<HrWarning[]>([]);
  const [penalties, setPenalties] = useState<HrPenalty[]>([]);
  const [complaints, setComplaints] = useState<HrComplaint[]>([]);
  const [appeals, setAppeals] = useState<HrAppeal[]>([]);
  const [attachments, setAttachments] = useState<HrAttachment[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Forms state
  const [violationForm, setViolationForm] = useState({ employeeId: '', violationType: '', description: '', occurredAt: new Date().toISOString().slice(0, 10), severity: 'MINOR' });
  const [warningForm, setWarningForm] = useState({ employeeId: '', violationId: '', warningType: 'WRITTEN', issuedAt: new Date().toISOString().slice(0, 10), notes: '' });
  const [penaltyForm, setPenaltyForm] = useState({ employeeId: '', violationId: '', penaltyType: 'FINANCIAL', amount: '0', notes: '' });
  const [complaintForm, setComplaintForm] = useState({ employeeId: '', subject: '', description: '', assignedTo: '' });
  const [appealForm, setAppealForm] = useState({ referenceType: 'HR_PENALTY', referenceId: '', employeeId: '', reason: '' });
  const [attachmentForm, setAttachmentForm] = useState({ referenceType: 'HR_VIOLATION', referenceId: '', fileName: '', filePath: '' });
  const [filterEmployeeId, setFilterEmployeeId] = useState('');

  // Modal state
  const [showAddModal, setShowAddModal] = useState(false);
  const [profileEmpId, setProfileEmpId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    try {
      setViolations(HrDisciplineService.getViolations(filterEmployeeId || undefined));
      setWarnings(HrDisciplineService.getWarnings(filterEmployeeId || undefined));
      setPenalties(HrDisciplineService.getPenalties(filterEmployeeId || undefined));
      setComplaints(HrDisciplineService.getComplaints(filterEmployeeId || undefined));
      setAppeals(HrDisciplineService.getAppeals(filterEmployeeId || undefined));
      setError(null);
    } catch (e: any) { setError(e?.message || 'تعذر تحميل البيانات.'); }
    finally { setLoading(false); }
  }, [filterEmployeeId]);

  useEffect(() => { if (anyTabAllowed) load(); }, [load, anyTabAllowed]);

  useEffect(() => {
    EmployeeService.getAllAsync().then((emps) => setEmployees(emps.map((e) => ({ id: e.id, name: e.name }))));
  }, []);

  const createViolation = async () => {
    try { await routedHrDisciplineService.createViolation(violationForm); setViolationForm({ employeeId: '', violationType: '', description: '', occurredAt: new Date().toISOString().slice(0, 10), severity: 'MINOR' }); setShowAddModal(false); load(); toast.success('تم تسجيل المخالفة.'); }
    catch (e: any) { setError(e?.message); }
  };
  const issueWarning = async () => {
    try { await routedHrDisciplineService.issueWarning({ employeeId: warningForm.employeeId, violationId: warningForm.violationId || null, warningType: warningForm.warningType, issuedAt: warningForm.issuedAt, notes: warningForm.notes }); setWarningForm({ employeeId: '', violationId: '', warningType: 'WRITTEN', issuedAt: new Date().toISOString().slice(0, 10), notes: '' }); setShowAddModal(false); load(); toast.success('تم إصدار الإنذار.'); }
    catch (e: any) { setError(e?.message); }
  };
  const createPenalty = async () => {
    try { await routedHrDisciplineService.createPenalty({ employeeId: penaltyForm.employeeId, violationId: penaltyForm.violationId || null, penaltyType: penaltyForm.penaltyType, amount: Number(penaltyForm.amount) || 0, notes: penaltyForm.notes }); setPenaltyForm({ employeeId: '', violationId: '', penaltyType: 'FINANCIAL', amount: '0', notes: '' }); setShowAddModal(false); load(); toast.success('تم تسجيل الجزاء.'); }
    catch (e: any) { setError(e?.message); }
  };
  const createComplaint = async () => {
    try { await routedHrDisciplineService.createComplaint({ employeeId: complaintForm.employeeId, subject: complaintForm.subject, description: complaintForm.description, assignedTo: complaintForm.assignedTo || undefined }); setComplaintForm({ employeeId: '', subject: '', description: '', assignedTo: '' }); setShowAddModal(false); load(); toast.success('تم تسجيل الشكوى.'); }
    catch (e: any) { setError(e?.message); }
  };
  const createAppeal = async () => {
    try { await routedHrDisciplineService.createAppeal({ referenceType: appealForm.referenceType, referenceId: appealForm.referenceId, employeeId: appealForm.employeeId, reason: appealForm.reason }); setAppealForm({ referenceType: 'HR_PENALTY', referenceId: '', employeeId: '', reason: '' }); setShowAddModal(false); load(); toast.success('تم تسجيل التظلم.'); }
    catch (e: any) { setError(e?.message); }
  };
  const addAttachment = async () => {
    try { await routedHrDisciplineService.addAttachment({ referenceType: attachmentForm.referenceType, referenceId: attachmentForm.referenceId, fileName: attachmentForm.fileName, filePath: attachmentForm.filePath }); setAttachmentForm({ referenceType: 'HR_VIOLATION', referenceId: '', fileName: '', filePath: '' }); setShowAddModal(false); load(); toast.success('تم إضافة المرفق.'); }
    catch (e: any) { setError(e?.message); }
  };

  const tabs = resolveActivitySubTabs(TAB_META.filter((t) => canTab(t.id)), '/hr/discipline');
  const activeTab: Tab = canTab(tab) ? tab : (tabs[0]?.id ?? tab);

  // KPIs
  const openViolations = violations.filter((v: any) => v.status !== 'CLOSED').length;
  const monthWarnings = warnings.filter((w: any) => w.issuedAt?.slice(0, 7) === new Date().toISOString().slice(0, 7)).length;
  const totalPenaltiesAmount = penalties.reduce((s: number, p: any) => s + (p.amount || 0), 0);
  const pendingComplaints = complaints.filter((c: any) => c.status === 'OPEN' || !c.status).length;

  const empName = (empId: string) => employees.find((e) => e.id === empId)?.name || empId;

  // Profile: violations + warnings + penalties for one employee
  const profileData = profileEmpId ? {
    violations: violations.filter((v: any) => v.employeeId === profileEmpId),
    warnings: warnings.filter((w: any) => w.employeeId === profileEmpId),
    penalties: penalties.filter((p: any) => p.employeeId === profileEmpId),
  } : null;

  const fmtMoney = (n: number) => new Intl.NumberFormat('ar-EG').format(n) + ' ج.م';
  const fieldClass = 'w-full rounded-lg border border-line bg-surface px-2.5 py-2 text-sm text-ink outline-none focus:border-warning';

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Header */}
      <div className="bg-surface border-b border-line px-6 pt-4 flex-shrink-0">
        <PageHeader
          icon={<ShieldAlert className="h-5 w-5" />}
          title="الجزاءات والمخالفات"
          description="إدارة المخالفات والإنذارات والجزاءات والشكاوى والتظلمات."
          actions={
            anyTabAllowed ? (
              <button
                type="button"
                onClick={() => setShowAddModal(true)}
                className="flex items-center gap-1.5 rounded-xl bg-warning px-4 py-2 text-xs font-bold text-white shadow-sm"
              >
                <Plus className="h-4 w-4" />
                {tab === 'violations' ? 'مخالفة جديدة' : tab === 'warnings' ? 'إنذار جديد' : tab === 'penalties' ? 'جزاء جديد' : tab === 'complaints' ? 'شكوى جديدة' : tab === 'appeals' ? 'تظلم جديد' : 'إضافة مرفق'}
              </button>
            ) : undefined
          }
        />
      </div>

      {/* KPI Cards */}
      <div className="px-6 py-3 grid grid-cols-2 md:grid-cols-4 gap-3 flex-shrink-0">
        <div className="bg-surface rounded-xl border border-danger/30 p-3">
          <p className="text-[11px] text-muted font-bold">مخالفات مفتوحة</p>
          <p className="text-2xl font-black text-danger">{openViolations}</p>
        </div>
        <div className="bg-surface rounded-xl border border-warning/30 p-3">
          <p className="text-[11px] text-muted font-bold">إنذارات هذا الشهر</p>
          <p className="text-2xl font-black text-warning">{monthWarnings}</p>
        </div>
        <div className="bg-surface rounded-xl border border-line p-3">
          <p className="text-[11px] text-muted font-bold">إجمالي الجزاءات المالية</p>
          <p className="text-lg font-black text-ink">{fmtMoney(totalPenaltiesAmount)}</p>
        </div>
        <div className="bg-surface rounded-xl border border-warning/30 p-3">
          <p className="text-[11px] text-muted font-bold">شكاوى معلقة</p>
          <p className="text-2xl font-black text-warning">{pendingComplaints}</p>
        </div>
      </div>

      {/* Employee filter */}
      <div className="px-6 py-2 flex items-center gap-3 flex-shrink-0">
        <div className="flex items-center gap-2 bg-surface border border-line rounded-xl px-3 py-1.5">
          <Users className="w-4 h-4 text-muted" />
          <select
            value={filterEmployeeId}
            onChange={(e) => setFilterEmployeeId(e.target.value)}
            className="bg-transparent text-xs font-bold text-ink focus:outline-none cursor-pointer"
          >
            <option value="">جميع الموظفين</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-6 flex items-center gap-0.5 border-b border-line flex-shrink-0 overflow-x-auto">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as Tab)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold border-b-2 whitespace-nowrap transition ${
              activeTab === t.id
                ? 'border-warning text-warning'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            {t.icon}
            {t.label}
            {t.id === 'violations' && openViolations > 0 && (
              <span className="bg-danger text-white text-[10px] px-1.5 py-0.5 rounded-full font-black">{openViolations}</span>
            )}
            {t.id === 'complaints' && pendingComplaints > 0 && (
              <span className="bg-warning text-white text-[10px] px-1.5 py-0.5 rounded-full font-black">{pendingComplaints}</span>
            )}
          </button>
        ))}
      </div>

      {error && (
        <div className="mx-6 mt-3 rounded-xl border border-danger-border bg-danger-soft px-4 py-2.5 text-xs font-bold text-danger">
          {error}
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-muted text-sm">جارٍ التحميل...</div>
        ) : (
          <>
            {activeTab === 'violations' && (
              <div className="bg-surface rounded-2xl border border-line overflow-hidden">
                <table className="w-full text-right text-xs">
                  <thead className="bg-surface-muted border-b border-line text-muted font-bold">
                    <tr>
                      <th className="p-3">الموظف</th>
                      <th className="p-3">نوع المخالفة</th>
                      <th className="p-3">الخطورة</th>
                      <th className="p-3">تاريخ الحادثة</th>
                      <th className="p-3">الوصف</th>
                      <th className="p-3">الملف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {violations.length === 0 ? (
                      <tr><td colSpan={6} className="p-8 text-center text-muted">لا توجد مخالفات مسجلة.</td></tr>
                    ) : violations.map((v: any) => (
                      <tr key={v.id} className="hover:bg-surface-muted/60">
                        <td className="p-3 font-bold text-ink">{empName(v.employeeId)}</td>
                        <td className="p-3 text-muted">{v.violationType}</td>
                        <td className="p-3">
                          <span className={`text-[11px] px-2 py-0.5 rounded-full border font-bold ${SEVERITY_STYLES[v.severity] || 'bg-surface-muted text-muted border-line'}`}>
                            {SEVERITY_LABELS[v.severity] || v.severity}
                          </span>
                        </td>
                        <td className="p-3 font-mono text-muted">{v.occurredAt}</td>
                        <td className="p-3 text-muted max-w-xs truncate">{v.description}</td>
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => setProfileEmpId(v.employeeId)}
                            className="px-2.5 py-1 rounded-lg bg-warning/10 text-warning text-[11px] font-bold hover:bg-warning/20"
                          >
                            الملف التأديبي
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'warnings' && (
              <div className="bg-surface rounded-2xl border border-line overflow-hidden">
                <table className="w-full text-right text-xs">
                  <thead className="bg-surface-muted border-b border-line text-muted font-bold">
                    <tr>
                      <th className="p-3">الموظف</th>
                      <th className="p-3">نوع الإنذار</th>
                      <th className="p-3">تاريخ الإصدار</th>
                      <th className="p-3">ملاحظات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {warnings.length === 0 ? (
                      <tr><td colSpan={4} className="p-8 text-center text-muted">لا توجد إنذارات مسجلة.</td></tr>
                    ) : warnings.map((w: any) => (
                      <tr key={w.id} className="hover:bg-surface-muted/60">
                        <td className="p-3 font-bold text-ink">{empName(w.employeeId)}</td>
                        <td className="p-3">
                          <span className="text-[11px] px-2 py-0.5 rounded-full bg-warning/10 text-warning border border-warning/30 font-bold">
                            {w.warningType === 'WRITTEN' ? 'كتابي' : w.warningType === 'VERBAL' ? 'شفهي' : 'إنذار أخير'}
                          </span>
                        </td>
                        <td className="p-3 font-mono text-muted">{w.issuedAt}</td>
                        <td className="p-3 text-muted">{w.notes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'penalties' && (
              <div className="space-y-3">
                <div className="bg-warning/10 border border-warning/30 rounded-xl px-4 py-3 text-sm font-black text-warning">
                  إجمالي الجزاءات المالية: {fmtMoney(totalPenaltiesAmount)}
                </div>
                <div className="bg-surface rounded-2xl border border-line overflow-hidden">
                  <table className="w-full text-right text-xs">
                    <thead className="bg-surface-muted border-b border-line text-muted font-bold">
                      <tr>
                        <th className="p-3">الموظف</th>
                        <th className="p-3">نوع الجزاء</th>
                        <th className="p-3">المبلغ</th>
                        <th className="p-3">ملاحظات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {penalties.length === 0 ? (
                        <tr><td colSpan={4} className="p-8 text-center text-muted">لا توجد جزاءات مسجلة.</td></tr>
                      ) : penalties.map((p: any) => (
                        <tr key={p.id} className="hover:bg-surface-muted/60">
                          <td className="p-3 font-bold text-ink">{empName(p.employeeId)}</td>
                          <td className="p-3 text-muted">{p.penaltyType}</td>
                          <td className="p-3 font-black text-danger">{fmtMoney(p.amount || 0)}</td>
                          <td className="p-3 text-muted">{p.notes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === 'complaints' && (
              <div className="bg-surface rounded-2xl border border-line overflow-hidden">
                <table className="w-full text-right text-xs">
                  <thead className="bg-surface-muted border-b border-line text-muted font-bold">
                    <tr>
                      <th className="p-3">الموظف</th>
                      <th className="p-3">الموضوع</th>
                      <th className="p-3">الوصف</th>
                      <th className="p-3">المكلف بالمتابعة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {complaints.length === 0 ? (
                      <tr><td colSpan={4} className="p-8 text-center text-muted">لا توجد شكاوى مسجلة.</td></tr>
                    ) : complaints.map((c: any) => (
                      <tr key={c.id} className="hover:bg-surface-muted/60">
                        <td className="p-3 font-bold text-ink">{empName(c.employeeId)}</td>
                        <td className="p-3 font-bold text-ink">{c.subject}</td>
                        <td className="p-3 text-muted max-w-xs truncate">{c.description}</td>
                        <td className="p-3 text-muted">{c.assignedTo ? empName(c.assignedTo) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'appeals' && (
              <div className="bg-surface rounded-2xl border border-line overflow-hidden">
                <table className="w-full text-right text-xs">
                  <thead className="bg-surface-muted border-b border-line text-muted font-bold">
                    <tr>
                      <th className="p-3">الموظف</th>
                      <th className="p-3">نوع المرجع</th>
                      <th className="p-3">سبب التظلم</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {appeals.length === 0 ? (
                      <tr><td colSpan={3} className="p-8 text-center text-muted">لا توجد تظلمات مسجلة.</td></tr>
                    ) : appeals.map((a: any) => (
                      <tr key={a.id} className="hover:bg-surface-muted/60">
                        <td className="p-3 font-bold text-ink">{empName(a.employeeId)}</td>
                        <td className="p-3 text-muted">{a.referenceType}</td>
                        <td className="p-3 text-muted">{a.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {activeTab === 'attachments' && (
              <div className="bg-surface rounded-2xl border border-line overflow-hidden">
                <table className="w-full text-right text-xs">
                  <thead className="bg-surface-muted border-b border-line text-muted font-bold">
                    <tr>
                      <th className="p-3">نوع المرجع</th>
                      <th className="p-3">اسم الملف</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {attachments.length === 0 ? (
                      <tr><td colSpan={2} className="p-8 text-center text-muted">لا توجد مرفقات.</td></tr>
                    ) : attachments.map((a: any) => (
                      <tr key={a.id} className="hover:bg-surface-muted/60">
                        <td className="p-3 text-muted">{a.referenceType}</td>
                        <td className="p-3 font-bold text-ink">{a.fileName}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {/* Add Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-surface border border-line rounded-2xl w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-5 border-b border-line">
              <h3 className="font-black text-ink">
                {activeTab === 'violations' ? 'تسجيل مخالفة جديدة'
                  : activeTab === 'warnings' ? 'إصدار إنذار'
                  : activeTab === 'penalties' ? 'تسجيل جزاء'
                  : activeTab === 'complaints' ? 'تسجيل شكوى'
                  : activeTab === 'appeals' ? 'تسجيل تظلم'
                  : 'إضافة مرفق'}
              </h3>
              <button onClick={() => setShowAddModal(false)} className="p-1.5 rounded-lg hover:bg-surface-muted text-muted"><X className="w-5 h-5" /></button>
            </div>
            <div className="p-5 space-y-3">
              {activeTab === 'violations' && (
                <>
                  <label className="text-xs text-muted font-bold block">الموظف *
                    <select value={violationForm.employeeId} onChange={(e) => setViolationForm({ ...violationForm, employeeId: e.target.value })} className={fieldClass + ' mt-1'}>
                      <option value="">اختر الموظف</option>
                      {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-muted font-bold block">نوع المخالفة *
                    <input value={violationForm.violationType} onChange={(e) => setViolationForm({ ...violationForm, violationType: e.target.value })} className={fieldClass + ' mt-1'} />
                  </label>
                  <label className="text-xs text-muted font-bold block">درجة الخطورة
                    <select value={violationForm.severity} onChange={(e) => setViolationForm({ ...violationForm, severity: e.target.value })} className={fieldClass + ' mt-1'}>
                      <option value="MINOR">بسيطة</option>
                      <option value="MODERATE">متوسطة</option>
                      <option value="SEVERE">خطيرة</option>
                      <option value="CRITICAL">حرجة</option>
                    </select>
                  </label>
                  <label className="text-xs text-muted font-bold block">تاريخ الحادثة
                    <input type="date" value={violationForm.occurredAt} onChange={(e) => setViolationForm({ ...violationForm, occurredAt: e.target.value })} className={fieldClass + ' mt-1'} />
                  </label>
                  <label className="text-xs text-muted font-bold block">الوصف
                    <textarea rows={3} value={violationForm.description} onChange={(e) => setViolationForm({ ...violationForm, description: e.target.value })} className={fieldClass + ' mt-1'} />
                  </label>
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-xs font-bold border border-line rounded-xl">إلغاء</button>
                    <button type="button" onClick={createViolation} className="px-4 py-2 text-xs font-bold bg-warning text-white rounded-xl">تسجيل المخالفة</button>
                  </div>
                </>
              )}
              {activeTab === 'warnings' && (
                <>
                  <label className="text-xs text-muted font-bold block">الموظف *
                    <select value={warningForm.employeeId} onChange={(e) => setWarningForm({ ...warningForm, employeeId: e.target.value })} className={fieldClass + ' mt-1'}>
                      <option value="">اختر الموظف</option>
                      {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-muted font-bold block">نوع الإنذار
                    <select value={warningForm.warningType} onChange={(e) => setWarningForm({ ...warningForm, warningType: e.target.value })} className={fieldClass + ' mt-1'}>
                      <option value="VERBAL">شفهي</option>
                      <option value="WRITTEN">كتابي</option>
                      <option value="FINAL">إنذار أخير</option>
                    </select>
                  </label>
                  <label className="text-xs text-muted font-bold block">تاريخ الإصدار
                    <input type="date" value={warningForm.issuedAt} onChange={(e) => setWarningForm({ ...warningForm, issuedAt: e.target.value })} className={fieldClass + ' mt-1'} />
                  </label>
                  <label className="text-xs text-muted font-bold block">ملاحظات
                    <textarea rows={3} value={warningForm.notes} onChange={(e) => setWarningForm({ ...warningForm, notes: e.target.value })} className={fieldClass + ' mt-1'} />
                  </label>
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-xs font-bold border border-line rounded-xl">إلغاء</button>
                    <button type="button" onClick={issueWarning} className="px-4 py-2 text-xs font-bold bg-warning text-white rounded-xl">إصدار الإنذار</button>
                  </div>
                </>
              )}
              {activeTab === 'penalties' && (
                <>
                  <label className="text-xs text-muted font-bold block">الموظف *
                    <select value={penaltyForm.employeeId} onChange={(e) => setPenaltyForm({ ...penaltyForm, employeeId: e.target.value })} className={fieldClass + ' mt-1'}>
                      <option value="">اختر الموظف</option>
                      {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-muted font-bold block">نوع الجزاء
                    <select value={penaltyForm.penaltyType} onChange={(e) => setPenaltyForm({ ...penaltyForm, penaltyType: e.target.value })} className={fieldClass + ' mt-1'}>
                      <option value="FINANCIAL">مالي</option>
                      <option value="SUSPENSION">إيقاف</option>
                      <option value="DEMOTION">خفض درجة</option>
                      <option value="TERMINATION">إنهاء خدمة</option>
                    </select>
                  </label>
                  <label className="text-xs text-muted font-bold block">المبلغ (ج.م)
                    <input type="number" min="0" value={penaltyForm.amount} onChange={(e) => setPenaltyForm({ ...penaltyForm, amount: e.target.value })} className={fieldClass + ' mt-1'} />
                  </label>
                  <label className="text-xs text-muted font-bold block">ملاحظات
                    <textarea rows={3} value={penaltyForm.notes} onChange={(e) => setPenaltyForm({ ...penaltyForm, notes: e.target.value })} className={fieldClass + ' mt-1'} />
                  </label>
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-xs font-bold border border-line rounded-xl">إلغاء</button>
                    <button type="button" onClick={createPenalty} className="px-4 py-2 text-xs font-bold bg-danger text-white rounded-xl">تسجيل الجزاء</button>
                  </div>
                </>
              )}
              {activeTab === 'complaints' && (
                <>
                  <label className="text-xs text-muted font-bold block">الموظف *
                    <select value={complaintForm.employeeId} onChange={(e) => setComplaintForm({ ...complaintForm, employeeId: e.target.value })} className={fieldClass + ' mt-1'}>
                      <option value="">اختر الموظف</option>
                      {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                  </label>
                  <label className="text-xs text-muted font-bold block">الموضوع *
                    <input value={complaintForm.subject} onChange={(e) => setComplaintForm({ ...complaintForm, subject: e.target.value })} className={fieldClass + ' mt-1'} />
                  </label>
                  <label className="text-xs text-muted font-bold block">الوصف
                    <textarea rows={3} value={complaintForm.description} onChange={(e) => setComplaintForm({ ...complaintForm, description: e.target.value })} className={fieldClass + ' mt-1'} />
                  </label>
                  <div className="flex justify-end gap-2 pt-2">
                    <button type="button" onClick={() => setShowAddModal(false)} className="px-4 py-2 text-xs font-bold border border-line rounded-xl">إلغاء</button>
                    <button type="button" onClick={createComplaint} className="px-4 py-2 text-xs font-bold bg-primary text-white rounded-xl">تسجيل الشكوى</button>
                  </div>
                </>
              )}
              {(activeTab === 'appeals' || activeTab === 'attachments') && (
                <div className="p-4 text-center text-muted text-xs">
                  استخدم النموذج المعتاد لإضافة البيانات في هذا القسم.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Disciplinary Profile Modal */}
      {profileEmpId && profileData && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-surface border border-line rounded-2xl w-full max-w-2xl shadow-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="flex items-center justify-between p-5 border-b border-line">
              <div>
                <h3 className="font-black text-ink">الملف التأديبي</h3>
                <p className="text-xs text-muted">{empName(profileEmpId)}</p>
              </div>
              <button onClick={() => setProfileEmpId(null)} className="p-1.5 rounded-lg hover:bg-surface-muted text-muted"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Summary */}
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl border border-danger/20 bg-danger/5 text-center">
                  <p className="text-2xl font-black text-danger">{profileData.violations.length}</p>
                  <p className="text-[11px] text-muted">مخالفة</p>
                </div>
                <div className="p-3 rounded-xl border border-warning/20 bg-warning/5 text-center">
                  <p className="text-2xl font-black text-warning">{profileData.warnings.length}</p>
                  <p className="text-[11px] text-muted">إنذار</p>
                </div>
                <div className="p-3 rounded-xl border border-line text-center">
                  <p className="text-2xl font-black text-ink">{profileData.penalties.length}</p>
                  <p className="text-[11px] text-muted">جزاء</p>
                </div>
              </div>
              {/* Timeline */}
              <div>
                <p className="text-xs font-black text-muted mb-3">المسار التأديبي</p>
                <div className="space-y-2.5">
                  {[
                    ...profileData.violations.map((v: any) => ({ date: v.occurredAt, type: 'violation', label: `مخالفة: ${v.violationType}`, severity: v.severity })),
                    ...profileData.warnings.map((w: any) => ({ date: w.issuedAt, type: 'warning', label: `إنذار ${w.warningType === 'WRITTEN' ? 'كتابي' : 'شفهي'}`, severity: 'MODERATE' })),
                    ...profileData.penalties.map((p: any) => ({ date: p.createdAt || '', type: 'penalty', label: `جزاء: ${fmtMoney(p.amount || 0)}`, severity: 'SEVERE' })),
                  ].sort((a, b) => a.date.localeCompare(b.date)).map((ev, i) => (
                    <div key={i} className="flex items-start gap-3">
                      <div className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${ev.type === 'violation' ? 'bg-danger' : ev.type === 'warning' ? 'bg-warning' : 'bg-warning'}`} />
                      <div>
                        <p className="text-xs font-bold text-ink">{ev.label}</p>
                        <p className="text-[11px] text-muted font-mono">{ev.date}</p>
                      </div>
                    </div>
                  ))}
                  {profileData.violations.length + profileData.warnings.length + profileData.penalties.length === 0 && (
                    <p className="text-xs text-muted text-center py-4">لا يوجد سجل تأديبي لهذا الموظف.</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
