import React, { useState } from 'react';
import type { User } from '../../../types';
import { AuthService } from '../../../services/domains/auth/AuthService';

/** Collapsible entry for a platform-issued support-access token. */
export const SupportAccessEntry: React.FC<{ onSuccess: (user: User) => void }> = ({ onSuccess }) => {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const user = await AuthService.loginWithSupportToken(token);
      setToken('');
      onSuccess(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر الدخول برمز الدعم.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 text-xs">
      <button type="button" className="underline text-[var(--win-text-muted)]" onClick={() => setOpen((v) => !v)}>
        دخول موظف الدعم برمز المنصة
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          <textarea
            dir="ltr"
            rows={3}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="الصق رمز الدعم هنا"
            className="w-full rounded border border-[var(--win-border,#ccc)] bg-transparent p-2 font-mono text-[11px]"
          />
          {error && <p className="font-semibold text-red-600">{error}</p>}
          <button
            type="button"
            disabled={busy || !token.trim()}
            onClick={() => void submit()}
            className="rounded bg-amber-500 px-3 py-1 font-bold text-black disabled:opacity-50"
          >
            {busy ? 'جارٍ التحقق...' : 'دخول بالرمز'}
          </button>
        </div>
      )}
    </div>
  );
};
