import React, { useEffect, useState } from 'react';
import { Mail, Printer, ReceiptText } from 'lucide-react';
import QRCode from 'qrcode';
import type { SalesInvoice } from '../../../../types';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';
import { fmt } from '../posShared';
import { buildZatcaTlv } from '../../../../utils/zatcaTlv';
import { SettingsService } from '../../../../services/domains/config/SettingsService';
import {
  restaurantSettingsService,
  RestaurantSettingsService,
  type RestaurantPrintTaxConfig,
} from '../../../../services/domains/restaurant/RestaurantSettingsService';

interface PosReceiptModalProps {
  invoice: (SalesInvoice & { items: any[] }) | null;
  processing: boolean;
  meta?: { serviceAmt: number; tipAmt: number; roundingAmt: number } | null;
  taxLines?: Array<{ id: string; name: string; pct: number; amount: number }>;
  onPrint: () => void;
  onSendElectronic: () => void;
  onNewOrder: () => void;
  onVoid?: () => void;
  onClose: () => void;
}

export const PosReceiptModal: React.FC<PosReceiptModalProps> = (props) => {
  const inv = props.invoice;
  const [zatcaQr, setZatcaQr] = useState<string | null>(null);

  useEffect(() => {
    setZatcaQr(null);
    if (!inv) return;
    let printCfg: Partial<RestaurantPrintTaxConfig> | null = null;
    try {
      printCfg = restaurantSettingsService.getJsonDoc<Partial<RestaurantPrintTaxConfig>>(
        RestaurantSettingsService.DOC_KEYS.printTax
      );
    } catch { return; }
    if (!printCfg?.zatcaQr || !printCfg.vatNumber) return;
    try {
      const tlv = buildZatcaTlv({
        sellerName: SettingsService.getValue('showroomName') || 'مطعم',
        vatNumber: printCfg.vatNumber,
        timestamp: inv.createdAt || new Date().toISOString(),
        total: inv.totalAmount,
        vatAmount: inv.taxAmount ?? 0,
      });
      QRCode.toDataURL(tlv, { width: 180, margin: 1 })
        .then(setZatcaQr)
        .catch(() => setZatcaQr(null));
    } catch { /* TLV build is best-effort */ }
  }, [inv]);

  if (!inv) return null;
  let printCfg: Partial<RestaurantPrintTaxConfig> | null = null;
  try {
    printCfg = restaurantSettingsService.getJsonDoc<Partial<RestaurantPrintTaxConfig>>(
      RestaurantSettingsService.DOC_KEYS.printTax
    );
  } catch { /* settings unavailable — show receipt without tax footer */ }
  return (
    <Modal
      open={!!inv}
      onClose={props.onClose}
      title={`فاتورة ${inv.invoiceNumber}`}
      size="md"
      footer={
        <div className="flex w-full flex-wrap justify-end gap-2">
          <Button variant="secondary" leadingIcon={<Printer size={15} />} onClick={props.onPrint}>طباعة الإيصال</Button>
          <Button variant="secondary" leadingIcon={<Mail size={15} />} loading={props.processing} onClick={props.onSendElectronic}>إرسال إلكتروني</Button>
          {props.onVoid && (
            <Button
              variant="secondary"
              leadingIcon={<ReceiptText size={15} />}
              loading={props.processing}
              onClick={props.onVoid}
              className="text-warning"
            >
              إلغاء الفاتورة
            </Button>
          )}
          <Button variant="primary" onClick={props.onNewOrder}>طلب جديد</Button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center gap-2 rounded-xl bg-success-soft p-3 text-success">
          <ReceiptText size={20} />
          <div>
            <div className="text-sm font-black">تم التحصيل بنجاح</div>
            <div className="text-[11px] opacity-80">{inv.customerName || 'عميل نقدي'} — {inv.date}</div>
          </div>
        </div>
        <div className="max-h-48 space-y-1 overflow-y-auto rounded-xl border border-line p-2 text-xs">
          {(inv.items ?? []).map((item: any, idx: number) => (
            <div key={idx} className="flex justify-between gap-2">
              <span className="min-w-0 truncate">{item.productName} ×{item.quantityM2 ?? item.quantity}</span>
              <span className="shrink-0 font-bold">{fmt(item.totalPrice)}</span>
            </div>
          ))}
        </div>
        <div className="space-y-0.5 rounded-xl bg-[var(--cerami-surface-2,#f7f7f7)] p-3 text-xs">
          {(props.taxLines ?? []).filter((t) => t.amount > 0).map((t) => (
            <div key={t.id} className="flex justify-between"><span>{t.name} ({t.pct}%)</span><span>{fmt(t.amount)}</span></div>
          ))}
          {(props.meta?.tipAmt ?? 0) > 0 && <div className="flex justify-between"><span>الإكرامية</span><span>{fmt(props.meta!.tipAmt)}</span></div>}
          {(props.meta?.roundingAmt ?? 0) > 0 && <div className="flex justify-between"><span>تقريب</span><span>{fmt(props.meta!.roundingAmt)}</span></div>}
          <div className="flex justify-between"><span>الإجمالي</span><span>{fmt(inv.totalAmount)}</span></div>
          <div className="flex justify-between"><span>المدفوع</span><span>{fmt(inv.paidAmount)}</span></div>
          {inv.remainingAmount > 0 && (
            <div className="flex justify-between font-bold text-warning"><span>المتبقي (آجل)</span><span>{fmt(inv.remainingAmount)}</span></div>
          )}
        </div>
        {printCfg && (printCfg.vatNumber || printCfg.zatcaQr || printCfg.paperWidth) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-[11px] text-muted">
            {printCfg.vatNumber && <span>الرقم الضريبي: {printCfg.vatNumber} ({printCfg.taxCountry ?? 'SA'})</span>}
            {printCfg.zatcaQr && <span>رمز QR الضريبي مفعّل</span>}
            {printCfg.paperWidth && <span>ورق: {printCfg.paperWidth}</span>}
          </div>
        )}
        {zatcaQr && (
          <div className="flex flex-col items-center gap-1 rounded-xl border border-line p-3">
            <img src={zatcaQr} alt="ZATCA QR" width={140} height={140} />
            <span className="text-[10px] text-muted">امسح الرمز للتحقق من الفاتورة ضريبياً</span>
          </div>
        )}
      </div>
    </Modal>
  );
};
