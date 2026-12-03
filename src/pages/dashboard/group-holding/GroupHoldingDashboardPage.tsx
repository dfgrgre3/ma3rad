import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  Factory,
  FolderKanban,
  Layers,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Wallet,
  Warehouse,
  Wifi,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';
import {
  GroupHoldingService,
  type GroupHoldingOverview,
  type GroupPeriodRange,
} from '../../../services/domains/dashboard/GroupHoldingService';

const PERIOD_OPTIONS: { value: GroupPeriodRange; label: string }[] = [
  { value: 'today', label: 'اليوم' },
  { value: 'month', label: 'الشهر الحالي' },
  { value: 'quarter', label: 'الربع الحالي' },
  { value: 'year', label: 'السنة الحالية' },
];

const fmtMoney = (n: number) =>
  new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(Math.round(n));

interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  subtitle?: React.ReactNode;
  icon: React.ReactNode;
  onClick?: () => void;
  valueClassName?: string;
}

const KpiCard: React.FC<KpiCardProps> = ({ label, value, subtitle, icon, onClick, valueClassName }) => {
  const content = (
    <>
      <div className="flex items-center justify-between text-xs text-muted">
        <span>{label}</span>
        {icon}
      </div>
      <div className={`mt-1.5 text-2xl font-black ${valueClassName ?? 'text-ink'}`}>{value}</div>
      {subtitle && <div className="mt-0.5 text-[11px] text-muted">{subtitle}</div>}
    </>
  );
  const cls = 'rounded-[2px] border border-line bg-surface p-3 text-right transition';
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${cls} hover:border-primary/50 hover:bg-surface-muted`}>
        {content}
      </button>
    );
  }
  return <div className={cls}>{content}</div>;
};

export const GroupHoldingDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const service = useMemo(() => new GroupHoldingService(), []);
  const [range, setRange] = useState<GroupPeriodRange>('month');
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>('');
  const [data, setData] = useState<GroupHoldingOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    try {
      const result = service.getOverview(range, selectedCompanyId || undefined);
      setData(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل بيانات لوحة المجموعة.');
    } finally {
      setLoading(false);
    }
  }, [range, selectedCompanyId, service]);

  useEffect(() => {
    load();
  }, [load]);

  const el = useActivityElements('/dashboard/group-holding');
  const show = (id: string) => el[id]?.visible !== false;
  const showFactories = show('factories');
  const showProjects = show('projects');
  const showProduction = show('production');
  const showIntercompany = show('intercompany');
  const showConsolidation = show('consolidation');
  const companyLabel = el['company-label']?.label ?? 'الشركة';
  const inventoryLabel = el['inventory-label']?.label ?? 'قيمة المخزون';
  const tableColumns = 5 +[showFactories, showProjects, showProduction].filter(Boolean).length;
  const totals = data?.totals;
  const companyQs = (companyId?: string) => (companyId ? `?company=${encodeURIComponent(companyId)}` : '');
  const mfgQs = (companyId?: string) =>
    `/manufacturing/orders${companyId ? `&company=${encodeURIComponent(companyId)}` : ''}`;

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Layers className="h-5 w-5" />}
        eyebrow="الإدارة الرئيسية للمجموعة"
        title="لوحة تحكم المجموعة (Group Holding)"
        description="الإدارة المالية · الرقابة · التقارير الموحدة · الصلاحيات — متابعة موحدة لجميع الشركات والفروع والمصانع والمشروعات والأداء المالي."
        actions={
          <span className="inline-flex items-center gap-1.5 rounded-[2px] border border-success-border bg-success-soft px-2.5 py-1 text-[11px] font-bold text-success">
            <Wifi className="h-3.5 w-3.5" />
            متصل بالنظام
          </span>
        }
      />

      {/* Controls */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-[2px] border border-[#d9d9d9] bg-surface p-3 dark:border-[#3d3d3d] dark:bg-[#2b2b2b]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-[#0078d4]" />
            <label htmlFor="group-company-filter" className="text-xs font-bold text-ink-secondary">
              {companyLabel}:
            </label>
            <select
              id="group-company-filter"
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              className="min-h-8 rounded-[2px] border border-line bg-surface px-2.5 text-xs font-semibold text-ink focus:border-primary focus:outline-none"
            >
              <option value="">جميع الشركات</option>
              {(data?.companies || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 rounded-[2px] border border-line bg-surface-muted p-0.5">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setRange(opt.value)}
                className={`rounded-[2px] px-2.5 py-1 text-xs font-bold transition ${
                  range === opt.value
                    ? 'bg-primary text-white'
                    : 'text-ink-secondary hover:bg-surface'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {showConsolidation && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate(`/finance/consolidation${companyQs(selectedCompanyId)}`)}
            >
              التقارير الموحدة
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={load}
            disabled={loading}
            leadingIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
          >
            تحديث
          </Button>
        </div>
      </section>

      {error && (
        <div className="rounded-[2px] border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">
          {error}
        </div>
      )}

      {/* Top KPIs */}
      {totals && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
          <KpiCard
            label="الشركات"
            value={totals.companies}
            icon={<Building2 className="h-4 w-4 text-primary" />}
            subtitle={`${totals.branches} فرع · ${totals.warehouses} مخزن`}
            onClick={() => navigate(`/admin${companyQs(selectedCompanyId)}`)}
          />
          {showFactories && <KpiCard
            label="المصانع"
            value={totals.factories}
            icon={<Factory className="h-4 w-4 text-primary" />}
            subtitle="مصانع مسجلة ضمن الهيكل التنظيمي"
            onClick={() => navigate(`/factories${companyQs(selectedCompanyId)}`)}
          />}
          {showProjects && <KpiCard
            label="المشروعات النشطة"
            value={totals.activeProjects}
            icon={<FolderKanban className="h-4 w-4 text-primary" />}
            subtitle={`إنجاز ${totals.projectCompletionPct}%`}
            onClick={() => navigate(`/projects${companyQs(selectedCompanyId)}`)}
          />}
          {showProduction && <KpiCard
            label="أوامر الإنتاج المفتوحة"
            value={totals.openManufacturingOrders}
            icon={<Factory className="h-4 w-4 text-warning" />}
            subtitle={`إنجاز المخطط ${totals.productionCompletionPct}%`}
            onClick={() => navigate(mfgQs(selectedCompanyId))}
          />}
          <KpiCard
            label={`الإيرادات (${data?.periodLabel})`}
            value={`${fmtMoney(totals.revenueBase)} ${totals.baseCurrency}`}
            icon={<TrendingUp className="h-4 w-4 text-success" />}
            subtitle={`المصروفات: ${fmtMoney(totals.expensesBase)} · مجمل الربح: ${fmtMoney(totals.grossProfit)}`}
            valueClassName="text-xl text-success"
          />
          <KpiCard
            label="صافي الربح"
            value={`${fmtMoney(totals.netProfitBase)} ${totals.baseCurrency}`}
            icon={
              totals.netProfitBase >= 0 ? (
                <Wallet className="h-4 w-4 text-success" />
              ) : (
                <TrendingDown className="h-4 w-4 text-danger" />
              )
            }
            subtitle={`${data?.from} → ${data?.to} · بعملة ${totals.baseCurrency}`}
            valueClassName={`text-xl ${totals.netProfitBase >= 0 ? 'text-success' : 'text-danger'}`}
            onClick={() => navigate(`/finance/consolidation${companyQs(selectedCompanyId)}`)}
          />
        </section>
      )}

      {/* Operational stats strip */}
      {totals && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <button
            type="button"
            onClick={() => navigate(`/inventory/reorder-planning${companyQs(selectedCompanyId)}`)}
            className="flex items-center justify-between rounded-[2px] border border-line bg-surface px-3 py-2.5 text-right transition hover:border-primary/50 hover:bg-surface-muted"
          >
            <span className="text-[11px] font-bold text-muted">{inventoryLabel} ({totals.baseCurrency})</span>
            <span className="text-sm font-black text-ink">{fmtMoney(totals.inventoryValueBase)}</span>
          </button>
          {showIntercompany && <button
            type="button"
            onClick={() => navigate(`/inventory/intercompany${companyQs(selectedCompanyId)}`)}
            className="flex items-center justify-between rounded-[2px] border border-line bg-surface px-3 py-2.5 text-right transition hover:border-primary/50 hover:bg-surface-muted"
          >
            <span className="text-[11px] font-bold text-muted">توريد بين الشركات ({totals.baseCurrency})</span>
            <span className="text-sm font-black text-ink">{fmtMoney(totals.intercompanyVolumeBase)}</span>
          </button>}
          <button
            type="button"
            onClick={() => navigate(`/approvals${companyQs(selectedCompanyId)}`)}
            className="flex items-center justify-between rounded-[2px] border border-line bg-surface px-3 py-2.5 text-right transition hover:border-primary/50 hover:bg-surface-muted"
          >
            <span className="text-[11px] font-bold text-muted">موافقات بانتظار الاعتماد</span>
            <span className={`text-sm font-black ${totals.pendingApprovals > 0 ? 'text-warning' : 'text-ink'}`}>
              {totals.pendingApprovals}
            </span>
          </button>
          {showProduction && <div className="flex items-center justify-between rounded-[2px] border border-line bg-surface px-3 py-2.5">
            <span className="text-[11px] font-bold text-muted">إنجاز الإنتاج المخطط</span>
            <span className="text-sm font-black text-ink">{totals.productionCompletionPct}%</span>
          </div>}
          {showProjects && <div className="flex items-center justify-between rounded-[2px] border border-line bg-surface px-3 py-2.5">
            <span className="text-[11px] font-bold text-muted">إنجاز المشروعات</span>
            <span className="text-sm font-black text-ink">{totals.projectCompletionPct}%</span>
          </div>}
        </section>
      )}

      {/* Alerts + Companies Table */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Companies Breakdown */}
        <section className="lg:col-span-2 rounded-[2px] border border-line bg-surface">
          <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <h2 className="text-xs font-extrabold text-ink">أداء شركات المجموعة</h2>
            <button
              type="button"
              onClick={() => navigate('/admin')}
              className="text-[11px] font-bold text-primary hover:underline"
            >
              إدارة الشركات
            </button>
          </header>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                <tr>
                  <th className="px-3 py-2 font-bold">{companyLabel}</th>
                  <th className="px-3 py-2 font-bold">{showFactories ? 'الفروع / المخازن / المصانع' : 'الفروع / المخازن'}</th>
                  {showProjects && <th className="px-3 py-2 font-bold">المشروعات</th>}
                  {showProduction && <th className="px-3 py-2 font-bold">أوامر الإنتاج</th>}
                  <th className="px-3 py-2 font-bold">الإيرادات</th>
                  <th className="px-3 py-2 font-bold">المصروفات</th>
                  <th className="px-3 py-2 font-bold">الصافي</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {(data?.companies || []).length === 0 ? (
                  <tr>
                    <td colSpan={tableColumns} className="px-3 py-8 text-center text-muted">
                      لا توجد شركات مسجلة ضمن نطاق صلاحيتك.
                    </td>
                  </tr>
                ) : (
                  (data?.companies || []).map((c) => (
                    <tr key={c.id} className="hover:bg-surface-muted/50">
                      <td className="px-3 py-2.5 font-bold text-ink">
                        <div>{c.name}</div>
                        <div className="font-mono text-[10px] text-muted">{c.code} · {c.currency}</div>
                      </td>
                      <td className="px-3 py-2.5 text-ink-secondary">
                        <span className="inline-flex items-center gap-1">
                          <Warehouse className="h-3 w-3 text-muted" />
                          {c.branchCount} / {c.warehouseCount}
                          {showFactories && (
                            <>
                              {' / '}
                              <button
                                type="button"
                                onClick={() => navigate(`/factories${companyQs(c.id)}`)}
                                className="font-semibold text-primary hover:underline"
                              >
                                {c.factoryCount}
                              </button>
                            </>
                          )}
                        </span>
                      </td>
                      {showProjects && <td className="px-3 py-2.5 font-semibold">
                        <button
                          type="button"
                          onClick={() => navigate(`/projects${companyQs(c.id)}`)}
                          className="font-semibold text-primary hover:underline"
                        >
                          {c.activeProjects}
                        </button>
                      </td>}
                      {showProduction && <td className="px-3 py-2.5 font-semibold">
                        <button
                          type="button"
                          onClick={() => navigate(mfgQs(c.id))}
                          className="font-semibold text-primary hover:underline"
                        >
                          {c.openOrders}
                        </button>
                      </td>}
                      <td className="px-3 py-2.5 font-bold text-success">
                        {fmtMoney(c.revenue)} <span className="text-[10px] font-semibold text-muted">{c.currency}</span>
                        {c.currency !== totals?.baseCurrency && (
                          <div className="text-[10px] font-semibold text-muted">≈ {fmtMoney(c.revenueBase)} {totals?.baseCurrency}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-bold text-ink-secondary">
                        {fmtMoney(c.expenses)} <span className="text-[10px] font-semibold text-muted">{c.currency}</span>
                      </td>
                      <td
                        className={`px-3 py-2.5 font-black ${
                          c.netProfit >= 0 ? 'text-success' : 'text-danger'
                        }`}
                      >
                        {fmtMoney(c.netProfit)} <span className="text-[10px] font-semibold text-muted">{c.currency}</span>
                        <div className="text-[10px] font-semibold text-muted">
                          مجمل الربح: {fmtMoney(c.grossProfit)}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Alerts */}
        <section className="rounded-[2px] border border-line bg-surface">
          <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
            <h2 className="text-xs font-extrabold text-ink">قائمة التنبيهات</h2>
            <AlertTriangle className="h-4 w-4 text-warning" />
          </header>
          <div className="divide-y divide-line p-2">
            {(data?.alerts || []).length === 0 ? (
              <p className="py-8 text-center text-xs text-muted">لا توجد تنبيهات حرجة حالياً.</p>
            ) : (
              (data?.alerts || []).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => navigate(a.link)}
                  className="flex w-full flex-col gap-0.5 rounded-[2px] p-2.5 text-right transition hover:bg-surface-muted"
                >
                  <span
                    className={`flex items-center gap-1.5 text-xs font-bold ${
                      a.severity === 'danger'
                        ? 'text-danger'
                        : a.severity === 'warning'
                          ? 'text-warning'
                          : 'text-primary'
                    }`}
                  >
                    {a.type === 'approval' && <BadgeCheck className="h-3.5 w-3.5" />}
                    {a.title}
                  </span>
                  <span className="text-[11px] text-muted">{a.subtitle}</span>
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
};
export default GroupHoldingDashboardPage;
