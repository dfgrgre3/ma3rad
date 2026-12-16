import React, { useMemo } from 'react';
import { Download, FileText, LayoutDashboard, RefreshCw, UtensilsCrossed } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { CustomizePanel } from './RestaurantDashboardWidgets';
import { DASHBOARD_WIDGETS } from './dashboardLayout';
import { HiddenItemsContext } from './itemGate';
import { useRestaurantDashboard } from './useRestaurantDashboard';
import { DashboardQuickActionsSection } from './sections/DashboardQuickActionsSection';
import { DashboardAlertsSection } from './sections/DashboardAlertsSection';
import { DashboardKpisSection } from './sections/DashboardKpisSection';
import { DashboardModelKpisSection } from './sections/DashboardModelKpisSection';
import { DashboardLiveOpsSection } from './sections/DashboardLiveOpsSection';
import { DashboardInsightsSection } from './sections/DashboardInsightsSection';
import { DashboardSalesAnalysisSection } from './sections/DashboardSalesAnalysisSection';
import { DashboardMenuPerformanceSection } from './sections/DashboardMenuPerformanceSection';
import { DashboardInventorySection } from './sections/DashboardInventorySection';
import { DashboardStaffSection } from './sections/DashboardStaffSection';
import { DashboardOperationsSection } from './sections/DashboardOperationsSection';
import { DashboardFloorSection } from './sections/DashboardFloorSection';
import { DashboardDecisionsSection } from './sections/DashboardDecisionsSection';
import { DashboardProfitabilitySection } from './sections/DashboardProfitabilitySection';
import { DashboardBranchesSection } from './sections/DashboardBranchesSection';
import { DashboardForecastSection } from './sections/DashboardForecastSection';
import { type DashboardWidgetId } from './dashboardLayout';
import { SERVICE_MODE_LABEL, PeriodKey, PERIOD_LABEL } from './dashboardHelpers';

