import React, { useEffect, useMemo, useRef, useState } from 'react';
import { approvalsDomain } from '../../services/domains/lan/routedDomains';
import { routeWrite, newOperationKey } from '../../services/domains/lan/LanClientService';
import type { CreateSaleDTO } from '../../types/sales/serviceTypes';
import { Plus, Trash2, Loader2, Save, Percent, Truck, Barcode } from 'lucide-react';
import { SalesService } from '../../services/domains/sales/SalesService';
import { AppConfigService } from '../../services/domains/config/AppConfigService';
import { SettingsService } from '../../services/domains/config/SettingsService';
import { ApprovalService } from '../../services/domains/approvals/ApprovalService';
import { AuthService } from '../../services/domains/auth/AuthService';
import { PermissionService } from '../../services/domains/auth/PermissionService';
import { InventoryService } from '../../services/domains/inventory/InventoryService';
import { useToast } from '../ui/Toast';
import { getProductUnitLabel } from '../../utils/products/productUnits';
import type { PaymentType } from '../../types';
import { round2 } from '../../services/domains/finance/financials';
import { evaluateManualDiscountPolicy } from '../../services/domains/sales/discountPolicy';
import { LoadErrorNotice, ModalShell } from './DailyModalShared';
import { useActivityElements } from '../../hooks/domains/config/useActivityUi';
import { useLists } from '../../hooks/domains/daily/useLists';
import { fmt, input, label } from './DailyModalUtils';
import { ProductPicker } from '../products/ProductPicker';

interface SaleLine {
  productId: string;
  quantityM2: string;
  unitPrice: string;
}

interface WarehouseProductStock {
  quantityM2: number;
  reservedM2: number;
}

const emptyLine = (): SaleLine => ({ productId: '', quantityM2: '', unitPrice: '' });

