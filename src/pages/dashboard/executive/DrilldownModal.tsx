import React from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowUpLeft, Loader2 } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { commandFormatters } from '../../../services/domains/dashboard/ExecutiveCommandService';
import type { DrilldownKey, DrilldownResult } from '../../../types/dashboard/executiveCommand';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';
import { useBusinessProfileMeta } from '../../../hooks/domains/config/useBusinessTerm';
import { getEffectiveBusinessType } from '../../../services/domains/config/BusinessTypeService';
import { isActivityPathHidden } from '../../../config/activityPageVisibility';

interface DrilldownModalProps {
  open: boolean;
  result: DrilldownResult | null;
  loading: boolean;
  error: string | null;
  onClose: () => void;
  onRetry: () => void;
}

const FULL_RECORD_ROUTE: Partial<Record<DrilldownKey, string>> = {
  sales: '/sales',
  salesMonth: '/sales',
  salesToday: '/sales',
  profit: '/finance',
  expenses: '/finance/expenses',
  expensesToday: '/finance/expenses',
  collections: '/finance/receivables?tab=payments',
  receivables: '/finance/receivables?tab=debts',
  overdueInvoices: '/finance/receivables?tab=debts',
  cashBalance: '/cashboxes',
  inventory: '/inventory/valuation',
  inventoryValue: '/inventory/valuation',
  topProducts: '/sales/analytics',
  slowMoving: '/inventory/reorder-planning',
  branches: '/branches',
  employees: '/employees/commissions',
  cashFlow: '/finance/cash-forecast',
  purchases: '/purchases',
  lowStock: '/inventory/reorder-planning',
  comparison: '/reports?tab=finance',
};

/**
 * «فتح السجل الكامل» يتبع صفحة السجلات الخاصة بكل نشاط: المصنع بلا /sales
 * فيوجَّه إلى أوامر الإنتاج/مبيعات اليوم، والمطعم إلى سجل طلباته.
 */
const ACTIVITY_RECORD_ROUTES: Record<string, Partial<Record<DrilldownKey, string>>> = {
  manufacturing: {
    sales: '/daily/sales',
    salesMonth: '/daily/sales',
    salesToday: '/daily/sales',
    topProducts: '/products',
  },
  restaurant: {
    sales: '/restaurant/orders',
    salesMonth: '/restaurant/orders',
    salesToday: '/restaurant/orders',
    topProducts: '/restaurant/menu',
  },
};

function formatCell(value: string | number | null, type: DrilldownResult['columns'][number]['type']): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value !== 'number') return String(value);
  if (type === 'money') return commandFormatters.money(value);
  if (type === 'percent') return `${value.toLocaleString('ar-EG', { maximumFractionDigits: 1 })}%`;
  if (type === 'number') return commandFormatters.numberAr(value);
  return String(value);
}

