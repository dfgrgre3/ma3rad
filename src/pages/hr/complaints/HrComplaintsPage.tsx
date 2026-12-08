import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRightLeft, CheckCircle2, ChevronDown, ChevronUp,
  ClipboardList, FileText, Lock, MessageSquare, Plus,
  RefreshCw, Scale, Send, ShieldAlert, X,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import {
  HrComplaintsService,
  COMPLAINT_STATUS_LABELS,
  COMPLAINT_TYPE_LABELS,
  CONFIDENTIALITY_LABELS,
  INVESTIGATION_STATUS_LABELS,
  type ComplaintRecord,
  type ComplaintStatus,
  type ComplaintType,
  type ConfidentialityLevel,
  type InvestigationRecord,
  type InvestigationStatus,
} from '../../../services/domains/hr/HrComplaintsService';
import { createRoutedHrComplaintsService } from '../../../services/domains/hr/hrLanOps';

type MainTab = 'complaints' | 'investigations';

const STATUS_COLORS: Record<ComplaintStatus, string> = {
  SUBMITTED:      'bg-primary/10 text-primary',
  ASSIGNED:       'bg-warning/10 text-warning',
  INFO_REQUESTED: 'bg-warning-soft text-warning',
  INVESTIGATING:  'bg-accent-soft text-ink',
  REFERRED:       'bg-primary/10 text-primary',
  RESOLVED:       'bg-success/10 text-success',
  CLOSED:         'bg-surface-muted text-ink-muted',
  REOPENED:       'bg-danger/10 text-danger',
};

const INV_STATUS_COLORS: Record<InvestigationStatus, string> = {
  OPEN:               'bg-primary/10 text-primary',
  EVIDENCE_COLLECTION:'bg-warning/10 text-warning',
  STATEMENTS_TAKEN:   'bg-warning-soft text-warning',
  DELIBERATING:       'bg-accent-soft text-ink',
  CONCLUDED:          'bg-success/10 text-success',
  APPROVED:           'bg-success text-white',
};

const CONF_COLORS: Record<ConfidentialityLevel, string> = {
  PUBLIC:            'bg-surface-muted text-ink-muted',
  RESTRICTED:        'bg-warning/10 text-warning',
  HIGHLY_CONFIDENTIAL: 'bg-danger/10 text-danger',
};

const RESP_TYPE_LABELS = {
  REPLY:              'رد',
  INFO_REQUEST:       'طلب معلومات',
  REFERRAL:           'إحالة',
  INVESTIGATION_NOTE: 'ملاحظة تحقيق',
};

const today = () => new Date().toISOString().slice(0, 10);

const routedHrComplaintsService = createRoutedHrComplaintsService();

