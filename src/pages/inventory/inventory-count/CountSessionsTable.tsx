import React from 'react';
import { CheckCircle2, ChevronRight, FileText } from 'lucide-react';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { fmtCountCurrency } from './helpers';
import { prodTpl } from '../../../config/productsActivityCopy';
import type { ProductsActivityCopy } from '../../../config/productsActivityCopy';
import type { CountSession } from '../../../types/inventory/countSessions';

interface CountSessionsTableProps {
  pc: ProductsActivityCopy;
  loading: boolean;
  sessions: CountSession[];
  onOpenSession: (session: CountSession) => void;
}

export const CountSessionsTable: React.FC<CountSessionsTableProps> = ({ pc, loading, sessions, onOpenSession }) => {
  const columns: DataTableColumn<CountSession>[] = [
    {
      key: 'code',
      header: pc.cntColCode,
      className: 'font-mono font-bold text-primary',
      render: (session) => session.code,
    },
    {
      key: 'warehouse',
      header: pc.cntColWarehouse,
      className: 'font-medium',
      render: (session) => session.warehouse,
    },
    { key: 'date', header: pc.cntColDate, className: 'text-[var(--cerami-muted)]', render: (session) => session.startDate },
    { key: 'owner', header: pc.cntColOwner, render: (session) => session.countedBy },
    {
      key: 'items',
      header: pc.cntColItems,
      className: 'font-bold',
      render: (session) => prodTpl(pc.cntItemsTemplate, { count: session.itemsCount }),
    },
    {
      key: 'variance-count',
      header: pc.cntColVariance,
      render: (session) => session.status === 'POSTED' ? prodTpl(pc.cntVarianceTemplate, { count: session.itemsWithVariance }) : '—',
    },
    {
      key: 'variance-value',
      header: pc.cntColVarianceValue,
      className: 'font-mono',
      render: (session) => session.status !== 'POSTED'
        ? '—'
        : session.totalVarianceValue > 0
          ? <span className="font-bold text-[var(--cerami-danger)]">{fmtCountCurrency(session.totalVarianceValue)}</span>
          : <span className="text-[var(--cerami-success)]">{pc.cntMatch}</span>,
    },
    {
      key: 'status',
      header: pc.cntColStatus,
      render: (session) => session.status === 'POSTED' ? (
        <span className="inline-flex w-fit items-center gap-1 rounded-full border border-success/20 bg-success/10 px-2 py-0.5 text-[10px] font-bold text-success">
          <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> {pc.cntStPosted}
        </span>
      ) : session.status === 'REVIEW' ? (
        <span className="rounded-full border border-accent-border bg-accent-soft px-2 py-0.5 text-[10px] font-bold text-primary">{pc.cntStReview}</span>
      ) : session.status === 'CANCELLED' ? (
        <span className="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-[10px] font-bold text-muted">{pc.cntStCancelled}</span>
      ) : (
        <span className="inline-flex w-fit items-center gap-1 rounded-full border border-warning/20 bg-warning/10 px-2 py-0.5 text-[10px] font-bold text-warning">
          {pc.cntStCounting}
        </span>
      ),
    },
    {
      key: 'actions',
      header: pc.cntColActions,
      render: (session) => (
        <button
          type="button"
          onClick={() => onOpenSession(session)}
          className="inline-flex items-center gap-1 rounded px-1 py-1 text-xs font-bold text-primary transition-colors hover:text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cerami-primary)]"
        >
          <FileText className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{session.status === 'POSTED' ? pc.cntViewReport : pc.cntEnterCount}</span>
          <ChevronRight className="h-3 w-3" aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <DataTable
      ariaLabel={pc.cntTableAria}
      columns={columns}
      rows={sessions}
      rowKey={(session) => session.id}
      loading={loading}
      emptyTitle={pc.cntEmpty}
      tableClassName="text-sm"
      minWidth={900}
      rowClassName={() => 'transition-colors hover:bg-[var(--cerami-surface-muted)]'}
    />
  );
};