export const RestaurantDashboardPage: React.FC = () => {
  const ctx = useRestaurantDashboard();
  const { activeLayout, alerts, allowedWidgetIds, branchId, branchName, branches, can, canExport, channelFilter, checkedAt, createLayout, currentUser, customFrom, customTo, customizing, deleteLayout, error, extrasLoading, filtersActive, handleExport, insights, kpis, layoutFromRole, layoutStore, liveOps, load, modeFilter, modelKpis, overview, overviewError, payFilter, period, persistStore, quickActions, rangeLabel, saveRole, setActiveLayoutId, setChannelFilter, setCustomFrom, setCustomTo, setCustomizing, setModeFilter, setPayFilter, setPeriod, switchBranch, updateLayout } = ctx;

  const sections: Record<DashboardWidgetId, React.ReactNode> = {
    decisions: <DashboardDecisionsSection ctx={ctx} />,
    profitability: <DashboardProfitabilitySection ctx={ctx} />,
    branches: <DashboardBranchesSection ctx={ctx} />,
    forecast: <DashboardForecastSection ctx={ctx} />,
    quickActions: <DashboardQuickActionsSection ctx={ctx} />,
    alerts: <DashboardAlertsSection ctx={ctx} />,
    kpis: <DashboardKpisSection ctx={ctx} />,
    modelKpis: <DashboardModelKpisSection ctx={ctx} />,
    liveOps: <DashboardLiveOpsSection ctx={ctx} />,
    insights: <DashboardInsightsSection ctx={ctx} />,
    salesAnalysis: <DashboardSalesAnalysisSection ctx={ctx} />,
    menuPerformance: <DashboardMenuPerformanceSection ctx={ctx} />,
    inventory: <DashboardInventorySection ctx={ctx} />,
    staff: <DashboardStaffSection ctx={ctx} />,
    operations: <DashboardOperationsSection ctx={ctx} />,
    floor: <DashboardFloorSection ctx={ctx} />,
  };

  const hiddenSet = new Set(activeLayout.hidden);
  const hiddenItemSet = useMemo(() => new Set(activeLayout.hiddenItems ?? []), [activeLayout.hiddenItems]);
  const renderedOrder = activeLayout.order.filter((id) => allowedWidgetIds.has(id) && !hiddenSet.has(id));

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <PageHeader
        title={`مرحبًا، ${currentUser?.fullName ?? 'بك'}`}
        description={`لوحة تحكم المطعم · ${branchName} · ${new Date().toLocaleDateString('ar-EG', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}`}
        icon={<UtensilsCrossed className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={load} aria-label="تحديث البيانات"><RefreshCw className="h-4 w-4" /></Button>
            <Button size="sm" variant="secondary" onClick={() => setCustomizing((v) => !v)}>
              <LayoutDashboard className="ml-1 h-3.5 w-3.5" /> تخصيص لوحة التحكم
            </Button>
            {canExport && (
              <>
                <Button size="sm" variant="secondary" onClick={() => handleExport('excel')} disabled={!overview}>
                  <Download className="ml-1 h-3.5 w-3.5" /> تصدير التقرير
                </Button>
                <Button size="sm" variant="secondary" onClick={() => handleExport('pdf')} disabled={!overview}>
                  <FileText className="ml-1 h-3.5 w-3.5" /> PDF
                </Button>
              </>
            )}
          </div>
        }
      />

      {/* Filters: period + branch */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-lg border p-0.5">
          {(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`rounded-md px-3 py-1 text-xs font-bold transition ${period === p ? 'bg-[var(--win-accent)] text-white' : 'text-muted hover:bg-surface'}`}
            >
              {PERIOD_LABEL[p]}
            </button>
          ))}
        </div>
        {period === 'custom' && (
          <>
            <input type="date" className="rounded-lg border px-2 py-1.5 text-xs" value={customFrom} onChange={(e) => setCustomFrom(e.target.value)} />
            <span className="text-xs text-muted">إلى</span>
            <input type="date" className="rounded-lg border px-2 py-1.5 text-xs" value={customTo} onChange={(e) => setCustomTo(e.target.value)} />
          </>
        )}
        <select className="rounded-lg border px-2 py-1.5 text-xs" value={channelFilter} onChange={(e) => setChannelFilter(e.target.value)} aria-label="قناة البيع">
          <option value="">كل القنوات</option>
          <option value="POS">الكاشير (POS)</option>
          <option value="QR">طلب ذاتي QR</option>
        </select>
        <select className="rounded-lg border px-2 py-1.5 text-xs" value={modeFilter} onChange={(e) => setModeFilter(e.target.value)} aria-label="نوع الخدمة">
          <option value="">كل أنواع الخدمة</option>
          {Object.entries(SERVICE_MODE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="rounded-lg border px-2 py-1.5 text-xs" value={payFilter} onChange={(e) => setPayFilter(e.target.value)} aria-label="حالة التحصيل">
          <option value="">كل حالات التحصيل</option>
          <option value="PAID">مدفوعة</option>
          <option value="PARTIAL">جزئية</option>
          <option value="UNPAID">غير مدفوعة</option>
        </select>
        {filtersActive && (
          <Button size="sm" variant="ghost" onClick={() => { setChannelFilter(''); setModeFilter(''); setPayFilter(''); }}>مسح الفلاتر</Button>
        )}
        {branches.length > 1 && (
          <select
            className="rounded-lg border px-2 py-1.5 text-xs"
            value={branchId}
            onChange={(e) => switchBranch(e.target.value)}
            aria-label="تحديد الفرع"
          >
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        <span className="mr-auto text-[11px] font-semibold text-muted">
          {branchName} · {rangeLabel}{filtersActive ? ' · مفلتر' : ''} · آخر تحديث {checkedAt.toLocaleTimeString('ar-EG')}{extrasLoading ? ' · جارٍ تحميل باقي الأقسام…' : ''} · المصدر: قاعدة بيانات المنشأة المحلية
        </span>
      </div>

      {customizing && (
        <CustomizePanel
          store={layoutStore}
          activeId={activeLayout.id}
          allowedIds={allowedWidgetIds}
          canSaveRoleTemplate={can('restaurant.settings.manage')}
          fromRole={layoutFromRole}
          onSelect={setActiveLayoutId}
          onChange={updateLayout}
          onCreate={createLayout}
          onDelete={deleteLayout}
          onSetDefault={(id) => persistStore({ ...layoutStore, defaultId: id })}
          onSaveRole={saveRole}
          onClose={() => setCustomizing(false)}
        />
      )}

      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}
      {overviewError && (
        <div className="rounded-xl border border-warning-border bg-warning-soft p-3 text-xs font-bold text-warning">
          {overviewError} — يتم عرض المؤشرات الأساسية فقط.
        </div>
      )}

      <HiddenItemsContext.Provider value={hiddenItemSet}>
      {renderedOrder.map((id) => {
        const node = sections[id];
        return node ? <section key={id} aria-label={DASHBOARD_WIDGETS.find((w) => w.id === id)?.label}>{node}</section> : null;
      })}
      </HiddenItemsContext.Provider>
    </div>
  );
};

export default RestaurantDashboardPage;
