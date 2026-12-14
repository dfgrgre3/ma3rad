import { DatabaseManager } from '../../database/repositories/databaseManager';
import type { SalesInvoice, SystemSettings } from '../../types';
import { SettingsService } from '../domains/config/SettingsService';
import { getEffectiveBusinessType } from '../domains/config/BusinessTypeService';
import { getProfilePrintTemplate, getBusinessProfile } from '../../config/businessProfiles';
import { writeAndPrintWindow } from '../../utils/shared/printWindow';
import type { InvoiceHtmlOptions, InvoiceSizeId, InvoiceTemplateId } from './PrintService/types';
import { getSampleInvoice } from './PrintService/sampleInvoice';
import { getTableFirstInvoiceHtml } from './PrintService/templates/tableFirst';
import { getClassicInvoiceHtml } from './PrintService/templates/classic';
import { getModernInvoiceHtml } from './PrintService/templates/modern';
import { getCompactInvoiceHtml } from './PrintService/templates/compact';
import { getDetailedInvoiceHtml } from './PrintService/templates/detailed';
import { getThermalInvoiceHtml } from './PrintService/templates/thermal';
import { printThermalReceipt as printThermalReceiptDocument } from './PrintService/thermalReceipt';
import type { ThermalReceiptOptions } from './PrintService/receiptOptions';
import { EscPosService } from './EscPosService';
import {
  printAreaTakeoffDocument,
  printOrderDocument,
  printPurchaseInvoiceDocument,
  printPurchaseReturnDocument,
  printQuotationDocument,
  printSalesReturnDocument,
} from './PrintService/documents';

export type { InvoiceHtmlOptions, InvoiceSizeId, InvoiceTemplateId } from './PrintService/types';

export class PrintService {
  private db = DatabaseManager.getInstance();

  public getSettings(): SystemSettings {
    return SettingsService.getSettings();
  }

  /**
   * Generates a realistic ceramic & building materials sample invoice for previewing
   * and testing print templates without needing live transactional data.
   */
  public getSampleInvoice(settingsOverride?: Partial<SystemSettings>): SalesInvoice & { items: any[] } {
    return getSampleInvoice(settingsOverride);
  }

  /**
   * Attaches sold serial/IMEI numbers to each invoice item so templates can
   * print them. Serials live in product_serials keyed by sale_invoice_item_id.
   */
  private withItemSerials(invoice: SalesInvoice & { items: any[] }): SalesInvoice & { items: any[] } {
    try {
      if (!invoice?.id || !Array.isArray(invoice.items) || !invoice.items.length) return invoice;
      const rows = this.db.query<{ itemId: string; serialNumber: string }>(
        `SELECT sale_invoice_item_id AS itemId, serial_number AS serialNumber
         FROM product_serials
         WHERE sale_invoice_id = ? AND sale_invoice_item_id IS NOT NULL
         ORDER BY sold_at ASC, serial_number ASC`,
        [invoice.id]
      );
      if (!rows.length) return invoice;
      const byItem = new Map<string, string[]>();
      for (const row of rows) {
        const list = byItem.get(row.itemId) || [];
        list.push(row.serialNumber);
        byItem.set(row.itemId, list);
      }
      return {
        ...invoice,
        items: invoice.items.map((item: any) => {
          const serials = byItem.get(String(item.id));
          return serials?.length ? { ...item, serialNumbers: serials } : item;
        }),
      };
    } catch {
      return invoice;
    }
  }

  /**
   * Returns invoice document HTML based on the requested template and paper size.
   * Legacy autoPrint options are accepted for compatibility, but generated HTML
   * remains script-free; callers must initiate printing from the parent window.
   */
  public getInvoiceHtml(
    invoice: SalesInvoice & { items: any[] },
    optionsOrAutoPrint: boolean | InvoiceHtmlOptions = false,
  ): string {
    const opts: InvoiceHtmlOptions = typeof optionsOrAutoPrint === 'boolean'
      ? { autoPrint: optionsOrAutoPrint }
      : (optionsOrAutoPrint || {});

    const settings = { ...this.getSettings(), ...(opts.settingsOverride || {}) };
    invoice = this.withItemSerials(invoice);
    // Services-based activities never sell by box/grade/m², so the
    // ceramics-oriented invoice columns stay hidden regardless of the
    // tenant's generic print preferences.
    if (getBusinessProfile(getEffectiveBusinessType()).configuration.businessModel === 'services') {
      settings.invoiceShowBoxesCount = false;
      settings.invoiceShowItemSpecs = false;
    }
    const size: InvoiceSizeId = opts.size || (settings.defaultInvoiceSize as InvoiceSizeId) || 'a4';
    const profileTemplate = getProfilePrintTemplate(getEffectiveBusinessType(), 'sales_invoice');
    const resolvedProfileTemplate =
      profileTemplate && (['table', 'classic', 'modern', 'compact', 'detailed'] as const).includes(profileTemplate as any)
        ? (profileTemplate as InvoiceTemplateId)
        : undefined;
    const template: InvoiceTemplateId = opts.template || (settings.defaultInvoiceTemplate as InvoiceTemplateId) || resolvedProfileTemplate || 'table';

    if (size === 'thermal') {
      return getThermalInvoiceHtml(invoice, settings);
    }

    if (template === 'modern') {
      return getModernInvoiceHtml(invoice, settings, size);
    }
    if (template === 'compact') {
      return getCompactInvoiceHtml(invoice, settings, size);
    }
    if (template === 'detailed') {
      return getDetailedInvoiceHtml(invoice, settings, size);
    }
    if (template === 'table') {
      return getTableFirstInvoiceHtml(invoice, settings, size);
    }

    return getClassicInvoiceHtml(invoice, settings, size);
  }

