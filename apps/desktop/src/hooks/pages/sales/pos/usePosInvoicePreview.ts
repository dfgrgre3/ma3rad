import type { Dispatch, SetStateAction } from 'react';
import type { PrintService } from '../../../../services/shared/PrintService';
import { CeramicMath } from '../../../../utils/products/ceramicMath';
import { formatProductQuantity } from '../../../../utils/products/productUnits';
import { openWhatsAppChat } from '../../../../utils/shared/externalLinks';
import { exportToExcel } from '../../../../utils/export/export';
import type { InvoicePreview } from '../../../../types/pos';
import { usePosActivityCopy } from './usePosActivityCopy';
import { posTpl } from '../../../../config/posActivityCopy';

interface UsePosInvoicePreviewOptions {
  printService: PrintService;
  setInvoicePreview: Dispatch<SetStateAction<InvoicePreview | null>>;
}

export const usePosInvoicePreview = ({ printService, setInvoicePreview }: UsePosInvoicePreviewOptions) => {
  const copy = usePosActivityCopy();
  const openInvoicePreview = (invoice: any) => {
    if (!invoice) return;
    const customerName = invoice.customerName || copy.walkInDocLabel;
    const excel = {
      title: posTpl(copy.docTitleTemplate, { number: invoice.invoiceNumber }),
      subtitle: `${customerName} • ${invoice.date}`,
      columns: [
        { key: 'idx', label: copy.excelColIdx },
        { key: 'product', label: copy.excelColProduct },
        { key: 'sku', label: copy.excelColSku },
        { key: 'qty', label: copy.excelColQty },
        { key: 'boxes', label: copy.excelColBoxes },
        { key: 'price', label: copy.excelColPrice },
        { key: 'discount', label: copy.excelColDiscount },
        { key: 'total', label: copy.excelColTotal },
      ],
      rows: (invoice.items || []).map((item: any, index: number) => ({
        idx: index + 1,
        product: item.productName,
        sku: item.productSku || '',
        qty: formatProductQuantity(item.quantityM2, item),
        boxes: item.productType === 'GENERAL' ? '' : item.boxesCount,
        price: item.unitPrice,
        discount: item.discountAmount,
        total: item.totalPrice,
      })),
      fileName: `invoice-${invoice.invoiceNumber}`,
      permission: 'sales.export',
    };
    setInvoicePreview({
      title: posTpl(copy.docPreviewTitleTemplate, { number: invoice.invoiceNumber }),
      subtitle: `${customerName} • ${invoice.date} • ${CeramicMath.formatCurrency(invoice.totalAmount)}`,
      fileName: `invoice-${invoice.invoiceNumber}`,
      html: printService.getInvoiceHtml(invoice),
      excel: () => exportToExcel(excel),
      whatsapp: invoice.customerPhone ? () => {
        const text =
          `${posTpl(copy.docTitleTemplate, { number: invoice.invoiceNumber })}\n${copy.whatsappTotalLabel} ${CeramicMath.formatCurrency(invoice.totalAmount)}\n` +
          `${copy.whatsappPaidLabel} ${CeramicMath.formatCurrency(invoice.paidAmount)}\n` +
          (invoice.remainingAmount > 0 ? `${copy.whatsappRemainingLabel} ${CeramicMath.formatCurrency(invoice.remainingAmount)}\n` : '') +
          copy.whatsappThanksLabel;
        openWhatsAppChat(String(invoice.customerPhone || ''), text);
      } : undefined,
    });
  };

  return { openInvoicePreview };
};
