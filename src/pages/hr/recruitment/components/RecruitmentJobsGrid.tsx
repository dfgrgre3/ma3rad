import React from 'react';
import type { RecruitmentJobStatus } from '../../../../types/hr/recruitment';

interface RecruitmentJobsGridProps {
  visibleJobs: any[];
  jobStatusStyles: Record<string, string>;
  jobStatusLabels: Record<string, string>;
  employmentLabels: Record<string, string>;
  formatDate: (d: string) => string;
  canManage: boolean;
  changeJobApproval: (job: any, approved: boolean) => void;
  changeJobPublication: (job: any, publish: boolean) => void;
  changeJobStatus: (job: any, status: RecruitmentJobStatus) => void;
}

export const RecruitmentJobsGrid: React.FC<RecruitmentJobsGridProps> = ({
  visibleJobs,
  jobStatusStyles,
  jobStatusLabels,
  employmentLabels,
  formatDate,
  canManage,
  changeJobApproval,
  changeJobPublication,
  changeJobStatus,
}) => {
  if (!visibleJobs.length) {
    return (
      <div className="rounded-xl border border-dashed border-line-strong bg-surface py-14 text-center text-sm text-muted">
        لا توجد وظائف تطابق البحث أو عوامل التصفية.
      </div>
    );
  }

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {visibleJobs.map((job) => (
        <article key={job.id} className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="truncate font-bold text-ink">{job.title}</h2>
              <p className="mt-1 text-sm text-muted">{job.department}{job.location ? ` • ${job.location}` : ''}</p>
            </div>
            <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${jobStatusStyles[job.status]}`}>{jobStatusLabels[job.status]}</span>
          </div>
          <p
            className={`mt-2 text-xs font-semibold ${
              job.approvalStatus === 'APPROVED' ? 'text-success' : job.approvalStatus === 'REJECTED' ? 'text-danger' : 'text-warning'
            }`}
          >
            اعتماد الاحتياج: {job.approvalStatus === 'APPROVED' ? 'معتمد' : job.approvalStatus === 'REJECTED' ? 'مرفوض' : 'بانتظار الاعتماد'}
            {job.isPublished ? ' • الإعلان منشور' : ''}
          </p>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted">
            <span>{employmentLabels[job.employmentType]}</span>
            <span>{job.hiredCount || 0} من {job.openings} تم تعيينهم</span>
            <span>{job.branchName || 'الفرع'}</span>
          </div>
          {job.description && <p className="mt-3 line-clamp-2 text-sm text-ink-secondary">{job.description}</p>}
          <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
            <span className="text-xs text-muted">أضيفت {formatDate(job.createdAt.slice(0, 10))}</span>
            {canManage && (
              <div className="flex flex-wrap items-center gap-2">
                {job.approvalStatus === 'PENDING' && (
                  <>
                    <button type="button" onClick={() => changeJobApproval(job, true)} className="rounded-lg bg-success px-2.5 py-1.5 text-xs font-semibold text-white">اعتماد الطلب</button>
                    <button type="button" onClick={() => changeJobApproval(job, false)} className="rounded-lg border border-danger-border px-2.5 py-1.5 text-xs font-semibold text-danger">رفض</button>
                  </>
                )}
                {job.approvalStatus === 'APPROVED' && job.status !== 'CLOSED' && (
                  <button
                    type="button"
                    onClick={() => changeJobPublication(job, !job.isPublished)}
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold ${
                      job.isPublished ? 'border border-warning-border text-warning' : 'bg-primary text-white'
                    }`}
                  >
                    {job.isPublished ? 'إيقاف استقبال الطلبات' : 'نشر الإعلان'}
                  </button>
                )}
                {job.approvalStatus === 'APPROVED' && job.isPublished && job.status !== 'CLOSED' && (
                  <select
                    aria-label={`حالة الوظيفة ${job.title}`}
                    className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs"
                    value={job.status}
                    onChange={(event) => changeJobStatus(job, event.target.value as RecruitmentJobStatus)}
                  >
                    {Object.entries(jobStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                )}
              </div>
            )}
          </div>
        </article>
      ))}
    </div>
  );
};
