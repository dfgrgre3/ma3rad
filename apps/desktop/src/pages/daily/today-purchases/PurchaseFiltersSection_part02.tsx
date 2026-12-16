import React from 'react';
import { Search, X } from 'lucide-react';
import { PAY_LABEL } from './constants';
import type { PurchaseFiltersSectionProps } from './PurchaseFiltersSection_part01';
import { usePurchaseLabels } from './usePurchaseLabels';

export const PurchaseFiltersSection: React.FC<PurchaseFiltersSectionProps> = ({
  filters, onChange, onClearFilters, hasFilters, statusCounts,
  suppliers, warehouses, methods, loading, rowsCount, filteredCount, filteredTotal, plain, fmt,
}) => {
  const { L, tpl } = usePurchaseLabels();
  const unit = L('unit-invoice', 'فاتورة توريد');
  return (
  <section className="rounded-xl border border-line bg-surface p-3 sm:p-4" aria-label={L('filters-aria', 'تصفية المشتريات')}>
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <div className="relative min-w-0 flex-1 lg:max-w-sm">
          <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input
            value={filters.search}
            onChange={(event) => onChange({ search: event.target.value })}
            placeholder={L('search-placeholder', 'ابحث برقم الفاتورة أو المورد أو الهاتف أو الملاحظات…')}
            aria-label={L('search-aria', 'البحث في مشتريات اليوم')}
            className="w-full rounded-lg border border-line bg-surface-muted py-2.5 pl-9 pr-9 text-xs text-ink outline-none transition placeholder:text-muted focus:border-warning focus:ring-2 focus:ring-warning/20 "
          />
          {filters.search && (
            <button type="button" onClick={() => onChange({ search: '' })} aria-label={L('clear-search-aria', 'مسح البحث')} className="absolute left-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:bg-surface-sunken hover:text-ink-secondary dark:hover:bg-primary">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-surface-muted p-1 " role="group" aria-label={L('filter-status-aria', 'تصفية حسب حالة السداد')}>
          {[
            { key: 'ALL', label: L('st-all', 'الكل') },
            { key: 'PAID', label: L('st-paid', 'مدفوعة') },
            { key: 'PARTIAL', label: L('st-partial', 'جزئيًا') },
            { key: 'UNPAID', label: L('st-unpaid', 'آجلة') },
          ].map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => onChange({ status: option.key })}
              aria-pressed={filters.status === option.key}
              className={`min-h-8 rounded-md px-2.5 text-[11px] font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-warning ${filters.status === option.key ? 'bg-surface text-warning shadow-sm dark:bg-primary dark:text-warning' : 'text-ink-secondary hover:bg-surface dark:hover:bg-primary'}`}
            >
              {option.label} <span className="tabular-nums text-muted">({plain(statusCounts[option.key] || 0)})</span>
            </button>
          ))}
        </div>

        <span className="text-[11px] font-semibold text-muted lg:ms-auto" aria-live="polite">
          {loading ? 'جارٍ التحديث…' : tpl('filter-count', '{filtered} من {total} {unit} · {amount}', { filtered: plain(filteredCount), total: plain(rowsCount), unit, amount: fmt(filteredTotal) })}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-muted ">{L('f-supplier', 'المورد')}</span>
          <select value={filters.supplierId} onChange={(event) => onChange({ supplierId: event.target.value })} className="min-h-9 rounded-lg border border-line bg-surface px-2 text-[11px] font-semibold text-ink outline-none focus:border-warning focus:ring-2 focus:ring-warning/20 ">
            <option value="ALL">{L('f-supplier-all', 'كل الموردين')}</option>
            {suppliers.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-muted ">{L('f-warehouse', 'المخزن')}</span>
          <select value={filters.warehouse} onChange={(event) => onChange({ warehouse: event.target.value })} className="min-h-9 rounded-lg border border-line bg-surface px-2 text-[11px] font-semibold text-ink outline-none focus:border-warning focus:ring-2 focus:ring-warning/20 ">
            <option value="ALL">{L('f-warehouse-all', 'كل المخازن')}</option>
            {warehouses.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-muted ">{L('f-paymethod', 'طريقة السداد')}</span>
          <select value={filters.paymentType} onChange={(event) => onChange({ paymentType: event.target.value })} className="min-h-9 rounded-lg border border-line bg-surface px-2 text-[11px] font-semibold text-ink outline-none focus:border-warning focus:ring-2 focus:ring-warning/20 ">
            <option value="ALL">{L('f-paymethod-all', 'كل الطرق')}</option>
            {methods.map((method) => <option key={method} value={method}>{PAY_LABEL[method] || method}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-muted ">{L('f-min', 'من مبلغ')}</span>
          <input type="number" min="0" step="0.01" value={filters.minAmount} onChange={(event) => onChange({ minAmount: event.target.value })} placeholder="0" className="min-h-9 rounded-lg border border-line bg-surface px-2 text-[11px] font-semibold tabular-nums text-ink outline-none focus:border-warning focus:ring-2 focus:ring-warning/20 " />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-bold text-muted ">{L('f-max', 'إلى مبلغ')}</span>
          <input type="number" min="0" step="0.01" value={filters.maxAmount} onChange={(event) => onChange({ maxAmount: event.target.value })} placeholder={L('max-none', 'بلا حد')} className="min-h-9 rounded-lg border border-line bg-surface px-2 text-[11px] font-semibold tabular-nums text-ink outline-none focus:border-warning focus:ring-2 focus:ring-warning/20 " />
        </label>
        <div className="flex items-end">
          <button type="button" onClick={onClearFilters} disabled={!hasFilters} className="min-h-9 w-full rounded-lg border border-line bg-surface px-2 text-[11px] font-bold text-ink-secondary transition hover:bg-surface-muted disabled:cursor-not-allowed disabled:opacity-40 dark:hover:bg-primary">
            {L('clear-filters', 'مسح الفلاتر')}
          </button>
        </div>
      </div>
    </div>
  </section>
  );
};
