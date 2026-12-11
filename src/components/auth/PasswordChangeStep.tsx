import React from 'react';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Lock } from 'lucide-react';

interface PasswordChangeStepProps {
  fullName: string;
  onFullNameChange: (value: string) => void;
  currentPassword: string;
  onCurrentPasswordChange: (value: string) => void;
  currentPasswordRef: React.RefObject<HTMLInputElement>;
  showCurrent: boolean;
  onToggleCurrent: () => void;
  newPassword: string;
  onNewPasswordChange: (value: string) => void;
  showNew: boolean;
  onToggleNew: () => void;
  confirmPassword: string;
  onConfirmPasswordChange: (value: string) => void;
  hasMinLength: boolean;
  hasLetters: boolean;
  hasNumbers: boolean;
  isNotDefault: boolean;
  passwordsMatch: boolean;
  isValid: boolean;
  error: string | null;
  loading: boolean;
}

export const PasswordChangeStep: React.FC<PasswordChangeStepProps> = ({
  fullName,
  onFullNameChange,
  currentPassword,
  onCurrentPasswordChange,
  currentPasswordRef,
  showCurrent,
  onToggleCurrent,
  newPassword,
  onNewPasswordChange,
  showNew,
  onToggleNew,
  confirmPassword,
  onConfirmPasswordChange,
  hasMinLength,
  hasLetters,
  hasNumbers,
  isNotDefault,
  passwordsMatch,
  isValid,
  error,
  loading,
}) => (
  <>
    <div className="p-3 bg-warning-soft dark:bg-warning/30 border border-warning-border dark:border-warning/40 rounded-xl text-xs text-warning leading-relaxed">
      تم رصد استخدام كلمة المرور الافتراضية (<strong>admin123</strong>) لحساب المدير. يرجى تعيين كلمة مرور قوية لمتابعة العمل على البرنامج.
    </div>

    <div>
      <label htmlFor="display-name" className="block text-xs font-bold text-ink mb-1.5">
        الاسم المعروض
      </label>
      <input
        id="display-name"
        type="text"
        required
        minLength={2}
        maxLength={100}
        value={fullName}
        onChange={(event) => onFullNameChange(event.target.value)}
        placeholder="أدخل الاسم المعروض"
        className="w-full px-3.5 py-2.5 text-sm bg-surface-muted border border-line-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-warning"
      />
    </div>

    {error && (
      <div role="alert" aria-live="assertive" className="p-3 bg-danger-soft dark:bg-danger/30 border border-danger-border dark:border-danger/40 rounded-xl text-xs text-danger flex items-center gap-2">
        <AlertCircle className="w-4 h-4 shrink-0" />
        <span>{error}</span>
      </div>
    )}

    <div>
      <label htmlFor="current-password" className="block text-xs font-bold text-ink mb-1.5">
        كلمة المرور الحالية (الافتراضية: admin123)
      </label>
      <div className="relative">
        <input
          ref={currentPasswordRef}
          id="current-password"
          type={showCurrent ? 'text' : 'password'}
          required
          value={currentPassword}
          onChange={(event) => onCurrentPasswordChange(event.target.value)}
          placeholder="أدخل كلمة المرور الحالية"
          className="w-full px-3.5 py-2.5 text-sm bg-surface-muted border border-line-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-warning pl-10"
        />
        <button
          type="button"
          onClick={onToggleCurrent}
          aria-label={showCurrent ? 'إخفاء كلمة المرور الحالية' : 'إظهار كلمة المرور الحالية'}
          aria-pressed={showCurrent}
          className="absolute left-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning dark:hover:text-white"
        >
          {showCurrent ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>

    <div>
      <label htmlFor="new-password" className="block text-xs font-bold text-ink mb-1.5">
        كلمة المرور الجديدة
      </label>
      <div className="relative">
        <input
          id="new-password"
          type={showNew ? 'text' : 'password'}
          required
          value={newPassword}
          onChange={(event) => onNewPasswordChange(event.target.value)}
          placeholder="أدخل كلمة مرور قوية"
          className="w-full px-3.5 py-2.5 text-sm bg-surface-muted border border-line-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-warning pl-10"
        />
        <button
          type="button"
          onClick={onToggleNew}
          aria-label={showNew ? 'إخفاء كلمة المرور الجديدة' : 'إظهار كلمة المرور الجديدة'}
          aria-pressed={showNew}
          className="absolute left-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-muted hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning dark:hover:text-white"
        >
          {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>

    <div>
      <label htmlFor="confirm-password" className="block text-xs font-bold text-ink mb-1.5">
        تأكيد كلمة المرور الجديدة
      </label>
      <input
        id="confirm-password"
        type="password"
        required
        value={confirmPassword}
        onChange={(event) => onConfirmPasswordChange(event.target.value)}
        placeholder="أعد إدخال كلمة المرور"
        className="w-full px-3.5 py-2.5 text-sm bg-surface-muted border border-line-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-warning"
      />
    </div>

    <div className="space-y-1.5 pt-1 text-xs">
      <div className={`flex items-center gap-2 ${hasMinLength ? 'text-success dark:text-success' : 'text-muted'}`}>
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>8 أحرف أو أكثر</span>
      </div>
      <div className={`flex items-center gap-2 ${hasLetters && hasNumbers ? 'text-success dark:text-success' : 'text-muted'}`}>
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>تحتوي على حروف وأرقام معاً</span>
      </div>
      <div className={`flex items-center gap-2 ${isNotDefault ? 'text-success dark:text-success' : 'text-muted'}`}>
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>تختلف عن كلمة المرور الافتراضية القديمة</span>
      </div>
      <div className={`flex items-center gap-2 ${passwordsMatch ? 'text-success dark:text-success' : 'text-muted'}`}>
        <CheckCircle2 className="w-3.5 h-3.5" />
        <span>تطابق كلمتي المرور</span>
      </div>
    </div>

    <div className="pt-3">
      <button
        type="submit"
        disabled={!isValid || loading}
        className="w-full py-3 bg-warning hover:bg-warning disabled:opacity-50 text-white rounded-xl font-bold text-sm shadow-md transition flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning focus-visible:ring-offset-2"
      >
        <Lock className="w-4 h-4" />
        <span aria-live="polite">{loading ? 'جاري الحفظ...' : 'حفظ كلمة المرور وتأمين النظام'}</span>
      </button>
    </div>
  </>
);

export default PasswordChangeStep;
