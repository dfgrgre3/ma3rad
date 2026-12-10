import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { PlatformControlOverridesService } from '../../../services/domains/platform/PlatformControlOverridesService';

type Version = Awaited<ReturnType<typeof PlatformControlOverridesService.listPageVersions>>[number];
type Preview = NonNullable<Awaited<ReturnType<typeof PlatformControlOverridesService.previewPageVersion>>>;

const REASONS: Record<string, string> = { SAVE: 'قبل حفظ', RESET: 'قبل إعادة ضبط', PRE_RESTORE: 'قبل استعادة' };

/** Central version history for one control scope: preview the diff, then restore. */
export const PageVersionsPanel: React.FC<{
  scopeTenantId: string;
  /** Called after a successful restore so the editor can reload from the server. */
  onRestored: () => void;
}> = ({ scopeTenantId, onRestored }) => {
  const [versions, setVersions] = useState<Version[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setVersions(await PlatformControlOverridesService.listPageVersions(scopeTenantId));
    setLoading(false);
  }, [scopeTenantId]);

  useEffect(() => { setSelected(null); setPreview(null); setMessage(null); void load(); }, [load]);

  const choose = async (id: string) => {
    setSelected(id);
    setPreview(null);
    setPreview(await PlatformControlOverridesService.previewPageVersion(scopeTenantId, id));
  };

  const restore = async () => {
    if (!selected) return;
    if (!window.confirm('سيتم استبدال الإعدادات الحالية بهذه النسخة وبثّها للأجهزة فورًا (يمكن التراجع عن الاستعادة). متابعة؟')) return;
    setBusy(true);
    const ok = await PlatformControlOverridesService.restorePageVersion(scopeTenantId, selected);
    setBusy(false);
    setMessage(ok ? 'تمت الاستعادة.' : 'تعذرت الاستعادة.');
    if (ok) { setSelected(null); setPreview(null); await load(); onRestored(); }
  };

  return (
    <div className="space-y-2 rounded-lg border border-line-strong bg-primary/60 p-3 text-xs">
      <div className="flex items-center justify-between">
        <span className="font-bold">سجل الإصدارات المركزي ({versions.length})</span>
        <Button size="sm" variant="secondary" disabled={loading} onClick={() => void load()}>تحديث</Button>
      </div>
      {message && <p className="font-semibold text-primary">{message}</p>}
      {versions.length === 0 ? (
        <p className="text-muted">لا توجد إصدارات سابقة بعد. تُحفظ نسخة تلقائيًا قبل كل حفظ أو إعادة ضبط.</p>
      ) : (
        <ul className="max-h-48 space-y-1 overflow-y-auto">
          {versions.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                onClick={() => void choose(v.id)}
                className={`w-full rounded border px-2 py-1 text-right ${selected === v.id ? 'border-primary bg-primary/10' : 'border-line-strong'}`}
              >
                {new Date(v.createdAt).toLocaleString('ar-SA')} — {REASONS[v.reason] || v.reason} — {v.pageCount} صفحة
              </button>
            </li>
          ))}
        </ul>
      )}
      {selected && (
        <div className="space-y-1 rounded border border-line-strong p-2">
          {!preview ? <p className="text-muted">جارٍ حساب الفروقات...</p> : preview.unchanged ? (
            <p className="text-muted">هذه النسخة مطابقة للإعدادات الحالية.</p>
          ) : (
            <>
              <p className="font-bold">عند الاستعادة:</p>
              {preview.willAdd.length > 0 && <p className="text-success">ستُضاف: {preview.willAdd.join('، ')}</p>}
              {preview.willChange.length > 0 && (
                <div className="text-warning">
                  <p>ستتغير:</p>
                  <ul className="mr-3 list-disc">
                    {preview.willChange.map((route) => (
                      <li key={route}>{route}{preview.changedFields?.[route]?.length ? ` — ${preview.changedFields[route].join('، ')}` : ''}</li>
                    ))}
                  </ul>
                </div>
              )}
              {preview.willRemove.length > 0 && <p className="text-danger">ستُحذف: {preview.willRemove.join('، ')}</p>}
            </>
          )}
          <Button size="sm" disabled={busy || !preview || preview.unchanged} onClick={() => void restore()}>
            {busy ? 'جارٍ الاستعادة...' : 'استعادة هذه النسخة'}
          </Button>
        </div>
      )}
    </div>
  );
};
