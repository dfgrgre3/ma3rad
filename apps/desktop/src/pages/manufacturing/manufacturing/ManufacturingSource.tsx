import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { ManufacturingData, ManufacturingLoadState } from './manufacturingShared';

/**
 * يعرض محتوى القسم فقط إذا كانت كل مصادر بياناته محمّلة بنجاح في آخر تحميل.
 * عند فشل أحدها نعرض «غير متاح» بدل أصفار أو قيم افتراضية مضللة.
 *
 * متوافق خلفيًا: الصفحات التي لا تمرر loadState تعمل كما هي.
 */
export const SourceGate: React.FC<{
  loadState?: ManufacturingLoadState;
  sources: Array<keyof ManufacturingData>;
  children: React.ReactNode;
  /** نص بديل مخصص بدل الرسالة الافتراضية. */
  fallback?: React.ReactNode;
  compact?: boolean;
}> = ({ loadState, sources, children, fallback, compact = false }) => {
  if (!loadState) return <>{children}</>;
  const failed = sources.filter((source) => loadState.sources[source] !== 'ok');
  if (failed.length === 0) return <>{children}</>;
  if (fallback !== undefined) return <>{fallback}</>;

  const labels = failed
    .map((source) => loadState.issues.find((issue) => issue.key === source)?.label)
    .filter((label): label is string => Boolean(label));
  const stale = failed.some((source) => loadState.sources[source] === 'stale');

  return (
    <div
      role="status"
      className={`flex items-center gap-2 rounded-xl border border-warning/40 bg-warning-soft text-warning ${compact ? 'px-2 py-1 text-[11px]' : 'p-3 text-xs'}`}
    >
      <AlertTriangle className="h-4 w-4 shrink-0" />
      <span className="font-bold">
        {stale ? 'تُعرض بيانات قديمة لهذا القسم' : 'بيانات هذا القسم غير متاحة الآن'}
        {labels.length > 0 ? ` (${labels.join('، ')})` : ''}
      </span>
    </div>
  );
};
