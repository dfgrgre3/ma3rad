import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, BookOpenCheck, CheckCircle2, ClipboardCheck, FileImage, Gauge,
  HardHat, Languages, Link2, ListChecks, Loader2, Pencil, Plus, ShieldCheck, Trash2, UserCheck, Wrench,
} from 'lucide-react';
import { Modal } from '../../../../../components/ui/Modal';
import type { createRoutedWorkInstructionService } from '../../../../../services/domains/manufacturing/manufacturingLanOps';
import type {
  InstructionApproverRole, InstructionMediaInput, InstructionParameterInput,
  InstructionResourceInput, InstructionStepInput, WorkInstructionDetail,
} from '../../../../../services/domains/manufacturing/ManufacturingService/workInstructions';

interface ToastApi { success: (message: string) => void; error: (message: string) => void }
type RoutedWorkInstructions = ReturnType<typeof createRoutedWorkInstructionService>;

const APPROVAL_LABEL: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة', cls: 'bg-surface-muted text-muted' },
  PENDING_APPROVAL: { label: 'بانتظار الاعتماد', cls: 'bg-warning-soft text-warning' },
  APPROVED: { label: 'معتمد', cls: 'bg-success-soft text-success' },
  REJECTED: { label: 'مرفوض', cls: 'bg-danger-soft text-danger' },
};
const VERSION_LABEL: Record<string, { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة', cls: 'bg-surface-muted text-muted' },
  PUBLISHED: { label: 'ساري', cls: 'bg-success-soft text-success' },
  SUPERSEDED: { label: 'مستبدل', cls: 'bg-surface-muted text-muted' },
  WITHDRAWN: { label: 'مسحوب', cls: 'bg-danger-soft text-danger' },
};
const STEP_TYPE: Record<string, { label: string; cls: string }> = {
  WORK: { label: 'خطوة عمل', cls: 'bg-info-soft text-info' },
  CHECK: { label: 'نقطة فحص', cls: 'bg-success-soft text-success' },
  WARNING: { label: 'تحذير/خطر', cls: 'bg-warning-soft text-warning' },
  ABNORMAL: { label: 'حالة غير طبيعية', cls: 'bg-danger-soft text-danger' },
};
const ROLE_LABEL: Record<InstructionApproverRole, string> = { TECHNICAL: 'المسؤول الفني', QUALITY: 'الجودة' };

const inputCls = 'rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs';
const emptyStep: InstructionStepInput = { stepType: 'WORK', titleAr: '', descriptionAr: '' };
const emptyMedia: InstructionMediaInput = { mediaKind: 'IMAGE', mediaUrl: '', captionAr: '' };
const emptyResource: InstructionResourceInput = { resourceKind: 'TOOL', name: '', quantity: 1, isMandatory: true };
const emptyParameter: InstructionParameterInput = { name: '', targetValue: null, minValue: null, maxValue: null, isCritical: false };

type Section = 'overview' | 'steps' | 'media' | 'resources' | 'parameters' | 'approvals' | 'versions' | 'reads';

