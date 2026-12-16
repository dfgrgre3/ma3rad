/**
 * Helpers for the approval gate's standard error message:
 * «العملية تتطلب موافقة. تم تسجيل طلب الموافقة (apr_xxxxxxxx).»
 */
export function extractApprovalId(message?: string | null): string {
  const match = String(message ?? '').match(/apr_[a-z0-9]+/i);
  return match ? match[0] : '';
}

export function isApprovalRequiredError(message?: string | null): boolean {
  const text = String(message ?? '');
  return text.includes('تتطلب موافقة') || /apr_[a-z0-9]+/i.test(text);
}
