import React, { useEffect, useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { AuthService } from '../../services/domains/auth/AuthService';
import { useToast } from '../ui/Toast';
import type { User } from '../../types';
import { PasswordChangeStep } from './PasswordChangeStep';
import { SecurityKeyStep } from './SecurityKeyStep';

interface ForcePasswordChangeModalProps {
  user: User;
  onSuccess: (updatedUser: User) => void;
}

export const ForcePasswordChangeModal: React.FC<ForcePasswordChangeModalProps> = ({ user, onSuccess }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  const currentPasswordRef = useRef<HTMLInputElement>(null);
  const securityKeyRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [step, setStep] = useState<'password' | 'security-key'>(
    user.mustChangePassword ? 'password' : 'security-key'
  );
  const [currentPassword, setCurrentPassword] = useState('');
  const [fullName, setFullName] = useState(user.fullName);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [securityKey, setSecurityKey] = useState('');
  const [confirmSecurityKey, setConfirmSecurityKey] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    currentPasswordRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = Array.from(dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ));
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previousFocus?.focus();
    };
  }, []);

  useEffect(() => {
    if (step === 'security-key') securityKeyRef.current?.focus();
  }, [step]);

  const hasMinLength = newPassword.length >= 8;
  const hasLetters = /[a-zA-Z\u0600-\u06FF]/.test(newPassword);
  const hasNumbers = /[0-9]/.test(newPassword);
  const isNotDefault = newPassword !== 'admin123';
  const passwordsMatch = newPassword === confirmPassword && newPassword.length > 0;
  const isFullNameValid = fullName.trim().length >= 2 && fullName.trim().length <= 100;
  const isValid = isFullNameValid && hasMinLength && hasLetters && hasNumbers && isNotDefault && passwordsMatch;
  const normalizedSecurityKey = securityKey.trim();
  const securityKeyLengthValid = normalizedSecurityKey.length >= 8 && normalizedSecurityKey.length <= 12;
  const securityKeysMatch = normalizedSecurityKey === confirmSecurityKey.trim() && normalizedSecurityKey.length > 0;
  const isSecurityKeyValid = securityKeyLengthValid && securityKeysMatch;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (step === 'security-key') {
      if (!securityKeyLengthValid) {
        setError('يجب أن يتكون مفتاح الأمان من 8 إلى 12 حرفًا.');
        return;
      }
      if (!securityKeysMatch) {
        setError('تأكيد مفتاح الأمان غير مطابق.');
        return;
      }

      setLoading(true);
      try {
        await new AuthService().setOwnSecurityKeyAsync(user.id, normalizedSecurityKey);
        const securedUser: User = {
          ...user,
          fullName: fullName.trim(),
          mustChangePassword: false,
          securityKeySetupRequired: false,
        };
        AuthService.setCurrentUser(securedUser);
        toast.success('تم إنشاء مفتاح الأمان وحفظه بصورة آمنة.');
        onSuccess(securedUser);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'فشل إنشاء مفتاح الأمان');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!isFullNameValid) {
      setError('يجب أن يتكون الاسم المعروض من حرفين إلى 100 حرف.');
      return;
    }

    if (!isValid) {
      setError('يرجى استيفاء جميع شروط كلمة المرور وتطابق التأكيد.');
      return;
    }

    setLoading(true);
    try {
      const authService = new AuthService();
      const savedFullName = fullName.trim();
      await authService.changeOwnPasswordAsync(user.id, currentPassword, newPassword, savedFullName, true);
      toast.success('تم تغيير كلمة المرور. أكمل الآن إنشاء مفتاح الأمان.');
      const updatedUser: User = {
        ...user,
        fullName: savedFullName,
        mustChangePassword: true,
        securityKeySetupRequired: true,
      };
      AuthService.setCurrentUser(updatedUser);
      setStep('security-key');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'فشل تغيير كلمة المرور');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] bg-primary/80 backdrop-blur-md flex items-center justify-center p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="force-password-title" aria-describedby="force-password-description" className="bg-surface border border-warning dark:border-warning/60 rounded-2xl shadow-2xl max-w-md w-full max-h-[92vh] overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
        <div className="bg-gradient-to-r from-warning to-warning px-6 py-5 text-white flex items-center gap-3">
          <div className="p-2.5 bg-surface/20 rounded-xl backdrop-blur-sm">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h2 id="force-password-title" className="text-lg font-bold">
              {step === 'password' ? 'تغيير كلمة المرور الافتراضية' : 'إنشاء مفتاح الأمان'}
            </h2>
            <p id="force-password-description" className="text-xs text-warning">
              {step === 'password' ? 'الخطوة 1 من 2 · تأمين حساب المدير' : 'الخطوة 2 من 2 · أضف طريقة دخول آمنة بديلة'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4" aria-busy={loading}>
          {step === 'password' ? (
            <PasswordChangeStep
              fullName={fullName}
              onFullNameChange={setFullName}
              currentPassword={currentPassword}
              onCurrentPasswordChange={setCurrentPassword}
              currentPasswordRef={currentPasswordRef}
              showCurrent={showCurrent}
              onToggleCurrent={() => setShowCurrent((shown) => !shown)}
              newPassword={newPassword}
              onNewPasswordChange={setNewPassword}
              showNew={showNew}
              onToggleNew={() => setShowNew((shown) => !shown)}
              confirmPassword={confirmPassword}
              onConfirmPasswordChange={setConfirmPassword}
              hasMinLength={hasMinLength}
              hasLetters={hasLetters}
              hasNumbers={hasNumbers}
              isNotDefault={isNotDefault}
              passwordsMatch={passwordsMatch}
              isValid={isValid}
              error={error}
              loading={loading}
            />
          ) : (
            <SecurityKeyStep
              securityKey={securityKey}
              onSecurityKeyChange={setSecurityKey}
              securityKeyRef={securityKeyRef}
              confirmSecurityKey={confirmSecurityKey}
              onConfirmSecurityKeyChange={setConfirmSecurityKey}
              securityKeyLengthValid={securityKeyLengthValid}
              isSecurityKeyValid={isSecurityKeyValid}
              loading={loading}
            />
          )}
        </form>
      </div>
    </div>
  );
};
