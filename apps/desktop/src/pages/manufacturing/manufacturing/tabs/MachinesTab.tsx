import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity, AlertTriangle, CalendarClock, Cog, Link2, Search,
  ShieldAlert, ShieldCheck, Trash2, Wrench, Zap,
} from 'lucide-react';
import type {
  MachineAssetRow, MachineDetail, OeeAnalyticsResult, OeeWorkCenterRow,
} from '../../../../services/domains/manufacturing/ManufacturingService';
import { Modal } from '../../../../components/ui/Modal';
import { addLocalDays, localDateString } from '../../../../utils/shared/date';
import type { TabProps } from './OverviewTab';

const ASSET_STATUS: Record<string, { label: string; className: string }> = {
  ACTIVE: { label: 'تعمل', className: 'bg-success-soft text-success' },
  IDLE: { label: 'خاملة', className: 'bg-surface-sunken text-ink-secondary' },
  MAINTENANCE: { label: 'صيانة', className: 'bg-warning-soft text-warning' },
  OUT_OF_SERVICE: { label: 'خارج الخدمة', className: 'bg-danger-soft text-danger' },
  RETIRED: { label: 'موقوفة', className: 'bg-surface-sunken text-muted' },
};
const RISK_TONE: Record<string, string> = {
  LOW: 'bg-success-soft text-success', MEDIUM: 'bg-warning-soft text-warning',
  HIGH: 'bg-danger-soft text-danger', CRITICAL: 'bg-danger text-white',
};
const oeeTone = (value: number | null | undefined) =>
  value == null ? 'text-muted' : value >= 65 ? 'text-success' : value >= 40 ? 'text-warning' : 'text-danger';
const warrantyState = (until: string | null): { label: string; tone: string } => {
  if (!until) return { label: '—', tone: 'text-muted' };
  const today = localDateString();
  if (until < today) return { label: 'ضمان منتهٍ', tone: 'text-danger' };
  if (until <= localDateString(addLocalDays(new Date(), 30))) return { label: `ضمان حتى ${until}`, tone: 'text-warning' };
  return { label: `ضمان حتى ${until}`, tone: 'text-success' };
};
const inputCls = 'w-full rounded-lg border border-line px-2 py-1.5 text-xs';

