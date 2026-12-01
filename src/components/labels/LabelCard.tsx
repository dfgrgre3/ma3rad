import React from 'react';
import { code128Svg } from '../../utils/labels/code128';
import type { LabelPayload, LoadUnitTree } from '../../services/domains/inventory/PackagingService';

const UNIT_LABEL: Record<string, string> = {
  CARTON: 'كرتونة', BOX: 'علبة', BAG: 'كيس', DRUM: 'برميل', CRATE: 'صندوق', PALLET: 'بالتة', OTHER: 'أخرى',
};

/** Real Code 128 / GS1-128 barcode rendered from the encoder's modules (no external font). */
export const Barcode128: React.FC<{ text: string; gs1?: boolean; height?: number; moduleWidth?: number }> = ({ text, gs1, height = 60, moduleWidth = 2 }) => {
  let svg = '';
  try { svg = code128Svg(text, { gs1, height, moduleWidth }); } catch { svg = ''; }
  // The SVG is built only from numeric module widths by our encoder; `text` never reaches the markup.
  return svg
    ? <div className="mx-auto max-w-full [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
    : <div className="text-center text-xs text-danger">تعذر توليد الباركود</div>;
};

const contentsOf = (unit: LoadUnitTree): string => {
  const totals = new Map<string, number>();
  const walk = (u: LoadUnitTree) => {
    if (u.productName && u.qty > 0) totals.set(u.productName, (totals.get(u.productName) || 0) + u.qty);
    u.children.forEach(walk);
  };
  walk(unit);
  const parts = [...totals.entries()].map(([name, qty]) => `${name} × ${Math.round(qty * 1000) / 1000}`);
  return unit.children.length ? `${unit.children.length} وحدة: ${parts.join(' ، ')}` : parts.join(' ، ');
};

export const LabelCard: React.FC<{ payload: LabelPayload }> = ({ payload }) => {
  const { unit, template } = payload;
  const f = new Set<string>(template.fields);
  const rows: Array<[string, string | null]> = [];
  const add = (key: string, label: string, value: string | number | null | undefined) => {
    if (f.has(key) && value !== null && value !== undefined && value !== '') rows.push([label, String(value)]);
  };
  add('product', 'الصنف', unit.productName);
  add('sku', 'الكود', unit.productSku);
  add('gtin', 'GTIN', unit.gtin);
  add('qty', 'الكمية', unit.qty > 0 ? unit.qty : null);
  add('lot', 'التشغيلة', unit.lotRef);
  add('productionDate', 'إنتاج', unit.productionDate);
  add('expiryDate', 'انتهاء', unit.expiryDate);
  add('weight', 'الوزن القائم', unit.grossWeightKg > 0 ? `${unit.grossWeightKg} كجم` : null);
  add('unitType', 'النوع', UNIT_LABEL[unit.unitType]);
  add('warehouse', 'المخزن', unit.warehouseName);
  add('source', 'المصدر', unit.sourceRef);
  add('parent', 'ضمن', unit.parentCode);
  add('createdAt', 'التاريخ', unit.createdAt?.slice(0, 10));
  add('contents', 'المحتويات', unit.isContainer || !unit.productName ? contentsOf(unit) : null);
  const small = template.heightMm <= 50;

  return (
    <div
      className="label-card box-border overflow-hidden border border-black bg-white p-[2mm] text-black"
      style={{ width: `${template.widthMm}mm`, height: `${template.heightMm}mm`, pageBreakAfter: 'always', breakAfter: 'page' }}
      dir="rtl"
    >
      <div className="flex h-full flex-col justify-between">
        <div className={small ? 'space-y-0 text-[7pt] leading-tight' : 'space-y-0.5 text-[9pt] leading-snug'}>
          <div className="font-bold">{unit.code}</div>
          {rows.map(([label, value]) => (
            <div key={label} className="flex gap-1"><span className="shrink-0" style={{ color: "#444" }}>{label}:</span><span className="break-words font-semibold">{value}</span></div>
          ))}
        </div>
        <div>
          <Barcode128 text={payload.barcodeText} gs1={payload.gs1} height={small ? 34 : 70} moduleWidth={small ? 1 : 2} />
          <div className="text-center font-mono text-[7pt] tracking-wider">{payload.humanReadable}</div>
        </div>
      </div>
    </div>
  );
};

/** Print area for N copies of a label. Scoped CSS hides the rest of the app and sets the page size. */
export const LabelPrintArea: React.FC<{ payload: LabelPayload; copies: number }> = ({ payload, copies }) => (
  <>
    <style>{`
      @media screen { .label-print-area { display: none; } }
      @media print {
        @page { size: ${payload.template.widthMm}mm ${payload.template.heightMm}mm; margin: 0; }
        body:has(.label-print-area) * { visibility: hidden !important; }
        .label-print-area, .label-print-area * { visibility: visible !important; }
        .label-print-area { position: absolute; inset: 0; display: block; }
        .label-print-area .label-card { border: none !important; }
      }
    `}</style>
    <div className="label-print-area" aria-hidden="true">
      {Array.from({ length: copies }, (_, i) => <LabelCard key={i} payload={payload} />)}
    </div>
  </>
);
