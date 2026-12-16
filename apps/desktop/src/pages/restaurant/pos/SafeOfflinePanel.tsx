import React, { useCallback, useEffect, useState } from 'react';
import { useToast } from '../../../components/ui/Toast';
import { Button } from '../../../components/ui/Button';
import {
  dismissSafeOfflineConflict, flushSafeOfflineQueue, getSafeOfflineQueue, type SafeOfflineItem,
} from '../../../services/domains/lan/safeOfflineQueue';

/** Small status strip for safe offline operations, appended to the POS page. */
export const SafeOfflinePanel: React.FC = () => {
  const toast = useToast();
  const [items, setItems] = useState<SafeOfflineItem[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => setItems(getSafeOfflineQueue()), []);
  useEffect(() => {
    load();
    window.addEventListener('restaurant-safe-offline-changed', load);
    return () => window.removeEventListener('restaurant-safe-offline-changed', load);
  }, [load]);

  const retry = async () => {
    setBusy(true);
    try {
      await flushSafeOfflineQueue();
      load();
      toast.success('تمت إعادة محاولة إرسال العمليات المعلّقة');
    } catch (e) { toast.error('تعذر الإرسال', e instanceof Error ? e.message : undefined); }
    finally { setBusy(false); }
  };

  const pending = items.filter((i) => i.status === 'PENDING');
  const conflicts = items.filter((i) => i.status === 'CONFLICT');
  if (items.length === 0) return null;

  return (
    <div className="rounded-lg border border-warning-soft bg-warning-soft/30 p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-bold">عمليات معلّقة بدون اتصال: {pending.length}</span>
        {conflicts.length > 0 && <span className="font-bold text-danger">تعارضات: {conflicts.length}</span>}
        <Button size="sm" variant="secondary" disabled={busy || pending.length === 0} onClick={retry}>إعادة المحاولة</Button>
      </div>
      <div className="mt-2 space-y-1">
        {items.map((i) => (
          <div key={i.key} className="flex items-center justify-between gap-2">
            <span className="truncate" dir="ltr">{i.op} — {i.offlineNumber}</span>
            <span className={i.status === 'PENDING' ? 'text-warning' : 'text-danger'}>
              {i.status === 'PENDING' ? 'في الانتظار' : (i.message ?? 'تعارض')}
            </span>
            {i.status === 'CONFLICT' && <Button size="sm" variant="ghost" onClick={() => { dismissSafeOfflineConflict(i.key); load(); }}>تجاهل</Button>}
          </div>
        ))}
      </div>
    </div>
  );
};
