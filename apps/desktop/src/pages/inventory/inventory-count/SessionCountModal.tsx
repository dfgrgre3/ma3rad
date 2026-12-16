import React from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { CheckCircle2, ClipboardList, Search } from 'lucide-react';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { fmtCountCurrency } from './helpers';
import { exportToExcel, exportToPdf } from '../../../utils/export/export';
import { prodTpl, type ProductsActivityCopy } from '../../../config/productsActivityCopy';
import type { CountItem, CountSession, VisibleCountItem } from '../../../types/inventory/countSessions';

interface SessionCountModalProps {
  pc: ProductsActivityCopy;
  session: CountSession;
  items: CountItem[];
  visibleItems: VisibleCountItem[];
  itemSearch: string;
  onItemSearchChange: (value: string) => void;
  countedItems: number;
  varianceItems: number;
  onCountChange: (index: number, value: string) => void;
  onDiscrepancyReasonChange: (index: number, value: string) => void;
  onNoteChange: (index: number, value: string) => void;
  onSaveDraft: () => void;
  onPost: () => void;
  canApprove: boolean;
  /** إخفاء أعمدة الفروقات عند تعطيل قسم الفروقات مركزيًا. */
  canViewDifferences?: boolean;
  onApprove: () => void;
  onReject: () => void;
  onCancelSession: () => void;
  onClose: () => void;
}


const isBlindCounting = (session: CountSession) =>
  session.isBlind && session.status === 'COUNTING';

const QuantityVariance: React.FC<{ value: number; item: CountItem; matchLabel: string }> = ({ value, item, matchLabel }) => {
  if (value > 0) return <span className="text-success">+{formatProductQuantity(value, item)}</span>;
  if (value < 0) return <span className="text-danger">{formatProductQuantity(value, item)}</span>;
  return <span className="text-muted">{matchLabel}</span>;
};

const FinancialVariance: React.FC<{ value: number }> = ({ value }) => {
  if (value > 0) return <span className="text-success">+{fmtCountCurrency(value)}</span>;
  if (value < 0) return <span className="text-danger">{fmtCountCurrency(value)}</span>;
  return <span className="text-muted">0 ج</span>;
};

const countCellState = (item: CountItem, session: CountSession) => ({
  blindCounting: isBlindCounting(session),
  isPosted: session.status !== 'COUNTING',
  isCounted: item.countedQuantityM2 !== null,
  hasVariance: item.varianceM2 !== 0 && item.countedQuantityM2 !== null,
});

