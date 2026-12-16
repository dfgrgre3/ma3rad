import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from './StateViews';
import { CentralFeaturePermissionService } from '../../services/domains/licensing/CentralFeaturePermissionService';
import { usePlatformControl } from '../../contexts/PlatformControlContext';

export interface DataTableColumn<T> {
  key: string;
  header: React.ReactNode;
  render: (row: T, index: number) => React.ReactNode;
  headerClassName?: string;
  className?: string;
  /** Optional numeric sizing hint; columns without one share the remaining space. */
  width?: number | string;
  align?: 'start' | 'center' | 'end';
  /** Hide this column below the given breakpoint on small screens. */
  hideBelow?: 'sm' | 'md' | 'lg';
}

export interface DataTableProps<T> {
  ariaLabel: string;
  columns: DataTableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  className?: string;
  tableClassName?: string;
  minWidth?: number;
  rowClassName?: (row: T) => string;
  onRowClick?: (row: T) => void;
  /** Renders an expandable detail row under rows matching this predicate. */
  isRowExpanded?: (row: T) => boolean;
  renderExpandedRow?: (row: T) => React.ReactNode;
  expandedRowClassName?: string;
  /** Optional server/client pagination footer. */
  page?: number;
  pageCount?: number;
  total?: number;
  pageSize?: number;
  onPageChange?: (page: number) => void;
  stickyHeader?: boolean;
  dense?: boolean;
  /** Optional table footer content (e.g. totals row). */
  footer?: React.ReactNode;
}

const ALIGN_CLASS = {
  start: 'text-start',
  center: 'text-center',
  end: 'text-end',
} as const;

const HIDE_BELOW_CLASS = {
  sm: 'hidden sm:table-cell',
  md: 'hidden md:table-cell',
  lg: 'hidden lg:table-cell',
} as const;

export function DataTable<T>({
  ariaLabel,
  columns,
  rows,
  rowKey,
  loading = false,
  error,
  onRetry,
  emptyTitle = 'لا توجد بيانات',
  emptyDescription,
  className = '',
  tableClassName = '',
  minWidth,
  rowClassName,
  onRowClick,
  isRowExpanded,
  renderExpandedRow,
  expandedRowClassName = '',
  page,
  pageCount,
  total,
  pageSize,
  onPageChange,
  stickyHeader = false,
  dense = false,
  footer,
}: DataTableProps<T>) {
  const currentPath =
    CentralFeaturePermissionService.getCurrentPath() ||
    (typeof window !== 'undefined' ? window.location.pathname : '');
  const isPlatformRoute = currentPath.startsWith('/platform');
  const { getTableOverride } = usePlatformControl();
  const tableOverride = !isPlatformRoute ? getTableOverride(currentPath, ariaLabel) : null;

  const effectiveColumns = React.useMemo(() => {
    if (!tableOverride?.columns?.length) return columns;
    return columns
      .map((col) => {
        const headerText = typeof col.header === 'string' ? col.header : '';
        const colOverride = tableOverride.columns.find(
          (c) => c.id === col.key || (headerText && c.label === headerText),
        );
        if (!colOverride) return col;
        if (colOverride.visible === false) return null;
        return colOverride.customLabel ? { ...col, header: colOverride.customLabel } : col;
      })
      .filter((col): col is DataTableColumn<T> => col !== null);
  }, [columns, tableOverride]);

  if (tableOverride && tableOverride.visible === false) {
    return null;
  }

  const effectiveOnRowClick = tableOverride?.readOnly ? undefined : onRowClick;

  if (loading) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={onRetry} />;
  if (rows.length === 0) return <EmptyState title={emptyTitle} description={emptyDescription} />;

  const showPagination = Boolean(onPageChange && pageCount && pageCount > 1 && page);
  const from = showPagination && pageSize ? (page! - 1) * pageSize + 1 : null;
  const to = showPagination && pageSize ? Math.min(page! * pageSize, total ?? page! * pageSize) : null;

  return (
    <div className={`erp-table-wrap ${className}`}>
      <div className="ui-table-scroll" role="region" aria-label={ariaLabel} tabIndex={0}>
        <table
          className={`ui-data-table ${stickyHeader ? 'erp-table--sticky' : ''} ${dense ? 'erp-table--dense' : ''} ${tableClassName}`}
          style={minWidth ? { minWidth } : undefined}
          data-control-id={ariaLabel}
        >
          <caption className="sr-only">{ariaLabel}</caption>
          <thead>
            <tr>
              {effectiveColumns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={`${ALIGN_CLASS[column.align ?? 'start']} ${column.hideBelow ? HIDE_BELOW_CLASS[column.hideBelow] : ''} ${column.headerClassName ?? ''}`}
                  style={column.width ? { width: column.width } : undefined}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const subRow = isRowExpanded?.(row) && renderExpandedRow ? renderExpandedRow(row) : null;
              return (
                <React.Fragment key={rowKey(row)}>
                  <tr
                    className={`${rowClassName?.(row) ?? ''} ${effectiveOnRowClick ? 'cursor-pointer' : ''}`}
                    onClick={effectiveOnRowClick ? () => effectiveOnRowClick(row) : undefined}
                  >
                    {effectiveColumns.map((column) => (
                      <td
                        key={column.key}
                        className={`${ALIGN_CLASS[column.align ?? 'start']} ${column.hideBelow ? HIDE_BELOW_CLASS[column.hideBelow] : ''} ${column.className ?? ''}`}
                      >
                        {column.render(row, index)}
                      </td>
                    ))}
                  </tr>
                  {subRow != null && (
                    <tr className={expandedRowClassName}>
                      <td colSpan={effectiveColumns.length}>{subRow}</td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
          {footer != null && <tfoot>{footer}</tfoot>}
        </table>
      </div>
      {showPagination && (
        <nav className="erp-pagination" aria-label="التنقل بين صفحات الجدول">
          <p className="erp-pagination__summary">
            {from !== null && to !== null ? `${from}–${to}` : rows.length}
            {typeof total === 'number' ? ` من ${total}` : ''}
          </p>
          <div className="erp-pagination__controls">
            <button
              type="button"
              className="erp-btn erp-btn--secondary erp-btn--sm erp-btn--icon"
              onClick={() => onPageChange!(page! - 1)}
              disabled={page! <= 1}
              aria-label="الصفحة السابقة"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <span className="erp-pagination__page" aria-current="page">
              {page} / {pageCount}
            </span>
            <button
              type="button"
              className="erp-btn erp-btn--secondary erp-btn--sm erp-btn--icon"
              onClick={() => onPageChange!(page! + 1)}
              disabled={page! >= pageCount!}
              aria-label="الصفحة التالية"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </nav>
      )}
    </div>
  );
}

export default DataTable;
