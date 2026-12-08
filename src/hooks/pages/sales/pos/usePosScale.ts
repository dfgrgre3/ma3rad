import { useCallback, useMemo } from 'react';
import type { Product } from '../../../../types';
import type { CartItem, Toast } from '../../../../types/pos';
import { IntegrationHubService } from '../../../../services/shared/IntegrationHubService';
import { parseScaleBarcode } from '../../../../utils/scaleBarcode';

interface Options {
  cart: CartItem[];
  addToCart: (product: Product, requestedBaseQty?: number) => void;
  updateCartQuantity: (index: number, value: number) => void;
  lookupProduct: (term: string) => Product | null;
  notify: (message: string, type?: Toast['type']) => void;
}

const KG_FACTOR: Record<string, number> = { KG: 1, G: 0.001 };

/** Electronic-scale actions for the POS: read weight into the last line, and scale-label barcodes. */
export const usePosScale = ({ cart, addToCart, updateCartQuantity, lookupProduct, notify }: Options) => {
  const hub = useMemo(() => new IntegrationHubService(), []);
  const config = hub.getScaleConfig();
  const bridgeAvailable = typeof window !== 'undefined' && Boolean((window as any).ceramisys?.scale?.read);
  const scaleEnabled = config.enabled && bridgeAvailable;

  /** Reads a stable weight and applies it to the last cart line (must be sold by KG or G). */
  const readIntoLastLine = useCallback(async () => {
    const index = cart.length - 1;
    const line = cart[index];
    if (!line) { notify('أضف الصنف المراد وزنه إلى السلة أولًا.', 'warning'); return; }
    const factor = KG_FACTOR[String(line.soldBy).toUpperCase()];
    if (!factor) { notify('وحدة بيع هذا الصنف ليست كيلو أو جرام؛ لا يمكن تطبيق الوزن.', 'warning'); return; }
    notify('جارٍ قراءة الميزان…', 'info');
    const res = await hub.readScaleWeight();
    if (!res.ok) { notify(res.error, 'error'); return; }
    if (!(res.weightKg > 0)) { notify('الميزان فارغ — ضع الصنف على الميزان.', 'warning'); return; }
    updateCartQuantity(index, Math.round((res.weightKg / factor) * 1000) / 1000);
    notify(`تم تطبيق الوزن: ${res.weightKg} كجم`, 'success');
  }, [cart, hub, notify, updateCartQuantity]);

  /**
   * Handles a scale-label barcode (weight-embedded EAN-13). Returns true when the
   * term was consumed (added or reported), false when it is not a scale label.
   */
  const handleScaleBarcode = useCallback((term: string): boolean => {
    if (!config.barcodeEnabled) return false;
    const parsed = parseScaleBarcode(term, 'weight');
    if (!parsed) return false;
    const product = lookupProduct(parsed.plu) || lookupProduct(parsed.plu.padStart(6, '0'));
    if (!product) { notify(`لا يوجد صنف برقم الميزان (PLU) ${parsed.plu}.`, 'error'); return true; }
    if ((product.baseUnit || '').toUpperCase() !== 'KG') {
      notify(`وحدة الأساس للصنف ${product.name} ليست كيلوجرام؛ لا يمكن استخدام ملصق الميزان.`, 'error');
      return true;
    }
    addToCart(product, parsed.value);
    notify(`تمت إضافة ${product.name} — ${parsed.value} كجم`, 'success');
    return true;
  }, [addToCart, config.barcodeEnabled, lookupProduct, notify]);

  return { scaleEnabled, readIntoLastLine, handleScaleBarcode };
};
