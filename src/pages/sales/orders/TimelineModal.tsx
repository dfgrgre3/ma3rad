import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { X, History, CheckCircle2, Circle, Loader2, CalendarClock, StickyNote, Factory, AlertCircle, Truck } from 'lucide-react';
import { Order, OrderStatusEntry } from '../../../services/domains/sales/OrderService';
import { ManufacturingService } from '../../../services/domains/manufacturing/ManufacturingService';
import { Modal } from './ui';
import { getOrderStatusLabel } from '../../../types/sales/ordersPage';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { salesTpl } from '../../../config/salesActivityCopy';

interface ProductionProgress {
  totalItems: number;
  producedItems: number;
  inProductionItems: number;
  pendingItems: number;
  allCompleted: boolean;
  coveragePercent: number;
}

interface TimelineModalProps {
  order: Order;
  entries: OrderStatusEntry[];
  onClose: () => void;
  canUpdate?: boolean;
  canSendToProduction?: boolean;
  canReschedule?: boolean;
  onUpdateDeliveryDate?: (order: Order) => void;
  onAddNote?: (order: Order) => void;
  onSendToProduction?: (order: Order) => void;
}

export const TimelineModal: React.FC<TimelineModalProps> = ({
  order, entries, onClose,
  canUpdate, canSendToProduction, canReschedule,
  onUpdateDeliveryDate, onAddNote, onSendToProduction,
}) => {
  const ord = useSalesActivityCopy().orders;
  const [progress, setProgress] = useState<ProductionProgress | null>(null);
  const [progressLoaded, setProgressLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    try {
      const service = new ManufacturingService();
      const result = service.getSalesOrderProductionProgress(order.id);
      if (!cancelled) setProgress(result);
    } catch {
      // No manufacturing.view permission or no manufacturable items — the
      // tracker simply falls back to the order's own status signals.
    } finally {
      if (!cancelled) setProgressLoaded(true);
    }
    return () => { cancelled = true; };
  }, [order.id]);

  const stages = useMemo(() => {
    const hasProduction = progress ? progress.totalItems > 0 : false;
    const deliveredQty = Number(order.deliveredM2 || 0);
    const all: { label: string; done: boolean }[] = [
      { label: ord.stageReceived, done: true },
      { label: ord.stageReviewed, done: order.status !== 'PENDING' },
      { label: ord.stagePlanning, done: hasProduction },
      { label: ord.stageProducing, done: hasProduction && (progress!.inProductionItems > 0 || progress!.producedItems > 0) },
      { label: ord.stageQuality, done: hasProduction && progress!.producedItems > 0 && !progress!.allCompleted },
      { label: ord.stageReadyShip, done: order.status === 'READY' || progress?.allCompleted === true },
      { label: ord.stageShipped, done: deliveredQty > 0 },
      { label: ord.stageDelivered, done: order.deliveryStatus === 'DELIVERED' },
      { label: ord.stageInvoiced, done: order.billingStatus === 'INVOICED' },
      { label: ord.stageCollected, done: order.financialStatus === 'PAID' },
    ];
    return all;
  }, [order, progress, ord]);

  const currentIndex = stages.findIndex((s) => !s.done);
  const activeIndex = currentIndex === -1 ? stages.length - 1 : currentIndex;

  return (
    <Modal onClose={onClose} wide>
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-base font-black text-ink flex items-center gap-2"><History className="w-5 h-5 text-primary" /> {salesTpl(ord.timelineTitleTemplate, { number: order.orderNumber })}</h3>
          <p className="text-[11px] text-muted mt-1">{order.customerName || '—'} • {getOrderStatusLabel(order.status).label}{order.expectedDeliveryDate ? ` • ${ord.timelineDeliverySuffix}: ${order.expectedDeliveryDate}` : ''}</p>
        </div>
        <button onClick={onClose} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
      </div>

      {/* Stage pipeline */}
      <div className="mb-5 rounded-xl border border-line bg-surface-muted/50 p-4">
        <div className="flex items-center justify-between mb-3">
          <span className="text-[11px] font-black text-ink">{ord.stagesTitle}</span>
          {!progressLoaded && <Loader2 className="w-3.5 h-3.5 animate-spin text-muted" />}
          {progress && progress.totalItems > 0 && (
            <span className="text-[10px] font-bold text-primary">{salesTpl(ord.coverageTemplate, { pct: progress.coveragePercent, done: progress.producedItems, total: progress.totalItems })}</span>
          )}
        </div>
        <ol className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {stages.map((stage, i) => {
            const isCurrent = i === activeIndex && !stage.done;
            return (
              <li key={stage.label} className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-[10px] font-bold ${
                stage.done
                  ? 'bg-success-soft border-success-border text-success'
                  : isCurrent
                    ? 'bg-accent-soft border-accent-border text-primary'
                    : 'bg-surface border-line text-muted'
              }`}>
                {stage.done ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : isCurrent ? <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" /> : <Circle className="w-3.5 h-3.5 shrink-0" />}
                <span className="leading-tight">{stage.label}</span>
              </li>
            );
          })}
        </ol>
        {currentIndex === -1 && stages.length > 0 && (
          <p className="mt-2 text-[10px] font-bold text-success flex items-center gap-1"><CheckCircle2 className="w-3 h-3" /> {ord.allStagesDone}</p>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        <Link to="/manufacturing" className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><Factory className="w-3.5 h-3.5" /> {ord.viewProductionLink}</Link>
        <Link to="/sales/after-sales" className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><AlertCircle className="w-3.5 h-3.5" /> {ord.complaintLink}</Link>
        {canReschedule && onUpdateDeliveryDate && !['COMPLETED', 'CANCELLED'].includes(order.status) && (
          <button onClick={() => { onUpdateDeliveryDate(order); onClose(); }} className="px-3 py-2 bg-accent-soft hover:bg-accent-soft text-primary border border-accent-border rounded-xl text-xs font-bold flex items-center gap-1.5"><CalendarClock className="w-3.5 h-3.5" /> {ord.updateDeliveryBtn}</button>
        )}
        {canUpdate && onAddNote && (
          <button onClick={() => { onAddNote(order); onClose(); }} className="px-3 py-2 bg-accent-soft hover:bg-accent-soft text-primary border border-accent-border rounded-xl text-xs font-bold flex items-center gap-1.5"><StickyNote className="w-3.5 h-3.5" /> {ord.addNoteBtn}</button>
        )}
        {canSendToProduction && onSendToProduction && !['CANCELLED', 'COMPLETED'].includes(order.status) && (
          <button onClick={() => { onSendToProduction(order); onClose(); }} className="px-3 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold flex items-center gap-1.5"><Truck className="w-3.5 h-3.5" /> {ord.sendProductionBtn}</button>
        )}
      </div>

      {/* Status history */}
      {entries.length === 0 ? (
        <div className="py-8 text-center text-muted text-xs">{ord.timelineHistoryEmpty}</div>
      ) : (
        <ol className="relative border-r-2 border-line mr-3 space-y-4 pr-5 max-h-64 overflow-y-auto">
          {entries.map((entry) => (
            <li key={entry.id} className="relative">
              <span className="absolute -right-[27px] top-1 w-3 h-3 rounded-full bg-primary border-2 border-white shadow" />
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-black text-ink">{getOrderStatusLabel(entry.toStatus).label}</span>
                <span className="text-[10px] font-mono text-muted">{new Date(entry.createdAt).toLocaleString('ar-EG')}</span>
              </div>
              {entry.fromStatus && entry.fromStatus !== entry.toStatus && <div className="text-[10px] text-muted mt-0.5">{ord.historyFromLabel}: {getOrderStatusLabel(entry.fromStatus).label}</div>}
              {entry.note && <div className="text-[11px] text-ink-secondary mt-1">{entry.note}</div>}
              <div className="text-[10px] text-muted mt-0.5">{ord.historyByLabel} {entry.createdByName || '—'}</div>
            </li>
          ))}
        </ol>
      )}
    </Modal>
  );
};
