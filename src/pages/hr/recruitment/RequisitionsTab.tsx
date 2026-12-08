import React, { useMemo, useState } from 'react';
import {
  ArrowRightLeft, CheckCircle2, Clock3, Edit3, FileText, Plus, RotateCcw, Send, X, XCircle,
} from 'lucide-react';
import { DataTable } from '../../../components/ui/DataTable';
import { createRoutedRecruitmentService } from '../../../services/domains/hr/hrLanOps';
import { useToast } from '../../../components/ui/Toast';
import { localDateString } from '../../../utils/shared/date';
import type {
  RecruitmentEmploymentType,
  RecruitmentRequisition,
  RecruitmentRequisitionStatus,
} from '../../../types/hr/recruitment';

interface Props {
  requisitions: RecruitmentRequisition[];
  canManage: boolean;
  onRefresh: () => void;
  onTrackJob: (jobId: string) => void;
}

const statusLabels: Record<RecruitmentRequisitionStatus, string> = {
  DRAFT: 'مسودة',
  PENDING_APPROVAL: 'قيد الاعتماد',
  APPROVED: 'معتمد نهائياً',
  REJECTED: 'مرفوض',
  RETURNED: 'مُرجع للتعديل',
  CANCELLED: 'ملغي',
  CONVERTED: 'تم التحويل لوظيفة',
};

const statusStyles: Record<RecruitmentRequisitionStatus, string> = {
  DRAFT: 'bg-surface-sunken text-ink-secondary border-line',
  PENDING_APPROVAL: 'bg-warning-soft text-warning border-warning-border',
  APPROVED: 'bg-success-soft text-success border-success-border',
  REJECTED: 'bg-danger-soft text-danger border-danger-border',
  RETURNED: 'bg-warning-soft text-warning border-warning-border',
  CANCELLED: 'bg-surface-sunken text-ink-muted border-line',
  CONVERTED: 'bg-accent-soft text-primary border-accent-border',
};

const employmentLabels: Record<RecruitmentEmploymentType, string> = {
  FULL_TIME: 'دوام كامل',
  PART_TIME: 'دوام جزئي',
  CONTRACT: 'تعاقد',
  TEMPORARY: 'مؤقت',
  INTERNSHIP: 'تدريب',
};

const emptyForm = {
  directorate: '',
  department: '',
  jobTitle: '',
  requestedCount: '1',
  currentCount: '0',
  reason: '',
  neededDate: localDateString(),
  employmentType: 'FULL_TIME' as RecruitmentEmploymentType,
  proposedSalary: '',
  requiredShifts: 'الوردية الصباحية',
  requiredSkills: '',
  requiredQualifications: '',
  requesterName: '',
};

