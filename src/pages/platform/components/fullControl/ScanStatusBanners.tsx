import React from 'react';
import type { FullScanProgress, FullScanResult } from '../../../../services/domains/platform/FullCatalogScannerService';

interface Props {
  scanning: boolean;
  scanProgress: FullScanProgress | null;
  lastScan: FullScanResult | null;
  showLivePreview: boolean;
}

export const ScanStatusBanners: React.FC<Props> = ({ scanning, scanProgress, lastScan, showLivePreview }) => (
  <>
          {scanning && scanProgress?.phase === 'page' && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-[11px] font-semibold text-primary">
              جارٍ فحص: {scanProgress.route} — تم اكتشاف {scanProgress.current} من {scanProgress.total} صفحة
            </div>
          )}

          {lastScan && (lastScan.warnings?.length || lastScan.positionalIds) ? (
            <details className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-[11px] text-ink-secondary">
              <summary className="cursor-pointer font-bold text-warning">
                تفاصيل آخر مسح شامل: {lastScan.warnings?.length ?? 0} صفحة بحاجة لمراجعة
                {lastScan.positionalIds ? ` · ${lastScan.positionalIds} عنصرًا بمعرّف موضعي هش` : ''}
              </summary>
              <ul className="mt-2 space-y-1">
                {(lastScan.warnings ?? []).map((w) => (
                  <li key={`${w.route}-${w.reason}`} className="flex flex-wrap gap-2">
                    <span dir="ltr" className="font-mono">{w.route}</span>
                    <span className="font-semibold">
                      {w.reason === 'timeout' ? 'لم تستقر الصفحة قبل المهلة (قد تكون البيانات لم تُحمَّل)'
                        : w.reason === 'redirected' ? `أُعيد توجيهها${w.detail ? ` إلى ${w.detail}` : ''} (صلاحية أو ترخيص؟)`
                        : w.reason === 'empty' ? 'لم تُظهر عناصر (فارغة أو تحتاج بيانات)'
                        : 'تعذر مسحها'}
                    </span>
                  </li>
                ))}
              </ul>
              {lastScan.positionalIds ? (
                <p className="mt-2 text-muted">العناصر بلا id أو name أو data-control-id تُعرَّف بترتيبها في الصفحة، وقد تنتقل تعديلاتها إلى عنصر آخر إذا تغيّر التخطيط. أضف data-control-id للعناصر المهمة.</p>
              ) : null}
            </details>
          ) : null}

          {showLivePreview && (
            <div className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-[11px] font-semibold text-success">
              وضع المعاينة الحية مفعل — التغييرات تُطبق فوراً على الواجهة
            </div>
          )}
  </>
);