export const HrComplaintsPage: React.FC = () => {
  const toast = useToast();
  const [tab, setTab] = useState<MainTab>('complaints');
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [complaints, setComplaints] = useState<ComplaintRecord[]>([]);
  const [investigations, setInvestigations] = useState<InvestigationRecord[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Expanded row for responses
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [responses, setResponses] = useState<Record<string, any[]>>({});

  // Modals
  const [showComplaintModal, setShowComplaintModal] = useState(false);
  const [showAssignModal, setShowAssignModal] = useState<ComplaintRecord | null>(null);
  const [showReferModal, setShowReferModal] = useState<ComplaintRecord | null>(null);
  const [showSettleModal, setShowSettleModal] = useState<ComplaintRecord | null>(null);
  const [showResponseModal, setShowResponseModal] = useState<ComplaintRecord | null>(null);
  const [showInvModal, setShowInvModal] = useState(false);
  const [showInvDetailModal, setShowInvDetailModal] = useState<InvestigationRecord | null>(null);

  // Forms
  const [complaintForm, setComplaintForm] = useState({
    complainantId: '',
    complaintType: 'MANAGEMENT' as ComplaintType,
    department: '',
    subject: '',
    details: '',
    confidentiality: 'RESTRICTED' as ConfidentialityLevel,
  });
  const [assignTo, setAssignTo] = useState('');
  const [referTo, setReferTo] = useState('');
  const [settlementNotes, setSettlementNotes] = useState('');
  const [responseText, setResponseText] = useState('');
  const [responseType, setResponseType] = useState<'REPLY' | 'INFO_REQUEST' | 'REFERRAL' | 'INVESTIGATION_NOTE'>('REPLY');
  const [invForm, setInvForm] = useState({
    complaintId: '',
    parties: '',
    responsibleName: '',
    isConfidential: true,
  });
  const [invDetail, setInvDetail] = useState({
    minutes: '',
    evidence: '',
    employeeStatements: '',
    actions: '',
    result: '',
    status: 'OPEN' as InvestigationStatus,
  });

  const load = useCallback(() => {
    setError(null);
    try {
      setComplaints(HrComplaintsService.getComplaints());
      setInvestigations(HrComplaintsService.getInvestigations());
    } catch (e: any) { setError(e?.message || 'تعذر تحميل بيانات الشكاوى'); }
  }, []);

  useEffect(() => {
    load();
    EmployeeService.getAllAsync().then((emps) =>
      setEmployees(emps.map((e) => ({ id: e.id, name: e.name })))
    );
  }, [load]);

  const empName = (id: string) => employees.find((e) => e.id === id)?.name || id;

  const toggleExpand = (id: string) => {
    if (expandedId === id) { setExpandedId(null); return; }
    setExpandedId(id);
    if (!responses[id]) {
      try {
        setResponses((prev) => ({ ...prev, [id]: HrComplaintsService.getResponses(id) }));
      } catch { /* ignore */ }
    }
  };

  const handleCreateComplaint = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await routedHrComplaintsService.createComplaint(complaintForm);
      setShowComplaintModal(false);
      toast.success('تم تقديم الشكوى بنجاح');
      load();
    } catch (err: any) { toast.error(err?.message || 'فشل إنشاء الشكوى'); }
  };

  const handleAssign = async () => {
    if (!showAssignModal || !assignTo.trim()) return;
    await routedHrComplaintsService.assignComplaint(showAssignModal.id, assignTo.trim());
    setShowAssignModal(null); setAssignTo('');
    toast.success('تم تعيين المسؤول عن الشكوى'); load();
  };

  const handleRefer = async () => {
    if (!showReferModal || !referTo.trim()) return;
    await routedHrComplaintsService.updateComplaintStatus(showReferModal.id, 'REFERRED', { referredTo: referTo.trim() });
    setShowReferModal(null); setReferTo('');
    toast.success('تم تحويل الشكوى للإدارة المختصة'); load();
  };

  const handleSettle = async () => {
    if (!showSettleModal || !settlementNotes.trim()) return;
    await routedHrComplaintsService.updateComplaintStatus(showSettleModal.id, 'RESOLVED', { settlementNotes: settlementNotes.trim() });
    setShowSettleModal(null); setSettlementNotes('');
    toast.success('تم اعتماد تسوية الشكوى'); load();
  };

  const handleAddResponse = async () => {
    if (!showResponseModal || !responseText.trim()) return;
    await routedHrComplaintsService.addResponse({ complaintId: showResponseModal.id, responseText: responseText.trim(), responseType });
    setResponses((prev) => ({ ...prev, [showResponseModal.id]: HrComplaintsService.getResponses(showResponseModal.id) }));
    setShowResponseModal(null); setResponseText('');
    toast.success('تم إضافة الرد');
  };

  const handleCreateInvestigation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await routedHrComplaintsService.createInvestigation({
        complaintId: invForm.complaintId || undefined,
        parties: invForm.parties,
        responsibleName: invForm.responsibleName,
        isConfidential: invForm.isConfidential,
      });
      setShowInvModal(false);
      toast.success('تم إنشاء ملف التحقيق');
      load();
    } catch (err: any) { toast.error(err?.message || 'فشل إنشاء التحقيق'); }
  };

  const handleSaveInvDetail = async () => {
    if (!showInvDetailModal) return;
    await routedHrComplaintsService.updateInvestigationDetails(showInvDetailModal.id, invDetail);
    setShowInvDetailModal(null);
    toast.success('تم حفظ تفاصيل التحقيق'); load();
  };

  const handleApproveInvestigation = async (id: string) => {
    await routedHrComplaintsService.approveInvestigation(id);
    toast.success('تم الاعتماد النهائي للتحقيق'); load();
  };

  const tabs = [
    { id: 'complaints' as MainTab, label: 'الشكاوى والتظلمات', icon: <MessageSquare className="h-4 w-4" /> },
    { id: 'investigations' as MainTab, label: 'التحقيقات', icon: <Scale className="h-4 w-4" /> },
  ];

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden" dir="rtl">
      {/* Header */}
      <div className="bg-surface border-b border-line px-6 pt-4 pb-3">
        <PageHeader
          icon={<Scale className="h-5 w-5" />}
          title="الشكاوى والتظلمات والعلاقات العمالية"
          description="تقديم الشكاوى — التحقيقات — اعتماد التسويات — قيود الاطلاع حسب درجة السرية"
        />
        <div className="flex gap-2 mt-3">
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

        {/* ── Complaints Tab ── */}
        {tab === 'complaints' && (
          <div className="space-y-4">
            {/* Privacy notice */}
            <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-2.5 text-xs flex items-center gap-2 text-primary font-bold">
              <Lock className="h-4 w-4 shrink-0" />
              ملفات الشكاوى ذات درجة السرية «مقيد» و«سري للغاية» لا تظهر في الملف الوظيفي للموظف إلا ما يُجاز إظهاره قانونياً بعد الاعتماد.
            </div>

            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">سجل الشكاوى والتظلمات</h3>
              <button onClick={() => setShowComplaintModal(true)}
                className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">
                <Plus className="h-4 w-4" /> إنشاء شكوى
              </button>
            </div>

            <div className="rounded-xl border border-line bg-surface overflow-hidden">
              <table className="w-full text-xs text-right">
                <thead className="border-b border-line bg-surface-muted text-ink-muted">
                  <tr>
                    <th className="py-2 px-3">رقم الشكوى</th>
                    <th className="py-2 px-3">مقدم الشكوى</th>
                    <th className="py-2 px-3">النوع</th>
                    <th className="py-2 px-3">القسم</th>
                    <th className="py-2 px-3">الموضوع</th>
                    <th className="py-2 px-3">السرية</th>
                    <th className="py-2 px-3">المسؤول</th>
                    <th className="py-2 px-3">الحالة</th>
                    <th className="py-2 px-3">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {complaints.map((c) => (
                    <React.Fragment key={c.id}>
                      <tr className="hover:bg-surface-muted/50 transition-colors">
                        <td className="py-2 px-3 font-mono font-bold">{c.complaintNo}</td>
                        <td className="py-2 px-3 font-bold">{empName(c.complainantId)}</td>
                        <td className="py-2 px-3">{COMPLAINT_TYPE_LABELS[c.complaintType]}</td>
                        <td className="py-2 px-3">{c.department || '—'}</td>
                        <td className="py-2 px-3">{c.subject}</td>
                        <td className="py-2 px-3">
                          <span className={`rounded-full px-2 py-0.5 font-bold ${CONF_COLORS[c.confidentiality]}`}>
                            {CONFIDENTIALITY_LABELS[c.confidentiality]}
                          </span>
                        </td>
                        <td className="py-2 px-3">{c.assignedTo || <span className="text-ink-muted">غير معين</span>}</td>
                        <td className="py-2 px-3">
                          <span className={`rounded-full px-2 py-0.5 font-bold ${STATUS_COLORS[c.status]}`}>
                            {COMPLAINT_STATUS_LABELS[c.status]}
                          </span>
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex flex-wrap gap-1">
                            {/* Assign */}
                            {c.status === 'SUBMITTED' && (
                              <button onClick={() => setShowAssignModal(c)}
                                className="rounded bg-warning/10 text-warning px-2 py-1 flex items-center gap-1">
                                تعيين مسؤول
                              </button>
                            )}
                            {/* Info request */}
                            {!['CLOSED', 'RESOLVED'].includes(c.status) && (
                              <button onClick={async () => {
                                await routedHrComplaintsService.updateComplaintStatus(c.id, 'INFO_REQUESTED');
                                load(); toast.info('تم إرسال طلب المعلومات الإضافية');
                              }} className="rounded border border-line px-2 py-1">طلب معلومات</button>
                            )}
                            {/* Investigate */}
                            {!['CLOSED', 'RESOLVED'].includes(c.status) && (
                              <button onClick={async () => {
                                await routedHrComplaintsService.updateComplaintStatus(c.id, 'INVESTIGATING');
                                setInvForm((prev) => ({ ...prev, complaintId: c.id }));
                                setShowInvModal(true);
                                load();
                              }} className="rounded bg-accent-soft text-ink px-2 py-1 flex items-center gap-1">
                                <ClipboardList className="h-3 w-3" /> تسجيل تحقيق
                              </button>
                            )}
                            {/* Reply */}
                            <button onClick={() => setShowResponseModal(c)}
                              className="rounded border border-line px-2 py-1 flex items-center gap-1">
                              <MessageSquare className="h-3 w-3" /> رد
                            </button>
                            {/* Refer */}
                            {!['CLOSED', 'RESOLVED', 'REFERRED'].includes(c.status) && (
                              <button onClick={() => setShowReferModal(c)}
                                className="rounded bg-primary/10 text-primary px-2 py-1 flex items-center gap-1">
                                <ArrowRightLeft className="h-3 w-3" /> تحويل
                              </button>
                            )}
                            {/* Settle */}
                            {!['CLOSED', 'RESOLVED'].includes(c.status) && (
                              <button onClick={() => setShowSettleModal(c)}
                                className="rounded bg-success/10 text-success px-2 py-1 flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3" /> اعتماد تسوية
                              </button>
                            )}
                            {/* Close */}
                            {c.status === 'RESOLVED' && (
                              <button onClick={async () => {
                                await routedHrComplaintsService.updateComplaintStatus(c.id, 'CLOSED');
                                load(); toast.success('تم إغلاق الشكوى');
                              }} className="rounded bg-surface-muted border border-line px-2 py-1">إغلاق</button>
                            )}
                            {/* Reopen */}
                            {c.status === 'CLOSED' && (
                              <button onClick={async () => {
                                await routedHrComplaintsService.updateComplaintStatus(c.id, 'REOPENED');
                                load(); toast.info('تم إعادة فتح الشكوى');
                              }} className="rounded bg-danger/10 text-danger px-2 py-1 flex items-center gap-1">
                                <RefreshCw className="h-3 w-3" /> إعادة فتح
                              </button>
                            )}
                            {/* Expand */}
                            <button onClick={() => toggleExpand(c.id)}
                              className="rounded border border-line px-2 py-1 flex items-center gap-1">
                              {expandedId === c.id ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                              السجل
                            </button>
                          </div>
                        </td>
                      </tr>
                      {/* Expanded responses */}
                      {expandedId === c.id && (
                        <tr>
                          <td colSpan={9} className="bg-surface-muted px-6 py-3">
                            <p className="text-xs font-bold mb-2 text-ink-muted">تفاصيل الشكوى والردود:</p>
                            <p className="text-xs mb-3">{c.details}</p>
                            {(responses[c.id] || []).map((r: any) => (
                              <div key={r.id} className="border-r-2 border-primary/30 pr-3 mb-2">
                                <span className="text-[11px] font-bold text-primary">{r.authorName}</span>
                                <span className="text-[11px] text-ink-muted ml-2">{RESP_TYPE_LABELS[r.responseType as keyof typeof RESP_TYPE_LABELS]} — {r.createdAt}</span>
                                <p className="text-xs mt-0.5">{r.responseText}</p>
                              </div>
                            ))}
                            {(responses[c.id] || []).length === 0 && <p className="text-xs text-ink-muted">لا توجد ردود بعد.</p>}
                            {c.settlementNotes && (
                              <div className="mt-2 rounded-lg bg-success/10 text-success px-3 py-2 text-xs font-bold">
                                نص التسوية: {c.settlementNotes}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                  {complaints.length === 0 && (
                    <tr><td colSpan={9} className="py-10 text-center text-ink-muted">لا توجد شكاوى مسجلة</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── Investigations Tab ── */}
        {tab === 'investigations' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-danger/20 bg-danger/5 px-4 py-2.5 text-xs flex items-center gap-2 text-danger font-bold">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              ملفات التحقيقات محدودة الاطلاع. لا تظهر في ملف الموظف إلا القرارات التي يُجاز إظهارها وظيفياً بعد الاعتماد النهائي.
            </div>

            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">سجل التحقيقات</h3>
              <button onClick={() => setShowInvModal(true)}
                className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">
                <Plus className="h-4 w-4" /> إنشاء تحقيق
              </button>
            </div>

            <div className="rounded-xl border border-line bg-surface overflow-x-auto">
              <table className="w-full text-xs text-right">
                <thead className="border-b border-line bg-surface-muted text-ink-muted">
                  <tr>
                    <th className="py-2 px-3">رقم التحقيق</th>
                    <th className="py-2 px-3">الشكوى المرتبطة</th>
                    <th className="py-2 px-3">الأطراف</th>
                    <th className="py-2 px-3">المسؤول</th>
                    <th className="py-2 px-3">السرية</th>
                    <th className="py-2 px-3">الحالة</th>
                    <th className="py-2 px-3">الاعتماد النهائي</th>
                    <th className="py-2 px-3">الإجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {investigations.map((inv) => (
                    <tr key={inv.id} className="hover:bg-surface-muted/50 transition-colors">
                      <td className="py-2 px-3 font-mono font-bold">{inv.investigationNo}</td>
                      <td className="py-2 px-3">
                        {inv.complaintId
                          ? complaints.find((c) => c.id === inv.complaintId)?.complaintNo || inv.complaintId
                          : '—'}
                      </td>
                      <td className="py-2 px-3">{inv.parties}</td>
                      <td className="py-2 px-3">{inv.responsibleName}</td>
                      <td className="py-2 px-3">
                        {inv.isConfidential
                          ? <span className="rounded-full bg-danger/10 text-danger px-2 py-0.5 font-bold">سري</span>
                          : <span className="rounded-full bg-surface-muted text-ink-muted px-2 py-0.5">عادي</span>}
                      </td>
                      <td className="py-2 px-3">
                        <span className={`rounded-full px-2 py-0.5 font-bold ${INV_STATUS_COLORS[inv.status]}`}>
                          {INVESTIGATION_STATUS_LABELS[inv.status]}
                        </span>
                      </td>
                      <td className="py-2 px-3">
                        {inv.finalApprovalBy
                          ? <span className="text-success font-bold">{inv.finalApprovalBy} — {inv.finalApprovalAt}</span>
                          : <span className="text-ink-muted">لم يُعتمد بعد</span>}
                      </td>
                      <td className="py-2 px-3 flex flex-wrap gap-1">
                        <button
                          onClick={() => {
                            setInvDetail({
                              minutes: inv.minutes,
                              evidence: inv.evidence,
                              employeeStatements: inv.employeeStatements,
                              actions: inv.actions,
                              result: inv.result || '',
                              status: inv.status,
                            });
                            setShowInvDetailModal(inv);
                          }}
                          className="rounded bg-warning/10 text-warning px-2 py-1 flex items-center gap-1">
                          <FileText className="h-3 w-3" /> التفاصيل
                        </button>
                        {inv.status === 'CONCLUDED' && (
                          <button onClick={() => handleApproveInvestigation(inv.id)}
                            className="rounded bg-success text-white px-2 py-1 flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> اعتماد نهائي
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {investigations.length === 0 && (
                    <tr><td colSpan={8} className="py-10 text-center text-ink-muted">لا توجد تحقيقات مسجلة</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ── Create Complaint Modal ── */}
      {showComplaintModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreateComplaint} className="w-full max-w-lg rounded-2xl bg-surface p-5 space-y-3 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">إنشاء شكوى / تظلم</h3>
              <button type="button" onClick={() => setShowComplaintModal(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 space-y-1">
                <label className="font-bold">مقدم الشكوى</label>
                <select required value={complaintForm.complainantId} onChange={(e) => setComplaintForm({ ...complaintForm, complainantId: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2">
                  <option value="">اختر الموظف...</option>
                  {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-bold">نوع الشكوى</label>
                <select value={complaintForm.complaintType} onChange={(e) => setComplaintForm({ ...complaintForm, complaintType: e.target.value as ComplaintType })} className="w-full rounded-lg border border-line px-2.5 py-2">
                  {Object.entries(COMPLAINT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-bold">القسم</label>
                <input value={complaintForm.department} onChange={(e) => setComplaintForm({ ...complaintForm, department: e.target.value })} placeholder="القسم المعني" className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="space-y-1">
                <label className="font-bold">درجة السرية</label>
                <select value={complaintForm.confidentiality} onChange={(e) => setComplaintForm({ ...complaintForm, confidentiality: e.target.value as ConfidentialityLevel })} className="w-full rounded-lg border border-line px-2.5 py-2">
                  {Object.entries(CONFIDENTIALITY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </div>
              <div className="col-span-2 space-y-1">
                <label className="font-bold">موضوع الشكوى</label>
                <input required value={complaintForm.subject} onChange={(e) => setComplaintForm({ ...complaintForm, subject: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
              <div className="col-span-2 space-y-1">
                <label className="font-bold">التفاصيل</label>
                <textarea required rows={4} value={complaintForm.details} onChange={(e) => setComplaintForm({ ...complaintForm, details: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowComplaintModal(false)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button type="submit" className="rounded-lg bg-primary px-4 py-2 font-bold text-white">تقديم الشكوى</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Assign Modal ── */}
      {showAssignModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">تعيين مسؤول: {showAssignModal.complaintNo}</h3>
              <button onClick={() => setShowAssignModal(null)}><X className="h-4 w-4" /></button>
            </div>
            <input placeholder="اسم المسؤول عن المعالجة" value={assignTo} onChange={(e) => setAssignTo(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowAssignModal(null)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button onClick={handleAssign} className="rounded-lg bg-warning px-4 py-2 font-bold text-white">تعيين</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Refer Modal ── */}
      {showReferModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">تحويل للإدارة المختصة: {showReferModal.complaintNo}</h3>
              <button onClick={() => setShowReferModal(null)}><X className="h-4 w-4" /></button>
            </div>
            <input placeholder="اسم الإدارة أو المسؤول المُحوَّل إليه" value={referTo} onChange={(e) => setReferTo(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowReferModal(null)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button onClick={handleRefer} className="rounded-lg bg-primary px-4 py-2 font-bold text-white flex items-center gap-1"><Send className="h-3.5 w-3.5" /> تحويل</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Settle Modal ── */}
      {showSettleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">اعتماد تسوية: {showSettleModal.complaintNo}</h3>
              <button onClick={() => setShowSettleModal(null)}><X className="h-4 w-4" /></button>
            </div>
            <textarea rows={3} placeholder="نص التسوية والقرار" value={settlementNotes} onChange={(e) => setSettlementNotes(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowSettleModal(null)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button onClick={handleSettle} className="rounded-lg bg-success px-4 py-2 font-bold text-white flex items-center gap-1"><CheckCircle2 className="h-3.5 w-3.5" /> اعتماد التسوية</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Response Modal ── */}
      {showResponseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">إضافة رد: {showResponseModal.complaintNo}</h3>
              <button onClick={() => setShowResponseModal(null)}><X className="h-4 w-4" /></button>
            </div>
            <select value={responseType} onChange={(e) => setResponseType(e.target.value as typeof responseType)} className="w-full rounded-lg border border-line px-3 py-2">
              {Object.entries(RESP_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <textarea rows={4} placeholder="نص الرد..." value={responseText} onChange={(e) => setResponseText(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowResponseModal(null)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button onClick={handleAddResponse} className="rounded-lg bg-primary px-4 py-2 font-bold text-white">إضافة الرد</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Create Investigation Modal ── */}
      {showInvModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreateInvestigation} className="w-full max-w-md rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">إنشاء ملف تحقيق</h3>
              <button type="button" onClick={() => setShowInvModal(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-1">
              <label className="font-bold">الشكوى المرتبطة (اختياري)</label>
              <select value={invForm.complaintId} onChange={(e) => setInvForm({ ...invForm, complaintId: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2">
                <option value="">— بدون ربط بشكوى —</option>
                {complaints.map((c) => <option key={c.id} value={c.id}>{c.complaintNo} — {c.subject}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <label className="font-bold">أطراف التحقيق</label>
              <input required placeholder="أسماء الأطراف مفصولة بفاصلة" value={invForm.parties} onChange={(e) => setInvForm({ ...invForm, parties: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
            </div>
            <div className="space-y-1">
              <label className="font-bold">المسؤول عن التحقيق</label>
              <input required value={invForm.responsibleName} onChange={(e) => setInvForm({ ...invForm, responsibleName: e.target.value })} className="w-full rounded-lg border border-line px-2.5 py-2" />
            </div>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={invForm.isConfidential} onChange={(e) => setInvForm({ ...invForm, isConfidential: e.target.checked })} className="rounded" />
              <span className="font-bold text-danger">ملف سري — مقيد الاطلاع</span>
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowInvModal(false)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button type="submit" className="rounded-lg bg-primary px-4 py-2 font-bold text-white">إنشاء التحقيق</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Investigation Detail Modal ── */}
      {showInvDetailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xl rounded-2xl bg-surface p-5 space-y-3 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">تفاصيل التحقيق: {showInvDetailModal.investigationNo}</h3>
              <button onClick={() => setShowInvDetailModal(null)}><X className="h-4 w-4" /></button>
            </div>
            {[
              { key: 'minutes' as const, label: 'المحاضر' },
              { key: 'evidence' as const, label: 'الأدلة' },
              { key: 'employeeStatements' as const, label: 'إفادات الموظفين' },
              { key: 'actions' as const, label: 'الإجراءات المتخذة' },
              { key: 'result' as const, label: 'نتيجة التحقيق' },
            ].map(({ key, label }) => (
              <div key={key} className="space-y-1">
                <label className="font-bold">{label}</label>
                <textarea rows={2} value={invDetail[key]} onChange={(e) => setInvDetail((p) => ({ ...p, [key]: e.target.value }))} className="w-full rounded-lg border border-line px-2.5 py-2" />
              </div>
            ))}
            <div className="space-y-1">
              <label className="font-bold">حالة التحقيق</label>
              <select value={invDetail.status} onChange={(e) => setInvDetail((p) => ({ ...p, status: e.target.value as InvestigationStatus }))} className="w-full rounded-lg border border-line px-2.5 py-2">
                {Object.entries(INVESTIGATION_STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowInvDetailModal(null)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button onClick={handleSaveInvDetail} className="rounded-lg bg-primary px-4 py-2 font-bold text-white flex items-center gap-1">
                <Send className="h-3.5 w-3.5" /> حفظ التفاصيل
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
