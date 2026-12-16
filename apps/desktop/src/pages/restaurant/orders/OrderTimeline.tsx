import React, { useMemo } from 'react';
import { Clock3, AlertTriangle, Ban, CheckCircle2, CircleDot } from 'lucide-react';

export interface OrderAuditEntry { id: string; userName: string; action: string; createdAt: string; details: string | null }

interface TimelineStep {
  id: string;
  at: number;
  action: string;
  actor: string;
  /** Minutes the order waited at the previous stage before this step happened. */
  waitedMin: number | null;
  reason: string | null;
  delayReason: string | null;
  kind: 'normal' | 'cancel' | 'done' | 'delay';
  late: boolean;
}

/** SQLite timestamps are UTC without a zone marker. */
function parseTs(iso: string): number {
  const ts = Date.parse(iso.includes('T') || iso.endsWith('Z') ? iso : `${iso.replace(' ', 'T')}Z`);
  return Number.isFinite(ts) ? ts : NaN;
}

function fmtDuration(min: number): string {
  if (min < 1) return 'أقل من دقيقة';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return h ? `${h} س ${String(m).padStart(2, '0')} د` : `${m} د`;
}

function extractReason(details: string | null): string | null {
  if (!details) return null;
  try {
    const v = JSON.parse(details) as Record<string, unknown>;
    const r = v.reason ?? v.cancelReason ?? v.note ?? v.notes;
    return typeof r === 'string' && r.trim() ? r.trim() : null;
  } catch { return null; }
}

const isCancel = (a: string) => /إلغاء|ألغي|void|cancel/i.test(a);
const isDone = (a: string) => /تحصيل|فوتر|فاتورة|تسليم|تقديم|bill|paid/i.test(a);
const isDelayNote = (a: string) => a.includes('سبب تأخير');

export function buildTimeline(
  createdAt: string, createdBy: string | null | undefined, audit: OrderAuditEntry[], lateAfterMin: number,
): TimelineStep[] {
  const ordered = [...audit]
    .map((a) => ({ a, ts: parseTs(a.createdAt) }))
    .filter((x) => Number.isFinite(x.ts))
    .sort((x, y) => x.ts - y.ts);

  const steps: TimelineStep[] = [];
  const start = parseTs(createdAt);
  const hasCreate = ordered.some((x) => /إنشاء|إضافة طلب|create/i.test(x.a.action));
  if (Number.isFinite(start) && !hasCreate) {
    steps.push({ id: 'created', at: start, action: 'إنشاء الطلب', actor: createdBy ?? '—', waitedMin: null, reason: null, delayReason: null, kind: 'normal', late: false });
  }
  for (const { a, ts } of ordered) {
    if (isDelayNote(a.action)) {
      const prev = steps[steps.length - 1];
      const reason = extractReason(a.details);
      if (prev && !prev.delayReason) { prev.delayReason = reason; continue; }
      steps.push({ id: a.id, at: ts, action: a.action, actor: a.userName, waitedMin: null, reason, delayReason: null, kind: 'delay', late: false });
      continue;
    }
    steps.push({
      id: a.id, at: ts, action: a.action, actor: a.userName, waitedMin: null, reason: extractReason(a.details), delayReason: null,
      kind: isCancel(a.action) ? 'cancel' : isDone(a.action) ? 'done' : 'normal', late: false,
    });
  }
  steps.sort((x, y) => x.at - y.at);
  steps.forEach((s, i) => {
    if (i === 0) return;
    s.waitedMin = Math.max(0, (s.at - steps[i - 1].at) / 60000);
    // The wait belongs to the *previous* stage — flag it there.
    if (s.waitedMin > lateAfterMin) steps[i - 1].late = true;
  });
  return steps;
}

