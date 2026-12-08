import type { EtaInvoiceDocumentBuilder } from './ElectronicInvoiceService';

/**
 * Taxpayer-side data ETA needs that the ERP does not hold per invoice.
 * Stored as JSON in system_settings under key `etaConfig`.
 */
export interface EtaIssuerConfig {
  /** Issuer registration number (tax RIN). */
  taxpayerId: string;
  name: string;
  /** 'B' business, 'P' person, 'F' foreigner. */
  type: 'B' | 'P' | 'F';
  branchId: string;
  governate: string;
  regionCity: string;
  street: string;
  buildingNumber: string;
  /** Taxpayer activity code (ISIC4), e.g. '4663'. */
  activityCode: string;
  /** 'EGS' or 'GS1'. */
  itemType: 'EGS' | 'GS1';
  /** Prefix prepended to product SKU to form the registered item code (EGS-<rin>-<sku>). */
  itemCodePrefix?: string;
  /** ETA unit type for sold quantities; MTK = square metre. */
  unitType: string;
  /** VAT rate in percent applied when the invoice carries tax. */
  vatRate: number;
  /** ETA VAT subtype, V009 = general item. */
  vatSubType: string;
}

export class EtaDocumentValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(`مستند ETA غير مكتمل: ${problems.join('؛ ')}`);
    this.name = 'EtaDocumentValidationError';
  }
}

const r5 = (n: number) => Math.round((n + Number.EPSILON) * 1e5) / 1e5;
const TOLERANCE = 0.05;

function toUtc(dateValue: unknown): string {
  const d = new Date(String(dateValue || ''));
  const base = Number.isNaN(d.getTime()) ? new Date() : d;
  return base.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Builds an ETA v1.0 invoice document. It validates instead of guessing: anything
 * missing or any total that does not reconcile with the stored invoice aborts the
 * build so a wrong legal document is never submitted.
 */
export class EtaInvoiceBuilder implements EtaInvoiceDocumentBuilder {
  constructor(private readonly issuer: EtaIssuerConfig) {}

  public build(input: { invoice: Record<string, any>; customer: Record<string, any>; items: Record<string, any>[] }): Record<string, unknown> {
    const { invoice, customer, items } = input;
    const cfg = this.issuer;
    const problems: string[] = [];

    for (const [key, label] of [
      ['taxpayerId', 'الرقم الضريبي للمُصدر'], ['name', 'اسم المُصدر'], ['branchId', 'كود الفرع'],
      ['governate', 'المحافظة'], ['regionCity', 'المدينة'], ['street', 'الشارع'],
      ['buildingNumber', 'رقم المبنى'], ['activityCode', 'كود النشاط'], ['unitType', 'كود الوحدة'],
    ] as const) {
      if (!String(cfg[key] ?? '').trim()) problems.push(`${label} غير مضبوط`);
    }
    const customerTax = String(invoice.customer_tax_number || customer?.tax_number || '').trim();
    const customerNational = String(customer?.national_id || '').trim();
    const receiverId = customerTax || customerNational;
    const total = Number(invoice.total_amount || 0);
    // ETA requires an identified receiver for B2B and for B2C at or above the threshold (50,000 EGP).
    const receiverType = customerTax ? 'B' : 'P';
    if (!receiverId && total >= 50000) problems.push('الرقم الضريبي/القومي للعميل مطلوب للفواتير من 50,000 جنيه');
    if (!items.length) problems.push('لا توجد بنود');

    const taxRate = Number(invoice.tax_amount || 0) > 0 ? Number(cfg.vatRate) : 0;
    if (taxRate < 0 || !Number.isFinite(taxRate)) problems.push('نسبة الضريبة غير صالحة');

    let salesTotal = 0; let itemsDiscount = 0; let netAmount = 0; let vatTotal = 0;
    const lines = items.map((it) => {
      const qty = Number(it.quantity_m2 ?? it.quantity ?? 0);
      const unitPrice = Number(it.unit_price || 0);
      if (!(qty > 0)) problems.push(`كمية غير صالحة للصنف ${it.product_sku || it.product_id}`);
      const sku = String(it.product_sku || '').trim();
      if (!sku) problems.push(`كود الصنف مفقود (${it.product_name || it.product_id})`);
      const lineSales = r5(qty * unitPrice);
      const discount = r5(Number(it.discount_amount || 0));
      const net = r5(lineSales - discount);
      if (Math.abs(net - Number(it.total_price || 0)) > TOLERANCE) {
        problems.push(`إجمالي بند ${sku} (${it.total_price}) لا يطابق الكمية×السعر−الخصم (${net})`);
      }
      const vat = r5(net * taxRate / 100);
      salesTotal += lineSales; itemsDiscount += discount; netAmount += net; vatTotal += vat;
      return {
        description: String(it.product_name || sku),
        itemType: cfg.itemType,
        itemCode: `${cfg.itemCodePrefix || ''}${sku}`,
        unitType: cfg.unitType,
        quantity: r5(qty),
        internalCode: sku,
        salesTotal: lineSales,
        total: r5(net + vat),
        valueDifference: 0,
        totalTaxableFees: 0,
        netTotal: net,
        itemsDiscount: discount,
        unitValue: { currencySold: 'EGP', amountEGP: r5(unitPrice) },
        discount: { rate: 0, amount: 0 },
        taxableItems: taxRate > 0
          ? [{ taxType: 'T1', amount: vat, subType: cfg.vatSubType, rate: taxRate }]
          : [],
      };
    });

    salesTotal = r5(salesTotal); itemsDiscount = r5(itemsDiscount); netAmount = r5(netAmount); vatTotal = r5(vatTotal);
    const extraDiscount = r5(Math.max(0, Number(invoice.discount_amount || 0) - itemsDiscount));
    const totalAmount = r5(netAmount + vatTotal - extraDiscount);

    if (Math.abs(vatTotal - Number(invoice.tax_amount || 0)) > TOLERANCE) {
      problems.push(`ضريبة المستند (${vatTotal}) لا تطابق ضريبة الفاتورة (${invoice.tax_amount})`);
    }
    if (Math.abs(totalAmount - total) > TOLERANCE) {
      problems.push(`إجمالي المستند (${totalAmount}) لا يطابق إجمالي الفاتورة (${total})؛ راجع الشحن والرسوم الإضافية`);
    }
    if (problems.length) throw new EtaDocumentValidationError([...new Set(problems)]);

    return {
      issuer: {
        address: {
          branchID: cfg.branchId, country: 'EG', governate: cfg.governate, regionCity: cfg.regionCity,
          street: cfg.street, buildingNumber: cfg.buildingNumber,
        },
        type: cfg.type, id: cfg.taxpayerId, name: cfg.name,
      },
      receiver: {
        address: { country: 'EG', governate: '', regionCity: '', street: String(customer?.address || ''), buildingNumber: '' },
        type: receiverType, id: receiverId, name: String(customer?.name || ''),
      },
      documentType: 'I',
      documentTypeVersion: '1.0',
      dateTimeIssued: toUtc(invoice.date || invoice.created_at),
      taxpayerActivityCode: cfg.activityCode,
      internalID: String(invoice.invoice_number || invoice.id),
      invoiceLines: lines,
      totalDiscountAmount: r5(itemsDiscount + extraDiscount),
      totalSalesAmount: salesTotal,
      netAmount,
      taxTotals: vatTotal > 0 ? [{ taxType: 'T1', amount: vatTotal }] : [],
      totalAmount,
      extraDiscountAmount: extraDiscount,
      totalItemsDiscountAmount: itemsDiscount,
    };
  }
}