export const MachinesTab: React.FC<TabProps> = ({ service, toast, siteId, canManage, sites = [] }) => {
  const navigate = useNavigate();
  const [assets, setAssets] = useState<MachineAssetRow[]>([]);
  const [oee, setOee] = useState<OeeAnalyticsResult | null>(null);
  const [from, setFrom] = useState(() => localDateString(addLocalDays(new Date(), -29)));
  const [to, setTo] = useState(() => localDateString());
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<MachineDetail | null>(null);

  const load = useCallback(() => {
    setBusy(true);
    try {
      setAssets(service.getMachineAssets(siteId || undefined));
      setOee(service.getOeeAnalytics({ from, to, siteId: siteId || undefined }));
      setLoaded(true);
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل بيانات الماكينات.');
    } finally {
      setBusy(false);
    }
  }, [service, siteId, from, to, toast]);
  useEffect(() => { load(); }, [load]);

  const oeeByCenter = useMemo(() => {
    const map = new Map<string, OeeWorkCenterRow>();
    for (const row of oee?.centers || []) map.set(row.workCenterId, row);
    return map;
  }, [oee]);

  const filtered = useMemo(() => {
    const term = search.trim();
    if (!term) return assets;
    return assets.filter((a) =>
      [a.code, a.name, a.manufacturer, a.model, a.serialNumber, a.location, a.workCenterName, a.productionLineName, a.plcRef, a.controllerRef, a.gatewayRef]
        .filter(Boolean).some((v) => String(v).includes(term)));
  }, [assets, search]);

  const stats = useMemo(() => ({
    total: assets.length,
    down: assets.filter((a) => ['MAINTENANCE', 'OUT_OF_SERVICE'].includes(a.status)).length,
    openIssues: assets.reduce((s, a) => s + a.openBreakdowns + a.openWorkOrders, 0),
    warrantyRisk: assets.filter((a) => a.warrantyUntil && a.warrantyUntil <= localDateString(addLocalDays(new Date(), 30))).length,
    sensorAlarms: assets.reduce((s, a) => s + (a.sensorAlarms || 0), 0),
    runningCost: assets.reduce((s, a) => s + (a.maintenanceCost || 0) + (a.energyCost || 0), 0),
  }), [assets]);

  const openDetail = (assetId: string) => {
    try { setDetail(service.getMachineDetail(assetId)); }
    catch (error: any) { toast.error(error?.message || 'تعذر فتح تفاصيل الماكينة.'); }
  };
  const reloadDetail = () => {
    if (detail) openDetail(detail.assetId);
    load();
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {[
          { label: 'ماكينات مسجلة', value: stats.total.toLocaleString(), icon: <Cog className="h-4 w-4 text-primary" /> },
          { label: 'توقف/خارج الخدمة', value: stats.down.toLocaleString(), icon: <ShieldAlert className="h-4 w-4 text-danger" /> },
          { label: 'مشاكل صيانة مفتوحة', value: stats.openIssues.toLocaleString(), icon: <Wrench className="h-4 w-4 text-warning" /> },
          { label: 'ضمان قارب/منتهٍ', value: stats.warrantyRisk.toLocaleString(), icon: <ShieldCheck className="h-4 w-4 text-success" /> },
          { label: 'إنذارات حساسات', value: stats.sensorAlarms.toLocaleString(), icon: <Activity className="h-4 w-4 text-danger" /> },
          { label: 'تكلفة صيانة/طاقة تراكمية', value: stats.runningCost.toLocaleString(), icon: <Zap className="h-4 w-4 text-warning" /> },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-line bg-surface p-3">
            <div className="flex items-center gap-2">{kpi.icon}<p className="text-[11px] font-bold text-muted">{kpi.label}</p></div>
            <p className="mt-1 text-lg font-black text-ink">{kpi.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-3">
        <div className="relative">
          <Search className="absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث بالاسم/الكود/السيريال/PLC…" className="w-64 rounded-lg border border-line py-1.5 pl-3 pr-8 text-xs" />
        </div>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs" title="من تاريخ (نافذة OEE)" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs" title="إلى تاريخ (نافذة OEE)" />
        <button className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50" onClick={load} disabled={busy}>{busy ? 'جارٍ التحميل…' : 'تحديث'}</button>
        {oee && <span className="text-[11px] text-muted">OEE للفترة {oee.period.from} ← {oee.period.to}</span>}
      </div>

      {!loaded ? (
        <div className="rounded-xl border border-dashed border-line bg-surface p-10 text-center text-sm text-muted">جارٍ تحميل سجل المعدات…</div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">لا توجد ماكينات مطابقة.</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((asset) => {
            const status = ASSET_STATUS[asset.status] || { label: asset.status, className: 'bg-surface-sunken text-ink-secondary' };
            const warranty = warrantyState(asset.warrantyUntil);
            const oeeRow = asset.workCenterId ? oeeByCenter.get(asset.workCenterId) : undefined;
            const lifeTone = asset.lifeUsedPercent == null ? 'text-muted' : asset.lifeUsedPercent >= 100 ? 'text-danger' : asset.lifeUsedPercent >= 80 ? 'text-warning' : 'text-success';
            return (
              <button key={asset.assetId} type="button" onClick={() => openDetail(asset.assetId)}
                className="rounded-xl border border-line bg-surface p-4 text-start transition hover:border-primary/50 hover:shadow-sm"
                title="فتح تفاصيل الماكينة">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-muted">{asset.code}</span>
                      {asset.isWorkCenterOnly && <span className="rounded-full bg-surface-sunken px-1.5 py-0.5 text-[9px] font-bold text-muted">بدون بطاقة أصل</span>}
                      {asset.criticality && asset.criticality !== 'MEDIUM' && <span className="rounded-full bg-warning-soft px-1.5 py-0.5 text-[9px] font-bold text-warning">{asset.criticality}</span>}
                    </div>
                    <h3 className="mt-0.5 truncate text-sm font-black text-ink">{asset.name}</h3>
                    <p className="truncate text-[11px] text-muted">{asset.workCenterName || asset.category || '—'}{asset.productionLineName ? ` · ${asset.productionLineName}` : ''}{asset.location ? ` · ${asset.location}` : ''}</p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${status.className}`}>{status.label}</span>
                </div>
                <div className="mt-2 space-y-0.5 text-[11px] text-ink-secondary">
                  {asset.manufacturer && <div className="truncate">{asset.manufacturer}{asset.model ? ` — ${asset.model}` : ''}</div>}
                  {asset.serialNumber && <div className="font-mono text-[10px] text-muted">S/N: {asset.serialNumber}</div>}
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                    <span className={warranty.tone}>{warranty.label}</span>
                    {asset.runtimeHours > 0 && <span>ساعات تشغيل: {asset.runtimeHours.toLocaleString()}</span>}
                    {asset.lifeUsedPercent != null && <span className={lifeTone}>العمر: {asset.lifeUsedPercent}%</span>}
                    {asset.powerKw != null && <span>{asset.powerKw} kW</span>}
                    {asset.sensorAlarms ? <span className="font-bold text-danger">{asset.sensorAlarms} إنذار حساس</span> : null}
                  </div>
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-[11px]">
                  <span className="text-muted">
                    {asset.openBreakdowns + asset.openWorkOrders > 0
                      ? <span className="font-bold text-warning">{asset.openBreakdowns} عطل · {asset.openWorkOrders} أمر مفتوح</span>
                      : <span className="text-success">لا مشاكل مفتوحة</span>}
                  </span>
                  {oeeRow ? (
                    <span className={`text-sm font-black ${oeeTone(oeeRow.oeePercent)}`} title={`توفر ${oeeRow.availabilityPercent ?? '—'}% · أداء ${oeeRow.performancePercent ?? '—'}% · جودة ${oeeRow.qualityPercent ?? '—'}%`}>OEE {oeeRow.oeePercent ?? '—'}%</span>
                  ) : <span className="text-muted">OEE —</span>}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {detail && (
        <MachineDetailModal detail={detail} service={service} canManage={!!canManage} toast={toast} sites={sites}
          onClose={() => setDetail(null)} onChanged={reloadDetail} onOpenCmms={() => navigate('/operations/maintenance?tab=assets')} />
      )}
    </div>
  );
};

// ── Detail modal ─────────────────────────────────────────────────────────────

type Section = 'overview' | 'components' | 'connections' | 'sensors' | 'limits' | 'energy' | 'compliance' | 'transfers' | 'condition' | 'maintenance' | 'predictive';

const MachineDetailModal: React.FC<{
  detail: MachineDetail;
  service: TabProps['service'];
  canManage: boolean;
  toast: TabProps['toast'];
  sites: { id: string; name: string }[];
  onClose: () => void;
  onChanged: () => void;
  onOpenCmms: () => void;
}> = ({ detail, service, canManage, toast, sites, onClose, onChanged, onOpenCmms }) => {
  const [section, setSection] = useState<Section>('overview');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState({
    siteId: detail.siteId || '', productionLineId: detail.productionLineId || '', departmentId: detail.departmentId || '',
    installedAt: detail.installedAt || '', operationStartAt: detail.operationStartAt || '',
    usefulLifeYears: String(detail.usefulLifeYears ?? ''), residualValue: String(detail.residualValue ?? ''),
    plcRef: detail.plcRef || '', controllerRef: detail.controllerRef || '', gatewayRef: detail.gatewayRef || '',
    operatingSpecs: detail.operatingSpecs || '', designCapacity: detail.designCapacity || '',
    energyKw: String(detail.energyKw ?? ''), energyKwhPerHour: String(detail.energyKwhPerHour ?? ''),
    criticality: detail.criticality || 'MEDIUM', notes: detail.notes || '',
  });
  const [component, setComponent] = useState({ name: '', code: '', serialNumber: '', status: 'ACTIVE' });
  const [connection, setConnection] = useState({ connectionType: 'PLC', name: '', reference: '', protocol: '', endpoint: '' });
  const [sensor, setSensor] = useState({ sensorCode: '', name: '', connectionId: '', unit: '', minValue: '', maxValue: '', alarmLow: '', alarmHigh: '' });
  const [reading, setReading] = useState({ sensorId: '', value: '' });
  const [limit, setLimit] = useState({ parameter: '', targetValue: '', minValue: '', maxValue: '', unit: '', isCritical: false });
  const [energy, setEnergy] = useState({ readingAt: new Date().toISOString().slice(0, 16), kwh: '', cost: '', source: '' });
  const [compliance, setCompliance] = useState({ recordType: 'CALIBRATION', reference: '', performedAt: '', dueAt: '', result: 'PASS', certificateRef: '', performedBy: '' });
  const [transfer, setTransfer] = useState({ toSiteId: '', toLineId: '', toWorkCenterId: '', reason: '' });
  const [assessment, setAssessment] = useState({ conditionScore: '', grade: '', remainingLifeHours: '', notes: '' });

  const run = async (fn: () => Promise<unknown> | unknown, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); onChanged(); }
    catch (e: unknown) { toast.error(e instanceof Error ? e.message : 'تعذر تنفيذ العملية'); }
    finally { setBusy(false); }
  };

  const saveAsset = () => run(() => service.updateMachineAsset(detail.assetId, {
    siteId: edit.siteId || null, productionLineId: edit.productionLineId || null, departmentId: edit.departmentId || null,
    installedAt: edit.installedAt || null, operationStartAt: edit.operationStartAt || null,
    usefulLifeYears: edit.usefulLifeYears === '' ? null : Number(edit.usefulLifeYears),
    residualValue: edit.residualValue === '' ? null : Number(edit.residualValue),
    plcRef: edit.plcRef || null, controllerRef: edit.controllerRef || null, gatewayRef: edit.gatewayRef || null,
    operatingSpecs: edit.operatingSpecs || null, designCapacity: edit.designCapacity || null,
    energyKw: edit.energyKw === '' ? null : Number(edit.energyKw),
    energyKwhPerHour: edit.energyKwhPerHour === '' ? null : Number(edit.energyKwhPerHour),
    criticality: edit.criticality, notes: edit.notes || null,
  }), 'تم تحديث بيانات الماكينة.');

  const addComponent = () => run(() => service.saveMachineComponent({ assetId: detail.assetId, ...component }), 'تم حفظ المكوّن.');
  const addConnection = () => run(() => service.saveMachineConnection({
    assetId: detail.assetId, connectionType: connection.connectionType as any, name: connection.name,
    reference: connection.reference || undefined, protocol: connection.protocol || undefined, endpoint: connection.endpoint || undefined,
  }), 'تم حفظ الاتصال.');
  const addSensor = () => run(() => service.saveMachineSensor({
    assetId: detail.assetId, sensorCode: sensor.sensorCode, name: sensor.name, connectionId: sensor.connectionId || undefined,
    unit: sensor.unit || undefined, minValue: sensor.minValue === '' ? undefined : Number(sensor.minValue),
    maxValue: sensor.maxValue === '' ? undefined : Number(sensor.maxValue),
    alarmLow: sensor.alarmLow === '' ? undefined : Number(sensor.alarmLow),
    alarmHigh: sensor.alarmHigh === '' ? undefined : Number(sensor.alarmHigh),
  }), 'تم حفظ الحساس.');
  const addLimit = () => run(() => service.saveMachineOperatingLimit({
    assetId: detail.assetId, parameter: limit.parameter, targetValue: limit.targetValue === '' ? undefined : Number(limit.targetValue),
    minValue: limit.minValue === '' ? undefined : Number(limit.minValue),
    maxValue: limit.maxValue === '' ? undefined : Number(limit.maxValue),
    unit: limit.unit || undefined, isCritical: limit.isCritical,
  }), 'تم حفظ حد التشغيل.');
  const addEnergy = () => run(() => service.recordMachineEnergy({
    assetId: detail.assetId, readingAt: energy.readingAt ? new Date(energy.readingAt).toISOString() : undefined,
    kwh: Number(energy.kwh), cost: energy.cost === '' ? undefined : Number(energy.cost), source: energy.source || undefined,
  }), 'تم تسجيل قراءة الطاقة.');
  const addCompliance = () => run(() => service.saveMachineCompliance({
    assetId: detail.assetId, recordType: compliance.recordType as any, reference: compliance.reference || undefined,
    performedAt: compliance.performedAt || undefined, dueAt: compliance.dueAt || undefined,
    result: compliance.result as any, certificateRef: compliance.certificateRef || undefined,
    performedBy: compliance.performedBy || undefined,
  }), 'تم حفظ سجل الامتثال.');
  const addTransfer = () => run(() => service.transferMachine({
    assetId: detail.assetId, toSiteId: transfer.toSiteId || null, toLineId: transfer.toLineId || null,
    toWorkCenterId: transfer.toWorkCenterId || null, reason: transfer.reason || undefined,
  }), 'تم نقل الماكينة وتسجيله في السجل.');
  const addAssessment = () => run(() => service.assessMachineCondition({
    assetId: detail.assetId, conditionScore: assessment.conditionScore === '' ? undefined : Number(assessment.conditionScore),
    grade: assessment.grade || undefined, remainingLifeHours: assessment.remainingLifeHours === '' ? undefined : Number(assessment.remainingLifeHours),
    notes: assessment.notes || undefined,
  }), 'تم حفظ تقييم حالة الأصل.');

  const sectionBtn = (key: Section, label: string, count?: number) => (
    <button key={key} onClick={() => setSection(key)}
      className={`rounded px-2.5 py-1.5 text-xs font-bold ${section === key ? 'bg-primary text-white' : 'border border-line text-ink-secondary hover:bg-surface-muted'}`}>
      {label}{count != null && count > 0 ? <span className="mr-1 rounded-full bg-white/20 px-1.5 text-[10px]">{count}</span> : null}
    </button>
  );

  return (
    <Modal open onClose={onClose} title={`${detail.code} — ${detail.name}`} size="xl" busy={busy}
      description={`${detail.manufacturer || '—'} ${detail.model || ''} · S/N ${detail.serialNumber || '—'} · ${detail.workCenterName || 'بدون مركز عمل'}`}>
      <div className="space-y-3 text-xs">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <Metric label="الحالة" value={ASSET_STATUS[detail.status]?.label || detail.status} />
          <Metric label="قيمة الأصل" value={`${(detail.purchasePrice || 0).toLocaleString()}`} />
          <Metric label="العمر المستهلك" value={detail.lifeUsedPercent == null ? '—' : `${detail.lifeUsedPercent}%`} tone={detail.lifeUsedPercent && detail.lifeUsedPercent >= 80 ? 'danger' : 'default'} />
          <Metric label="MTBF" value={detail.mtbfHours == null ? '—' : `${detail.mtbfHours} ساعة`} />
          <Metric label="MTTR" value={detail.mttrMinutes == null ? '—' : `${detail.mttrMinutes} دقيقة`} />
          <Metric label="توقف مسجل" value={`${detail.downtimeMinutes ?? 0} دقيقة`} />
          <Metric label="تكلفة صيانة" value={`${(detail.maintenanceCost || 0).toLocaleString()}`} />
          <Metric label="تكلفة طاقة" value={`${(detail.energyCost || 0).toLocaleString()}`} />
          <Metric label="الحالة اللحظية" value={detail.liveStatus || '—'} />
          <Metric label="آخر إشارة" value={detail.lastSeenAt ? String(detail.lastSeenAt).slice(0, 16).replace('T', ' ') : '—'} />
        </div>

        <div className="flex flex-wrap gap-1.5">
          {sectionBtn('overview', 'بيانات الأصل')}
          {sectionBtn('predictive', 'الصيانة التنبؤية')}
          {sectionBtn('components', 'المكونات', detail.components.length)}
          {sectionBtn('connections', 'PLC/Gateway', detail.connections.length)}
          {sectionBtn('sensors', 'الحساسات', detail.sensors.length)}
          {sectionBtn('limits', 'حدود التشغيل', detail.limits.length)}
          {sectionBtn('energy', 'الطاقة', detail.energyLogs.length)}
          {sectionBtn('compliance', 'المعايرة والفحص', detail.compliance.length)}
          {sectionBtn('maintenance', 'الصيانة والأعطال', detail.pmPlans.length + detail.breakdowns.length)}
          {sectionBtn('transfers', 'النقل والموقع', detail.transfers.length)}
          {sectionBtn('condition', 'تقييم الحالة', detail.assessments.length)}
        </div>

        {section === 'overview' && (
          <div className="space-y-2">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label><span className="mb-1 block font-bold">المصنع</span><select value={edit.siteId} onChange={(e) => setEdit({ ...edit, siteId: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly}><option value="">—</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
              <label><span className="mb-1 block font-bold">خط الإنتاج</span><input value={edit.productionLineId} onChange={(e) => setEdit({ ...edit, productionLineId: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} placeholder="معرّف الخط" /></label>
              <label><span className="mb-1 block font-bold">القسم</span><input value={edit.departmentId} onChange={(e) => setEdit({ ...edit, departmentId: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} placeholder="معرّف القسم" /></label>
              <label><span className="mb-1 block font-bold">تاريخ التركيب</span><input type="date" value={edit.installedAt} onChange={(e) => setEdit({ ...edit, installedAt: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label><span className="mb-1 block font-bold">بدء التشغيل</span><input type="date" value={edit.operationStartAt} onChange={(e) => setEdit({ ...edit, operationStartAt: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label><span className="mb-1 block font-bold">العمر الافتراضي (سنة)</span><input type="number" min="0" value={edit.usefulLifeYears} onChange={(e) => setEdit({ ...edit, usefulLifeYears: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label><span className="mb-1 block font-bold">القيمة المتبقية</span><input type="number" min="0" value={edit.residualValue} onChange={(e) => setEdit({ ...edit, residualValue: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label><span className="mb-1 block font-bold">الأهمية</span><select value={edit.criticality} onChange={(e) => setEdit({ ...edit, criticality: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly}><option value="LOW">منخفضة</option><option value="MEDIUM">متوسطة</option><option value="HIGH">عالية</option><option value="CRITICAL">حرجة</option></select></label>
              <label><span className="mb-1 block font-bold">PLC</span><input value={edit.plcRef} onChange={(e) => setEdit({ ...edit, plcRef: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label><span className="mb-1 block font-bold">Controller</span><input value={edit.controllerRef} onChange={(e) => setEdit({ ...edit, controllerRef: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label><span className="mb-1 block font-bold">Gateway</span><input value={edit.gatewayRef} onChange={(e) => setEdit({ ...edit, gatewayRef: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label><span className="mb-1 block font-bold">الطاقة (kW)</span><input type="number" min="0" value={edit.energyKw} onChange={(e) => setEdit({ ...edit, energyKw: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label><span className="mb-1 block font-bold">الاستهلاك (kWh/ساعة)</span><input type="number" min="0" value={edit.energyKwhPerHour} onChange={(e) => setEdit({ ...edit, energyKwhPerHour: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label className="sm:col-span-2"><span className="mb-1 block font-bold">السعة التصميمية</span><input value={edit.designCapacity} onChange={(e) => setEdit({ ...edit, designCapacity: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label className="sm:col-span-2"><span className="mb-1 block font-bold">مواصفات التشغيل</span><textarea rows={2} value={edit.operatingSpecs} onChange={(e) => setEdit({ ...edit, operatingSpecs: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
              <label className="sm:col-span-2"><span className="mb-1 block font-bold">ملاحظات</span><textarea rows={2} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} className={inputCls} disabled={!canManage || detail.isWorkCenterOnly} /></label>
            </div>
            <div className="flex flex-wrap gap-2">
              {canManage && !detail.isWorkCenterOnly && <button onClick={saveAsset} disabled={busy} className="rounded bg-primary px-3 py-1.5 font-bold text-white">حفظ بيانات الأصل</button>}
              <button onClick={onOpenCmms} className="rounded border border-line px-3 py-1.5 font-bold">فتح سجل الأصول في مركز الصيانة</button>
            </div>
            {detail.parentAssetId && <p className="text-muted">الأصل الأب: {detail.parentAssetId}</p>}
          </div>
        )}

        {section === 'predictive' && (
          <div className="space-y-2 rounded border border-line p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`rounded-full px-2 py-0.5 font-bold ${RISK_TONE[detail.predictive.riskLevel]}`}>{detail.predictive.riskLevel}</span>
              <span className="font-black">درجة الخطر {detail.predictive.score}/100</span>
              <span className="text-muted">ثقة {detail.predictive.confidence}%</span>
              <span className={detail.predictive.dataSufficiency ? 'text-success' : 'text-warning'}>{detail.predictive.dataSufficiency ? 'بيانات كافية' : 'بيانات غير كافية للتنبؤ القوي'}</span>
            </div>
            <div className="flex flex-wrap gap-1">{detail.predictive.factors.map((f) => <span key={f} className="rounded bg-surface-muted px-2 py-0.5 text-[10px]">{f}</span>)}</div>
            <p className="rounded bg-info-soft px-2 py-1 text-info">{detail.predictive.recommendedAction}</p>
            <p className="text-[10px] text-muted">التنبؤ استشاري فقط ولا ينشئ أو يعتمد أمر صيانة تلقائيًا؛ أي تدخل يحتاج صلاحية واعتمادًا بشريًا في مركز الصيانة.</p>
          </div>
        )}

        {section === 'components' && (
          <div className="space-y-1.5">
            {detail.components.map((c) => (
              <div key={c.id} className="flex items-center gap-2 rounded border border-line px-2 py-1">
                <span className="font-bold">{c.name}</span><span className="font-mono text-[10px] text-muted">{c.code || ''} {c.serialNumber ? `S/N ${c.serialNumber}` : ''}</span>
                <span className="rounded bg-surface-muted px-1.5 text-[10px]">{c.status}</span>
                {canManage && <button onClick={() => run(() => service.deleteMachineComponent(c.id), 'تم حذف المكوّن.')} className="mr-auto rounded p-1 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
            ))}
            {canManage && !detail.isWorkCenterOnly && (
              <div className="flex flex-wrap gap-1">
                <input value={component.name} onChange={(e) => setComponent({ ...component, name: e.target.value })} placeholder="اسم المكوّن" className={`${inputCls} flex-1`} />
                <input value={component.code} onChange={(e) => setComponent({ ...component, code: e.target.value })} placeholder="كود" className={`${inputCls} w-24`} />
                <input value={component.serialNumber} onChange={(e) => setComponent({ ...component, serialNumber: e.target.value })} placeholder="السيريال" className={`${inputCls} w-32`} />
                <button onClick={addComponent} disabled={busy || !component.name.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
              </div>
            )}
          </div>
        )}

        {section === 'connections' && (
          <div className="space-y-1.5">
            {detail.connections.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
                <span className="rounded bg-info-soft px-1.5 text-[10px] font-bold text-info">{c.connectionType}</span>
                <span className="font-bold">{c.name}</span>
                {c.reference && <span className="font-mono text-[10px]">{c.reference}</span>}
                {c.protocol && <span className="text-muted">{c.protocol}</span>}
                {c.lastSeenAt && <span className="text-muted">آخر اتصال {String(c.lastSeenAt).slice(0, 16).replace('T', ' ')}</span>}
                {canManage && <button onClick={() => run(() => service.deleteMachineConnection(c.id), 'تم حذف الاتصال.')} className="mr-auto rounded p-1 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
            ))}
            {canManage && !detail.isWorkCenterOnly && (
              <div className="flex flex-wrap gap-1">
                <select value={connection.connectionType} onChange={(e) => setConnection({ ...connection, connectionType: e.target.value })} className={`${inputCls} w-28`}><option value="PLC">PLC</option><option value="CONTROLLER">Controller</option><option value="GATEWAY">Gateway</option></select>
                <input value={connection.name} onChange={(e) => setConnection({ ...connection, name: e.target.value })} placeholder="الاسم" className={`${inputCls} flex-1`} />
                <input value={connection.reference} onChange={(e) => setConnection({ ...connection, reference: e.target.value })} placeholder="المرجع" className={`${inputCls} w-28`} />
                <input value={connection.protocol} onChange={(e) => setConnection({ ...connection, protocol: e.target.value })} placeholder="Protocol" className={`${inputCls} w-24`} />
                <button onClick={addConnection} disabled={busy || !connection.name.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
              </div>
            )}
          </div>
        )}

        {section === 'sensors' && (
          <div className="space-y-1.5">
            {detail.sensors.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
                <span className="font-mono text-[10px] font-bold">{s.sensorCode}</span><span>{s.name}</span>
                {s.lastValue != null && <span className={`font-bold ${s.lastStatus === 'ALARM' ? 'text-danger' : s.lastStatus === 'WARNING' ? 'text-warning' : 'text-success'}`}>{s.lastValue} {s.unit || ''} ({s.lastStatus})</span>}
                <span className="text-muted">[{(s.alarmLow ?? s.minValue) ?? '—'} ← {(s.alarmHigh ?? s.maxValue) ?? '—'}]</span>
                <input value={reading.sensorId === s.id ? reading.value : ''} onChange={(e) => setReading({ sensorId: s.id, value: e.target.value })} placeholder="قراءة" className={`${inputCls} w-20`} />
                <button onClick={() => run(() => service.recordMachineSensorReading({ sensorId: s.id, value: Number(reading.value) }), 'تم تسجيل القراءة.')} disabled={busy || reading.sensorId !== s.id || reading.value === ''} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">تسجيل</button>
                {canManage && <button onClick={() => run(() => service.deleteMachineSensor(s.id), 'تم حذف الحساس.')} className="rounded p-1 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
            ))}
            {canManage && !detail.isWorkCenterOnly && (
              <div className="flex flex-wrap gap-1">
                <input value={sensor.sensorCode} onChange={(e) => setSensor({ ...sensor, sensorCode: e.target.value })} placeholder="كود الحساس" className={`${inputCls} w-24`} />
                <input value={sensor.name} onChange={(e) => setSensor({ ...sensor, name: e.target.value })} placeholder="الاسم" className={`${inputCls} flex-1`} />
                <input value={sensor.unit} onChange={(e) => setSensor({ ...sensor, unit: e.target.value })} placeholder="الوحدة" className={`${inputCls} w-16`} />
                <input type="number" value={sensor.alarmLow} onChange={(e) => setSensor({ ...sensor, alarmLow: e.target.value })} placeholder="إنذار أدنى" className={`${inputCls} w-24`} />
                <input type="number" value={sensor.alarmHigh} onChange={(e) => setSensor({ ...sensor, alarmHigh: e.target.value })} placeholder="إنذار أعلى" className={`${inputCls} w-24`} />
                <select value={sensor.connectionId} onChange={(e) => setSensor({ ...sensor, connectionId: e.target.value })} className={`${inputCls} w-32`}><option value="">بدون اتصال</option>{detail.connections.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                <button onClick={addSensor} disabled={busy || !sensor.sensorCode.trim() || !sensor.name.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
              </div>
            )}
          </div>
        )}

        {section === 'limits' && (
          <div className="space-y-1.5">
            {detail.limits.map((l) => (
              <div key={l.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
                <span className="font-bold">{l.parameter}</span>
                <span>هدف {l.targetValue ?? '—'} · [{l.minValue ?? '—'} ← {l.maxValue ?? '—'}] {l.unit || ''}</span>
                {l.isCritical && <span className="rounded bg-danger-soft px-1.5 text-[10px] font-bold text-danger">حرج</span>}
                {canManage && <button onClick={() => run(() => service.deleteMachineOperatingLimit(l.id), 'تم حذف الحد.')} className="mr-auto rounded p-1 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
            ))}
            {canManage && !detail.isWorkCenterOnly && (
              <div className="flex flex-wrap gap-1">
                <input value={limit.parameter} onChange={(e) => setLimit({ ...limit, parameter: e.target.value })} placeholder="المعيار" className={`${inputCls} flex-1`} />
                <input type="number" value={limit.targetValue} onChange={(e) => setLimit({ ...limit, targetValue: e.target.value })} placeholder="هدف" className={`${inputCls} w-20`} />
                <input type="number" value={limit.minValue} onChange={(e) => setLimit({ ...limit, minValue: e.target.value })} placeholder="أدنى" className={`${inputCls} w-20`} />
                <input type="number" value={limit.maxValue} onChange={(e) => setLimit({ ...limit, maxValue: e.target.value })} placeholder="أقصى" className={`${inputCls} w-20`} />
                <input value={limit.unit} onChange={(e) => setLimit({ ...limit, unit: e.target.value })} placeholder="وحدة" className={`${inputCls} w-16`} />
                <label className="flex items-center gap-1"><input type="checkbox" checked={limit.isCritical} onChange={(e) => setLimit({ ...limit, isCritical: e.target.checked })} />حرج</label>
                <button onClick={addLimit} disabled={busy || !limit.parameter.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
              </div>
            )}
          </div>
        )}

        {section === 'energy' && (
          <div className="space-y-1.5">
            {detail.energyLogs.map((e) => (
              <div key={e.id} className="flex items-center gap-2 rounded border border-line px-2 py-1">
                <Zap className="h-3.5 w-3.5 text-warning" /><span className="font-mono">{String(e.readingAt).slice(0, 16).replace('T', ' ')}</span>
                <span className="font-bold">{e.kwh} kWh</span><span className="text-muted">تكلفة {e.cost}</span>{e.source && <span className="text-muted">{e.source}</span>}
              </div>
            ))}
            {canManage && !detail.isWorkCenterOnly && (
              <div className="flex flex-wrap gap-1">
                <input type="datetime-local" value={energy.readingAt} onChange={(e) => setEnergy({ ...energy, readingAt: e.target.value })} className={`${inputCls} w-48`} />
                <input type="number" min="0" value={energy.kwh} onChange={(e) => setEnergy({ ...energy, kwh: e.target.value })} placeholder="kWh" className={`${inputCls} w-24`} />
                <input type="number" min="0" value={energy.cost} onChange={(e) => setEnergy({ ...energy, cost: e.target.value })} placeholder="التكلفة" className={`${inputCls} w-24`} />
                <input value={energy.source} onChange={(e) => setEnergy({ ...energy, source: e.target.value })} placeholder="المصدر" className={`${inputCls} w-28`} />
                <button onClick={addEnergy} disabled={busy || energy.kwh === ''} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">تسجيل</button>
              </div>
            )}
          </div>
        )}

        {section === 'compliance' && (
          <div className="space-y-1.5">
            {detail.compliance.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
                <span className="rounded bg-info-soft px-1.5 text-[10px] font-bold text-info">{c.recordType}</span>
                <span>{c.reference || c.certificateRef || '—'}</span>
                <span className={c.result === 'PASS' ? 'font-bold text-success' : c.result === 'FAIL' ? 'font-bold text-danger' : 'font-bold text-warning'}>{c.result}</span>
                <span className="text-muted">نُفذ {c.performedAt || '—'} · يستحق {c.dueAt || '—'}</span>
                {c.dueAt && c.dueAt < localDateString() && c.result !== 'PASS' && <span className="font-bold text-danger">متأخر</span>}
                {canManage && <button onClick={() => run(() => service.deleteMachineCompliance(c.id), 'تم حذف السجل.')} className="mr-auto rounded p-1 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}
              </div>
            ))}
            {canManage && !detail.isWorkCenterOnly && (
              <div className="flex flex-wrap gap-1">
                <select value={compliance.recordType} onChange={(e) => setCompliance({ ...compliance, recordType: e.target.value })} className={`${inputCls} w-28`}><option value="CALIBRATION">معايرة</option><option value="INSPECTION">فحص</option><option value="SAFETY">سلامة</option></select>
                <input value={compliance.reference} onChange={(e) => setCompliance({ ...compliance, reference: e.target.value })} placeholder="المرجع" className={`${inputCls} w-28`} />
                <input type="date" value={compliance.performedAt} onChange={(e) => setCompliance({ ...compliance, performedAt: e.target.value })} className={`${inputCls} w-32`} />
                <input type="date" value={compliance.dueAt} onChange={(e) => setCompliance({ ...compliance, dueAt: e.target.value })} className={`${inputCls} w-32`} />
                <select value={compliance.result} onChange={(e) => setCompliance({ ...compliance, result: e.target.value })} className={`${inputCls} w-24`}><option value="PASS">PASS</option><option value="CONDITIONAL">CONDITIONAL</option><option value="FAIL">FAIL</option></select>
                <button onClick={addCompliance} disabled={busy} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
              </div>
            )}
          </div>
        )}

        {section === 'maintenance' && (
          <div className="grid gap-2 lg:grid-cols-2">
            <div className="rounded border border-line p-2">
              <h4 className="mb-1 flex items-center gap-1 font-bold"><CalendarClock className="h-3.5 w-3.5" />خطط الصيانة الوقائية</h4>
              {detail.pmPlans.length === 0 ? <p className="text-muted">لا توجد خطط مرتبطة.</p> : detail.pmPlans.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-2 border-t border-line py-1"><span className="font-bold">{p.name}</span><span className="text-muted">الاستحقاق {p.nextDueDate || '—'}</span><span className="rounded bg-surface-muted px-1.5 text-[10px]">{p.status}</span></div>
              ))}
            </div>
            <div className="rounded border border-line p-2">
              <h4 className="mb-1 flex items-center gap-1 font-bold"><AlertTriangle className="h-3.5 w-3.5 text-danger" />تاريخ الأعطال</h4>
              {detail.breakdowns.length === 0 ? <p className="text-muted">لا توجد أعطال مسجلة.</p> : detail.breakdowns.map((b) => (
                <div key={b.id} className="flex flex-wrap items-center gap-2 border-t border-line py-1"><span className="font-mono text-[10px]">{b.reportNumber}</span><span>{b.description}</span><span className="text-muted">{String(b.reportedAt).slice(0, 10)}</span><span className="rounded bg-danger-soft px-1.5 text-[10px] text-danger">{b.severity}</span><span className="text-muted">{b.status}</span></div>
              ))}
            </div>
            <div className="rounded border border-line p-2 lg:col-span-2">
              <h4 className="mb-1 flex items-center gap-1 font-bold"><Link2 className="h-3.5 w-3.5" />قطع الغيار الخاصة بها</h4>
              {detail.spareParts.length === 0 ? <p className="text-muted">لا توجد قطع غيار مرتبطة.</p> : detail.spareParts.map((p) => (
                <span key={p.id} className="mr-1 inline-block rounded bg-surface-muted px-2 py-0.5 text-[10px]">{p.code} · {p.name} ({p.stockQty} {p.unit})</span>
              ))}
            </div>
          </div>
        )}

        {section === 'transfers' && (
          <div className="space-y-1.5">
            {detail.transfers.map((t) => (
              <div key={t.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
                <span className="font-mono text-[10px]">{String(t.transferredAt).slice(0, 16).replace('T', ' ')}</span>
                <span>المصنع: {t.fromSiteId || '—'} ← {t.toSiteId || '—'}</span>
                <span>المركز: {t.fromWorkCenterId || '—'} ← {t.toWorkCenterId || '—'}</span>
                <span>الخط: {t.fromLineId || '—'} ← {t.toLineId || '—'}</span>
                {t.reason && <span className="text-muted">{t.reason}</span>}
              </div>
            ))}
            {canManage && !detail.isWorkCenterOnly && (
              <div className="flex flex-wrap gap-1">
                <select value={transfer.toSiteId} onChange={(e) => setTransfer({ ...transfer, toSiteId: e.target.value })} className={`${inputCls} w-36`}><option value="">المصنع الهدف</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
                <input value={transfer.toLineId} onChange={(e) => setTransfer({ ...transfer, toLineId: e.target.value })} placeholder="خط الإنتاج الهدف" className={`${inputCls} w-40`} />
                <input value={transfer.toWorkCenterId} onChange={(e) => setTransfer({ ...transfer, toWorkCenterId: e.target.value })} placeholder="مركز العمل الهدف" className={`${inputCls} w-40`} />
                <input value={transfer.reason} onChange={(e) => setTransfer({ ...transfer, reason: e.target.value })} placeholder="سبب النقل" className={`${inputCls} flex-1`} />
                <button onClick={addTransfer} disabled={busy} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">نقل</button>
              </div>
            )}
          </div>
        )}

        {section === 'condition' && (
          <div className="space-y-1.5">
            {detail.assessments.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
                <span className="font-mono text-[10px]">{String(a.assessedAt).slice(0, 16).replace('T', ' ')}</span>
                <span className="font-bold">درجة {a.conditionScore ?? '—'}</span>
                <span className="rounded bg-surface-muted px-1.5 text-[10px]">تقدير {a.grade || '—'}</span>
                {a.remainingLifeHours != null && <span className="text-muted">عمر متبقٍ {a.remainingLifeHours} ساعة</span>}
                {a.notes && <span className="text-muted">{a.notes}</span>}
              </div>
            ))}
            {canManage && !detail.isWorkCenterOnly && (
              <div className="flex flex-wrap gap-1">
                <input type="number" min="0" max="100" value={assessment.conditionScore} onChange={(e) => setAssessment({ ...assessment, conditionScore: e.target.value })} placeholder="درجة 0-100" className={`${inputCls} w-24`} />
                <input value={assessment.grade} onChange={(e) => setAssessment({ ...assessment, grade: e.target.value })} placeholder="التقدير A-E" className={`${inputCls} w-20`} />
                <input type="number" min="0" value={assessment.remainingLifeHours} onChange={(e) => setAssessment({ ...assessment, remainingLifeHours: e.target.value })} placeholder="عمر متبقٍ" className={`${inputCls} w-28`} />
                <input value={assessment.notes} onChange={(e) => setAssessment({ ...assessment, notes: e.target.value })} placeholder="ملاحظات" className={`${inputCls} flex-1`} />
                <button onClick={addAssessment} disabled={busy} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">تقييم</button>
              </div>
            )}
          </div>
        )}

        {busy && <p className="text-center text-muted">جارٍ التنفيذ…</p>}
      </div>
    </Modal>
  );
};

const Metric: React.FC<{ label: string; value: string; tone?: 'default' | 'danger' }> = ({ label, value, tone = 'default' }) => (
  <div className="rounded bg-surface-muted/50 px-2 py-1">
    <span className="block text-[10px] text-muted">{label}</span>
    <span className={`font-black ${tone === 'danger' ? 'text-danger' : 'text-ink'}`}>{value}</span>
  </div>
);
