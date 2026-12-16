import type { RoutedRestaurantMenuService } from '../../../services/domains/restaurant/restaurantMenuLanOps';
import React, { useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, Upload } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { parseSpreadsheetBuffer } from '../../../services/infrastructure/data/SpreadsheetImportService';
import type {
  MenuImportResult, MenuImportRow, RestaurantMenuService,
} from '../../../services/domains/restaurant/RestaurantMenuService';

type FieldKey = keyof MenuImportRow;

/** Accepted header names (Arabic / English) for each import column. */
const HEADER_ALIASES: Record<FieldKey, string[]> = {
  sku: ['sku', 'الكود', 'كود', 'كود المنتج'],
  barcode: ['barcode', 'الباركود', 'باركود'],
  name: ['name', 'product', 'اسم المنتج', 'المنتج', 'الاسم', 'الصنف'],
  category: ['category', 'التصنيف', 'الفئة', 'تصنيف'],
  price: ['price', 'سعر البيع', 'السعر'],
  description: ['description', 'الوصف'],
  station: ['station', 'محطة التحضير', 'المحطة'],
  available: ['available', 'متاح', 'حالة التوفر', 'التوفر'],
  branches: ['branches', 'الفروع', 'فروع الظهور', 'الفروع التي يظهر فيها'],
  branchPrices: ['branch prices', 'branchprices', 'أسعار الفروع', 'سعر الفروع'],
};

const TEMPLATE_HEADERS = ['SKU', 'اسم المنتج', 'التصنيف', 'سعر البيع', 'الوصف', 'محطة التحضير', 'متاح', 'الفروع', 'أسعار الفروع'];

const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();

function toBool(v: unknown): boolean | null {
  const t = norm(v);
  if (!t) return null;
  if (['1', 'true', 'yes', 'نعم', 'متاح', 'نشط'].includes(t)) return true;
  if (['0', 'false', 'no', 'لا', 'غير متاح', 'موقوف'].includes(t)) return false;
  return null;
}

function mapRows(records: Record<string, unknown>[]): MenuImportRow[] {
  return records.map((rec) => {
    const byKey = new Map(Object.entries(rec).map(([k, v]) => [norm(k), v]));
    const get = (f: FieldKey) => {
      for (const alias of HEADER_ALIASES[f]) {
        if (byKey.has(norm(alias))) return byKey.get(norm(alias));
      }
      return undefined;
    };
    const text = (f: FieldKey) => { const v = get(f); return v == null || String(v).trim() === '' ? undefined : String(v).trim(); };
    const priceRaw = get('price');
    const price = priceRaw == null || String(priceRaw).trim() === '' ? null : Number(String(priceRaw).replace(/,/g, ''));
    return {
      sku: text('sku'), barcode: text('barcode'), name: text('name'), category: text('category'),
      price, description: text('description'), station: text('station'), available: toBool(get('available')),
      branches: text('branches'), branchPrices: text('branchPrices'),
    };
  });
}

interface Props {
  open: boolean;
  onClose: () => void;
  service: RoutedRestaurantMenuService;
  onDone: () => void;
}