export const SessionCountModal: React.FC<SessionCountModalProps> = ({
  pc,
  session,
  items,
  visibleItems,
  itemSearch,
  onItemSearchChange,
  countedItems,
  varianceItems,
  onCountChange,
  onDiscrepancyReasonChange,
  onNoteChange,
  onSaveDraft,
  onPost,
  canApprove,
  canViewDifferences = true,
  onApprove,
  onReject,
  onCancelSession,
  onClose,
}) => {
  const exportColumns = [
    { key: 'product', label: pc.cntExpColProduct }, { key: 'system', label: pc.cntExpColSystem }, { key: 'counted', label: pc.cntExpColCounted },
    { key: 'variance', label: pc.cntExpColDiff }, { key: 'reason', label: pc.cntExpColReason }, { key: 'notes', label: pc.cntExpColNotes },
  ];
  const exportRows = items.map(item => ({
    product: item.productName, system: item.systemQuantityM2, counted: item.countedQuantityM2,
    variance: item.varianceM2, reason: item.discrepancyReason, notes: item.notes,
  }));
  const exportSubtitle = `${session.warehouse} · ${session.startDate}`;
  const reportTitle = prodTpl(pc.cntReportTitleTemplate, { code: session.code });

  return (
    <Modal
      open
      onClose={onClose}
      title={prodTpl(pc.cntSessionTitleTemplate, { code: session.code, warehouse: session.warehouse })}
      icon={<ClipboardList className="h-4 w-4" />}
      size="xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {session.status === 'COUNTING' && (
              <>
                <button
                  onClick={onSaveDraft}
                  className="px-4 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold transition border border-line-strong"
                >
                  {pc.cntSaveDraft}
                </button>
                <button onClick={onCancelSession} className="px-4 py-2 text-danger rounded-xl text-xs font-bold border border-danger-border">{pc.cntCancelSession}</button>
              </>
            )}
            {session.status === 'POSTED' && <>
              <button onClick={() => exportToExcel({ title: reportTitle, subtitle: exportSubtitle, fileName: `count-${session.code}`, columns: exportColumns, rows: exportRows, permission: 'inventory.export' })} className="rounded-lg border px-3 py-1 text-xs">{pc.cntExportExcel}</button>
              <button onClick={() => exportToPdf({ title: reportTitle, subtitle: exportSubtitle, fileName: `count-${session.code}`, columns: exportColumns, rows: exportRows, permission: 'inventory.export' })} className="rounded-lg border px-3 py-1 text-xs">{pc.cntPrintPdf}</button>
            </>}
          </div>
          <div className="flex gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 bg-surface-muted hover:bg-surface-sunken text-ink-secondary rounded-xl text-xs font-bold transition border border-line"
            >
              {pc.cntClose}
            </button>
            {session.status === 'COUNTING' && (
              <button
                onClick={onPost}
                className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5"
              >
                <CheckCircle2 className="w-4 h-4" />
                {pc.cntSendReview}
              </button>
            )}
            {session.status === 'REVIEW' && canApprove && <>
              <button onClick={onReject} className="px-4 py-2 bg-danger-soft text-danger rounded-xl text-xs font-bold border border-danger-border">{pc.cntRejectRecount}</button>
              <button onClick={onApprove} className="px-4 py-2 bg-success text-white rounded-xl text-xs font-bold">{pc.cntApprovePost}</button>
            </>}
          </div>
        </div>
      }
    >
        <div className="space-y-4">
          {session.rejectionReason && session.status === 'COUNTING' && <div className="rounded-lg border border-danger-border bg-danger-soft p-3 text-xs text-danger"><strong>{pc.cntPrevRejection}</strong> {session.rejectionReason}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-line bg-surface-muted p-3"><div className="text-lg font-black text-ink">{prodTpl(pc.cntCountedTemplate, { counted: countedItems, total: items.length })}</div><div className="text-[11px] text-muted">{pc.cntCountedLabel}</div></div>
            <div className="rounded-xl border border-line bg-surface-muted p-3"><div className="text-lg font-black text-warning">{Math.max(0, items.length - countedItems)}</div><div className="text-[11px] text-muted">{pc.cntRemainingLabel}</div></div>
            {canViewDifferences && (
            <div className="rounded-xl border border-line bg-surface-muted p-3"><div className="text-lg font-black text-primary">{varianceItems}</div><div className="text-[11px] text-muted">{pc.cntVarianceLabel}</div></div>
            )}
          </div>
          <div className="relative"><Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" /><input value={itemSearch} onChange={(e) => onItemSearchChange(e.target.value)} placeholder={pc.cntItemSearchPlaceholder} className="w-full pr-9 pl-3 py-2 bg-surface border border-line rounded-xl text-sm" /></div>
          <div className="flex items-center justify-between text-xs text-muted bg-surface p-3 rounded-lg border border-line">
            <div>{pc.cntKindLabel} <span className="text-ink font-bold">{session.status === 'POSTED' ? pc.cntKindPosted : pc.cntKindCounting}</span></div>
            <div>{pc.cntCounterLabel} <span className="text-ink font-bold">{session.countedBy}</span></div>
            <div>{pc.cntDateLabel} <span className="text-ink font-bold font-mono">{session.startDate}</span></div>
          </div>

          <div className="border border-line rounded-xl overflow-hidden">
            <DataTable
              ariaLabel={pc.cntItemsTableAria}
              rows={visibleItems}
              rowKey={(row: any) => String(row.item.id)}
              stickyHeader
              tableClassName="text-xs"
              columns={[
                { key: 'name', header: pc.cntColName, render: (row: any) => <span className="font-semibold text-ink">{row.item.productName}</span> },
                {
                  key: 'system', header: pc.cntColSystem,
                  render: (row: any) => {
                    const { blindCounting } = countCellState(row.item, session);
                    return blindCounting ? (
                      <span className="rounded border border-accent-border bg-accent-soft px-2 py-0.5 text-[10px] text-primary">{pc.cntBlindHidden}</span>
                    ) : (
                      <span className="font-mono font-bold text-muted">{formatProductQuantity(row.item.systemQuantityM2, row.item)}</span>
                    );
                  },
                },
                {
                  key: 'actual', header: pc.cntColActual,
                  render: (row: any) => {
                    const { blindCounting, isPosted } = countCellState(row.item, session);
                    const item = row.item;
                    return isPosted ? (
                      <span className="font-mono font-bold text-ink">{formatProductQuantity(Number(item.countedQuantityM2), item)}</span>
                    ) : (
                      <input
                        type="number"
                        step="0.01"
                        value={item.countedQuantityM2 ?? ''}
                        onChange={(e) => onCountChange(row.index, e.target.value)}
                        placeholder={pc.cntActualPlaceholder}
                        className="w-28 rounded-lg border border-line bg-surface px-2 py-1 font-mono text-xs text-ink focus:border-primary focus:outline-none"
                      />
                    );
                  },
                },
                ...(canViewDifferences ? [{
                  key: 'variance', header: pc.cntColDiff,
                  render: (row: any) => {
                    const { blindCounting, isCounted } = countCellState(row.item, session);
                    const item = row.item;
                    if (blindCounting) return <span className="text-[11px] text-muted">{pc.cntDiffPending}</span>;
                    if (isCounted) return <QuantityVariance value={item.varianceM2} item={item} matchLabel={pc.cntMatch} />;
                    return <span className="font-mono font-bold text-muted">—</span>;
                  },
                },
                {
                  key: 'reason', header: pc.cntColReason,
                  render: (row: any) => {
                    const { hasVariance, isPosted } = countCellState(row.item, session);
                    const item = row.item;
                    if (!hasVariance) return <span className="text-xs text-muted">—</span>;
                    if (isPosted) return <span className="text-xs font-bold text-ink">{item.discrepancyReason || pc.cntReasonUnspecified}</span>;
                    return (
                      <select
                        value={item.discrepancyReason || ''}
                        onChange={(e) => onDiscrepancyReasonChange(row.index, e.target.value)}
                        className="w-28 rounded-lg border border-line bg-surface px-2 py-1 text-[10px] font-bold text-ink focus:border-primary focus:outline-none"
                      >
                        <option value="">{pc.cntReasonPlaceholder}</option>
                        <option value="BREAKAGE">{pc.cntReasonBreakage}</option>
                        <option value="THEFT">{pc.cntReasonTheft}</option>
                        <option value="MISCOUNT">{pc.cntReasonMiscount}</option>
                        <option value="INPUT_ERROR">{pc.cntReasonInputError}</option>
                        <option value="SUPPLIER_SHORTAGE">{pc.cntReasonSupplierShortage}</option>
                        <option value="OTHER">{pc.cntReasonOther}</option>
                      </select>
                    );
                  },
                },
                { key: 'cost', header: pc.cntColCost, render: (row: any) => <span className="font-mono text-muted">{fmtCountCurrency(row.item.unitCost)}</span> },
                {
                  key: 'finvar', header: pc.cntColFinDiff,
                  render: (row: any) => {
                    const { blindCounting, isCounted } = countCellState(row.item, session);
                    const item = row.item;
                    if (blindCounting) return <span className="font-mono font-bold text-muted">—</span>;
                    if (isCounted) return <FinancialVariance value={item.varianceValue} />;
                    return <span className="font-mono font-bold text-muted">—</span>;
                  },
                },
                ] : []),
                {
                  key: 'notes', header: pc.cntColNotes,
                  render: (row: any) => {
                    const { isPosted } = countCellState(row.item, session);
                    const item = row.item;
                    return (
                      <input
                        value={item.notes}
                        disabled={isPosted}
                        onChange={(e) => onNoteChange(row.index, e.target.value)}
                        maxLength={250}
                        placeholder={pc.cntNotePlaceholder}
                        className="w-28 rounded-lg border border-line bg-surface px-2 py-1 text-xs disabled:border-transparent"
                      />
                    );
                  },
                },
              ]}
              emptyTitle={pc.cntEmptySearch}
            />
          </div>
        </div>
    </Modal>
  );
};
