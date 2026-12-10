import React, { useEffect, useState } from 'react';
import { AuthService, type SupportAccessContext } from '../services/domains/auth/AuthService';

/**
 * Persistent, non-dismissible warning shown while a platform staff member is
 * operating this installation through a support-access token.
 */
export const SupportAccessBanner: React.FC<{ onEnd: () => void }> = ({ onEnd }) => {
  const [ctx, setCtx] = useState<SupportAccessContext | null>(() => AuthService.getSupportAccessContext());
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => {
      const current = AuthService.getSupportAccessContext(); // ends the session itself when expired
      setCtx((prev) => {
        if (prev && !current) onEnd();
        return current;
      });
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [onEnd]);

  if (!ctx) return null;
  const remaining = Math.max(0, Math.floor((Date.parse(ctx.expiresAt) - now) / 1000));
  const mm = String(Math.floor(remaining / 60)).padStart(2, '0');
  const ss = String(remaining % 60).padStart(2, '0');

  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-[10000] flex flex-wrap items-center justify-center gap-3 bg-amber-500 px-4 py-1.5 text-xs font-bold text-black shadow"
    >
      <span>
        جلسة دعم فني: {ctx.staffName || ctx.staffId} يعمل الآن بحساب «{ctx.username || ctx.tenantUserId}» — تنتهي خلال {mm}:{ss}
      </span>
      <button
        type="button"
        className="rounded bg-black/80 px-2 py-0.5 text-white"
        onClick={() => {
          AuthService.endSupportAccess('LOGOUT');
          setCtx(null);
          onEnd();
        }}
      >
        إنهاء جلسة الدعم
      </button>
    </div>
  );
};