export const WorkInstructionDetailModal: React.FC<{
  detail: WorkInstructionDetail;
  canManage: boolean;
  service: RoutedWorkInstructions;
  toast: ToastApi;
  onClose: () => void;
  onChanged: () => void;
}> = ({ detail, canManage, service, toast, onClose, onChanged }) => {
  const [section, setSection] = useState<Section>('overview');
  const [lang, setLang] = useState<'ar' | 'en'>('ar');
  const [busy, setBusy] = useState(false);
  const [trained, setTrained] = useState(false);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(detail.current?.id ?? null);

  const draftVersion = detail.versions.find((v) => v.status === 'DRAFT') ?? null;
  const selectedVersion = detail.versions.find((v) => v.id === selectedVersionId) ?? detail.current ?? draftVersion ?? detail.versions[0] ?? null;
  const displayVersion = selectedVersion ?? null;

  const [content, setContent] = useState('');
  const [contentEn, setContentEn] = useState('');
  const [safetyNotes, setSafetyNotes] = useState('');
  const [safetyNotesEn, setSafetyNotesEn] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [effectiveTo, setEffectiveTo] = useState('');
  const [steps, setSteps] = useState<InstructionStepInput[]>([]);
  const [media, setMedia] = useState<InstructionMediaInput[]>([]);
  const [resources, setResources] = useState<InstructionResourceInput[]>([]);
  const [parameters, setParameters] = useState<InstructionParameterInput[]>([]);
  const [approvalComments, setApprovalComments] = useState<Record<string, string>>({});
  const [ackList, setAckList] = useState<Array<{ userId: string; userName: string | null; trainingConfirmed: boolean; acknowledgedAt: string }>>([]);

  const editable = draftVersion ?? null;

  useEffect(() => {
    const base = draftVersion ?? detail.current ?? detail.versions[0] ?? null;
    setContent(base?.content ?? '');
    setContentEn(base?.contentEn ?? '');
    setSafetyNotes(base?.safetyNotes ?? '');
    setSafetyNotesEn(base?.safetyNotesEn ?? '');
    setChangeNote('');
    setEffectiveFrom(base?.effectiveFrom ?? '');
    setEffectiveTo(base?.effectiveTo ?? '');
  }, [detail, draftVersion]);

  useEffect(() => {
    const base = draftVersion ?? detail.current ?? null;
    if (!base) { setSteps([]); setMedia([]); setResources([]); setParameters([]); return; }
    setSteps(detail.steps.filter((s) => s.versionId === base.id).map((s) => ({
      sequence: s.sequence, stepType: s.stepType, titleAr: s.titleAr ?? '', titleEn: s.titleEn ?? '',
      descriptionAr: s.descriptionAr ?? '', descriptionEn: s.descriptionEn ?? '', hazardAr: s.hazardAr ?? '',
      hazardEn: s.hazardEn ?? '', controlAr: s.controlAr ?? '', controlEn: s.controlEn ?? '',
      checkpoint: s.checkpoint ?? '', expectedResult: s.expectedResult ?? '',
      abnormalActionAr: s.abnormalActionAr ?? '', abnormalActionEn: s.abnormalActionEn ?? '',
      machineSettings: s.machineSettings ?? '', tools: s.tools ?? '', ppe: s.ppe ?? '',
    })));
    setMedia(detail.media.filter((m) => m.versionId === base.id).map((m) => ({
      stepSequence: m.stepSequence, mediaKind: m.mediaKind, mediaUrl: m.mediaUrl,
      captionAr: m.captionAr ?? '', captionEn: m.captionEn ?? '', sortOrder: m.sortOrder,
    })));
    setResources(detail.resources.filter((r) => r.versionId === base.id).map((r) => ({
      stepSequence: r.stepSequence, resourceKind: r.resourceKind, name: r.name, specification: r.specification ?? '',
      quantity: r.quantity, unit: r.unit ?? '', isMandatory: r.isMandatory, notes: r.notes ?? '',
    })));
    setParameters(detail.parameters.filter((p) => p.versionId === base.id).map((p) => ({
      stepSequence: p.stepSequence, name: p.name, targetValue: p.targetValue, minValue: p.minValue,
      maxValue: p.maxValue, unit: p.unit ?? '', isCritical: p.isCritical, notes: p.notes ?? '',
    })));
  }, [detail, draftVersion]);

  useEffect(() => {
    if (!displayVersion) { setAckList([]); return; }
    try { setAckList(service.getAcknowledgements(displayVersion.id)); } catch { setAckList([]); }
  }, [displayVersion, detail, service]);

  const approvals = useMemo(
    () => (editable ? detail.approvals.filter((a) => a.versionId === editable.id) : []),
    [detail.approvals, editable]);
  const readRequests = useMemo(
    () => (displayVersion ? detail.readRequests.filter((r) => r.versionId === displayVersion.id) : []),
    [detail.readRequests, displayVersion]);
  const offlineExports = useMemo(
    () => (displayVersion ? detail.offlineExports.filter((e) => e.versionId === displayVersion.id) : []),
    [detail.offlineExports, displayVersion]);

  const run = async (fn: () => Promise<unknown> | unknown, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); onChanged(); }
    catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); }
    finally { setBusy(false); }
  };

  const ensureDraft = async (): Promise<string | null> => {
    if (draftVersion) return draftVersion.id;
    const result = await service.saveDraft(detail.id, {
      content: content || detail.current?.content || '',
      contentEn: contentEn || undefined, safetyNotes, safetyNotesEn, changeNote: changeNote || 'إصدار جديد',
      effectiveTo: effectiveTo || undefined,
    });
    const created = result.versions.find((v) => v.status === 'DRAFT');
    return created?.id ?? null;
  };

  const saveContent = () => run(async () => {
    await service.saveDraft(detail.id, { content, contentEn: contentEn || undefined, safetyNotes, safetyNotesEn, changeNote, effectiveTo: effectiveTo || undefined });
  }, 'تم حفظ المسودة');

  const saveSteps = () => run(async () => {
    const versionId = await ensureDraft();
    if (!versionId) throw new Error('تعذر إنشاء مسودة.');
    await service.replaceSteps(versionId, steps.filter((s) => (s.titleAr || s.titleEn || s.descriptionAr || s.descriptionEn)?.trim()));
  }, 'تم حفظ خطوات العمل');

  const saveMedia = () => run(async () => {
    const versionId = await ensureDraft();
    if (!versionId) throw new Error('تعذر إنشاء مسودة.');
    await service.replaceMedia(versionId, media.filter((m) => m.mediaUrl?.trim()));
  }, 'تم حفظ الوسائط');

  const saveResources = () => run(async () => {
    const versionId = await ensureDraft();
    if (!versionId) throw new Error('تعذر إنشاء مسودة.');
    await service.replaceResources(versionId, resources.filter((r) => r.name?.trim()));
  }, 'تم حفظ الأدوات والوقاية');

  const saveParameters = () => run(async () => {
    const versionId = await ensureDraft();
    if (!versionId) throw new Error('تعذر إنشاء مسودة.');
    await service.replaceParameters(versionId, parameters.filter((p) => p.name?.trim()));
  }, 'تم حفظ معايير التشغيل');

  const submitApproval = () => run(async () => {
    const versionId = await ensureDraft();
    if (!versionId) throw new Error('تعذر إنشاء مسودة.');
    await service.submitForApproval(versionId);
  }, 'تم إرسال الإصدار للاعتماد الفني والجودة');

  const decide = (role: InstructionApproverRole, decision: 'APPROVED' | 'REJECTED') => run(async () => {
    if (!draftVersion) throw new Error('لا توجد مسودة.');
    await service.decideApproval(draftVersion.id, role, decision, approvalComments[role]);
  }, 'تم تسجيل قرار الاعتماد');

  const publish = () => run(async () => {
    if (!draftVersion) throw new Error('لا توجد مسودة.');
    await service.publishVersion(draftVersion.id, effectiveFrom || undefined, effectiveTo || undefined);
  }, 'تم نشر الإصدار');

  const requestReack = () => run(async () => {
    if (!displayVersion) throw new Error('لا يوجد إصدار.');
    await service.requestReacknowledgement(displayVersion.id);
  }, 'تم طلب إعادة الاطلاع');

  const copyOffline = () => run(async () => {
    if (!displayVersion) throw new Error('لا يوجد إصدار.');
    const pkg = await service.getOfflinePackage(displayVersion.id);
    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${detail.code}-v${pkg.version}-offline.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, 'تم إنشاء نسخة الاستخدام دون اتصال');

  const revokeOffline = () => run(async () => {
    if (!displayVersion) throw new Error('لا يوجد إصدار.');
    await service.revokeOfflineExports(displayVersion.id);
  }, 'تم إلغاء صلاحية النسخ دون اتصال');

  const withdraw = () => {
    const reason = window.prompt('سبب سحب التعليمات:');
    if (!reason?.trim()) return;
    run(() => service.withdraw(detail.id, reason.trim()), 'تم سحب التعليمات');
  };

  const acknowledge = () => run(() => {
    if (!displayVersion) throw new Error('لا يوجد إصدار.');
    if (detail.requiresTraining && !trained) throw new Error('أكد إتمام التدريب قبل الإقرار.');
    return service.acknowledge(displayVersion.id, { trainingConfirmed: trained });
  }, 'تم تسجيل الإقرار');

  const sectionBtn = (key: Section, label: string, icon: React.ReactNode, count?: number) => (
    <button
      key={key}
      onClick={() => setSection(key)}
      className={`inline-flex items-center gap-1 rounded px-2.5 py-1.5 text-xs font-bold ${section === key ? 'bg-primary text-white' : 'border border-line text-ink-secondary hover:bg-surface-muted'}`}
    >
      {icon}{label}{count != null && count > 0 ? <span className="rounded-full bg-white/20 px-1.5 text-[10px]">{count}</span> : null}
    </button>
  );

  const autoBadge = (() => {
    try {
      const validity = service.getValidity(detail.id);
      return validity.valid
        ? <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">الإصدار الحالي صالح</span>
        : <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger" title={validity.reasons.join(' ')}>غير صالح للاستخدام</span>;
    } catch { return null; }
  })();

  return (
    <Modal open onClose={onClose} title={`${detail.code} — ${detail.title}`} size="xl" busy={busy}
      description={`${detail.productName || 'كل المنتجات'} / ${detail.workCenterName || 'كل مراكز العمل'} / ${detail.machineName || 'كل الماكينات'}`}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {autoBadge}
          <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-bold text-muted">{detail.instructionType}</span>
          <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-bold text-muted">{detail.language === 'bilingual' ? 'عربي/إنجليزي' : detail.language === 'en' ? 'English' : 'العربية'}</span>
          {detail.bomName && <span className="inline-flex items-center gap-1 rounded-full bg-info-soft px-2 py-0.5 text-[10px] font-bold text-info"><Link2 className="h-3 w-3" />{detail.bomName}</span>}
          {detail.routeName && <span className="inline-flex items-center gap-1 rounded-full bg-info-soft px-2 py-0.5 text-[10px] font-bold text-info"><Link2 className="h-3 w-3" />{detail.routeName}</span>}
          <button onClick={() => setLang((v) => (v === 'ar' ? 'en' : 'ar'))} className="ml-auto inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[11px] font-bold">
            <Languages className="h-3.5 w-3.5" />{lang === 'ar' ? 'English' : 'العربية'}
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {sectionBtn('overview', 'المحتوى', <BookOpenCheck className="h-3.5 w-3.5" />)}
          {sectionBtn('steps', 'الخطوات', <ListChecks className="h-3.5 w-3.5" />, steps.length)}
          {sectionBtn('media', 'الوسائط', <FileImage className="h-3.5 w-3.5" />, media.length)}
          {sectionBtn('resources', 'الأدوات والوقاية', <Wrench className="h-3.5 w-3.5" />, resources.length)}
          {sectionBtn('parameters', 'المعايير', <Gauge className="h-3.5 w-3.5" />, parameters.length)}
          {sectionBtn('approvals', 'الاعتمادات', <ShieldCheck className="h-3.5 w-3.5" />, approvals.length)}
          {sectionBtn('versions', 'الإصدارات', <ClipboardCheck className="h-3.5 w-3.5" />, detail.versions.length)}
          {sectionBtn('reads', 'الاطلاع والنسخ', <UserCheck className="h-3.5 w-3.5" />, readRequests.length)}
        </div>

        {displayVersion && (
          <div className="flex flex-wrap items-center gap-2 rounded border border-line bg-surface-muted/50 px-3 py-2 text-[11px]">
            <span className="font-mono font-bold">v{displayVersion.version}</span>
            <span className={`rounded-full px-2 py-0.5 font-bold ${VERSION_LABEL[displayVersion.status].cls}`}>{VERSION_LABEL[displayVersion.status].label}</span>
            <span className={`rounded-full px-2 py-0.5 font-bold ${(APPROVAL_LABEL[displayVersion.approvalStatus] ?? APPROVAL_LABEL.DRAFT).cls}`}>{(APPROVAL_LABEL[displayVersion.approvalStatus] ?? APPROVAL_LABEL.DRAFT).label}</span>
            <span>سريان: {displayVersion.effectiveFrom || '—'} {displayVersion.effectiveTo ? `← ${displayVersion.effectiveTo}` : ''}</span>
            {displayVersion.reviewDueAt && <span>مراجعة: {displayVersion.reviewDueAt}</span>}
            {displayVersion.bomVersion && <span>BOM: {displayVersion.bomVersion}</span>}
            {displayVersion.routeVersion && <span>Routing: {displayVersion.routeVersion}</span>}
            <span>{displayVersion.ackCount} إقرار</span>
            {!detail.acknowledgedByMe && displayVersion.status === 'PUBLISHED' && (
              <>
                {detail.requiresTraining && (
                  <label className="flex items-center gap-1 text-[11px]">
                    <input type="checkbox" checked={trained} onChange={(e) => setTrained(e.target.checked)} />
                    أؤكد إتمام التدريب{detail.trainingRef ? ` (${detail.trainingRef})` : ''}
                  </label>
                )}
                <button onClick={acknowledge} disabled={busy || (detail.requiresTraining && !trained)} className="ml-auto rounded bg-primary px-2 py-1 text-[10px] font-bold text-white disabled:opacity-50">أقر بالقراءة</button>
              </>
            )}
            {detail.acknowledgedByMe && displayVersion.status === 'PUBLISHED' && <span className="ml-auto font-bold text-success">✓ أقررت بهذا الإصدار</span>}
          </div>
        )}

        {section === 'overview' && (
          <div className="space-y-2">
            {displayVersion ? (
              <div className="rounded border border-success/30 bg-surface p-3">
                <div className="mb-1 flex items-center justify-between text-xs font-bold">
                  <span className="inline-flex items-center gap-1"><BookOpenCheck className="h-4 w-4 text-success" />محتوى الإصدار v{displayVersion.version}</span>
                  <span className="text-muted">{lang === 'en' ? 'English' : 'العربية'}</span>
                </div>
                <pre className="whitespace-pre-wrap text-xs">
                  {(lang === 'en' ? (displayVersion.contentEn || 'لا يوجد محتوى إنجليزي لهذا الإصدار.') : displayVersion.content) || '—'}
                </pre>
                {(lang === 'en' ? displayVersion.safetyNotesEn : displayVersion.safetyNotes) && (
                  <p className="mt-2 rounded bg-warning-soft px-2 py-1 text-xs text-warning">
                    <ShieldCheck className="ml-1 inline h-3.5 w-3.5" />{lang === 'en' ? displayVersion.safetyNotesEn : displayVersion.safetyNotes}
                  </p>
                )}
                {displayVersion.changeNote && <p className="mt-1 text-[11px] text-muted">التغيير: {displayVersion.changeNote}</p>}
              </div>
            ) : <p className="text-xs text-muted">لا يوجد إصدار بعد.</p>}

            {canManage && detail.status === 'ACTIVE' && (
              <div className="space-y-2 rounded border border-line p-3">
                <h4 className="flex items-center gap-1 text-xs font-bold"><Pencil className="h-3.5 w-3.5" />{draftVersion ? 'تحرير المسودة' : 'إصدار مراجعة جديدة'}</h4>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={4} placeholder="المحتوى بالعربية" className={`${inputCls} sm:col-span-2`} />
                  <textarea value={contentEn} onChange={(e) => setContentEn(e.target.value)} rows={3} placeholder="Content (English)" className={`${inputCls} sm:col-span-2`} />
                  <textarea value={safetyNotes} onChange={(e) => setSafetyNotes(e.target.value)} rows={2} placeholder="ملاحظات السلامة" className={inputCls} />
                  <textarea value={safetyNotesEn} onChange={(e) => setSafetyNotesEn(e.target.value)} rows={2} placeholder="Safety notes (English)" className={inputCls} />
                  <input value={changeNote} onChange={(e) => setChangeNote(e.target.value)} placeholder="ملخص التغيير" className={inputCls} />
                  <input type="date" value={effectiveTo} onChange={(e) => setEffectiveTo(e.target.value)} title="تاريخ انتهاء السريان" className={inputCls} />
                </div>
                <div className="flex justify-end gap-2">
                  <button onClick={saveContent} disabled={busy || !content.trim()} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">حفظ المسودة</button>
                </div>
              </div>
            )}
          </div>
        )}

        {section === 'steps' && (
          <div className="space-y-2">
            {(draftVersion ? steps : detail.steps.filter((s) => s.versionId === (displayVersion?.id ?? '')).map((s) => ({
              sequence: s.sequence, stepType: s.stepType, titleAr: s.titleAr ?? '', titleEn: s.titleEn ?? '',
              descriptionAr: s.descriptionAr ?? '', descriptionEn: s.descriptionEn ?? '', hazardAr: s.hazardAr ?? '',
              controlAr: s.controlAr ?? '', checkpoint: s.checkpoint ?? '', expectedResult: s.expectedResult ?? '',
              abnormalActionAr: s.abnormalActionAr ?? '', machineSettings: s.machineSettings ?? '', tools: s.tools ?? '', ppe: s.ppe ?? '',
            }))).map((s, index) => (
              <div key={index} className="space-y-1.5 rounded border border-line p-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="w-7 rounded bg-surface-muted text-center font-mono text-[11px] font-bold">{s.sequence ?? index + 1}</span>
                  <select value={s.stepType ?? 'WORK'} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, stepType: e.target.value as any } : r))} className={inputCls}>
                    {Object.entries(STEP_TYPE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${STEP_TYPE[s.stepType ?? 'WORK'].cls}`}>{STEP_TYPE[s.stepType ?? 'WORK'].label}</span>
                  {editable && <button onClick={() => setSteps((rows) => rows.filter((_, i) => i !== index))} className="ml-auto rounded p-1 text-danger hover:bg-danger-soft"><Trash2 className="h-3.5 w-3.5" /></button>}
                </div>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  <input value={s.titleAr ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, titleAr: e.target.value } : r))} placeholder="عنوان الخطوة (عربي)" className={inputCls} />
                  <input value={s.titleEn ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, titleEn: e.target.value } : r))} placeholder="Step title (English)" className={inputCls} />
                  <textarea value={s.descriptionAr ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, descriptionAr: e.target.value } : r))} rows={2} placeholder="وصف الخطوة" className={inputCls} />
                  <textarea value={s.descriptionEn ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, descriptionEn: e.target.value } : r))} rows={2} placeholder="Step description (English)" className={inputCls} />
                  <input value={s.hazardAr ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, hazardAr: e.target.value } : r))} placeholder="الخطر المحتمل" className={inputCls} />
                  <input value={s.controlAr ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, controlAr: e.target.value } : r))} placeholder="إجراء التحكم" className={inputCls} />
                  <input value={s.checkpoint ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, checkpoint: e.target.value } : r))} placeholder="نقطة التحقق/الفحص" className={inputCls} />
                  <input value={s.expectedResult ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, expectedResult: e.target.value } : r))} placeholder="النتيجة المتوقعة" className={inputCls} />
                  <input value={s.abnormalActionAr ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, abnormalActionAr: e.target.value } : r))} placeholder="إجراء الحالة غير الطبيعية" className={inputCls} />
                  <input value={s.machineSettings ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, machineSettings: e.target.value } : r))} placeholder="إعدادات الماكينة (سرعة/حرارة/ضغط)" className={inputCls} />
                  <input value={s.tools ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, tools: e.target.value } : r))} placeholder="أدوات الخطوة" className={inputCls} />
                  <input value={s.ppe ?? ''} disabled={!editable} onChange={(e) => setSteps((rows) => rows.map((r, i) => i === index ? { ...r, ppe: e.target.value } : r))} placeholder="وقاية شخصية للخطوة" className={inputCls} />
                </div>
              </div>
            ))}
            {editable && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setSteps((rows) => [...rows, { ...emptyStep, sequence: rows.length + 1 }])} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold"><Plus className="h-3.5 w-3.5" />خطوة</button>
                <button onClick={saveSteps} disabled={busy} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">حفظ الخطوات</button>
              </div>
            )}
          </div>
        )}

        {section === 'media' && (
          <div className="space-y-2">
            {(draftVersion ? media : detail.media.filter((m) => m.versionId === (displayVersion?.id ?? '')).map((m) => ({
              stepSequence: m.stepSequence, mediaKind: m.mediaKind, mediaUrl: m.mediaUrl, captionAr: m.captionAr ?? '', captionEn: m.captionEn ?? '',
            }))).map((m, index) => (
              <div key={index} className="flex flex-wrap items-center gap-1.5 rounded border border-line p-2">
                <select value={m.mediaKind ?? 'IMAGE'} disabled={!editable} onChange={(e) => setMedia((rows) => rows.map((r, i) => i === index ? { ...r, mediaKind: e.target.value as any } : r))} className={inputCls}>
                  <option value="IMAGE">صورة</option><option value="VIDEO">فيديو</option><option value="DRAWING">رسم فني</option><option value="DOCUMENT">مستند</option>
                </select>
                <input value={m.mediaUrl} disabled={!editable} onChange={(e) => setMedia((rows) => rows.map((r, i) => i === index ? { ...r, mediaUrl: e.target.value } : r))} placeholder="رابط الصورة/الفيديو/الرسم" className={`${inputCls} min-w-[220px] flex-1`} />
                <input value={m.captionAr ?? ''} disabled={!editable} onChange={(e) => setMedia((rows) => rows.map((r, i) => i === index ? { ...r, captionAr: e.target.value } : r))} placeholder="التعليق" className={inputCls} />
                <input type="number" min={1} value={m.stepSequence ?? ''} disabled={!editable} onChange={(e) => setMedia((rows) => rows.map((r, i) => i === index ? { ...r, stepSequence: e.target.value ? Number(e.target.value) : null } : r))} placeholder="خطوة #" className={`${inputCls} w-20`} />
                {editable && <button onClick={() => setMedia((rows) => rows.filter((_, i) => i !== index))} className="rounded p-1 text-danger hover:bg-danger-soft"><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
            ))}
            {!editable && detail.media.filter((m) => m.versionId === (displayVersion?.id ?? '')).map((m) => (
              <div key={m.id} className="rounded border border-line p-2 text-xs">
                <div className="mb-1 flex flex-wrap items-center gap-2 font-bold"><FileImage className="h-3.5 w-3.5" />{m.mediaKind}{m.stepSequence ? ` — خطوة ${m.stepSequence}` : ''}<span className="text-muted">{m.captionAr}</span></div>
                {m.mediaKind === 'IMAGE' ? <img src={m.mediaUrl} alt={m.captionAr ?? ''} className="max-h-48 rounded border border-line object-contain" />
                  : m.mediaKind === 'VIDEO' ? <video src={m.mediaUrl} controls className="max-h-48 rounded border border-line" />
                    : <a href={m.mediaUrl} target="_blank" rel="noreferrer" className="text-primary underline">{m.mediaUrl}</a>}
              </div>
            ))}
            {editable && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setMedia((rows) => [...rows, { ...emptyMedia }])} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold"><Plus className="h-3.5 w-3.5" />وسائط</button>
                <button onClick={saveMedia} disabled={busy} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">حفظ الوسائط</button>
              </div>
            )}
          </div>
        )}

        {section === 'resources' && (
          <div className="space-y-2">
            {(draftVersion ? resources : detail.resources.filter((r) => r.versionId === (displayVersion?.id ?? '')).map((r) => ({
              stepSequence: r.stepSequence, resourceKind: r.resourceKind, name: r.name, specification: r.specification ?? '',
              quantity: r.quantity, unit: r.unit ?? '', isMandatory: r.isMandatory, notes: r.notes ?? '',
            }))).map((r, index) => (
              <div key={index} className="flex flex-wrap items-center gap-1.5 rounded border border-line p-2">
                <select value={r.resourceKind ?? 'TOOL'} disabled={!editable} onChange={(e) => setResources((rows) => rows.map((x, i) => i === index ? { ...x, resourceKind: e.target.value as any } : x))} className={inputCls}>
                  <option value="TOOL">أداة</option><option value="GAUGE">مقياس/عدد</option><option value="PPE">وقاية شخصية</option>
                </select>
                <input value={r.name} disabled={!editable} onChange={(e) => setResources((rows) => rows.map((x, i) => i === index ? { ...x, name: e.target.value } : x))} placeholder="الاسم" className={`${inputCls} flex-1`} />
                <input value={r.specification ?? ''} disabled={!editable} onChange={(e) => setResources((rows) => rows.map((x, i) => i === index ? { ...x, specification: e.target.value } : x))} placeholder="المواصفة/المقاس" className={inputCls} />
                <input type="number" min={0} step="0.01" value={r.quantity ?? 1} disabled={!editable} onChange={(e) => setResources((rows) => rows.map((x, i) => i === index ? { ...x, quantity: Number(e.target.value) } : x))} className={`${inputCls} w-20`} />
                <input value={r.unit ?? ''} disabled={!editable} onChange={(e) => setResources((rows) => rows.map((x, i) => i === index ? { ...x, unit: e.target.value } : x))} placeholder="وحدة" className={`${inputCls} w-20`} />
                <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={r.isMandatory !== false} disabled={!editable} onChange={(e) => setResources((rows) => rows.map((x, i) => i === index ? { ...x, isMandatory: e.target.checked } : x))} />إلزامي</label>
                {editable && <button onClick={() => setResources((rows) => rows.filter((_, i) => i !== index))} className="rounded p-1 text-danger hover:bg-danger-soft"><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
            ))}
            {editable && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setResources((rows) => [...rows, { ...emptyResource }])} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold"><Plus className="h-3.5 w-3.5" />مورد/وقاية</button>
                <button onClick={saveResources} disabled={busy} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">حفظ القائمة</button>
              </div>
            )}
            {resources.some((r) => r.resourceKind === 'PPE') && <p className="flex items-center gap-1 text-[11px] text-warning"><HardHat className="h-3.5 w-3.5" />معدات الوقاية مذكورة في هذه التعليمات.</p>}
          </div>
        )}

        {section === 'parameters' && (
          <div className="space-y-2">
            {(draftVersion ? parameters : detail.parameters.filter((p) => p.versionId === (displayVersion?.id ?? '')).map((p) => ({
              stepSequence: p.stepSequence, name: p.name, targetValue: p.targetValue, minValue: p.minValue,
              maxValue: p.maxValue, unit: p.unit ?? '', isCritical: p.isCritical, notes: p.notes ?? '',
            }))).map((p, index) => (
              <div key={index} className="flex flex-wrap items-center gap-1.5 rounded border border-line p-2">
                <input value={p.name} disabled={!editable} onChange={(e) => setParameters((rows) => rows.map((x, i) => i === index ? { ...x, name: e.target.value } : x))} placeholder="المعيار" className={`${inputCls} flex-1`} />
                <input type="number" step="any" value={p.targetValue ?? ''} disabled={!editable} onChange={(e) => setParameters((rows) => rows.map((x, i) => i === index ? { ...x, targetValue: e.target.value === '' ? null : Number(e.target.value) } : x))} placeholder="الهدف" className={`${inputCls} w-20`} />
                <input type="number" step="any" value={p.minValue ?? ''} disabled={!editable} onChange={(e) => setParameters((rows) => rows.map((x, i) => i === index ? { ...x, minValue: e.target.value === '' ? null : Number(e.target.value) } : x))} placeholder="أدنى" className={`${inputCls} w-20`} />
                <input type="number" step="any" value={p.maxValue ?? ''} disabled={!editable} onChange={(e) => setParameters((rows) => rows.map((x, i) => i === index ? { ...x, maxValue: e.target.value === '' ? null : Number(e.target.value) } : x))} placeholder="أقصى" className={`${inputCls} w-20`} />
                <input value={p.unit ?? ''} disabled={!editable} onChange={(e) => setParameters((rows) => rows.map((x, i) => i === index ? { ...x, unit: e.target.value } : x))} placeholder="وحدة" className={`${inputCls} w-20`} />
                <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={!!p.isCritical} disabled={!editable} onChange={(e) => setParameters((rows) => rows.map((x, i) => i === index ? { ...x, isCritical: e.target.checked } : x))} />حرج</label>
                {editable && <button onClick={() => setParameters((rows) => rows.filter((_, i) => i !== index))} className="rounded p-1 text-danger hover:bg-danger-soft"><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
            ))}
            {editable && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setParameters((rows) => [...rows, { ...emptyParameter }])} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold"><Plus className="h-3.5 w-3.5" />معيار</button>
                <button onClick={saveParameters} disabled={busy} className="rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">حفظ المعايير</button>
              </div>
            )}
          </div>
        )}

        {section === 'approvals' && (
          <div className="space-y-2 text-xs">
            {!draftVersion && <p className="text-muted">لا توجد مسودة للاعتماد. أنشئ مراجعة جديدة من قسم المحتوى.</p>}
            {draftVersion && (
              <div className="rounded border border-line p-2">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="font-bold">حالة الاعتماد:</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${(APPROVAL_LABEL[draftVersion.approvalStatus] ?? APPROVAL_LABEL.DRAFT).cls}`}>{(APPROVAL_LABEL[draftVersion.approvalStatus] ?? APPROVAL_LABEL.DRAFT).label}</span>
                  {draftVersion.rejectionReason && <span className="text-danger">سبب الرفض: {draftVersion.rejectionReason}</span>}
                  {draftVersion.approvalStatus === 'DRAFT' && <button onClick={submitApproval} disabled={busy} className="mr-auto rounded bg-primary px-3 py-1.5 text-[11px] font-bold text-white">إرسال للاعتماد</button>}
                </div>
                <div className="space-y-1.5">
                  {(['TECHNICAL', 'QUALITY'] as InstructionApproverRole[]).map((role) => {
                    const row = approvals.find((a) => a.approverRole === role);
                    return (
                      <div key={role} className="flex flex-wrap items-center gap-2 rounded bg-surface-muted/60 px-2 py-1.5">
                        <span className="font-bold">{ROLE_LABEL[role]}</span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row?.status === 'APPROVED' ? 'bg-success-soft text-success' : row?.status === 'REJECTED' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{row?.status === 'APPROVED' ? 'معتمد' : row?.status === 'REJECTED' ? 'مرفوض' : 'بانتظار'}</span>
                        {row?.approverName && <span className="text-muted">{row.approverName} — {row.decidedAt?.slice(0, 16).replace('T', ' ')}</span>}
                        {row?.comment && <span className="text-muted">«{row.comment}»</span>}
                        {canManage && row?.status === 'PENDING' && (
                          <>
                            <input value={approvalComments[role] ?? ''} onChange={(e) => setApprovalComments((c) => ({ ...c, [role]: e.target.value }))} placeholder="ملاحظة الاعتماد" className={`${inputCls} mr-auto w-44`} />
                            <button onClick={() => decide(role, 'APPROVED')} disabled={busy} className="rounded bg-success px-2 py-1 text-[10px] font-bold text-white">اعتماد</button>
                            <button onClick={() => decide(role, 'REJECTED')} disabled={busy} className="rounded border border-danger px-2 py-1 text-[10px] font-bold text-danger">رفض</button>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
                {draftVersion.approvalStatus === 'APPROVED' && canManage && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-line pt-2">
                    <span className="font-bold text-success">جاهز للنشر</span>
                    <input type="date" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} className={inputCls} title="تاريخ السريان" />
                    <input type="date" value={effectiveTo} onChange={(e) => setEffectiveTo(e.target.value)} className={inputCls} title="تاريخ انتهاء السريان" />
                    <button onClick={publish} disabled={busy} className="rounded bg-success px-3 py-1.5 text-[11px] font-bold text-white">نشر الإصدار</button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {section === 'versions' && (
          <div className="space-y-1.5">
            {detail.versions.map((v) => (
              <div key={v.id} className={`flex flex-wrap items-center gap-2 rounded border p-2 text-xs ${v.id === displayVersion?.id ? 'border-primary/50 bg-primary/5' : 'border-line'}`}>
                <span className="font-mono font-bold">v{v.version}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${VERSION_LABEL[v.status].cls}`}>{VERSION_LABEL[v.status].label}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${(APPROVAL_LABEL[v.approvalStatus] ?? APPROVAL_LABEL.DRAFT).cls}`}>{(APPROVAL_LABEL[v.approvalStatus] ?? APPROVAL_LABEL.DRAFT).label}</span>
                <span className="text-muted">{v.effectiveFrom || '—'}{v.effectiveTo ? ` ← ${v.effectiveTo}` : ''}</span>
                {v.bomVersion && <span className="text-muted">BOM {v.bomVersion}</span>}
                {v.routeVersion && <span className="text-muted">Routing {v.routeVersion}</span>}
                <span className="text-muted">{v.ackCount} إقرار</span>
                <button onClick={() => { setSelectedVersionId(v.id); setSection('overview'); }} className="mr-auto rounded border border-line px-2 py-1 text-[10px] font-bold">عرض</button>
              </div>
            ))}
            {detail.status === 'ACTIVE' && canManage && (
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
                <input value={changeNote} onChange={(e) => setChangeNote(e.target.value)} placeholder="سبب السحب" className={`${inputCls} flex-1`} />
                <button onClick={withdraw} disabled={busy} className="rounded border border-danger px-3 py-1.5 text-xs font-bold text-danger">سحب التعليمات</button>
              </div>
            )}
          </div>
        )}

        {section === 'reads' && (
          <div className="space-y-3 text-xs">
            <div className="rounded border border-line p-2">
              <div className="mb-1 flex items-center justify-between">
                <h4 className="font-bold">طلب إعادة الاطلاع</h4>
                <button onClick={requestReack} disabled={busy || !displayVersion} className="rounded border border-line px-2 py-1 text-[10px] font-bold">طلب من كل من قرأ</button>
              </div>
              {readRequests.length === 0 ? <p className="text-muted">لا توجد طلبات إعادة اطلاع.</p> : readRequests.map((r) => (
                <div key={r.id} className="flex items-center gap-2 border-t border-line py-1">
                  <span>{r.userName || r.userId}</span>
                  <span className={r.acknowledgedAt ? 'text-success' : 'text-warning'}>{r.acknowledgedAt ? `أعاد الاطلاع ${r.acknowledgedAt.slice(0, 16).replace('T', ' ')}` : 'بانتظار إعادة الاطلاع'}</span>
                </div>
              ))}
            </div>
            <div className="rounded border border-line p-2">
              <h4 className="mb-1 font-bold">المشغلون الذين اطلعوا على v{displayVersion?.version ?? ''}</h4>
              {ackList.length === 0 ? <p className="text-muted">لا يوجد إقرارات.</p> : ackList.map((a) => (
                <div key={a.userId} className="flex items-center gap-2 border-t border-line py-1">
                  <CheckCircle2 className="h-3.5 w-3.5 text-success" />
                  <span>{a.userName || a.userId}</span>
                  {a.trainingConfirmed && <span className="rounded bg-info-soft px-1.5 text-[10px] text-info">تدريب مؤكد</span>}
                  <span className="text-muted">{a.acknowledgedAt.slice(0, 16).replace('T', ' ')}</span>
                </div>
              ))}
            </div>
            <div className="rounded border border-line p-2">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-bold">النسخ للاستخدام دون اتصال</h4>
                <div className="flex gap-2">
                  <span className="rounded bg-surface-muted px-2 py-0.5 text-[10px] font-bold">السياسة: {detail.offlinePolicy === 'BLOCKED' ? 'ممنوعة' : detail.offlinePolicy === 'TEXT_ONLY' ? 'نص فقط' : 'مسموحة'}</span>
                  <button onClick={copyOffline} disabled={busy || !displayVersion || detail.offlinePolicy === 'BLOCKED'} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">تنزيل نسخة دون اتصال</button>
                  {canManage && <button onClick={revokeOffline} disabled={busy || !displayVersion} className="rounded border border-danger px-2 py-1 text-[10px] font-bold text-danger">إلغاء النسخ</button>}
                </div>
              </div>
              {offlineExports.length === 0 ? <p className="text-muted">لا توجد نسخ مسجلة.</p> : offlineExports.map((e) => (
                <div key={e.id} className="flex flex-wrap items-center gap-2 border-t border-line py-1">
                  <span>{e.userName || e.userId}</span>
                  <span className="text-muted">{e.exportedAt.slice(0, 16).replace('T', ' ')}</span>
                  {e.expiresAt && <span className="text-muted">تنتهي {e.expiresAt}</span>}
                  {e.revokedAt ? <span className="font-bold text-danger">ملغاة</span> : <span className="font-bold text-success">فعالة</span>}
                  {e.deviceId && <span className="text-muted">جهاز {e.deviceId}</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {busy && <div className="flex items-center justify-center gap-2 py-2 text-xs text-muted"><Loader2 className="h-4 w-4 animate-spin" />جارٍ التنفيذ…</div>}
        {!editable && canManage && detail.status === 'ACTIVE' && section === 'overview' && (
          <div className="flex items-center gap-2 rounded border border-info/30 bg-info-soft px-2 py-1.5 text-[11px] text-info">
            <AlertTriangle className="h-3.5 w-3.5" />المنشور غير قابل للتعديل — أي تغيير يفتح إصدارًا جديدًا ويطلب إعادة اطلاع من المشغلين.
          </div>
        )}
      </div>
    </Modal>
  );
};
