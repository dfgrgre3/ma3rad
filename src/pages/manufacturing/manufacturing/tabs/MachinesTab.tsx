import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Cog, Search, ShieldCheck, ShieldAlert } from 'lucide-react';
import type { MachineAssetRow, OeeAnalyticsResult, OeeWorkCenterRow } from '../../../../services/domains/manufacturing/ManufacturingService';
import { addLocalDays, localDateString } from '../../../../utils/shared/date';
import type { TabProps } from './OverviewTab';

const ASSET_STATUS: Record<string, { label: string; className: string }> = {
  ACTIVE: { label: 'تعمل', className: 'bg-success-soft text-success' },
  IDLE: { label: 'خاملة', className: 'bg-surface-sunken text-ink-secondary' },
  MAINTENANCE: { label: 'صيانة', className: 'bg-warning-soft text-warning' },
  OUT_OF_SERVICE: { label: 'خارج الخدمة', className: 'bg-danger-soft text-danger' },
  RETIRED: { label: 'موقوفة', className: 'bg-surface-sunken text-muted' },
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

/**
 * Machines & lines board: every CMMS asset anchored on a work center shown as
 * a machine card — identity/specs/warranty/runtime plus live open issues and
 * the windowed OEE of its work center. Clicking a card opens the CMMS asset
 * register in the maintenance hub.
 */
export const MachinesTab: React.FC<TabProps> = ({ service, toast, siteId }) => {
  const navigate = useNavigate();
  const [assets, setAssets] = useState<MachineAssetRow[]>([]);
  const [oee, setOee] = useState<OeeAnalyticsResult | null>(null);
  const [from, setFrom] = useState(() => localDateString(addLocalDays(new Date(), -29)));
  const [to, setTo] = useState(() => localDateString());
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = () => {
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
  };

  const oeeByCenter = useMemo(() => {
    const map = new Map<string, OeeWorkCenterRow>();
    for (const row of oee?.centers || []) map.set(row.workCenterId, row);
    return map;
  }, [oee]);

  const filtered = useMemo(() => {
    const term = search.trim();
    if (!term) return assets;
    return assets.filter((a) =>
      [a.code, a.name, a.manufacturer, a.model, a.serialNumber, a.location, a.workCenterName]
        .filter(Boolean).some((v) => String(v).includes(term)));
  }, [assets, search]);

  const stats = useMemo(() => ({
    total: assets.length,
    down: assets.filter((a) => ['MAINTENANCE', 'OUT_OF_SERVICE'].includes(a.status)).length,
    openIssues: assets.reduce((s, a) => s + a.openBreakdowns + a.openWorkOrders, 0),
    warrantyRisk: assets.filter((a) => a.warrantyUntil && a.warrantyUntil <= localDateString(addLocalDays(new Date(), 30))).length,
  }), [assets]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: 'ماكينات مسجلة', value: stats.total.toLocaleString(), icon: <Cog className="h-4 w-4 text-primary" /> },
          { label: 'توقف/خارج الخدمة', value: stats.down.toLocaleString(), icon: <ShieldAlert className="h-4 w-4 text-danger" /> },
          { label: 'مشاكل صيانة مفتوحة', value: stats.openIssues.toLocaleString(), icon: <ShieldAlert className="h-4 w-4 text-warning" /> },
          { label: 'ضمان قارب/منتهٍ', value: stats.warrantyRisk.toLocaleString(), icon: <ShieldCheck className="h-4 w-4 text-success" /> },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-line bg-surface p-4">
            <div className="flex items-center gap-2">
              {kpi.icon}
              <p className="text-xs font-bold text-muted">{kpi.label}</p>
            </div>
            <p className="mt-1 text-lg font-black text-ink">{kpi.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-3">
        <div className="relative">
          <Search className="absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم/الكود/الشركة المصنعة…"
            className="w-64 rounded-lg border border-line py-1.5 pl-3 pr-8 text-xs"
          />
        </div>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs" title="من تاريخ (نافذة OEE)" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs" title="إلى تاريخ (نافذة OEE)" />
        <button
          className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
          onClick={load}
          disabled={busy}
        >
          {busy ? 'جارٍ التحميل…' : loaded ? 'تحديث' : 'تحميل الماكينات'}
        </button>
        {oee && <span className="text-[11px] text-muted">OEE للفترة {oee.period.from} ← {oee.period.to}</span>}
      </div>

      {!loaded ? (
        <div className="rounded-xl border border-dashed border-line bg-surface p-10 text-center text-sm text-muted">
          اضغط «تحميل الماكينات» لعرض سجل المعدات وبطاقات OEE لكل ماكينة.
        </div>
      ) : filtered.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">لا توجد ماكينات مطابقة.</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {filtered.map((asset) => {
            const status = ASSET_STATUS[asset.status] || { label: asset.status, className: 'bg-surface-sunken text-ink-secondary' };
            const warranty = warrantyState(asset.warrantyUntil);
            const oeeRow = asset.workCenterId ? oeeByCenter.get(asset.workCenterId) : undefined;
            return (
              <button
                key={asset.assetId}
                type="button"
                onClick={() => navigate('/operations/maintenance?tab=assets')}
                className="rounded-xl border border-line bg-surface p-4 text-start transition hover:border-primary/50 hover:shadow-sm"
                title="فتح سجل المعدات في مركز الصيانة"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] text-muted">{asset.code}</span>
                      {asset.isWorkCenterOnly && (
                        <span className="rounded-full bg-surface-sunken px-1.5 py-0.5 text-[9px] font-bold text-muted">بدون بطاقة أصل</span>
                      )}
                    </div>
                    <h3 className="mt-0.5 truncate text-sm font-black text-ink">{asset.name}</h3>
                    <p className="truncate text-[11px] text-muted">
                      {asset.workCenterName || asset.category || '—'}
                      {asset.location ? ` · ${asset.location}` : ''}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${status.className}`}>{status.label}</span>
                </div>

                <div className="mt-2 space-y-0.5 text-[11px] text-ink-secondary">
                  {asset.manufacturer && <div className="truncate">{asset.manufacturer}{asset.model ? ` — ${asset.model}` : ''}</div>}
                  {asset.serialNumber && <div className="font-mono text-[10px] text-muted">S/N: {asset.serialNumber}</div>}
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                    <span className={warranty.tone}>{warranty.label}</span>
                    {asset.runtimeHours > 0 && <span>ساعات تشغيل: {asset.runtimeHours.toLocaleString()}</span>}
                    {asset.powerKw != null && <span>{asset.powerKw} kW</span>}
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-line pt-2 text-[11px]">
                  <span className="text-muted">
                    {asset.openBreakdowns + asset.openWorkOrders > 0
                      ? <span className="font-bold text-warning">{asset.openBreakdowns} عطل · {asset.openWorkOrders} أمر مفتوح</span>
                      : <span className="text-success">لا مشاكل مفتوحة</span>}
                  </span>
                  {oeeRow ? (
                    <span className={`text-sm font-black ${oeeTone(oeeRow.oeePercent)}`} title={`توفر ${oeeRow.availabilityPercent ?? '—'}% · أداء ${oeeRow.performancePercent ?? '—'}% · جودة ${oeeRow.qualityPercent ?? '—'}%`}>
                      OEE {oeeRow.oeePercent ?? '—'}%
                    </span>
                  ) : (
                    <span className="text-muted">OEE —</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