  /**
   * Generates live preview HTML for any template & size combination.
   */
  public getTemplatePreviewHtml(
    template: InvoiceTemplateId = 'table',
    size: InvoiceSizeId = 'a4',
    settingsOverride?: Partial<SystemSettings>,
  ): string {
    const sample = this.getSampleInvoice(settingsOverride);
    return this.getInvoiceHtml(sample, {
      template,
      size,
      settingsOverride,
      autoPrint: false,
    });
  }

  public printInvoice(
    invoice: SalesInvoice & { items: any[] },
    size?: InvoiceSizeId,
    template?: InvoiceTemplateId,
  ): void {
    const printWindow = window.open('about:blank', '_blank', 'width=850,height=900');
    if (!printWindow) {
      alert('يرجى السماح بالنوافذ المنبثقة لطباعة الفاتورة');
      return;
    }
    writeAndPrintWindow(
      printWindow,
      this.getInvoiceHtml(invoice, { size, template }),
      true,
    );
  }

  /**
   * Prints a test page for the selected paper size and template.
   */
  public printTestPage(
    size: InvoiceSizeId = 'a4',
    template: InvoiceTemplateId = 'table',
  ): void {
    const sample = this.getSampleInvoice();
    this.printInvoice(sample, size, template);
  }

  /**
   * 80mm thermal receipt for point-of-sale checkout. Kept intentionally compact
   * (no table borders, monospace-ish) so it renders correctly on narrow roll paper.
   */
  public async printThermalReceipt(invoice: SalesInvoice & { items: any[] }, options?: ThermalReceiptOptions): Promise<void> {
    return printThermalReceiptDocument(invoice, options);
  }

  /**
   * Prints the raw ESC/POS Arabic sample so the operator can tell whether this
   * printer shapes Arabic itself. In 'driver' mode the raw sample would be
   * meaningless (output goes through Windows), so the HTML thermal test page
   * is printed instead. Returns false only when raw printing was attempted
   * and failed without a fallback.
   */
  public async printThermalArabicTest(): Promise<boolean> {
    const settings = this.getSettings();
    if (EscPosService.usesWindowsDriver(settings) || !settings.thermalPrinterName || !window.ceramisys?.printing?.raw) {
      this.printTestPage('thermal');
      return true;
    }
    try {
      const bytes = EscPosService.buildArabicTestBytes(settings);
      const isNetwork = settings.thermalTransport === 'network';
      const res = await window.ceramisys.printing.raw(bytes, settings.thermalPrinterName, isNetwork
        ? { transport: 'network', host: settings.thermalHost, port: 9100 }
        : { transport: 'system' });
      if (res?.ok) return true;
      console.warn('Arabic ESC/POS test print failed, falling back to HTML test page:', res?.error);
    } catch (error) {
      console.warn('Arabic ESC/POS test print failed, falling back to HTML test page:', error);
    }
    this.printTestPage('thermal');
    return false;
  }

  // ─── Quotations / Orders / Returns ──────────────────────────────────────────

  public printQuotation(quotation: any): void {
    printQuotationDocument(quotation);
  }

  /** مقاييسة مساحة سيراميك — مجموعة بنود لنفس رقم المقاييسة. */
  public printAreaTakeoff(lines: any[]): void {
    printAreaTakeoffDocument(lines);
  }

  public printOrder(order: any): void {
    printOrderDocument(order);
  }

  public printSalesReturn(salesReturn: any): void {
    printSalesReturnDocument(salesReturn);
  }

  public printPurchaseInvoice(purchase: any): void {
    printPurchaseInvoiceDocument(purchase);
  }

  public printPurchaseReturn(purchaseReturn: any): void {
    printPurchaseReturnDocument(purchaseReturn);
  }
}