export const MenuImportModal: React.FC<Props> = ({ open, onClose, service, onDone }) => {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<MenuImportRow[]>([]);
  const [preview, setPreview] = useState<MenuImportResult[]>([]);
  const [busy, setBusy] = useState(false);

  const reset = () => { setFileName(''); setRows([]); setPreview([]); if (fileRef.current) fileRef.current.value = ''; };
  const close = () => { reset(); onClose(); };

  const downloadTemplate = () => {
    const ws = XLSX.utils.aoa_to_sheet([
      TEMPLATE_HEADERS,
      ['LATTE-01', 'لاتيه', 'قهوة ساخنة', 45, 'قهوة مع حليب مبخر', 'محطة القهوة', 'نعم', 'الفرع الرئيسي؛ فرع المعادي', 'فرع المعادي=50'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'المنيو');
    XLSX.writeFile(wb, 'menu-import-template.xlsx');
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const parsed = parseSpreadsheetBuffer(await file.arrayBuffer(), file.name);
      const sheet = parsed.sheets[0];
      if (!sheet || sheet.rows.length === 0) throw new Error('الملف لا يحتوي بيانات.');
      const mapped = mapRows(sheet.rows);
      if (mapped.length === 0) throw new Error('لم يتم التعرف على أعمدة الملف. استخدم النموذج (SKU أو اسم المنتج على الأقل).');
      setFileName(file.name);
      setRows(mapped);
      setPreview(await service.importMenuItems(mapped, { dryRun: true }));
    } catch (e: any) {
      reset();
      toast.error('تعذرت قراءة الملف', e?.message);
    } finally {
      setBusy(false);
    }
  };

  const valid = preview.filter((r) => r.action !== 'ERROR').length;
  const failed = preview.length - valid;

  const confirm = async () => {
    setBusy(true);
    try {
      // Import only rows that passed validation (preview index === row index, so line numbers match the file).
      const okRows = rows.filter((_, i) => preview[i]?.action !== 'ERROR');
      const result = await service.importMenuItems(okRows);
      const errs = result.filter((r) => r.action === 'ERROR').length;
      toast.success(`تم الاستيراد: ${result.length - errs} صنف${errs ? ` — فشل ${errs}` : ''}`);
      onDone();
      close();
    } catch (e: any) {
      toast.error('تعذر الاستيراد', e?.message);
    } finally {
      setBusy(false);
    }
  };

  const label = { CREATE: 'جديد', UPDATE: 'تحديث', ERROR: 'خطأ' } as const;
  const tone = { CREATE: 'text-success', UPDATE: 'text-accent-text', ERROR: 'text-danger' } as const;

  return (
    <Modal open={open} onClose={close} title="استيراد المنيو من Excel" size="lg"
      footer={<>
        <Button variant="secondary" onClick={close}>إلغاء</Button>
        <Button variant="primary" loading={busy} disabled={valid === 0} onClick={confirm}>استيراد {valid} صنف</Button>
      </>}>
      <div className="space-y-3">
        <p className="text-sm text-[var(--cerami-muted)]">
          كل صف يجب أن يطابق منتجًا موجودًا في المخزون (بالـ SKU أو الباركود أو الاسم). المنتج المربوط بالمنيو يُحدَّث، وغير المربوط يُضاف.
          التصنيفات الجديدة تُنشأ تلقائيًا. الأعمدة: SKU، اسم المنتج، التصنيف، سعر البيع، الوصف، محطة التحضير، متاح، الفروع، أسعار الفروع.
        </p>
        <p className="text-xs text-[var(--cerami-muted)]">
          «الفروع»: أسماء الفروع مفصولة بـ «؛» أو «كل الفروع» — تستبدل قائمة الفروع الحالية للصنف (الفرع المالك يبقى دائمًا). «أسعار الفروع»: بصيغة «اسم الفرع=السعر» مفصولة بـ «؛»،
          والسعر الفارغ يزيل سعر الفرع الخاص. يجب أن يكون الفرع ظاهرًا للصنف. الخلية الفارغة تترك الوضع الحالي كما هو، والأصناف ذات الأحجام تُضبط أسعار فروعها من نموذج الصنف.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" leadingIcon={<Download size={15} />} onClick={downloadTemplate}>تنزيل النموذج</Button>
          <Button variant="primary" leadingIcon={<Upload size={15} />} loading={busy} onClick={() => fileRef.current?.click()}>اختيار ملف</Button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={(e) => void onFile(e.target.files?.[0])} />
          {fileName && <span className="text-xs">{fileName}</span>}
        </div>

        {preview.length > 0 && (
          <>
            <div className="text-sm">
              <b className="text-success">{valid}</b> صالح · <b className={failed ? 'text-danger' : ''}>{failed}</b> بأخطاء (لن تُستورد)
            </div>
            <div className="max-h-72 overflow-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-[var(--cerami-surface-2)]">
                  <tr><th className="p-2 text-start">سطر</th><th className="p-2 text-start">المنتج</th><th className="p-2 text-start">الإجراء</th><th className="p-2 text-start">ملاحظات</th></tr>
                </thead>
                <tbody>
                  {preview.map((r) => (
                    <tr key={r.line} className="border-t">
                      <td className="p-2">{r.line}</td>
                      <td className="p-2">{r.name}</td>
                      <td className={`p-2 font-bold ${tone[r.action]}`}>{label[r.action]}</td>
                      <td className="p-2 text-xs">{r.message ?? ''}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};
