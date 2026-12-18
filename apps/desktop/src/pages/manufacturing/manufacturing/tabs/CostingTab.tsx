import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { exportToExcel } from '../../../../utils/export/export';
import { Coins, Download, FlaskConical, Wrench, Zap } from 'lucide-react';
import type { EnergyConsumptionReport, ProductEnergyReport } from '../../../../services/domains/manufacturing/ManufacturingService';
import { createRoutedManufacturingService } from '../../../../services/domains/manufacturing/manufacturingLanOps';
import type { OrderVarianceDecomposition, StandardCostSnapshot } from '../../../../services/domains/manufacturing/ManufacturingService/costingVariance';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import type { TabProps } from './OverviewTab';
import { statusBadge } from './OverviewTab';
import { CostingCockpitPanel } from './costing/CostingCockpitPanel';
import { SourceGate } from '../ManufacturingSource';

const STATUS_LABEL: Record<string, string> = {
  PLANNED: 'مخطط', RELEASED: 'صادر', IN_PROGRESS: 'قيد التنفيذ', COMPLETED: 'مكتمل', CANCELLED: 'ملغى',
};

export const CostingTab: React.FC<TabProps> = ({ data, siteId, toast, reload, canManage, loadState }) => {
  const report = data.costReport;
  const can = usePermission();
  const canFreeze = can('manufacturing.costing.freeze');
  const service = React.useMemo(() => createRoutedManufacturingService(), []);
  const [simOrderId, setSimOrderId] = React.useState('');
  const [simScale, setSimScale] = React.useState('1');
  const [simRows, setSimRows] = React.useState<any[] | null>(null);
  const [energyFrom, setEnergyFrom] = React.useState('');
  const [energyTo, setEnergyTo] = React.useState('');
  const [energyReport, setEnergyReport] = React.useState<EnergyConsumptionReport | null>(null);
  const [energyProducts, setEnergyProducts] = React.useState<ProductEnergyReport | null>(null);

  const [varRows, setVarRows] = React.useState<OrderVarianceDecomposition[] | null>(null);
  const [stdHistory, setStdHistory] = React.useState<StandardCostSnapshot[]>([]);
  const [freezeProductId, setFreezeProductId] = React.useState('');
  const [freezeMsg, setFreezeMsg] = React.useState<string | null>(null);

  // All standard-cost operations go through the routed manufacturing service:
  // freezeStandardCost is a LAN op, so on a client it runs on the Host
  // (idempotently, as the cashier) instead of writing the local replica.
  const loadVariance = () => {
    try {
      setVarRows(service.getVarianceDecomposition(siteId || undefined));
      setStdHistory(service.listStandardCosts());
    } catch (e) { setFreezeMsg((e as Error).message); }
  };
  const productOptions = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const o of report.orders) seen.set(o.productId, o.productName);
    return [...seen.entries()];
  }, [report.orders]);
  const runFreeze = async (freeze: boolean) => {
    if (!freezeProductId) { setFreezeMsg('اختر المنتج أولاً.'); return; }
    try {
      if (freeze) {
        const snap = await service.freezeStandardCost(freezeProductId);
        setFreezeMsg(`تم تجميد التكلفة المعيارية — الإصدار ${snap.version}: ${snap.totalCost.toLocaleString()} للوحدة.`);
        loadVariance();
      } else {
        const r = service.rollupStandardCost(freezeProductId);
        setFreezeMsg(`تجميع التكلفة (معاينة): مواد ${r.materialCost.toLocaleString()} + عمالة ${r.laborCost.toLocaleString()} + تكاليف صناعية ${r.overheadCost.toLocaleString()} = ${r.totalCost.toLocaleString()} (منها هالك مسموح ${r.scrapAllowanceCost.toLocaleString()}).`);
      }
    } catch (e) { setFreezeMsg((e as Error).message); }
  };
  const fmtVar = (v: number) => (
    <span className={v > 0 ? 'text-danger' : v < 0 ? 'text-success' : 'text-muted'}>{v > 0 ? '+' : ''}{v.toLocaleString()}</span>
  );

  const runEnergy = () => {
    const opts = {
      from: energyFrom || undefined,
      to: energyTo || undefined,
    };
    setEnergyReport(service.getEnergyConsumptionReport(opts));
    setEnergyProducts(service.getProductEnergyCost(opts));
  };

  const scheduledOrders = React.useMemo(() => {
    const seen = new Map<string, string>();
    for (const row of data.productionSchedule) seen.set(row.orderId, row.orderNumber);
    return [...seen.entries()].map(([id, number]) => ({ id, number }));
  }, [data.productionSchedule]);

  const runSimulation = () => {
    const scale = Number(simScale);
    setSimRows(service.getProductionSchedule({
      excludeOrderIds: simOrderId ? [simOrderId] : [],
      minutesScale: Number.isFinite(scale) && scale > 0 ? scale : 1,
      siteId: siteId || undefined,
    }));
  };

  const exportReport = () => {
    exportToExcel({
      title: 'تقرير تكاليف الإنتاج',
      columns: [
        { key: 'orderNumber', label: 'رقم الأمر' },
        { key: 'productName', label: 'المنتج' },
        { key: 'quantity', label: 'الكمية' },
        { key: 'status', label: 'الحالة' },
        { key: 'materialCost', label: 'تكلفة المواد' },
        { key: 'laborCost', label: 'تكلفة العمالة' },
        { key: 'energyCost', label: 'تكلفة الطاقة' },
        { key: 'totalCost', label: 'الإجمالي' },
        { key: 'costPerUnit', label: 'تكلفة الوحدة' },
      ],
      rows: report.orders.map((row) => ({
        orderNumber: row.orderNumber,
        productName: row.productName,
        quantity: row.quantity,
        status: STATUS_LABEL[row.status] || row.status,
        materialCost: row.materialCost,
        laborCost: row.laborCost,
        energyCost: row.energyCost ?? 0,
        totalCost: row.totalCost,
        costPerUnit: row.costPerUnit,
      })),
      fileName: 'manufacturing-cost-report',
      kpis: [
        { label: 'إجمالي المواد', value: report.totalMaterialCost },
        { label: 'إجمالي العمالة', value: report.totalLaborCost },
        { label: 'الإجمالي', value: report.totalCost },
        { label: 'تكاليف الصيانة', value: report.maintenanceCost || 0 },
        { label: 'الكمية', value: report.totalQuantity },
      ],
      permission: 'manufacturing.export',
    });
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {[
          { label: 'إجمالي تكلفة المواد', value: report.totalMaterialCost },
          { label: 'إجمالي تكلفة العمالة', value: report.totalLaborCost },
          { label: 'إجمالي التكلفة', value: report.totalCost, strong: true },
          { label: 'التكلفة المعيارية', value: report.orders.reduce((s, r) => s + (r.standardCost || 0), 0) },
          { label: 'إجمالي الانحراف', value: report.orders.reduce((s, r) => s + (r.costVariance || 0), 0), strong: true },
          { label: 'إجمالي الكمية المنتجة', value: report.totalQuantity },
        ].map((kpi) => (
          <div key={kpi.label} className={`rounded-xl border p-4 ${kpi.strong ? 'border-accent-border bg-accent-soft' : 'border-line bg-surface'}`}>
            <div className="text-[11px] font-bold text-muted">{kpi.label}</div>
            <div className={`mt-1 text-2xl font-black ${kpi.strong ? 'text-primary' : 'text-ink'}`}>{Number(kpi.value).toLocaleString()}</div>
          </div>
        ))}
      </div>

      <CostingCockpitPanel service={service} data={data} reload={reload} canManage={canManage} toast={toast} siteId={siteId} />

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-black text-ink">تكلفة أوامر الإنتاج</h3>
          </div>
          <button onClick={exportReport} className="flex items-center gap-1 rounded-full bg-success-soft px-3 py-1 text-xs font-bold text-success" title="تصدير Excel">
            <Download className="h-3.5 w-3.5" /> تصدير
          </button>
        </div>
        <SourceGate loadState={loadState} sources={['costReport']} compact>
        <DataTable
          ariaLabel="تكلفة أوامر الإنتاج"
          rows={report.orders}
          rowKey={(row) => row.orderId}
          columns={[
            { key: 'number', header: 'رقم الأمر', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'product', header: 'المنتج', render: (row) => row.productName },
            { key: 'qty', header: 'الكمية', render: (row) => row.quantity },
            { key: 'status', header: 'الحالة', render: (row) => statusBadge(row.status) },
                { key: 'material', header: 'المواد', render: (row) => row.materialCost.toLocaleString() },
            { key: 'labor', header: 'العمالة', render: (row) => row.laborCost.toLocaleString() },
            { key: 'energy', header: 'الطاقة', render: (row) => (row.energyCost ?? 0).toLocaleString() },
            { key: 'total', header: 'الإجمالي', render: (row) => <b>{row.totalCost.toLocaleString()}</b> },
            { key: 'unit', header: 'تكلفة الوحدة', render: (row) => row.costPerUnit.toLocaleString() },
            {
              key: 'variance', header: 'الانحراف عن المعياري',
              render: (row) => row.standardCost == null ? '—' : (
                <span className={`text-xs font-bold ${(row.costVariance ?? 0) > 0 ? 'text-danger' : (row.costVariance ?? 0) < 0 ? 'text-success' : 'text-muted'}`}>
                  {(row.costVariance ?? 0) > 0 ? '+' : ''}{(row.costVariance ?? 0).toLocaleString()}
                  {row.variancePercent != null && <span className="mr-1 text-[10px]">({row.variancePercent > 0 ? '+' : ''}{row.variancePercent}%)</span>}
                </span>
              ),
            },
          ]}
          emptyTitle="لا توجد أوامر إنتاج."
        />
        </SourceGate>
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Coins className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">تحليل انحرافات التكلفة والتكلفة المعيارية المجمدة</h3>
          <button type="button" onClick={loadVariance} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">تحليل الانحرافات</button>
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <select value={freezeProductId} onChange={(e) => setFreezeProductId(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">— اختر المنتج —</option>
            {productOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <button type="button" onClick={() => void runFreeze(false)} className="rounded-lg bg-surface-sunken px-3 py-1.5 text-xs font-bold">تجميع التكلفة (معاينة)</button>
          <button type="button" onClick={() => void runFreeze(true)} disabled={!canFreeze} title={canFreeze ? undefined : 'يتطلب صلاحية تجميد التكلفة المعيارية'} className="rounded-lg bg-warning-soft px-3 py-1.5 text-xs font-bold text-warning disabled:opacity-40">تجميد المعيار</button>
        </div>
        {freezeMsg && <p className="mb-2 text-[11px] font-bold text-ink-secondary">{freezeMsg}</p>}
        {varRows && (
          <DataTable
            ariaLabel="تحليل انحرافات التكلفة"
            rows={varRows}
            rowKey={(row) => row.orderId}
            dense
            columns={[
              { key: 'n', header: 'الأمر', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
              { key: 'mp', header: 'سعر المواد', render: (row) => fmtVar(row.materialPriceVariance) },
              { key: 'mu', header: 'استهلاك المواد', render: (row) => fmtVar(row.materialUsageVariance) },
              { key: 'lr', header: 'معدل العمالة', render: (row) => fmtVar(row.laborRateVariance) },
              { key: 'le', header: 'كفاءة العمالة', render: (row) => fmtVar(row.laborEfficiencyVariance) },
              { key: 'os', header: 'إنفاق التكاليف الصناعية', render: (row) => fmtVar(row.overheadSpendingVariance) },
              { key: 'oe', header: 'كفاءة ساعات الماكينة', render: (row) => fmtVar(row.overheadEfficiencyVariance) },
              { key: 'en', header: 'الطاقة', render: (row) => fmtVar(row.energyVariance) },
              { key: 'ba', header: 'فرق أساس المعيار', render: (row) => fmtVar(row.standardBasisAdjustment) },
              { key: 'tv', header: 'إجمالي الانحراف', render: (row) => <b>{fmtVar(row.totalVariance)}</b> },
              { key: 'sc', header: 'تكلفة الهالك (منفصلة)', render: (row) => row.scrapQty > 0 ? `${row.scrapCost.toLocaleString()} (${row.scrapQty})` : '—' },
              { key: 'fz', header: 'فعلي/وحدة مقابل المجمد', render: (row) => row.frozenUnitCost == null ? '—' : <span>{row.actualUnitCost.toLocaleString()} / {row.frozenUnitCost.toLocaleString()} (v{row.frozenVersion}) {fmtVar(row.frozenUnitVariance ?? 0)}</span> },
            ]}
            emptyTitle="لا توجد أوامر."
          />
        )}
        {stdHistory.length > 0 && (
          <div className="mt-3">
            <p className="mb-1 text-[11px] font-bold text-ink-secondary">إصدارات التكلفة المعيارية المجمدة:</p>
            <DataTable
              ariaLabel="إصدارات التكلفة المعيارية"
              rows={stdHistory}
              rowKey={(row) => row.id}
              dense
              columns={[
                { key: 'p', header: 'المنتج', render: (row) => row.productName },
                { key: 'v', header: 'الإصدار', render: (row) => `v${row.version}` },
                { key: 's', header: 'الحالة', render: (row) => row.status === 'FROZEN' ? 'مجمّد' : 'مستبدل' },
                { key: 'm', header: 'مواد', render: (row) => row.materialCost.toLocaleString() },
                { key: 'l', header: 'عمالة', render: (row) => row.laborCost.toLocaleString() },
                { key: 'o', header: 'صناعية', render: (row) => row.overheadCost.toLocaleString() },
                { key: 'sa', header: 'هالك مسموح', render: (row) => row.scrapAllowanceCost.toLocaleString() },
                { key: 't', header: 'الإجمالي/وحدة', render: (row) => <b>{row.totalCost.toLocaleString()}</b> },
                { key: 'd', header: 'تاريخ التجميد', render: (row) => String(row.frozenAt || '').slice(0, 16) },
              ]}
              emptyTitle="لا توجد إصدارات."
            />
          </div>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <Wrench className="h-4 w-4 text-warning" />
          <h3 className="text-sm font-black text-ink">تكاليف الصيانة المنفذة</h3>
          <span className="rounded-full bg-warning-soft px-2 py-0.5 text-xs font-bold text-warning">
            الإجمالي: {Number(report.maintenanceCost || 0).toLocaleString()}
          </span>
        </div>
        <p className="mb-2 text-[11px] text-muted">تكلفة الصيانة على مستوى المرفق — لا تُوزَّع على أوامر الإنتاج.</p>
        <DataTable
          ariaLabel="تكاليف الصيانة حسب مركز العمل"
          rows={report.maintenanceByWorkCenter || []}
          rowKey={(row) => row.workCenterId || 'general'}
          dense
          columns={[
            { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || 'صيانة عامة' },
            { key: 'cost', header: 'التكلفة', render: (row) => <b>{Number(row.cost).toLocaleString()}</b> },
          ]}
          emptyTitle="لا توجد تكاليف صيانة منفذة."
        />
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-black text-ink">خطة السعة — مراكز العمل</h3>
        <SourceGate loadState={loadState} sources={['capacityPlan']} compact>
        <DataTable
          ariaLabel="خطة السعة"
          rows={data.capacityPlan}
          rowKey={(row) => row.workCenterId}
          columns={[
            { key: 'code', header: 'الرمز', render: (row) => <span className="font-mono text-xs">{row.code}</span> },
            { key: 'name', header: 'مركز العمل', render: (row) => row.name },
            { key: 'capacity', header: 'السعة/يوم (ساعة)', render: (row) => row.capacityPerDay },
            { key: 'orders', header: 'أوامر نشطة', render: (row) => row.activeOrders },
            { key: 'planned', header: 'مخطط (دقيقة)', render: (row) => row.plannedMinutes },
            { key: 'actual', header: 'فعلي (دقيقة)', render: (row) => row.actualMinutes },
            { key: 'down', header: 'توقف (دقيقة)', render: (row) => row.downtimeMinutes || 0 },
            {
              key: 'load', header: 'نسبة الحمل',
              render: (row) => row.loadPercent == null
                ? '—'
                : <span className={`font-bold ${row.loadPercent > 100 ? 'text-danger' : row.loadPercent > 80 ? 'text-warning' : 'text-success'}`}>{row.loadPercent}%</span>,
            },
          ]}
          emptyTitle="لا توجد مراكز عمل."
        />
        </SourceGate>
      </div>

      <SourceGate loadState={loadState} sources={['analytics']} compact>
      <div className="grid gap-3 lg:grid-cols-3">
        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-2 text-sm font-black text-ink">كفاءة مراكز العمل</h3>
          <DataTable
            ariaLabel="كفاءة مراكز العمل"
            rows={data.analytics.workCenterEfficiency}
            rowKey={(row) => row.workCenterId}
            dense
            columns={[
              { key: 'name', header: 'المركز', render: (row) => row.name },
              { key: 'planned', header: 'مخطط (د)', render: (row) => row.plannedMinutes },
              { key: 'actual', header: 'فعلي (د)', render: (row) => row.actualMinutes },
              { key: 'ops', header: 'عمليات', render: (row) => row.completedOperations },
              { key: 'down', header: 'توقف (د)', render: (row) => row.downtimeMinutes || 0 },
              {
                key: 'eff', header: 'الكفاءة',
                render: (row) => row.efficiencyPercent == null ? '—' : <b className={row.efficiencyPercent >= 100 ? 'text-success' : 'text-warning'}>{row.efficiencyPercent}%</b>,
              },
            ]}
            emptyTitle="لا توجد بيانات."
          />
        </div>

        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-2 text-sm font-black text-ink">انحراف وقت العمل — الأوامر المكتملة</h3>
          <DataTable
            ariaLabel="انحراف وقت العمل"
            rows={data.analytics.orderVariance}
            rowKey={(row) => row.orderId}
            dense
            columns={[
              { key: 'number', header: 'الأمر', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
              { key: 'product', header: 'المنتج', render: (row) => row.productName },
              { key: 'planned', header: 'مخطط', render: (row) => row.plannedMinutes },
              { key: 'actual', header: 'فعلي', render: (row) => row.actualMinutes },
              {
                key: 'var', header: 'الانحراف',
                render: (row) => row.variancePercent == null ? '—' : <b className={row.variancePercent >= 0 ? 'text-success' : 'text-danger'}>{row.variancePercent > 0 ? '+' : ''}{row.variancePercent}%</b>,
              },
            ]}
            emptyTitle="لا توجد أوامر مكتملة."
          />
        </div>

        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-2 text-sm font-black text-ink">الإنتاج الشهري</h3>
          <DataTable
            ariaLabel="الإنتاج الشهري"
            rows={data.analytics.monthlyOutput}
            rowKey={(row) => row.month}
            dense
            columns={[
              { key: 'month', header: 'الشهر', render: (row) => row.month },
              { key: 'orders', header: 'أوامر', render: (row) => row.orders },
              { key: 'qty', header: 'الكمية', render: (row) => row.quantity },
              { key: 'cost', header: 'التكلفة', render: (row) => row.totalCost.toLocaleString() },
            ]}
            emptyTitle="لا توجد إنتاج مكتمل."
          />
        </div>
      </div>
      </SourceGate>

      <div className="grid gap-3 lg:grid-cols-2">
        <SourceGate loadState={loadState} sources={['oee']} compact>
        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-1 text-sm font-black text-ink">فعالية المعدات OEE — لكل مركز عمل</h3>
          <p className="mb-2 text-[11px] text-muted">{data.oee.periodNote}</p>
          <DataTable
            ariaLabel="فعالية المعدات"
            rows={data.oee.centers}
            rowKey={(row) => row.workCenterId}
            dense
            columns={[
              { key: 'name', header: 'المركز', render: (row) => row.name },
              { key: 'avail', header: 'التوافر', render: (row) => row.availabilityPercent == null ? '—' : `${row.availabilityPercent}%` },
              { key: 'perf', header: 'الأداء', render: (row) => row.performancePercent == null ? '—' : `${row.performancePercent}%` },
              { key: 'qual', header: 'الجودة', render: (row) => row.qualityPercent == null ? '—' : `${row.qualityPercent}%` },
              {
                key: 'oee', header: 'OEE',
                render: (row) => row.oeePercent == null ? '—' : (
                  <b className={row.oeePercent >= 65 ? 'text-success' : row.oeePercent >= 40 ? 'text-warning' : 'text-danger'}>{row.oeePercent}%</b>
                ),
              },
            ]}
            emptyTitle="لا توجد مراكز عمل."
          />
        </div>
        </SourceGate>

        <SourceGate loadState={loadState} sources={['operatorLabor']} compact>
        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-1 text-sm font-black text-ink">عمالة المشغلين — مطابقة الحضور</h3>
          <p className="mb-2 text-[11px] text-muted">دقائق الإنتاج الفعلية مقابل worked_minutes المسجلة في حضور الموارد البشرية</p>
          <DataTable
            ariaLabel="عمالة المشغلين"
            rows={data.operatorLabor}
            rowKey={(row) => row.operatorId}
            dense
            columns={[
              { key: 'name', header: 'المشغل', render: (row) => row.operatorName },
              { key: 'ops', header: 'عمليات', render: (row) => row.operationsCount },
              { key: 'planned', header: 'مخطط (د)', render: (row) => row.plannedMinutes },
              { key: 'actual', header: 'فعلي (د)', render: (row) => row.actualMinutes },
              { key: 'att', header: 'حضور (د)', render: (row) => row.attendanceMinutes },
              { key: 'log', header: 'مسجّل (د)', render: (row) => row.loggedMinutes },
              {
                key: 'var', header: 'الفرق',
                render: (row) => (
                  <b className={row.varianceMinutes > 0 ? 'text-warning' : 'text-ink-secondary'}>
                    {row.varianceMinutes > 0 ? '+' : ''}{row.varianceMinutes}
                  </b>
                ),
              },
            ]}
            emptyTitle="لم يُسند أي مشغل لعمليات مكتملة."
          />
        </div>
        </SourceGate>
      </div>

      <SourceGate loadState={loadState} sources={['operatorLaborDaily']} compact>
      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-1 text-sm font-black text-ink">مطابقة عمالة المشغلين مع الحضور (يومياً)</h3>
        <p className="mb-2 text-[11px] text-muted">دقائق الإنتاج المسجلة لكل عملية مقابل بصمات الحضور في نفس اليوم.</p>
        <DataTable
          ariaLabel="مطابقة عمالة يومية"
          rows={data.operatorLaborDaily}
          rowKey={(row) => `${row.operatorId}|${row.workDate}`}
          dense
          columns={[
            { key: 'name', header: 'المشغل', render: (row) => row.operatorName },
            { key: 'date', header: 'التاريخ', render: (row) => row.workDate },
            { key: 'ops', header: 'إنتاج (د)', render: (row) => row.operationMinutes },
            { key: 'att', header: 'حضور (د)', render: (row) => row.attendanceMinutes },
            {
              key: 'punch', header: 'البصمة',
              render: (row) => row.checkInAt
                ? `${String(row.checkInAt).slice(11, 16)} ← ${row.checkOutAt ? String(row.checkOutAt).slice(11, 16) : '—'}`
                : '—',
            },
            {
              key: 'diff', header: 'الفرق',
              render: (row) => {
                const diff = row.operationMinutes - row.attendanceMinutes;
                return (
                  <b className={diff > 0 ? 'text-warning' : 'text-ink-secondary'}>
                    {diff > 0 ? '+' : ''}{diff}
                  </b>
                );
              },
            },
          ]}
          emptyTitle="لا توجد سجلات عمالة يومية بعد."
        />
      </div>
      </SourceGate>

      <SourceGate loadState={loadState} sources={['productionSchedule']} compact>
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <FlaskConical className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">محاكاة What-if للجدولة</h3>
        </div>
        <p className="mb-2 text-[11px] text-muted">استبعد أمراً أو غيّر عامل الدقائق لترى أثره على المواعيد — دون أي حفظ.</p>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <select value={simOrderId} onChange={(e) => setSimOrderId(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">— استبعاد أمر —</option>
            {scheduledOrders.map((order) => <option key={order.id} value={order.id}>{order.number}</option>)}
          </select>
          <label className="flex items-center gap-1 text-xs text-ink-secondary">
            عامل الدقائق
            <input type="number" min="0.1" step="0.1" value={simScale} onChange={(e) => setSimScale(e.target.value)} className="w-20 rounded-lg border border-line px-2 py-1.5" />
          </label>
          <button type="button" onClick={runSimulation} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">محاكاة</button>
          {simRows && <button type="button" onClick={() => setSimRows(null)} className="rounded-lg bg-surface-sunken px-3 py-1.5 text-xs">مسح</button>}
        </div>
        {simRows && (
          <DataTable
            ariaLabel="نتائج محاكاة الجدولة"
            rows={simRows}
            rowKey={(row) => row.operationId}
            dense
            columns={[
              { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || row.workCenterCode },
              { key: 'number', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
              { key: 'minutes', header: 'دقائق', render: (row) => row.plannedMinutes },
              { key: 'start', header: 'البدء', render: (row) => `${row.estimatedStartDate} (+${Math.round(row.startOffsetMinutes || 0)})` },
              { key: 'finish', header: 'الانتهاء', render: (row) => `${row.estimatedFinishDate} (+${Math.round(row.finishOffsetMinutes || 0)})` },
            ]}
            emptyTitle="لا توجد عمليات في السيناريو."
          />
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-black text-ink">جدولة مراكز العمل</h3>
        <DataTable
          ariaLabel="جدولة الإنتاج"
          rows={data.productionSchedule}
          rowKey={(row) => row.operationId}
          dense
          columns={[
            { key: 'wc', header: 'مركز العمل', render: (row) => row.workCenterName || row.workCenterCode },
            { key: 'queue', header: '#', render: (row) => row.queuePosition },
            { key: 'number', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'product', header: 'المنتج', render: (row) => row.productName },
            { key: 'seq', header: 'التسلسل', render: (row) => `#${row.sequence}` },
            { key: 'minutes', header: 'دقائق', render: (row) => row.plannedMinutes },
            { key: 'status', header: 'الحالة', render: (row) => row.operationStatus === 'IN_PROGRESS' ? 'جارٍ' : row.operationStatus === 'PENDING' ? 'منتظر' : row.operationStatus },
            { key: 'start', header: 'البدء المتوقع', render: (row) => `${row.estimatedStartDate} (+${Math.round(row.startOffsetMinutes || 0)} د)` },
            { key: 'finish', header: 'الانتهاء المتوقع', render: (row) => `${row.estimatedFinishDate} (+${Math.round(row.finishOffsetMinutes || 0)} د)` },
            { key: 'due', header: 'استحقاق الأمر', render: (row) => row.dueDate || '—' },
          ]}
          emptyTitle="لا توجد عمليات مجدولة."
        />
      </div>
      </SourceGate>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <Zap className="h-4 w-4 text-warning" />
          <h3 className="text-sm font-black text-ink">تكلفة الطاقة — استهلاك المرافق لكل مركز عمل</h3>
          <span className="text-[11px] text-muted">يُوزَّع على الأوامر حسب دقائق التشغيل الفعلية — اربط العداد بمركز العمل من صفحة المرافق</span>
        </div>
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1 text-xs text-ink-secondary">
            من
            <input type="date" value={energyFrom} onChange={(e) => setEnergyFrom(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs" />
          </label>
          <label className="flex items-center gap-1 text-xs text-ink-secondary">
            إلى
            <input type="date" value={energyTo} onChange={(e) => setEnergyTo(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs" />
          </label>
          <button type="button" onClick={runEnergy} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">تحليل الطاقة</button>
          {(energyReport || energyProducts) && (
            <button type="button" onClick={() => { setEnergyReport(null); setEnergyProducts(null); }} className="rounded-lg bg-surface-sunken px-3 py-1.5 text-xs">مسح</button>
          )}
        </div>
        {energyReport && (
          <>
            <DataTable
              ariaLabel="استهلاك الطاقة حسب مركز العمل"
              rows={energyReport.workCenters}
              rowKey={(row) => row.workCenterId}
              dense
              columns={[
                { key: 'wc', header: 'مركز العمل', render: (row) => row.name || row.code },
                {
                  key: 'types', header: 'الأنواع',
                  render: (row) => row.byType.map((t: any) => `${t.utilityType}: ${Number(t.consumption).toLocaleString()} ${t.unitOfMeasure}`).join(' · ') || '—',
                },
                { key: 'meters', header: 'عدادات', render: (row) => row.meterCount },
                { key: 'cost', header: 'التكلفة', render: (row) => <b>{row.totalCost.toLocaleString()}</b> },
                { key: 'run', header: 'دقائق تشغيل', render: (row) => row.runMinutes },
                { key: 'rate', header: 'تكلفة/دقيقة', render: (row) => row.costPerRunMinute == null ? '—' : row.costPerRunMinute.toFixed(4) },
              ]}
              emptyTitle="لا توجد عدادات مربوطة بمراكز عمل في هذه الفترة."
            />
            {energyReport.unallocated.totalCost > 0 && (
              <p className="mt-1 text-[11px] text-muted">
                عدادات غير موزعة (مرفق عام): {energyReport.unallocated.totalCost.toLocaleString()} — {energyReport.unallocated.meterCount} عداد
              </p>
            )}
          </>
        )}
        {energyProducts && (
          <div className="mt-3">
            <p className="mb-1 text-[11px] font-bold text-ink-secondary">تكلفة الطاقة لكل منتج (من الأوامر المكتملة):</p>
            <DataTable
              ariaLabel="تكلفة الطاقة لكل منتج"
              rows={energyProducts.products}
              rowKey={(row) => row.productId}
              dense
              columns={[
                { key: 'product', header: 'المنتج', render: (row) => row.productName },
                { key: 'orders', header: 'أوامر', render: (row) => row.orders },
                { key: 'qty', header: 'الكمية', render: (row) => row.quantity },
                { key: 'energy', header: 'تكلفة الطاقة', render: (row) => <b>{row.energyCost.toLocaleString()}</b> },
                { key: 'unit', header: 'تكلفة/وحدة', render: (row) => row.costPerUnit == null ? '—' : row.costPerUnit.toFixed(4) },
                {
                  key: 'wc', header: 'حسب المركز',
                  render: (row) => row.byWorkCenter.map((w: any) => `${w.workCenterId.slice(0, 8)}… ${w.energyCost.toLocaleString()}`).join(' · ') || '—',
                },
              ]}
              emptyTitle="لا توجد أوامر مكتملة في الفترة."
            />
            <p className="mt-1 text-[11px] text-muted">
              مُخصص: {energyProducts.totals.allocatedCost.toLocaleString()} · غير مُخصص: {energyProducts.totals.unallocatedCost.toLocaleString()} · إجمالي العداد: {energyProducts.totals.meterCost.toLocaleString()}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
