import { useEffect, useState } from 'react';
import {
  FullCatalogScannerService,
  onFullScanProgress,
  type FullScanProgress,
  type FullScanResult,
} from '../../../../../services/domains/platform/FullCatalogScannerService';
import {
  PlatformControlOverridesService,
  type PageControlConfig,
} from '../../../../../services/domains/platform/PlatformControlOverridesService';

interface ToastApi {
  success: (message: string) => void;
  error: (message: string) => void;
  warning: (message: string) => void;
}

interface Options {
  scopeTenantId: string;
  setPages: (pages: PageControlConfig[]) => void;
  discoverAndPublish: () => Promise<{ ok: boolean; count?: number }>;
  toast: ToastApi;
}

/** Full-catalog scan + live UI discovery, merged into the editable page configs. */
export function useFullCatalogScan({ scopeTenantId, setPages, discoverAndPublish, toast }: Options) {
  const [scanProgress, setScanProgress] = useState<FullScanProgress | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lastScan, setLastScan] = useState<FullScanResult | null>(null);

  useEffect(() => {
    return onFullScanProgress((progress) => {
      setScanProgress(progress);
      if (progress.phase === 'done' || progress.phase === 'error') setScanning(false);
    });
  }, []);

  const mergeOrReload = async (mergedMessage: (merged: number) => string) => {
    const { merged, configs } = await PlatformControlOverridesService.mergeDiscoveredIntoPageConfigs(scopeTenantId);
    if (merged > 0) {
      setPages(configs);
      toast.success(mergedMessage(merged));
    } else {
      void PlatformControlOverridesService.fetchPageConfigsFromServer(scopeTenantId).then((pages) => {
        if (pages?.length) setPages(pages);
      });
    }
  };

  const handleFullScan = async () => {
    setScanning(true);
    setScanProgress({ phase: 'start' });
    const result = await FullCatalogScannerService.scan(scopeTenantId);
    setScanning(false);
    setLastScan(result);
    if (result.ok) {
      toast.success(`تم مسح ${result.pages} صفحة واكتشاف ${result.controls} عنصراً وإرسالها للسيرفر`);
      if (result.warnings?.length) {
        toast.warning(`${result.warnings.length} صفحة قد يكون اكتشافها ناقصًا — راجع تفاصيل المسح أسفل الأزرار`);
      }
      await mergeOrReload((merged) => `تمت إضافة ${merged} عنصراً جديداً لمحرر التحكم — يمكنك تعديلها الآن مباشرة`);
    } else {
      toast.error(result.error === 'scan-already-running' ? 'المسح يعمل بالفعل' : 'تعذر إكمال المسح الشامل');
    }
  };

  const handleDiscover = async () => {
    const result = await discoverAndPublish();
    if (result.ok) {
      toast.success(`تم اكتشاف ${result.count} عنصراً من الواجهة وإرسالها للسيرفر`);
      await mergeOrReload((merged) => `أضيف ${merged} عنصراً جديداً لمحرر التحكم — جاهز للتعديل`);
    } else {
      toast.error('تعذر إرسال الاكتشاف للسيرفر — تحقق من الاتصال');
    }
  };

  return { scanProgress, scanning, lastScan, handleFullScan, handleDiscover };
}
