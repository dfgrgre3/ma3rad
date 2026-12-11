import React from 'react';
import { RotateCcw, Search, Calendar, RefreshCw, Banknote, Wallet, TrendingDown, CheckCircle2 } from 'lucide-react';
import { OperationalFieldsFilter } from '../../../../components/products/OperationalFieldsFilter';
import { salesTpl } from '../../../../config/salesActivityCopy';
import type { ReturnsPageContext } from '../useReturnsPage';
import { fmt } from '../returnsHelpers';

import { Stat } from './Stat';

interface Props {
  ctx: ReturnsPageContext;
}

export const ReturnsFilters: React.FC<Props> = ({ ctx }) => {
  const { c, dateFrom, dateTo, fieldFilters, load, loading, operationalFields, ret, search, setDateFrom, setDateTo, setFieldFilters, setSearch, stats, topReasons } = ctx;
  return (
    <>
      <div className="p-4 bg-surface border-b border-line space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <Stat label={ret.statTotal} value={String(stats?.count ?? 0)} icon={RotateCcw} tone="text-ink bg-surface-muted border-line" />
          <Stat label={ret.statNet} value={fmt(stats?.totalAmount ?? 0)} icon={TrendingDown} tone="text-danger bg-danger-soft border-danger-border" />
          <Stat label={ret.statTax} value={fmt(stats?.taxAmount ?? 0)} icon={TrendingDown} tone="text-warning bg-warning-soft border-warning-border" />
          <Stat label={ret.statGross} value={fmt(stats?.grossAmount ?? 0)} icon={TrendingDown} tone="text-danger bg-danger-soft border-danger-border" />
          <Stat label={ret.statCashRefunded} value={fmt(stats?.cashRefunded ?? 0)} icon={Banknote} tone="text-warning bg-warning-soft border-warning-border" />
          <Stat label={ret.statCredited} value={fmt(stats?.creditedToBalance ?? 0)} icon={Wallet} tone="text-primary bg-accent-soft border-accent-border" />
          <Stat label={ret.statToday} value={`${stats?.todayCount ?? 0} • ${fmt(stats?.todayAmount ?? 0)} / ${fmt(stats?.todayTaxAmount ?? 0)} / ${fmt(stats?.todayGrossAmount ?? 0)}`} icon={CheckCircle2} tone="text-success bg-success-soft border-success-border" />
        </div>
        {!!stats?.returnsWithoutRecordedTax && (
          <p className="text-[11px] font-semibold text-warning">
            {salesTpl(ret.taxWarningTemplate, { count: stats.returnsWithoutRecordedTax })}
          </p>
        )}

        {topReasons.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold text-muted">{ret.topReasonsLabel}</span>
            {topReasons.map((r) => (
              <span key={r.reason} className="text-[10px] font-bold px-2 py-1 rounded-lg bg-danger-soft border border-danger-border text-danger">
                {r.reason} <span className="text-danger">×{r.count}</span> — {ret.reasonsNetLabel} {fmt(r.amount)}
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-col xl:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={ret.searchPlaceholder} className="w-full pl-4 pr-10 py-2 bg-surface-muted border border-line rounded-xl text-xs font-medium focus:outline-none focus:border-danger" />
          </div>
          <OperationalFieldsFilter fields={operationalFields} values={fieldFilters} onChange={setFieldFilters} />
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-surface-muted border border-line rounded-xl px-2 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-muted" />
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="bg-transparent text-[11px] font-bold outline-none" />
              <span className="text-muted">—</span>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="bg-transparent text-[11px] font-bold outline-none" />
            </div>
            <button onClick={load} className="p-2 bg-surface-muted border border-line rounded-xl text-ink-secondary hover:bg-surface-sunken" title={c.refreshTitle}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
          </div>
        </div>
      </div>
    </>
  );
};
