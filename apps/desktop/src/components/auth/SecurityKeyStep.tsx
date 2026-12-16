import React from 'react';
import { CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';

interface SecurityKeyStepProps {
  securityKey: string;
  onSecurityKeyChange: (value: string) => void;
  securityKeyRef: React.RefObject<HTMLInputElement>;
  confirmSecurityKey: string;
  onConfirmSecurityKeyChange: (value: string) => void;
  securityKeyLengthValid: boolean;
  isSecurityKeyValid: boolean;
  loading: boolean;
}

export const SecurityKeyStep: React.FC<SecurityKeyStepProps> = ({
  securityKey,
  onSecurityKeyChange,
  securityKeyRef,
  confirmSecurityKey,
  onConfirmSecurityKeyChange,
  securityKeyLengthValid,
  isSecurityKeyValid,
  loading,
}) => (
  <>
    <div className="flex items-start gap-3 rounded-xl border border-warning-border bg-warning-soft p-3 text-xs leading-relaxed text-warning dark:border-warning/50 dark:bg-warning/30 ">
      <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <p>أنشئ مفتاحًا سريًا من 8 إلى 12 حرفًا. سيُحفظ كتجزئة مشفّرة، ويمكن استخدامه لاحقًا بدل اسم المستخدم وكلمة المرور.</p>
    </div>

    <div>
      <label htmlFor="security-key" className="mb-1.5 block text-xs font-bold text-ink ">
        مفتاح الأمان
      </label>
      <input
        ref={securityKeyRef}
        id="security-key"
        type="password"
        autoComplete="new-password"
        maxLength={12}
        required
        value={securityKey}
        onChange={(event) => onSecurityKeyChange(event.target.value)}
        placeholder="أدخل مفتاحًا من 8 إلى 12 حرفًا"
        aria-describedby="security-key-guidance"
        className="w-full rounded-xl border border-line-strong bg-surface-muted px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-warning "
      />
    </div>

    <div>
      <label htmlFor="confirm-security-key" className="mb-1.5 block text-xs font-bold text-ink ">
        تأكيد مفتاح الأمان
      </label>
      <input
        id="confirm-security-key"
        type="password"
        autoComplete="new-password"
        maxLength={12}
        required
        value={confirmSecurityKey}
        onChange={(event) => onConfirmSecurityKeyChange(event.target.value)}
        placeholder="أعد إدخال مفتاح الأمان"
        className="w-full rounded-xl border border-line-strong bg-surface-muted px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-warning "
      />
    </div>
    <p id="security-key-guidance" className={`text-xs ${securityKeyLengthValid ? 'text-success dark:text-success' : 'text-muted dark:text-muted'}`}>
      <CheckCircle2 className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
      من 8 إلى 12 حرفًا
    </p>

    <div className="pt-2">
      <button
        type="submit"
        disabled={!isSecurityKeyValid || loading}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-warning py-3 text-sm font-bold text-white shadow-md transition hover:bg-warning disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning focus-visible:ring-offset-2"
      >
        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
        <span aria-live="polite">{loading ? 'جاري الحفظ...' : 'حفظ مفتاح الأمان ومتابعة العمل'}</span>
      </button>
    </div>
  </>
);

export default SecurityKeyStep;