export const RequisitionsTab: React.FC<Props> = ({
  requisitions,
  canManage,
  onRefresh,
  onTrackJob,
}) => {
  const toast = useToast();
  const showToast = (msg: string, type: 'success' | 'error') => {
    if (type === 'success') toast.success(msg);
    else toast.error(msg);
  };
  const service = useMemo(() => createRoutedRecruitmentService(), []);
  const [statusFilter, setStatusFilter] = useState<RecruitmentRequisitionStatus | 'ALL'>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [selectedReq, setSelectedReq] = useState<RecruitmentRequisition | null>(null);
  const [decisionNotes, setDecisionNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const filtered = useMemo(() => {
    if (statusFilter === 'ALL') return requisitions;
    return requisitions.filter((r) => r.status === statusFilter);
  }, [requisitions, statusFilter]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEdit = (req: RecruitmentRequisition) => {
    setEditingId(req.id);
    setForm({
      directorate: req.directorate || '',
      department: req.department,
      jobTitle: req.jobTitle,
      requestedCount: String(req.requestedCount),
      currentCount: String(req.currentCount),
      reason: req.reason,
      neededDate: req.neededDate,
      employmentType: req.employmentType,
      proposedSalary: String(req.proposedSalary || ''),
      requiredShifts: req.requiredShifts || '',
      requiredSkills: req.requiredSkills || '',
      requiredQualifications: req.requiredQualifications || '',
      requesterName: req.requesterName,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload = {
        directorate: form.directorate.trim() || null,
        department: form.department.trim(),
        jobTitle: form.jobTitle.trim(),
        requestedCount: Number(form.requestedCount) || 1,
        currentCount: Number(form.currentCount) || 0,
        reason: form.reason.trim(),
        neededDate: form.neededDate,
        employmentType: form.employmentType,
        proposedSalary: Number(form.proposedSalary) || 0,
        requiredShifts: form.requiredShifts.trim() || null,
        requiredSkills: form.requiredSkills.trim() || null,
        requiredQualifications: form.requiredQualifications.trim() || null,
        requesterName: form.requesterName.trim(),
      };
      if (editingId) {
        await service.updateRequisition(editingId, payload);
        showToast('تم تعديل طلب التعيين بنجاح.', 'success');
      } else {
        await service.createRequisition(payload);
        showToast('تم إنشاء طلب التعيين بنجاح.', 'success');
      }
      setModalOpen(false);
      onRefresh();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر حفظ طلب التعيين.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const runAction = (fn: () => void, successMsg: string) => {
    try {
      fn();
      showToast(successMsg, 'success');
      setDecisionNotes('');
      onRefresh();
      if (selectedReq) {
        const updated = service.getRequisitions('ALL').find((r) => r.id === selectedReq.id) || null;
        setSelectedReq(updated);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تنفيذ الإجراء.', 'error');
    }
  };

  const shortagePreview = Math.max(
    0,
    (Number(form.requestedCount) || 0) - (Number(form.currentCount) || 0)
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {(['ALL', 'DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'RETURNED', 'CONVERTED', 'REJECTED'] as const).map(
            (st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                  statusFilter === st
                    ? 'bg-primary text-white border-primary'
                    : 'bg-surface-elevated text-ink-secondary border-line hover:bg-surface-sunken'
                }`}
              >
                {st === 'ALL' ? 'الكل' : statusLabels[st]}
              </button>
            )
          )}
        </div>
        {canManage && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-primary text-white text-sm font-medium hover:opacity-95"
          >
            <Plus className="w-4 h-4" />
            إنشاء طلب تعيين
          </button>
        )}
      </div>

      <DataTable<RecruitmentRequisition>
        ariaLabel="قائمة طلبات التعيين"
        rows={filtered}
        rowKey={(r) => r.id}
        emptyTitle="لا توجد طلبات تعيين مسجلة."
        columns={[
          { key: 'requisitionNumber', header: 'رقم الطلب', render: (r) => <span className="font-mono text-xs font-semibold">{r.requisitionNumber}</span> },
          { key: 'branchName', header: 'المصنع', render: (r) => r.branchName || 'المصنع الرئيسي' },
          { key: 'department', header: 'الإدارة / القسم', render: (r) => `${r.directorate ? `${r.directorate} / ` : ''}${r.department}` },
          { key: 'jobTitle', header: 'الوظيفة', render: (r) => <span className="font-medium text-ink-primary">{r.jobTitle}</span> },
          {
            key: 'counts',
            header: 'المطلوب / الحالي / الناقص',
            render: (r) => (
              <span className="text-xs">
                {r.requestedCount} / {r.currentCount} / <strong className="text-danger">{r.shortageCount}</strong>
              </span>
            ),
          },
          { key: 'neededDate', header: 'تاريخ الاحتياج', render: (r) => r.neededDate },
          { key: 'employmentType', header: 'نوع التعاقد', render: (r) => employmentLabels[r.employmentType] },
          {
            key: 'status',
            header: 'الحالة',
            render: (r) => (
              <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${statusStyles[r.status]}`}>
                {statusLabels[r.status]}
              </span>
            ),
          },
          {
            key: 'actions',
            header: 'الإجراءات',
            render: (r) => (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedReq(r)}
                  className="px-2.5 py-1 rounded-lg text-xs font-medium bg-surface-sunken text-ink-primary hover:bg-line"
                >
                  دورة الاعتماد
                </button>
                {canManage && ['DRAFT', 'RETURNED'].includes(r.status) && (
                  <button
                    type="button"
                    onClick={() => openEdit(r)}
                    className="p-1.5 rounded-lg text-ink-secondary hover:bg-surface-sunken"
                    title="تعديل الطلب"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                )}
                {r.jobPostingId && (
                  <button
                    type="button"
                    onClick={() => onTrackJob(r.jobPostingId!)}
                    className="px-2.5 py-1 rounded-lg text-xs font-medium bg-accent-soft text-primary hover:opacity-90"
                  >
                    متابعة التوظيف
                  </button>
                )}
              </div>
            ),
          },
        ]}
      />

      {/* Create / Edit Requisition Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-surface-elevated border border-line rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="text-lg font-bold text-ink-primary flex items-center gap-2">
                <FileText className="w-5 h-5 text-primary" />
                {editingId ? 'تعديل طلب التعيين' : 'إنشاء طلب تعيين جديد'}
              </h3>
              <button type="button" onClick={() => setModalOpen(false)} className="p-1 rounded-lg hover:bg-surface-sunken">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">الإدارة</label>
                <input
                  type="text"
                  value={form.directorate}
                  onChange={(e) => setForm({ ...form, directorate: e.target.value })}
                  placeholder="مثال: إدارة الإنتاج"
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">القسم *</label>
                <input
                  type="text"
                  required
                  value={form.department}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  placeholder="مثال: التعبئة والتغليف"
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">الوظيفة المطلوبة *</label>
                <input
                  type="text"
                  required
                  value={form.jobTitle}
                  onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
                  placeholder="مثال: عامل تعبئة"
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">مدير الطلب *</label>
                <input
                  type="text"
                  required
                  value={form.requesterName}
                  onChange={(e) => setForm({ ...form, requesterName: e.target.value })}
                  placeholder="مثال: م. خالد محمود"
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">العدد المطلوب *</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={form.requestedCount}
                    onChange={(e) => setForm({ ...form, requestedCount: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">العدد الحالي</label>
                  <input
                    type="number"
                    min={0}
                    value={form.currentCount}
                    onChange={(e) => setForm({ ...form, currentCount: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1">العدد الناقص</label>
                  <input
                    type="text"
                    readOnly
                    value={shortagePreview}
                    className="w-full px-3 py-2 rounded-xl border border-line bg-surface-sunken text-danger font-bold"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">تاريخ الاحتياج *</label>
                <input
                  type="date"
                  required
                  value={form.neededDate}
                  onChange={(e) => setForm({ ...form, neededDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">نوع التعاقد</label>
                <select
                  value={form.employmentType}
                  onChange={(e) => setForm({ ...form, employmentType: e.target.value as RecruitmentEmploymentType })}
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                >
                  {Object.entries(employmentLabels).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">الراتب المقترح</label>
                <input
                  type="number"
                  min={0}
                  value={form.proposedSalary}
                  onChange={(e) => setForm({ ...form, proposedSalary: e.target.value })}
                  placeholder="0"
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">الورديات المطلوبة</label>
                <input
                  type="text"
                  value={form.requiredShifts}
                  onChange={(e) => setForm({ ...form, requiredShifts: e.target.value })}
                  placeholder="الصباحية / المسائية / 3 ورديات"
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1">المؤهلات المطلوبة</label>
                <input
                  type="text"
                  value={form.requiredQualifications}
                  onChange={(e) => setForm({ ...form, requiredQualifications: e.target.value })}
                  placeholder="دبلوم فني / بكالوريوس..."
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-ink-secondary mb-1">المهارات المطلوبة</label>
                <input
                  type="text"
                  value={form.requiredSkills}
                  onChange={(e) => setForm({ ...form, requiredSkills: e.target.value })}
                  placeholder="العمل على خطوط الإنتاج، الالتزام بمعايير السلامة..."
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-ink-secondary mb-1">سبب الاحتياج *</label>
                <textarea
                  required
                  rows={2}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder="توسع خط الإنتاج / تعويض استقالة..."
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base"
                />
              </div>
              <div className="md:col-span-2 flex justify-end gap-2 pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-line text-ink-secondary hover:bg-surface-sunken"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 rounded-xl bg-primary text-white font-medium hover:opacity-95 disabled:opacity-50"
                >
                  {submitting ? 'جاري الحفظ...' : editingId ? 'حفظ التعديلات' : 'إنشاء الطلب'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 5.2 Approval Workflow Modal */}
      {selectedReq && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-surface-elevated border border-line rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <h3 className="text-lg font-bold text-ink-primary">
                  دورة اعتماد طلب التعيين ({selectedReq.requisitionNumber})
                </h3>
                <p className="text-xs text-ink-secondary mt-0.5">
                  {selectedReq.jobTitle} — {selectedReq.department} (العدد الناقص: {selectedReq.shortageCount})
                </p>
              </div>
              <button type="button" onClick={() => setSelectedReq(null)} className="p-1 rounded-lg hover:bg-surface-sunken">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-2.5">
              {(selectedReq.approvals || []).map((step) => {
                const isCurrent =
                  selectedReq.status === 'PENDING_APPROVAL' &&
                  selectedReq.currentApprovalStep === step.stepOrder;
                return (
                  <div
                    key={step.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      isCurrent
                        ? 'border-primary bg-accent-soft/40'
                        : 'border-line bg-surface-base'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      {step.status === 'APPROVED' ? (
                        <CheckCircle2 className="w-5 h-5 text-success shrink-0" />
                      ) : step.status === 'REJECTED' ? (
                        <XCircle className="w-5 h-5 text-danger shrink-0" />
                      ) : (
                        <Clock3 className={`w-5 h-5 shrink-0 ${isCurrent ? 'text-primary' : 'text-ink-muted'}`} />
                      )}
                      <div>
                        <div className="text-sm font-medium text-ink-primary">
                          {step.stepOrder}. {step.roleLabel}
                        </div>
                        {step.approverName && (
                          <div className="text-xs text-ink-secondary">
                            بواسطة: {step.approverName} {step.notes ? `— ${step.notes}` : ''}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-xs font-medium text-ink-secondary">
                      {step.status === 'APPROVED'
                        ? 'معتمد'
                        : step.status === 'REJECTED'
                        ? 'مرفوض'
                        : step.status === 'RETURNED'
                        ? 'مُرجع'
                        : isCurrent
                        ? 'بانتظار القرار'
                        : 'قيد الانتظار'}
                    </span>
                  </div>
                );
              })}
            </div>

            {canManage && selectedReq.status === 'PENDING_APPROVAL' && (
              <div className="space-y-3 pt-2 border-t border-line">
                <input
                  type="text"
                  value={decisionNotes}
                  onChange={(e) => setDecisionNotes(e.target.value)}
                  placeholder="ملاحظات الاعتماد أو سبب الرفض/الإرجاع..."
                  className="w-full px-3 py-2 rounded-xl border border-line bg-surface-base text-sm"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        () => service.decideRequisitionStep(selectedReq.id, 'APPROVED', decisionNotes),
                        'تم اعتماد المرحلة بنجاح.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-success text-white text-xs font-medium"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    اعتماد
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        () => service.decideRequisitionStep(selectedReq.id, 'RETURNED', decisionNotes),
                        'تم إرجاع الطلب للتعديل.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-warning text-white text-xs font-medium"
                  >
                    <RotateCcw className="w-4 h-4" />
                    إرجاع للتعديل
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        () => service.decideRequisitionStep(selectedReq.id, 'REJECTED', decisionNotes),
                        'تم رفض طلب التعيين.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-danger text-white text-xs font-medium"
                  >
                    <XCircle className="w-4 h-4" />
                    رفض
                  </button>
                </div>
              </div>
            )}

            {canManage && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
                <div className="flex flex-wrap gap-2">
                  {['DRAFT', 'RETURNED'].includes(selectedReq.status) && (
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          () => service.submitRequisition(selectedReq.id),
                          'تم إرسال الطلب للاعتماد.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-medium"
                    >
                      <Send className="w-4 h-4" />
                      إرسال للاعتماد
                    </button>
                  )}
                  {selectedReq.status === 'APPROVED' && !selectedReq.jobPostingId && (
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          () => service.convertRequisitionToJob(selectedReq.id),
                          'تم تحويل الطلب إلى إعلان وظيفة مفتوح.'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-primary text-white text-xs font-medium"
                    >
                      <ArrowRightLeft className="w-4 h-4" />
                      تحويل إلى إعلان وظيفة
                    </button>
                  )}
                </div>
                {!['CANCELLED', 'CONVERTED'].includes(selectedReq.status) && (
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        () => service.cancelRequisition(selectedReq.id),
                        'تم إلغاء طلب التعيين.'
                      )
                    }
                    className="px-3 py-1.5 rounded-xl border border-danger-border text-danger text-xs font-medium hover:bg-danger-soft"
                  >
                    إلغاء الطلب
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
