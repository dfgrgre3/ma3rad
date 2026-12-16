import type { PlatformAdminApiCore } from './core';

/**
 * Client side of the central approval gate. A gated operation answers 428
 * ("APPROVAL_REQUIRED") until an approved, unused request for exactly that
 * operation + target exists. This helper retries with such a request when one
 * is already approved, and otherwise offers to file one.
 */
export type GatedOpType = 'LICENSE_REVOKE' | 'DEVICE_REVOKE' | 'TENANT_SUSPEND' | 'API_KEY_ROTATE' | 'PAGE_CONTROLS_RESTORE' | 'DEVICE_LOCK' | 'TENANT_USER_DELETE';

export class ApprovalRequestedError extends Error {
  constructor(public readonly approvalId: string | null) {
    super('هذه العملية تتطلب موافقة. تم إرسال طلب الموافقة؛ أعد المحاولة بعد اعتماده من مسؤول آخر.');
    this.name = 'ApprovalRequestedError';
  }
}

export function isApprovalRequired(error: unknown): boolean {
  const e = error as { status?: number; message?: string } | null;
  return Boolean(e && (e.status === 428 || /APPROVAL_REQUIRED/.test(String(e.message || ''))));
}

const LABELS: Record<GatedOpType, string> = {
  LICENSE_REVOKE: 'إلغاء ترخيص',
  DEVICE_REVOKE: 'إلغاء جهاز',
  TENANT_SUSPEND: 'إيقاف/إلغاء عميل',
  API_KEY_ROTATE: 'تدوير مفتاح API',
  PAGE_CONTROLS_RESTORE: 'استعادة إعدادات الصفحات',
  DEVICE_LOCK: 'قفل أجهزة العميل',
  TENANT_USER_DELETE: 'حذف مستخدم عميل',
};

export async function runWithApproval<T>(
  core: PlatformAdminApiCore,
  op: { opType: GatedOpType; targetId: string },
  exec: (approvalId?: string) => Promise<T>,
  confirmRequest: (message: string) => boolean = (m) => (typeof window !== 'undefined' ? window.confirm(m) : false),
): Promise<T> {
  try {
    return await exec();
  } catch (error) {
    if (!isApprovalRequired(error)) throw error;

    // 1) Reuse an already approved request, newest first, until one is accepted.
    const approved = await core
      .request<any[]>({ path: '/api/v1/admin/operations/approvals?status=APPROVED', method: 'GET' })
      .catch(() => [] as any[]);
    const candidates = (Array.isArray(approved) ? approved : [])
      .filter((a) => a.opType === op.opType && String(a.opPayload?.targetId ?? '') === op.targetId)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    for (const candidate of candidates) {
      try {
        return await exec(candidate.id);
      } catch {
        /* belongs to someone else, used, or expired – try the next one */
      }
    }

    // 2) None usable: offer to file a request.
    if (!confirmRequest(`${LABELS[op.opType]} يتطلب موافقة مسؤول آخر. هل تريد إرسال طلب موافقة الآن؟`)) throw error;
    const created = await core.request<any>({
      path: '/api/v1/admin/operations/approvals',
      method: 'POST',
      body: { opType: op.opType, opPayload: { targetId: op.targetId } },
    });
    throw new ApprovalRequestedError(created?.id ?? null);
  }
}
