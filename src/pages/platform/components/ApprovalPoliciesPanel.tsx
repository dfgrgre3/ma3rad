import React, { useCallback, useEffect, useState } from 'react';
import { centralPlatformClient } from '../../../services/domains/platform/CentralPlatformClient';
import { useToast } from '../../../components/ui/Toast';
import { inputClass } from './PlatformUI';

type Policy = Awaited<ReturnType<typeof centralPlatformClient.listApprovalPolicies>>[number];

const LABELS: Record<string, string> = {
  LICENSE_REVOKE: 'إلغاء ترخيص',
  DEVICE_REVOKE: 'إلغاء جهاز',
  TENANT_SUSPEND: 'إيقاف أو إلغاء عميل',
  API_KEY_ROTATE: 'تدوير مفتاح API',
  PAGE_CONTROLS_RESTORE: 'استعادة إعدادات الصفحات',
  DEVICE_LOCK: 'قفل أجهزة العميل',
  TENANT_USER_DELETE: 'حذف مستخدم عميل',
};
const MODES: Array<{ value: Policy['mode']; label: string }> = [
  { value: 'DIRECT', label: 'تنفيذ مباشر' },
  { value: 'APPROVAL', label: 'يتطلب موافقة' },
  { value: 'DISABLED', label: 'معطّلة' },
];

/** Per-operation approval policy (central): direct, approval-gated, or disabled. */
export const ApprovalPoliciesPanel: React.FC<{ canEdit: boolean }> = ({ canEdit }) => {
  const toast = useToast();
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setPolicies(await centralPlatformClient.listApprovalPolicies()); } catch { setPolicies([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const change = async (p: Policy, patch: Partial<Policy>) => {
    setBusy(p.operationCode);
    try {
      await centralPlatformClient.setApprovalPolicy(p.operationCode, {
        mode: patch.mode ?? p.mode,
        allowSelfApproval: patch.allowSelfApproval ?? p.allowSelfApproval,
        expiresAfterHours: patch.expiresAfterHours ?? p.expiresAfterHours,
        minApprovals: patch.minApprovals ?? p.minApprovals,
      });
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ السياسة.');
    } finally { setBusy(null); }
  };

  if (policies.length === 0) return null;
  return (
    <div className="space-y-2 rounded-lg border border-line-strong bg-primary/60 p-3 text-xs">
      <div className="font-bold">سياسات الموافقة على العمليات الحساسة</div>
      <p className="text-muted">
        الموافقة تُستخدم مرة واحدة، لنفس العملية والهدف، وتنتهي بعد المدة المحددة من لحظة اعتمادها. من يطلب لا يوافق على طلبه ما لم يُسمح بذلك.
      </p>
      {policies.map((p) => (
        <div key={p.operationCode} className="flex flex-wrap items-center gap-3">
          <span className="min-w-32 font-semibold">{LABELS[p.operationCode] || p.operationCode}</span>
          <select
            className={`${inputClass} max-w-[160px]`}
            disabled={!canEdit || busy === p.operationCode}
            value={p.mode}
            onChange={(e) => void change(p, { mode: e.target.value as Policy['mode'] })}
          >
            {MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
          <label className="flex items-center gap-1">
            <input
              type="checkbox"
              disabled={!canEdit || busy === p.operationCode}
              checked={p.allowSelfApproval}
              onChange={(e) => void change(p, { allowSelfApproval: e.target.checked })}
            />
            السماح بالموافقة الذاتية
          </label>
          <label className="flex items-center gap-1">
            عدد المعتمدين
            <select
              className={`${inputClass} w-16`}
              disabled={!canEdit || busy === p.operationCode}
              value={p.minApprovals}
              onChange={(e) => void change(p, { minApprovals: Number(e.target.value) })}
            >
              {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <span className="text-muted">صلاحية الموافقة: {p.expiresAfterHours} ساعة</span>
        </div>
      ))}
    </div>
  );
};