export const OrderTimeline: React.FC<{
  createdAt: string;
  createdBy?: string | null;
  audit: OrderAuditEntry[];
  /** Order still in progress → show the running wait of the last stage. */
  open: boolean;
  lateAfterMin?: number;
  onLogDelay?: () => void;
}> = ({ createdAt, createdBy, audit, open, lateAfterMin = 15, onLogDelay }) => {
  const steps = useMemo(() => buildTimeline(createdAt, createdBy, audit, lateAfterMin), [createdAt, createdBy, audit, lateAfterMin]);
  const now = Date.now();
  const last = steps[steps.length - 1];
  const runningMin = open && last ? Math.max(0, (now - last.at) / 60000) : 0;
  const totalMin = steps.length ? ((open ? now : last.at) - steps[0].at) / 60000 : 0;
  const runningLate = open && runningMin > lateAfterMin;

  return (
    <div className="text-sm">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div className="font-bold">الجدول الزمني للطلب</div>
        <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs">إجمالي المدة: {fmtDuration(totalMin)}</span>
        {open && onLogDelay && (
          <button type="button" onClick={onLogDelay} className="ms-auto rounded-lg border px-2 py-1 text-xs hover:bg-surface-muted">
            تسجيل سبب تأخير
          </button>
        )}
      </div>
      {steps.length === 0 ? (
        <div className="text-xs text-[var(--cerami-muted)]">لا توجد أحداث مسجلة لهذا الطلب.</div>
      ) : (
        <ol className="relative space-y-3 border-s-2 border-line ps-4">
          {steps.map((s, i) => {
            const Icon = s.kind === 'cancel' ? Ban : s.kind === 'done' ? CheckCircle2 : s.late ? AlertTriangle : CircleDot;
            const tone = s.kind === 'cancel' ? 'text-danger' : s.kind === 'done' ? 'text-success' : s.late ? 'text-warning' : 'text-accent-text';
            const isLast = i === steps.length - 1;
            return (
              <li key={s.id} className="relative">
                <span className={`absolute -start-[25px] top-0.5 rounded-full bg-white ${tone}`}><Icon size={16} /></span>
                <div className="flex flex-wrap items-baseline gap-x-2">
                  <b className={s.kind === 'cancel' ? 'text-danger' : ''}>{s.action}</b>
                  <span className="text-xs text-[var(--cerami-muted)]">بواسطة {s.actor || '—'}</span>
                  <span className="text-xs text-[var(--cerami-muted)]">
                    {new Date(s.at).toLocaleString('ar-EG', { dateStyle: 'short', timeStyle: 'short' })}
                  </span>
                  {s.waitedMin != null && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5 text-[11px]">
                      <Clock3 size={10} /> بعد {fmtDuration(s.waitedMin)}
                    </span>
                  )}
                </div>
                {s.reason && (
                  <div className={`mt-0.5 text-xs ${s.kind === 'cancel' ? 'text-danger' : 'text-[var(--cerami-muted)]'}`}>
                    {s.kind === 'cancel' ? 'سبب الإلغاء: ' : 'ملاحظة: '}{s.reason}
                  </div>
                )}
                {s.late && (
                  <div className="mt-0.5 text-xs text-warning">
                    ⚠ طال انتظار هذه المرحلة (أكثر من {lateAfterMin} د){s.delayReason ? ` — السبب: ${s.delayReason}` : ' — لم يُسجَّل سبب'}
                  </div>
                )}
                {!s.late && s.delayReason && <div className="mt-0.5 text-xs text-warning">سبب التأخير: {s.delayReason}</div>}
                {isLast && open && (
                  <div className={`mt-0.5 text-xs ${runningLate ? 'text-warning font-semibold' : 'text-[var(--cerami-muted)]'}`}>
                    في هذه المرحلة منذ {fmtDuration(runningMin)}{runningLate ? ' — متأخر' : ''}
                    {runningLate && !s.delayReason && onLogDelay && <> · <button type="button" className="underline" onClick={onLogDelay}>سجّل السبب</button></>}
                    {runningLate && s.delayReason && ` — السبب: ${s.delayReason}`}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};
