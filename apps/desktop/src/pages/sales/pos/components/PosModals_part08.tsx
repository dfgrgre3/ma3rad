import React from 'react';
import { usePosActivityCopy } from '../../../../hooks/pages/sales/pos/usePosActivityCopy';

export const PinLoginModal: React.FC<{
  onConfirm: (pin: string) => Promise<boolean>;
  onClose: () => void;
}> = ({ onConfirm, onClose }) => {
  const copy = usePosActivityCopy();
  const [pin, setPin] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async () => {
    if (!pin.trim()) { setError(copy.pinRequired); return; }
    setLoading(true); setError(null);
    const ok = await onConfirm(pin.trim());
    setLoading(false);
    if (!ok) setError(copy.pinInvalid);
    else setPin('');
  };

  return (
    <div className="fixed inset-0 bg-primary/50 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-surface p-6 rounded-3xl border border-line shadow-2xl max-w-xs w-full space-y-4">
        <h3 className="text-lg font-black text-ink text-center">{copy.switchUserLabel}</h3>
        <p className="text-xs text-muted text-center">{copy.pinHint}</p>
        <input
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          placeholder="••••"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submit(); }}
          className="w-full px-3 py-2 bg-surface rounded-xl border border-line text-center text-2xl tracking-widest text-ink focus:outline-none focus:border-primary"
          autoFocus
        />
        {error && <p className="text-xs text-danger text-center">{error}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button onClick={onClose} className="py-2.5 bg-surface-sunken hover:bg-surface-sunken text-ink font-bold rounded-xl text-xs">{copy.cancelLabel}</button>
          <button onClick={submit} disabled={loading} className="py-2.5 bg-primary hover:bg-primary text-white font-bold rounded-xl text-xs disabled:opacity-50">{loading ? '...' : copy.confirmLabel}</button>
        </div>
      </div>
    </div>
  );
};