export const DrilldownModal: React.FC<DrilldownModalProps> = ({
  open,
  result,
  loading,
  error,
  onClose,
  onRetry,
}) => {
  const businessType = getEffectiveBusinessType();
  const override = result ? ACTIVITY_RECORD_ROUTES[businessType]?.[result.key] : undefined;
  const baseRoute = result ? FULL_RECORD_ROUTE[result.key] : undefined;
  const route = override && !isActivityPathHidden(override, businessType)
    ? override
    : baseRoute && !isActivityPathHidden(baseRoute.split('?')[0], businessType)
      ? baseRoute
      : undefined;
  const ui = useActivityElements('/dashboard/executive');
  const profileMeta = useBusinessProfileMeta();
  const isCustom = profileMeta.businessType === 'custom';
  const activityName = profileMeta.label;
  const t = (id: string, fallback: string, customText?: (name: string) => string) =>
    isCustom && customText ? customText(activityName) : ui[id]?.label ?? fallback;
  const tp = (id: string, fallback: string, vars: Record<string, string>) =>
    Object.entries(vars).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), t(id, fallback));

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={result?.title ?? t('exec-drill-title','تفاصيل المؤشر',(name)=>`تفاصيل مؤشر ${name}`)}
      description={result?.subtitle}
      size="xl"
      footer={(
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[#767676] dark:text-[#a6a6a6]">
            {result ? tp('exec-drill-records','{count} سجل',{count:commandFormatters.count(result.rows.length)}) : t('exec-drill-loading-records','جارٍ تحميل السجلات')}
          </span>
          <span className="flex items-center gap-2">
            {route && result && result.rows.length > 0 && (
              <Link to={route} className="win-btn win-btn--ghost !min-h-8 !text-[11px]" onClick={onClose}>
                <ArrowUpLeft className="h-3.5 w-3.5" />
                {t('exec-drill-open','فتح السجل الكامل')}
              </Link>
            )}
            <button type="button" className="win-btn win-btn--primary !min-h-8 !text-[11px]" onClick={onClose}>
              {t('exec-drill-close','إغلاق')}
            </button>
          </span>
        </div>
      )}
    >
      {loading && (
        <div className="flex flex-col items-center justify-center gap-2 py-14 text-[#4d4d4d] dark:text-[#c8c8c8]" role="status">
          <Loader2 className="h-6 w-6 animate-spin text-[#0078d4]" />
          <span className="text-xs font-semibold">{t('exec-drill-gathering','جارٍ تجميع السجلات التي كوّنت الرقم…')}</span>
        </div>
      )}

      {!loading && error && (
        <div role="alert" className="rounded-lg border border-danger-border bg-danger-soft p-4 text-sm text-danger dark:bg-danger/30 ">
          <div className="flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </div>
          <button type="button" onClick={onRetry} className="mt-3 rounded bg-danger px-3 py-1.5 text-xs font-bold text-white hover:bg-danger">
            {t('exec-retry','إعادة المحاولة')}
          </button>
        </div>
      )}

      {!loading && !error && result && (
        <div className="space-y-3">
          {result.totals.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {result.totals.map((total) => (
                <span key={total.label} className="rounded-[2px] border border-[#d9d9d9] bg-[#fafafa] px-3 py-1.5 text-[11px] dark:border-[#4a4a4a] dark:bg-[#323232]">
                  <span className="text-[#767676] dark:text-[#a6a6a6]">{total.label}: </span>
                  <strong className="tabular-nums text-[#1b1b1b] dark:text-[#f0f0f0]">
                    {total.type === 'money' ? commandFormatters.money(total.value) : commandFormatters.numberAr(total.value)}
                  </strong>
                </span>
              ))}
            </div>
          )}

          {result.note && (
            <p className="rounded-[2px] border border-[#c7e0f4] bg-[#f0f6fc] px-3 py-2 text-[11px] text-[#005a9e] dark:border-[#0f3550] dark:bg-[#0f3550]/40 dark:text-[#8ec8f5]">
              {result.note}
            </p>
          )}

          {result.rows.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#d9d9d9] p-10 text-center text-xs font-semibold text-[#767676] dark:border-[#4a4a4a] dark:text-[#a6a6a6]">
              {t('exec-drill-empty','لا توجد سجلات مطابقة لهذا المؤشر في الفترة المحددة.')}
            </div>
          ) : (
            <div className="max-h-[60vh] overflow-auto rounded-[2px] border border-[#d9d9d9] dark:border-[#4a4a4a]">
              <DataTable
                ariaLabel={t('exec-drill-title','تفاصيل المؤشر')}
                rows={result.rows.map((row: any, index: number) => ({ ...row, __index: index }))}
                rowKey={(row: any) => String(row.__index)}
                minWidth={680}
                dense
                stickyHeader
                tableClassName="border-collapse text-right text-[11px]"
                columns={result.columns.map((column: any) => ({
                  key: column.key,
                  header: <span className="font-bold text-[#4d4d4d] dark:text-[#c8c8c8]">{column.label}</span>,
                  headerClassName: 'whitespace-nowrap border-b border-[#d9d9d9] dark:border-[#4a4a4a]',
                  render: (row: any) => (
                    <span className={`whitespace-nowrap px-3 py-2 ${
                      column.type === 'money' || column.type === 'number' || column.type === 'percent'
                        ? 'tabular-nums text-[#1b1b1b] dark:text-[#f0f0f0]'
                        : 'text-[#4d4d4d] dark:text-[#c8c8c8]'
                    }`}>
                      {formatCell(row[column.key] ?? null, column.type)}
                    </span>
                  ),
                }))}
              />
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};
