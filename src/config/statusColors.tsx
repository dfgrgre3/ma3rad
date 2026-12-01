/**
 * Unified status palette for the whole system (document detail page spec:
 * «ألوان الحالة موحدة في كل النظام»). Components should resolve a status key
 * through getStatusTone() instead of hardcoding badge colors per page.
 */
export type StatusTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent';

export interface StatusColor {
  tone: StatusTone;
  /** Tailwind classes for a soft badge (bg + text + border). */
  badge: string;
  /** Tailwind classes for a solid/dot indicator. */
  dot: string;
}

const TONES: Record<StatusTone, StatusColor> = {
  neutral: {
    tone: 'neutral',
    badge: 'bg-surface-sunken text-muted border-line',
    dot: 'bg-muted',
  },
  info: {
    tone: 'info',
    badge: 'bg-primary/10 text-primary border-primary/20',
    dot: 'bg-primary',
  },
  success: {
    tone: 'success',
    badge: 'bg-success-soft text-success border-success-border',
    dot: 'bg-success',
  },
  warning: {
    tone: 'warning',
    badge: 'bg-warning-soft text-warning border-warning-border',
    dot: 'bg-warning',
  },
  danger: {
    tone: 'danger',
    badge: 'bg-danger-soft text-danger border-danger-border',
    dot: 'bg-danger',
  },
  accent: {
    tone: 'accent',
    badge: 'bg-accent-soft text-primary border-accent-border',
    dot: 'bg-accent',
  },
};

/**
 * Canonical status → tone mapping. Keys are upper-cased before lookup so
 * callers can pass raw DB statuses ('PENDING', 'posted', ...).
 */
const STATUS_TONES: Record<string, StatusTone> = {
  // Generic document lifecycle
  DRAFT: 'neutral',
  PENDING: 'warning',
  PENDING_APPROVAL: 'warning',
  SUBMITTED: 'info',
  IN_REVIEW: 'info',
  CONFIRMED: 'info',
  APPROVED: 'success',
  ACCEPTED: 'success',
  POSTED: 'success',
  COMPLETED: 'success',
  DELIVERED: 'success',
  PAID: 'success',
  CLOSED: 'neutral',
  LOCKED: 'neutral',
  // In-progress family
  PROCESSING: 'info',
  IN_PROGRESS: 'info',
  IN_TRANSIT: 'info',
  PARTIAL: 'warning',
  PARTIALLY_PAID: 'warning',
  PARTIAL_DELIVERED: 'warning',
  READY: 'accent',
  SCHEDULED: 'info',
  // Problem family
  ON_HOLD: 'warning',
  BLOCKED: 'danger',
  REJECTED: 'danger',
  DECLINED: 'danger',
  FAILED: 'danger',
  CANCELLED: 'danger',
  CANCELED: 'danger',
  VOID: 'danger',
  VOIDED: 'danger',
  EXPIRED: 'neutral',
  // Quality / inventory
  INSPECTING: 'info',
  HOLD: 'warning',
  QUARANTINE: 'warning',
  RELEASED: 'success',
  SCRAPPED: 'danger',
  // Logistics
  LOADING: 'info',
  ARRIVED: 'success',
};

export function getStatusTone(status?: string | null): StatusColor {
  const key = (status || '').trim().toUpperCase();
  return TONES[STATUS_TONES[key] ?? 'neutral'];
}

/** Arabic label helper — callers keep their own label maps; this only colors. */
export function StatusBadge({ status, label }: { status?: string | null; label?: string }) {
  const colors = getStatusTone(status);
  return (
    <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-bold ${colors.badge}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${colors.dot}`} />
      {label || status || '—'}
    </span>
  );
}
