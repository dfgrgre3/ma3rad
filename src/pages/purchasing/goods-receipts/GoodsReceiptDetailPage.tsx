import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, CheckCircle2, Clock, FileText, History, PackageCheck,
  Paperclip, ShieldAlert, ShieldCheck, ShoppingCart, StickyNote,
} from 'lucide-react';
import {
  ProcurementService, type GoodsReceiptRow, type GoodsReceiptItem,
} from '../../../services/domains/procurement/ProcurementService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { DocumentDetailShell, type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import {
  DocumentCommentsSection, DocumentAttachmentsSection, DocumentApprovalsSection,
} from '../../../components/documents/DocumentStandardSections';
import { DataTable } from '../../../components/ui/DataTable';
import { formatProductQuantity } from '../../../utils/products/productUnits';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0);

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: React.ElementType }> = {
  ACCEPTED: { label: 'استلام مطابق بالكامل', color: 'bg-success-soft text-success border-success-border', icon: CheckCircle2 },
  ACCEPTED_WITH_REMARKS: { label: 'استلام به عيوب/نقص', color: 'bg-warning-soft text-warning border-warning-border', icon: AlertTriangle },
  REJECTED: { label: 'مرفوض كلياً', color: 'bg-danger-soft text-danger border-danger-border', icon: ShieldAlert },
  PENDING_INSPECTION: { label: 'قيد الفحص المخزني', color: 'bg-accent-soft text-primary border-accent-border', icon: Clock },
};

const Info: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode }> = ({ label, value, sub }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
    {sub && <div className="text-[10px] text-muted font-mono mt-0.5">{sub}</div>}
  </div>
);

/**
 * Goods receipt note (GRN) detail page — inspection report for a stock
 * receipt: per-unit totals, batch/lot inspection lines, supplier claim link,
 * attachments, approvals, related purchase order, history and comments.
 */
