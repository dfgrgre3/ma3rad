import React, { useEffect, useState } from 'react';
import { centralPlatformClient } from '../../../services/domains/platform/CentralPlatformClient';
import type { PlatformTenantUser } from '../../../services/domains/platform/platformTypes';
import type {
  CentralRemoteSession,
  CentralSupportAccessToken,
} from '../../../services/domains/platform/PlatformAdminApiClient/adminExtras';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { formatDateTime, inputClass } from '../components/PlatformUI';

/**
 * Issues a short-lived, single-use support-access token for a tenant user.
 * Requires an active remote-access session (customer-approved support ticket).
 */
export const SupportAccessModal: React.FC<{
  user: PlatformTenantUser | null;
  onClose: () => void;
}> = ({ user, onClose }) => {
  const toast = useToast();
  const [sessions, setSessions] = useState<CentralRemoteSession[]>([]);
  const [sessionId, setSessionId] = useState('');
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState(15);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<CentralSupportAccessToken | null>(null);

  useEffect(() => {
    if (!user) return;
    setIssued(null);
    setReason('');
    setSessionId('');
    setLoading(true);
    centralPlatformClient
      .listActiveRemoteSessions(user.tenantId)
      .then((rows) => {
        setSessions(rows);
        if (rows[0]) setSessionId(rows[0].id);
      })
      .catch((err) => toast.error(err instanceof Error ? err.message : 'تعذر جلب جلسات الوصول عن بُعد.'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  if (!user) return null;

  const issue = async () => {
    setBusy(true);
    try {
      setIssued(
        await centralPlatformClient.issueSupportAccessToken(user.tenantId, user.id, {
          remoteSessionId: sessionId,
          reason: reason.trim(),
          durationMinutes: minutes,
        }),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر إصدار رمز الدعم.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={`دخول دعم فني بحساب: ${user.fullName}`}>
      <div className="space-y-3 text-xs">
        {issued ? (
          <>
            <p className="font-semibold text-ink">
              رمز لمرة واحدة، ينتهي {formatDateTime(issued.expiresAt)}. الصقه في شاشة دخول نسخة العميل (رابط «دخول موظف الدعم برمز المنصة»).
              تم تسجيل الإصدار في سجل التدقيق.
            </p>
            <textarea readOnly dir="ltr" rows={5} value={issued.token} className={`${inputClass} font-mono text-[11px]`} />
            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(issued.token);
                  toast.success('تم نسخ الرمز.');
                }}
              >
                نسخ
              </Button>
              <Button size="sm" onClick={onClose}>إغلاق</Button>
            </div>
          </>
        ) : (
          <>
            {loading ? (
              <p className="text-muted">جاري التحميل...</p>
            ) : sessions.length === 0 ? (
              <p className="font-semibold text-danger">
                لا توجد جلسة وصول عن بُعد نشطة لك على هذا العميل. افتح تذكرة دعم، واحصل على موافقة العميل، وابدأ جلسة وصول عن بُعد أولاً.
              </p>
            ) : (
              <>
                <label className="block">
                  <span className="mb-1 block font-bold text-ink">جلسة الوصول عن بُعد</span>
                  <select className={inputClass} value={sessionId} onChange={(e) => setSessionId(e.target.value)}>
                    {sessions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.ticketId} — حتى {formatDateTime(s.expiresAt)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1 block font-bold text-ink">سبب الدخول (إلزامي، 5 أحرف فأكثر)</span>
                  <input className={inputClass} value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
                <label className="block">
                  <span className="mb-1 block font-bold text-ink">مدة الرمز (دقيقة، حتى 30)</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    className={inputClass}
                    value={minutes}
                    onChange={(e) => setMinutes(Math.max(1, Math.min(30, Number(e.target.value) || 15)))}
                  />
                </label>
              </>
            )}
            <div className="flex justify-end gap-2 border-t border-line-strong pt-3">
              <Button size="sm" variant="secondary" onClick={onClose}>إلغاء</Button>
              <Button size="sm" disabled={busy || !sessionId || reason.trim().length < 5} onClick={() => void issue()}>
                إصدار الرمز
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