export const QuickSaleModal: React.FC<{ onClose: () => void; onSaved: () => void }> = ({ onClose, onSaved }) => {
  const toast = useToast();
  const el = useActivityElements('/daily/sales');
  const L = (id: string, fallback: string) => el[id]?.label ?? fallback;
  const { customers, products, warehouses, error: listsError } = useLists();
  const [customerId, setCustomerId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [paymentType, setPaymentType] = useState<PaymentType>('CASH');
  const [paidAmount, setPaidAmount] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [taxPercentage, setTaxPercentage] = useState(() => {
    try {
      const rate = Number(SettingsService.getSettings().defaultTaxPercentage ?? 0);
      return Number.isFinite(rate) ? String(rate) : '';
    } catch {
      return '';
    }
  });
  const [shippingCost, setShippingCost] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<SaleLine[]>([emptyLine()]);
  const [warehouseStock, setWarehouseStock] = useState<Record<string, WarehouseProductStock>>({});
  const [stockError, setStockError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!customerId && customers.length === 1) {
      setCustomerId(customers[0].id);
    }
  }, [customers, customerId]);

  useEffect(() => {
    if (!warehouseId && warehouses.length) {
      setWarehouseId(warehouses.find((w) => w.isDefault)?.id || warehouses[0].id);
    }
  }, [warehouses, warehouseId]);

  useEffect(() => {
    if (!warehouseId) {
      setWarehouseStock({});
      setStockError('');
      return;
    }

    try {
      const rows = new InventoryService().getWarehouseStock(warehouseId);
      setWarehouseStock(Object.fromEntries(rows.map((row) => [row.productId, {
        quantityM2: Number(row.quantityM2) || 0,
        reservedM2: Number(row.reservedM2) || 0,
      }])));
      setStockError('');
    } catch (e) {
      setWarehouseStock({});
      setStockError(e instanceof Error ? e.message : 'تعذر تحميل أرصدة المخزن');
    }
  }, [warehouseId]);

  const productOf = (id: string) => products.find((p) => p.id === id);
  const subtotal = useMemo(() => round2(lines.reduce((sum, line) => {
    return sum + round2((Number(line.quantityM2) || 0) * (Number(line.unitPrice) || 0));
  }, 0)), [lines]);
  const discount = Math.max(0, Number(discountAmount) || 0);
  const taxRate = Math.max(0, Number(taxPercentage) || 0);
  const tax = round2(Math.max(0, subtotal - discount) * taxRate / 100);
  const shipping = Math.max(0, Number(shippingCost) || 0);
  const total = round2(Math.max(0, subtotal - discount) + tax + shipping);
  const effectivePaid = paidAmount.trim() === '' ? (paymentType === 'CREDIT' ? 0 : total) : Number(paidAmount);
  const isPaidAmountValid = Number.isFinite(effectivePaid) && effectivePaid >= 0 && effectivePaid <= total;
  const remainingAmount = round2(total - (Number.isFinite(effectivePaid) ? effectivePaid : 0));

  const setLine = (index: number, patch: Partial<SaleLine>) => {
    setLines((prev) => prev.map((line, i) => i === index ? { ...line, ...patch } : line));
  };

  const chooseProduct = (index: number, productId: string) => {
    const product = productOf(productId);
    setLine(index, {
      productId,
      unitPrice: product ? String(product.sellingPriceM2) : '',
    });
  };

  const stockAfterSale = (productId: string) => {
    const stock = warehouseStock[productId];
    const available = Math.max(0, (stock?.quantityM2 || 0) - (stock?.reservedM2 || 0));
    const requested = lines
      .filter((line) => line.productId === productId)
      .reduce((sum, line) => sum + (Number(line.quantityM2) || 0), 0);
    return { available, remaining: round2(available - requested) };
  };

  const addBarcodeProduct = (value: string) => {
    const code = value.trim().toLocaleLowerCase();
    if (!code) return;
    const product = products.find((item) => item.barcode?.toLocaleLowerCase() === code || item.sku?.toLocaleLowerCase() === code);
    if (!product) { toast.error('لم يتم العثور على صنف بهذا الباركود أو الكود'); return; }
    const existingIndex = lines.findIndex((line) => line.productId === product.id);
    if (existingIndex >= 0) {
      setLine(existingIndex, { quantityM2: String((Number(lines[existingIndex].quantityM2) || 0) + 1) });
    } else {
      setLines((prev) => [...prev.filter((line, index) => index !== 0 || line.productId || line.quantityM2 || line.unitPrice), {
        productId: product.id, quantityM2: '1', unitPrice: String(product.sellingPriceM2),
      }]);
    }
  };

  const quickSaleKeyRef = useRef<string | null>(null);
  const save = async () => {
    if (saving) return;
    if (!customerId || !warehouseId) { toast.error('اختر العميل والمخزن'); return; }
    const entered = lines.filter((line) => line.productId || line.quantityM2.trim() || line.unitPrice.trim());
    if (!entered.length) { toast.error('أضف صنفًا واحدًا على الأقل'); return; }
    if (entered.some((line) => {
      const quantity = Number(line.quantityM2);
      const price = Number(line.unitPrice);
      return !line.productId || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(price) || price <= 0;
    })) {
      toast.error('أكمل الصنف والكمية والسعر لكل سطر، وتأكد أنها قيم أكبر من صفر');
      return;
    }
    if (!Number.isFinite(total) || total <= 0) { toast.error('إجمالي الفاتورة غير صحيح'); return; }
    if (discount > subtotal) { toast.error('الخصم لا يمكن أن يتجاوز قيمة الأصناف'); return; }
    let discountApprovalId: string | undefined;
    if (discount > 0) {
      const configuredThreshold = SettingsService.getSettings().discountApprovalThresholdPercent ?? 10;
      const threshold = AppConfigService.getPolicyNumber('sales.discountApprovalThreshold', configuredThreshold);
      const policy = evaluateManualDiscountPolicy({
        grossSubtotal: subtotal,
        totalDiscount: discount,
        thresholdPercent: threshold,
      });
      const discountPercent = policy.percent;
      if (policy.requiresApproval) {
        const actor = AuthService.getCurrentUser();
        if (!PermissionService.can(actor, 'ui.sales.invoices.approve')) {
          try {
            const approvalService = approvalsDomain.create();
            const existing = approvalService.findApprovedDiscountRequest(customerId, discount);
            if (existing) {
              discountApprovalId = existing.id;
            } else {
              const request = await approvalService.createRequest({
                requestType: 'DISCOUNT',
                title: `اعتماد خصم ${discountPercent.toFixed(1)}% على فاتورة بيع سريعة`,
                description: `العميل: ${customerId} — الخصم ${discount} من إجمالي ${subtotal} ج.م (الحد ${threshold}%).`,
                requestedValue: discount,
                currentValue: subtotal,
                priority: 'HIGH',
                referenceType: 'MANUAL',
                referenceId: customerId,
              });
              toast.error(`الخصم يتجاوز الحد (${threshold}%). أُرسل طلب اعتماد ${request.requestNumber}؛ أعد البيع بعد الاعتماد.`);
              return;
            }
          } catch (error: any) {
            toast.error(error?.message || 'الخصم يتجاوز الحد ويلزم اعتماد المسؤول');
            return;
          }
        }
      }
    }
    if (taxRate > 100) { toast.error('نسبة الضريبة يجب ألا تتجاوز 100٪'); return; }
    if (!Number.isFinite(effectivePaid) || effectivePaid < 0 || effectivePaid > total) {
      toast.error('المبلغ المدفوع يجب أن يكون بين صفر وإجمالي الفاتورة');
      return;
    }
    const valid = entered;
    setSaving(true);
    try {
      const saleDto: CreateSaleDTO = {
        customerId,
        warehouseId,
        items: valid.map((line) => {
          const product = productOf(line.productId);
          const qty = Number(line.quantityM2);
          const isGeneral = product?.productType === 'GENERAL';
          const boxes = isGeneral
            ? product?.baseUnit === 'BOX' ? qty : 0
            : product?.metersPerBox ? Math.ceil(qty / product.metersPerBox) : 0;
          return {
            productId: line.productId,
            soldBy: isGeneral ? product?.baseUnit || 'CUSTOM' : 'M2',
            quantityM2: qty,
            boxesCount: boxes,
            piecesCount: isGeneral ? product?.baseUnit === 'PIECE' ? qty : 0 : boxes * (product?.piecesPerBox || 0),
            unitPrice: Number(line.unitPrice),
          };
        }),
        paidAmount: effectivePaid,
        paymentType,
        discountAmount: discount,
        taxPercentage: taxRate,
        taxAmount: tax,
        shippingCost: shipping,
        notes: notes || undefined,
        discountApprovalId,
      };
      await routeWrite('sales.createInvoice', saleDto, () => new SalesService().createSale(saleDto), quickSaleKeyRef.current ??= newOperationKey());
      quickSaleKeyRef.current = null;
      toast.success('تم تسجيل فاتورة البيع');
      onSaved();
      onClose();
    } catch (e: any) {
      toast.error(e?.message || 'تعذر تسجيل فاتورة البيع');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'F2') {
        event.preventDefault();
        document.getElementById('sale-barcode')?.focus();
      } else if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
        event.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <ModalShell title={L('qs-title', 'بيع سريع')} subtitle={L('qs-subtitle', 'تسجيل فاتورة بيع مباشرة من صفحة مبيعات اليوم')} onClose={onClose} wide busy={saving}>
      <div className="space-y-4">
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); const input = event.currentTarget.elements.namedItem('barcode') as HTMLInputElement; addBarcodeProduct(input.value); input.value = ''; }}>
          <div className="relative flex-1"><Barcode className="absolute right-3 top-2.5 h-4 w-4 text-muted" /><input id="sale-barcode" name="barcode" autoComplete="off" placeholder={L('qs-barcode', 'امسح الباركود أو أدخل كود الصنف (F2)')} className={`${input} pr-9`} /></div>
          <button type="submit" className="rounded-lg bg-primary px-4 text-xs font-bold text-white">إضافة</button>
        </form>
        {listsError && <LoadErrorNotice message={listsError} />}
        {!listsError && customers.length === 0 && (
          <div role="status" className="rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-xs text-warning">
            لا يوجد عملاء نشطون. أضف عميلًا من إدارة العملاء أو تحقق من وجود عميل نقدي.
          </div>
        )}
        {!listsError && products.length === 0 && (
          <div role="status" className="rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-xs text-warning">
            لا توجد أصناف نشطة للاختيار. أضف صنفًا أو أعد تفعيل صنف من إدارة الأصناف.
          </div>
        )}
        {!listsError && warehouses.length === 0 && (
          <div role="status" className="rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-xs text-warning">
            لا توجد مخازن متاحة لحسابك. تحقق من صلاحيات الفروع والمخازن.
          </div>
        )}
        {stockError && (
          <div role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger">
            تعذر تحميل رصيد المخزن: {stockError} ستظل صلاحية الكمية تُراجع عند حفظ الفاتورة.
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="sale-customer" className={label}>{L('qs-customer', 'العميل')} *</label>
            <select id="sale-customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)} className={input} disabled={Boolean(listsError)}>
              <option value="">اختر {L('qs-customer', 'العميل')}</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.phone ? ` — ${c.phone}` : ''}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="sale-warehouse" className={label}>{L('qs-warehouse', 'المخزن')} *</label>
            <select id="sale-warehouse" value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={input} disabled={Boolean(listsError)}>
              <option value="">اختر {L('qs-warehouse', 'المخزن')}</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="sale-payment-type" className={label}>طريقة الدفع</label>
            <select id="sale-payment-type" value={paymentType} onChange={(e) => setPaymentType(e.target.value as PaymentType)} className={input}>
              <option value="CASH">نقدي</option>
              <option value="CREDIT">آجل</option>
              <option value="BANK_TRANSFER">تحويل بنكي</option>
              <option value="CARD">بطاقة</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-line p-3">
          <div><label htmlFor="sale-discount" className={label}><Percent className="inline h-3 w-3" /> {L('qs-discount', 'خصم الفاتورة')}</label><input id="sale-discount" type="number" min="0" step="0.01" value={discountAmount} onChange={(e) => setDiscountAmount(e.target.value)} className={input} placeholder="0.00" /></div>
          <div><label htmlFor="sale-tax" className={label}><Percent className="inline h-3 w-3" /> ضريبة %</label><input id="sale-tax" type="number" min="0" max="100" step="0.01" value={taxPercentage} onChange={(e) => setTaxPercentage(e.target.value)} className={input} placeholder="0" /></div>
          <div><label htmlFor="sale-shipping" className={label}><Truck className="inline h-3 w-3" /> مشال / نقل</label><input id="sale-shipping" type="number" min="0" step="0.01" value={shippingCost} onChange={(e) => setShippingCost(e.target.value)} className={input} placeholder="0.00" /></div>
        </div>

        <div className="rounded-xl border border-line overflow-hidden">
          <div className="px-3 py-2 bg-surface-muted flex items-center justify-between">
            <span className="text-xs font-bold text-ink">{L('qs-items', 'الأصناف')}</span>
            <button type="button" onClick={() => setLines((prev) => [...prev, emptyLine()])} className="flex items-center gap-1 text-[11px] font-bold text-primary">
              <Plus className="w-3.5 h-3.5" /> إضافة صنف
            </button>
          </div>
          <div className="divide-y divide-line-strong">
            {lines.map((line, index) => {
              const product = productOf(line.productId);
              const unit = product ? getProductUnitLabel(product) : 'م²';
              const stock = product ? stockAfterSale(product.id) : null;
              const productId = `sale-product-${index}`;
              const quantityId = `sale-qty-${index}`;
              const priceId = `sale-price-${index}`;
              return (
              <div key={index} className="p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <div className="sm:col-span-4">
                  <label htmlFor={productId} className={label}>{L('qs-item', 'الصنف')}</label>
                  {products.length > 0 ? (
                    <ProductPicker
                      id={productId}
                      value={line.productId}
                      selectedLabel={product?.name}
                      ariaLabel={`استعراض أصناف السطر ${index + 1}`}
                      onChange={(id) => chooseProduct(index, id)}
                      disabled={Boolean(listsError)}
                    />
                  ) : (
                    <div className="rounded-lg border border-dashed border-warning bg-warning-soft px-3 py-2 text-xs text-warning" role="status">
                      لا توجد أصناف نشطة متاحة. أضف صنفًا أو أعد تفعيله قبل تسجيل البيع.
                    </div>
                  )}
                  {product && warehouseId && (
                    <p className="mt-1 text-[11px] text-muted" aria-live="polite">
                      {stockError ? 'الرصيد غير متاح حاليًا' : (
                        <>المتاح: {fmt(stock?.available || 0)} {unit} · المتبقي بعد البيع: <span className={stock && stock.remaining < 0 ? 'font-bold text-danger' : ''}>{fmt(stock?.remaining || 0)} {unit}</span></>
                      )}
                    </p>
                  )}
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor={quantityId} className={label}>الكمية {unit}</label>
                  <input id={quantityId} type="number" min="0" step="0.01" value={line.quantityM2} onChange={(e) => setLine(index, { quantityM2: e.target.value })} className={input} disabled={products.length === 0 || Boolean(listsError)} />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor={priceId} className={label}>سعر {unit}</label>
                  <input id={priceId} type="number" min="0" step="0.01" value={line.unitPrice} onChange={(e) => setLine(index, { unitPrice: e.target.value })} className={input} disabled={products.length === 0 || Boolean(listsError)} />
                </div>
                <div className="sm:col-span-1 pb-2 text-xs font-bold text-ink-secondary" aria-label={`إجمالي السطر ${index + 1}`}>
                  <span className="block text-[10px] font-medium text-muted">المجموع</span>
                  {fmt(round2((Number(line.quantityM2) || 0) * (Number(line.unitPrice) || 0)))}
                </div>
                <div className="sm:col-span-1 pb-1">
                  <button type="button" aria-label="حذف الصنف" onClick={() => setLines((prev) => prev.length > 1 ? prev.filter((_, i) => i !== index) : prev)} className="p-2 text-danger hover:bg-danger-soft rounded-lg">
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );})}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label htmlFor="sale-paid-amount" className={label}>المبلغ المدفوع</label>
            <input id="sale-paid-amount" type="number" min="0" max={total} step="0.01" value={paidAmount} placeholder={`افتراضي: ${fmt(paymentType === 'CREDIT' ? 0 : total)}`} onChange={(e) => setPaidAmount(e.target.value)} aria-invalid={!isPaidAmountValid} className={`${input} ${isPaidAmountValid ? '' : 'border-danger focus:ring-danger'}`} />
            {!isPaidAmountValid && <p role="alert" className="mt-1 text-[11px] text-danger">أدخل مبلغًا بين صفر وإجمالي الفاتورة.</p>}
          </div>
          <div className="md:col-span-2">
            <label htmlFor="sale-notes" className={label}>ملاحظات</label>
            <input id="sale-notes" value={notes} onChange={(e) => setNotes(e.target.value)} className={input} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 rounded-xl bg-surface-muted border border-line px-4 py-3 text-center">
          <div>
            <span className="block text-[11px] text-muted">{L('qs-subtotal', 'قيمة الأصناف')}</span>
            <span className="text-sm font-black text-ink">{fmt(subtotal)}</span>
          </div>
          <div><span className="block text-[11px] text-muted">الخصم والضريبة والنقل</span><span className="text-sm font-black text-ink">-{fmt(discount)} · +{fmt(tax + shipping)}</span></div>
          <div><span className="block text-[11px] text-muted">الإجمالي</span><span className="text-sm font-black text-ink">{fmt(total)}</span></div>
          <div>
            <span className="block text-[11px] text-muted">المدفوع</span>
            <span className="text-sm font-black text-success">{fmt(effectivePaid)}</span>
          </div>
          <div>
            <span className="block text-[11px] text-muted">المتبقي</span>
            <span className="text-sm font-black text-warning">{fmt(remainingAmount)}</span>
          </div>
        </div>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="px-4 py-2 text-sm font-semibold text-ink-secondary rounded-lg hover:bg-surface-sunken disabled:opacity-50">إلغاء</button>
          <button type="button" onClick={save} disabled={saving || Boolean(listsError)} className="flex items-center gap-1.5 px-5 py-2 bg-success text-white rounded-lg text-sm font-bold hover:bg-success disabled:opacity-50">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {L('qs-save', 'حفظ الفاتورة')} <span className="text-[10px] opacity-80">Ctrl+إدخال</span>
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