export const GoodsReceiptDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const service = useMemo(() => new ProcurementService(), []);
  const user = AuthService.getCurrentUser();
  const canLinkDocs = PermissionService.can(user, 'ui.documents.documents.update');
  const canClaims = PermissionService.can(user, 'ui.purchases.claims.view') || PermissionService.can(user, 'ui.purchases.claims.create');

  const [receipt, setReceipt] = useState<(GoodsReceiptRow & { items: GoodsReceiptItem[] }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const full = service.getGoodsReceiptById(id);
      if (!full) {
        setReceipt(null);
        setError('إذن الاستلام غير موجود.');
      } else {
        setReceipt(full);
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل إذن الاستلام.');
    } finally {
      setLoading(false);
    }
  }, [id, service]);

  useEffect(() => { load(); }, [load]);

  const totalsByUnit = useMemo(() => receipt?.quantityBreakdown || [], [receipt]);
  const hasDiscrepancy = !!receipt && (receipt.totalDamagedM2 > 0 || receipt.totalShortageM2 > 0);
  const statusCfg = receipt ? (STATUS_CONFIG[receipt.status] || { label: receipt.status, color: 'bg-surface-sunken', icon: CheckCircle2 }) : null;

  const actions: DocumentShellAction[] = useMemo(() => {
    if (!receipt) return [];
    return [
      {
        id: 'po', label: 'أمر الشراء', icon: ShoppingCart, tone: 'primary',
        visible: !!receipt.purchaseOrderId,
        onClick: () => navigate(`/purchases/orders/${receipt.purchaseOrderId}`),
      },
      {
        id: 'claims', label: 'فتح المطالبات', icon: AlertTriangle, tone: 'danger',
        visible: hasDiscrepancy && canClaims,
        onClick: () => navigate('/purchases/claims'),
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [receipt, hasDiscrepancy, canClaims]);

  const overviewTab = receipt ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label="المورد" value={receipt.supplierName || '—'} />
        <Info label="المخزن المستلم" value={receipt.warehouseName || '—'} />
        <Info label="تاريخ الاستلام" value={receipt.date} sub={receipt.createdAt ? `أُنشئ: ${new Date(receipt.createdAt).toLocaleString('ar-EG')}` : undefined} />
        <Info label="حالة الفحص" value={statusCfg?.label} />
        <Info label="أمر الشراء" value={receipt.orderNumber || '—'} sub={receipt.purchaseOrderId ? 'مرتبط بأمر شراء' : 'استلام مستقل'} />
        <Info label="إذن التسليم" value={receipt.deliveryNoteNumber || '—'} />
        <Info label="المركبة / السائق" value={receipt.vehicleNumber || '—'} sub={receipt.driverName || undefined} />
        <Info label="تم الفحص بواسطة" value={receipt.inspectedByName || receipt.createdByName || '—'} />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {totalsByUnit.map((unit) => (
          <div key={unit.unitLabel} className="bg-surface-muted border border-line rounded-xl p-3 text-xs space-y-1">
            <div className="font-black text-ink">{unit.unitLabel}</div>
            <div className="flex justify-between"><span className="text-muted">المستلم</span><span className="font-mono">{fmt(unit.totalReceived)}</span></div>
            <div className="flex justify-between"><span className="text-success">السليم</span><span className="font-mono font-bold">{fmt(unit.totalAccepted)}</span></div>
            <div className="flex justify-between"><span className="text-danger">التالف</span><span className="font-mono">{fmt(unit.totalDamaged)}</span></div>
            <div className="flex justify-between"><span className="text-warning">العجز</span><span className="font-mono">{fmt(unit.totalShortage)}</span></div>
          </div>
        ))}
      </div>

      {hasDiscrepancy && (
        <div className="bg-danger-soft border border-danger-border rounded-xl p-3 text-xs text-danger flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          يوجد كسر/تلف أو عجز توريد موثق — تالف {fmt(receipt.totalDamagedM2)} · عجز {fmt(receipt.totalShortageM2)}. يمكن رفع مطالبة رسمية لخصم القيمة من رصيد المورد.
        </div>
      )}
      {receipt.notes && (
        <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning">
          <b>ملاحظات:</b> {receipt.notes}
        </div>
      )}
    </div>
  ) : null;

  const itemsTab = receipt ? (
    <div className="border border-line rounded-xl overflow-x-auto">
      <DataTable
        ariaLabel="أصناف إذن الاستلام"
        rows={receipt.items}
        rowKey={(it: GoodsReceiptItem) => String(it.id)}
        minWidth={900}
        dense
        tableClassName="text-[11px]"
        columns={[
          { key: 'product', header: 'الصنف', render: (it: GoodsReceiptItem) => <span className="font-bold text-ink">{it.productName}<div className="text-[9px] text-muted font-normal">{it.productSku || ''}</div></span> },
          { key: 'lot', header: 'رقم التشغيلة (Lot)', render: (it: GoodsReceiptItem) => <span className="font-mono font-bold">{it.batchNumber || '—'}</span> },
          { key: 'tone', header: 'الشيد (Tone)', render: (it: GoodsReceiptItem) => <span className="font-bold text-primary">{it.toneShade || 'STD'}</span> },
          { key: 'cal', header: 'الكاليبر', render: (it: GoodsReceiptItem) => <span className="font-bold">{it.caliber || '0'}</span> },
          { key: 'grade', header: 'الفرز', render: (it: GoodsReceiptItem) => <span>{it.grade}</span> },
          { key: 'recv', header: 'المستلم', render: (it: GoodsReceiptItem) => <span className="font-semibold">{formatProductQuantity(Number(it.receivedQuantityM2), it)}</span> },
          { key: 'ok', header: 'السليم (المقبول)', render: (it: GoodsReceiptItem) => <span className="font-black text-success">{formatProductQuantity(Number(it.acceptedQuantityM2), it)}</span> },
          { key: 'dmg', header: 'التالف', render: (it: GoodsReceiptItem) => <span className="font-bold text-danger">{it.damagedQuantityM2 > 0 ? formatProductQuantity(Number(it.damagedQuantityM2), it) : '—'}</span> },
          { key: 'short', header: 'العجز', render: (it: GoodsReceiptItem) => <span className="font-bold text-warning">{it.shortageQuantityM2 > 0 ? formatProductQuantity(Number(it.shortageQuantityM2), it) : '—'}</span> },
          { key: 'verdict', header: 'الحكم', render: (it: GoodsReceiptItem) => (
            <span className={`text-[10px] font-bold ${it.qualityVerdict === 'PASS' ? 'text-success' : it.qualityVerdict === 'DEFECT' ? 'text-warning' : 'text-danger'}`}>
              {it.qualityVerdict === 'PASS' ? 'سليم' : it.qualityVerdict === 'DEFECT' ? 'به عيب' : 'مرفوض'}
            </span>
          ) },
          { key: 'notes', header: 'ملاحظات الفحص', render: (it: GoodsReceiptItem) => <span className="text-muted">{it.inspectionNotes || '—'}</span> },
        ]}
      />
    </div>
  ) : null;

  const relatedTab = receipt?.purchaseOrderId ? (
    <button
      onClick={() => navigate(`/purchases/orders/${receipt.purchaseOrderId}`)}
      className="w-full flex items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3 text-right hover:border-primary/40 transition"
    >
      <div className="min-w-0">
        <div className="text-xs font-black text-ink">أمر الشراء {receipt.orderNumber || ''}</div>
        <div className="text-[10px] text-muted mt-0.5">المستند الذي تم الاستلام ضده</div>
      </div>
      <ShoppingCart className="w-4 h-4 text-muted shrink-0" />
    </button>
  ) : (
    <div className="py-10 text-center text-muted text-xs">استلام مستقل — لا يوجد أمر شراء مرتبط.</div>
  );

  const historyTab = receipt ? (
    <div className="relative pr-6 space-y-4">
      <div className="absolute right-[7px] top-1 bottom-1 w-px bg-line" />
      {[
        { at: receipt.createdAt, label: 'إنشاء إذن الاستلام', detail: `بواسطة ${receipt.createdByName || 'النظام'}` },
        receipt.deliveryNoteNumber ? { at: receipt.date, label: 'استلام فعلي من المورد', detail: receipt.deliveryNoteNumber } : null,
        receipt.inspectedByName ? { at: receipt.createdAt, label: 'اكتمال الفحص المخزني', detail: receipt.inspectedByName } : null,
      ].filter(Boolean).map((entry: any, i) => (
        <div key={i} className="relative">
          <span className="absolute -right-[21px] top-1.5 w-3 h-3 rounded-full bg-primary border-2 border-surface" />
          <div className="bg-surface border border-line rounded-xl px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-black text-ink">{entry.label}</div>
              <div className="text-[10px] text-muted font-mono">{entry.at ? new Date(entry.at).toLocaleString('ar-EG') : '—'}</div>
            </div>
            {entry.detail && <div className="text-[10px] text-muted mt-1">{entry.detail}</div>}
          </div>
        </div>
      ))}
    </div>
  ) : null;

  if (!receipt && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || 'إذن الاستلام غير موجود.'}</div>
        <button onClick={() => navigate('/purchases/receipts')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">العودة لأذونات الاستلام</button>
      </div>
    );
  }

  return (
    <DocumentDetailShell
      title={receipt ? `إذن استلام ${receipt.grnNumber}` : 'إذن استلام'}
      subtitle={receipt ? `${receipt.supplierName || '—'} • ${receipt.date}` : undefined}
      status={receipt?.status}
      statusLabel={receipt && statusCfg ? statusCfg.label : undefined}
      actions={actions}
      onBack={() => navigate('/purchases/receipts')}
      backLabel="أذونات الاستلام"
      loading={loading}
      error={error}
      headerExtra={receipt ? (
        <div className="text-left">
          <div className="text-[10px] font-bold text-muted">المستلم / السليم</div>
          <div className="text-sm font-black text-ink">{receipt.quantityBreakdown?.map((u) => `${fmt(u.totalAccepted)} ${u.unitLabel}`).join('، ') || fmt(receipt.totalAcceptedM2)}</div>
          {hasDiscrepancy && <div className="text-[10px] font-bold text-danger">تالف {fmt(receipt.totalDamagedM2)} · عجز {fmt(receipt.totalShortageM2)}</div>}
        </div>
      ) : undefined}
      tabs={[
        { key: 'overview', label: 'نظرة عامة', icon: FileText, content: overviewTab },
        {
          key: 'items', label: 'بنود الفحص', icon: PackageCheck,
          badge: receipt ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{receipt.items.length}</span> : undefined,
          content: itemsTab,
        },
        { key: 'attachments', label: 'المرفقات', icon: Paperclip, content: <DocumentAttachmentsSection linkType="GOODS_RECEIPT" linkedId={id!} canLink={canLinkDocs} /> },
        { key: 'approvals', label: 'الموافقات', icon: ShieldCheck, content: <DocumentApprovalsSection referenceId={id!} /> },
        {
          key: 'related', label: 'المستند المرتبط', icon: ShoppingCart,
          badge: receipt?.purchaseOrderId ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">1</span> : undefined,
          content: relatedTab,
        },
        { key: 'history', label: 'سجل الحركة', icon: History, content: historyTab },
        { key: 'comments', label: 'التعليقات', icon: StickyNote, content: <DocumentCommentsSection documentType="GOODS_RECEIPT" documentId={id!} /> },
      ]}
    />
  );
};

export default GoodsReceiptDetailPage;
