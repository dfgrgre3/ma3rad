import { ReturnableItem } from '../../../services/domains/sales/SalesService';
import { SalesReturn, SalesReturnItem } from '../../../types';

export const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ج';

export const REFUND_METHODS = [
  { value: 'CASH', label: 'استرداد نقدي من الخزينة' },
  { value: 'CARD', label: 'استرداد على البطاقة' },
  { value: 'BANK_TRANSFER', label: 'تحويل بنكي للعميل' },
  { value: 'BALANCE', label: 'خصم من رصيد العميل (دائن)' },
] as const;

export type RefundMethod = typeof REFUND_METHODS[number]['value'];

export type ReturnRow = SalesReturn & { customerName: string; invoiceNumber: string };

export type ReturnDetail = SalesReturn & { items: SalesReturnItem[]; customerName?: string; invoiceNumber?: string };

export type ReturnLine = ReturnableItem & {
  quantityM2: number;
  reason: string;
  entryUnit: string;
  disposition: 'RESTOCK' | 'SPECIAL_STOCK' | 'QUARANTINE' | 'DAMAGED';
  serialNumbers?: string[];
};

export const PAGE_SIZE = 15;
