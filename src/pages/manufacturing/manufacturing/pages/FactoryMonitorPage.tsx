import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isLanClient } from '../../../../services/domains/lan/LanClientService';
import {
  Activity, AlertTriangle, Clock3, Factory, Gauge, Loader2, PlugZap,
  RefreshCw, Settings2, Wifi, WifiOff, Wrench,
} from 'lucide-react';
import { PageHeader } from '../../../../components/ui/PageHeader';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../../components/ui/Toast';
import {
  ManufacturingService,
  type FactoryMonitorSnapshot,
  type MachineGatewayConfig,
  type MachineMonitorCard,
  type MachineLiveStatus,
} from '../../../../services/domains/manufacturing/ManufacturingService';
import { createRoutedManufacturingService, type RoutedManufacturingService } from '../../../../services/domains/manufacturing/manufacturingLanOps';

const STATUS_META: Record<MachineLiveStatus, { label: string; badge: string; dot: string }> = {
  RUNNING: { label: 'تعمل', badge: 'bg-success-soft text-success border-success-border', dot: 'bg-success' },
  IDLE: { label: 'جاهزة', badge: 'bg-surface-sunken text-ink-secondary border-line', dot: 'bg-muted' },
  STOPPED: { label: 'متوقفة', badge: 'bg-warning-soft text-warning border-warning-border', dot: 'bg-warning' },
  BREAKDOWN: { label: 'عطل', badge: 'bg-danger-soft text-danger border-danger-border', dot: 'bg-danger' },
  MAINTENANCE: { label: 'صيانة', badge: 'bg-accent-soft text-accent-text border-accent-border', dot: 'bg-primary' },
  OFFLINE: { label: 'انقطع الاتصال', badge: 'bg-surface-sunken text-ink border-line-strong', dot: 'bg-muted' },
  UNKNOWN: { label: 'بدون بيانات', badge: 'bg-surface-sunken text-muted border-line', dot: 'bg-muted' },
};

const fmtNum = (value: number | null | undefined) =>
  value == null ? '—' : new Intl.NumberFormat('en-US').format(Math.round(value));

function timeAgo(iso: string | null | undefined, now: number): string {
  if (!iso) return '—';
  const ms = now - new Date(iso.includes('T') ? iso : iso.replace(' ', 'T')).getTime();
  if (!Number.isFinite(ms) || ms < 0) return 'الآن';
  const s = Math.floor(ms / 1000);
  if (s < 5) return 'الآن';
  if (s < 60) return `منذ ${s} ث`;
  const m = Math.floor(s / 60);
  if (m < 60) return `منذ ${m} د`;
  return `منذ ${Math.floor(m / 60)} س`;
}

function clockLabel(date: Date): string {
  return date.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

const MachineCard: React.FC<{ card: MachineMonitorCard; now: number }> = ({ card, now }) => {
  const meta = STATUS_META[card.status];
  const progress = card.targetQty && card.targetQty > 0
    ? Math.min(100, Math.round((card.producedQty / card.targetQty) * 100))
    : null;
  return (
    <div className={`rounded-xl border p-3 ${
      card.needsAttention ? 'border-danger-border bg-danger-soft/40' : 'border-line bg-surface'
    }`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-black text-ink">{card.name}</p>
          <p className="font-mono text-[10px] text-muted">{card.code}{card.lineName ? ` · ${card.lineName}` : ''}</p>
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${meta.badge}`}>
          <span className={`h-1.5 w-1.5 rounded-full ${meta.dot} ${card.status === 'RUNNING' ? 'animate-pulse' : ''}`} />
          {meta.label}
        </span>
      </div>

      <div className="mt-2 space-y-1 text-[11px] text-ink-secondary">
        {card.shiftLabel && <p className="flex items-center gap-1"><Clock3 className="h-3 w-3 text-muted" />{card.shiftLabel}</p>}
        {card.currentOrder ? (
          <p className="flex items-center gap-1 truncate">
            <Factory className="h-3 w-3 shrink-0 text-muted" />
            <span className="font-mono">{card.currentOrder.orderNumber}</span>
            {card.currentOrder.productName && <span className="truncate text-muted">— {card.currentOrder.productName}</span>}
          </p>
        ) : (
          <p className="text-muted">لا يوجد أمر إنتاج حالي</p>
        )}
      </div>

      <div className="mt-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-muted">الإنتاج</span>
          <span className="font-bold text-ink">
            {fmtNum(card.producedQty)}{card.targetQty ? ` / ${fmtNum(card.targetQty)}` : ''}
          </span>
        </div>
        {progress !== null && (
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-sunken">
            <div
              className={`h-full rounded-full ${progress >= 100 ? 'bg-success' : progress >= 70 ? 'bg-primary' : 'bg-warning'}`}
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
        <div className="mt-1 flex items-center justify-between text-[10px] text-muted">
          <span>سليم {fmtNum(card.goodQty)} · هالك {fmtNum(card.scrapQty)}</span>
          <span className={card.downtimeMinutes > 0 ? 'font-bold text-warning' : ''}>
            توقف {fmtNum(card.downtimeMinutes)} د{card.downtimeReason ? ` — ${card.downtimeReason}` : ''}
          </span>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-line pt-2 text-[10px] text-muted">
        <span className="flex items-center gap-1">
          {card.lastSeenAt ? <Wifi className="h-3 w-3 text-success" /> : <WifiOff className="h-3 w-3" />}
          آخر اتصال {timeAgo(card.lastSeenAt, now)}
        </span>
        {card.oeeToday?.oeePercent != null && (
          <span className="font-bold text-ink-secondary" title="OEE اليوم">OEE {card.oeeToday.oeePercent}%</span>
        )}
        {card.controllerRef && <span className="font-mono" dir="ltr">{card.controllerRef}</span>}
      </div>
      {card.attentionReason && (
        <p className="mt-1 flex items-center gap-1 text-[10px] font-bold text-danger">
          <AlertTriangle className="h-3 w-3" /> {card.attentionReason}
        </p>
      )}
    </div>
  );
};

export const FactoryMonitorPage: React.FC = () => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const toast = useToast();
  const can = usePermission();
  const canManage = can('manufacturing.manage');

  const [snapshot, setSnapshot] = useState<FactoryMonitorSnapshot | null>(null);
  const [gateway, setGateway] = useState<MachineGatewayConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [gwForm, setGwForm] = useState({ enabled: false, url: '', token: '', pollSeconds: 5 });
  const [savingGw, setSavingGw] = useState(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      // The gateway is polled by the Host's own monitor page; a client only reads the synced snapshot.
      if (!isLanClient()) await service.pollMachineGateway();
      const snap = service.getFactoryMonitorSnapshot();
      setSnapshot(snap);
      setGateway(service.getMachineGatewayConfig());
    } catch (error: any) {
      if (!silent) toast.error(error?.message || 'تعذر تحميل لقطة المصنع.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [service, toast]);

  useEffect(() => {
    void refresh();
    timerRef.current = setInterval(() => { void refresh(true); }, 5000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      clearInterval(clock);
    };
  }, [refresh]);

  const openSettings = () => {
    if (gateway) {
      setGwForm({
        enabled: gateway.enabled,
        url: gateway.url,
        token: '',
        pollSeconds: gateway.pollSeconds,
      });
    }
    setSettingsOpen(true);
  };

  const saveSettings = async () => {
    setSavingGw(true);
    try {
      const saved = await service.saveMachineGatewayConfig({
        enabled: gwForm.enabled,
        url: gwForm.url,
        token: gwForm.token || undefined,
        pollSeconds: gwForm.pollSeconds,
      });
      setGateway(saved);
      setSettingsOpen(false);
      toast.success('تم حفظ إعدادات بوابة الماكينات.');
    } catch (error: any) {
      toast.error(error?.message || 'تعذر حفظ الإعدادات.');
    } finally {
      setSavingGw(false);
    }
  };

  const avgOee = useMemo(() => {
    if (!snapshot) return null;
    const values = [
      ...snapshot.lines.flatMap((l) => l.machines),
      ...snapshot.unassignedMachines,
    ].map((m) => m.oeeToday?.oeePercent).filter((v): v is number => v != null);
    if (!values.length) return null;
    return Math.round(values.reduce((a, b) => a + b, 0) / values.length);
  }, [snapshot]);

  const kpis = snapshot?.totals;

  return (
    <div className="min-h-full bg-surface-sunken p-4 md:p-6">
      <div className="mx-auto max-w-[1600px] space-y-4">
        <PageHeader
          icon={<Gauge className="h-6 w-6" />}
          title="مراقبة المصنع"
          description="حالة خطوط الإنتاج والماكينات لحظياً — تعمل/توقفت/عطل/صيانة — مع الإنتاج الفعلي والمستهدف وOEE اليوم."
          actions={
            <div className="flex items-center gap-2">
              <span className="rounded-lg border border-line bg-surface px-3 py-2 font-mono text-sm text-ink" dir="ltr">
                {clockLabel(new Date(now))}
              </span>
              {canManage && (
                <button
                  type="button"
                  onClick={openSettings}
                  className="rounded-lg border border-line bg-surface p-2 text-ink-secondary hover:bg-surface-muted"
                  title="إعدادات بوابة بيانات الماكينات"
                >
                  <Settings2 className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void refresh()}
                className="rounded-lg border border-line bg-surface p-2 text-ink-secondary hover:bg-surface-muted"
                title="تحديث الآن"
              >
                <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
              </button>
            </div>
          }
        />

        {/* ورديات مفتوحة */}
        {snapshot && snapshot.shifts.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {snapshot.shifts.map((shift) => (
              <div key={shift.id} className="flex items-center gap-2 rounded-xl border border-accent-border bg-accent-soft px-3 py-2 text-xs">
                <Activity className="h-4 w-4 text-primary" />
                <span className="font-bold text-accent-text">
                  {shift.branchName || ''} — {shift.definitionName}{shift.shiftNumber ? ` (${shift.shiftNumber})` : ''}
                </span>
                <span className="text-muted">{shift.supervisorName ? `· ${shift.supervisorName}` : ''} · {shift.status === 'HANDOVER_PENDING' ? 'تسليم معلق' : 'مفتوحة'}</span>
              </div>
            ))}
          </div>
        )}

        {/* KPIs */}
        {kpis && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {([
              ['الماكينات', kpis.machines, 'text-ink'],
              ['تعمل', kpis.running, 'text-success'],
              ['متوقفة', kpis.stopped, 'text-warning'],
              ['أعطال', kpis.breakdown, 'text-danger'],
              ['صيانة', kpis.maintenance, 'text-primary'],
              ['منقطع', kpis.offline, 'text-ink-secondary'],
              ['تحتاج تدخل', kpis.needsAttention, 'text-danger'],
              ['OEE متوسط', avgOee != null ? `${avgOee}%` : '—', 'text-primary'],
            ] as Array<[string, React.ReactNode, string]>).map(([label, value, cls]) => (
              <div key={label} className="rounded-xl border border-line bg-surface p-3 text-center">
                <p className="text-[11px] text-muted">{label}</p>
                <p className={`mt-1 text-xl font-black ${cls}`}>{value}</p>
              </div>
            ))}
          </div>
        )}

        {/* تنبيهات */}
        {snapshot && snapshot.alerts.length > 0 && (
          <div className="rounded-xl border border-danger-border bg-danger-soft p-3">
            <p className="mb-2 flex items-center gap-2 text-sm font-black text-danger">
              <AlertTriangle className="h-4 w-4" /> تنبيهات تحتاج تدخل المشرف ({snapshot.alerts.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {snapshot.alerts.slice(0, 12).map((alert, i) => (
                <span
                  key={i}
                  className={`rounded-full border px-3 py-1 text-[11px] font-bold ${
                    alert.severity === 'CRITICAL'
                      ? 'border-danger-border bg-danger-soft text-danger'
                      : 'border-warning-border bg-warning-soft text-warning'
                  }`}
                >
                  {alert.message}
                </span>
              ))}
            </div>
          </div>
        )}

        {loading ? (
          <div className="flex items-center justify-center rounded-xl border border-line bg-surface p-16">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
          </div>
        ) : snapshot ? (
          <div className="space-y-5">
            {snapshot.lines.map((line) => (
              <section key={line.id}>
                <div className="mb-2 flex items-center gap-2">
                  <Factory className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-black text-ink">
                    خط {line.name}{line.code ? ` (${line.code})` : ''}
                  </h2>
                  <span className="text-[11px] text-muted">{line.machines.length} ماكينة</span>
                </div>
                {line.machines.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line p-3 text-xs text-muted">لا توجد ماكينات مسندة لهذا الخط.</p>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                    {line.machines.map((card) => <MachineCard key={card.workCenterId} card={card} now={now} />)}
                  </div>
                )}
              </section>
            ))}
            {snapshot.unassignedMachines.length > 0 && (
              <section>
                <div className="mb-2 flex items-center gap-2">
                  <Wrench className="h-4 w-4 text-muted" />
                  <h2 className="text-sm font-black text-ink-secondary">ماكينات بدون خط ({snapshot.unassignedMachines.length})</h2>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {snapshot.unassignedMachines.map((card) => <MachineCard key={card.workCenterId} card={card} now={now} />)}
                </div>
              </section>
            )}
            {snapshot.totals.machines === 0 && (
              <div className="rounded-xl border border-dashed border-line p-10 text-center text-sm text-muted">
                لا توجد مراكز عمل معرفة بعد. أضفها من «مراكز العمل» ثم اربط كل ماكينة بخط إنتاج ومرجع كنترولر.
              </div>
            )}
          </div>
        ) : null}

        <p className="text-center text-[10px] text-muted">
          يتحدث تلقائياً كل {gateway?.pollSeconds ?? 5} ثوانٍ{gateway?.enabled ? ' مع سحب أحداث البوابة' : ' — فعّل بوابة البيانات لربط أجهزة PLC/SCADA/IoT'}
        </p>
      </div>

      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} title="إعدادات بوابة بيانات الماكينات">
        <div className="space-y-4 p-5">
          <div className="rounded-lg bg-surface-sunken p-3 text-xs leading-6 text-ink-secondary">
            شغّل سكربت البوابة على جهاز الكمبيوتر الصناعي بالمعمل:
            <code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">
              MACHINE_GATEWAY_TOKEN=secret node scripts/machine-gateway.mjs --port 8800
            </code>
            ثم أدخل رابطه ورمز الوصول هنا. الأجهزة تدفع الأحداث إلى
            <code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">POST /telemetry</code>
            والتطبيق يسحبها تلقائياً.
          </div>
          <label className="flex items-center gap-2 text-sm font-bold text-ink">
            <input type="checkbox" checked={gwForm.enabled} onChange={(e) => setGwForm({ ...gwForm, enabled: e.target.checked })} />
            تفعيل السحب التلقائي من البوابة
          </label>
          <label className="block text-xs font-bold text-ink-secondary">
            رابط البوابة
            <input
              dir="ltr"
              value={gwForm.url}
              onChange={(e) => setGwForm({ ...gwForm, url: e.target.value })}
              placeholder="http://192.168.1.50:8800"
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs font-bold text-ink-secondary">
            رمز الوصول (Bearer token){gateway?.hasToken ? ' — محفوظ، اتركه فارغاً للإبقاء عليه' : ''}
            <input
              dir="ltr"
              type="password"
              value={gwForm.token}
              onChange={(e) => setGwForm({ ...gwForm, token: e.target.value })}
              placeholder={gateway?.hasToken ? '••••••••' : 'MACHINE_GATEWAY_TOKEN'}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs font-bold text-ink-secondary">
            فترة السحب (ثوانٍ)
            <input
              type="number" min={2} max={300}
              value={gwForm.pollSeconds}
              onChange={(e) => setGwForm({ ...gwForm, pollSeconds: Number(e.target.value) || 5 })}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
            />
          </label>
          {gateway?.lastPollAt && (
            <p className="text-[11px] text-muted">
              آخر سحب: {new Date(gateway.lastPollAt).toLocaleString('ar')}
              {gateway.lastPollError ? ` — خطأ: ${gateway.lastPollError}` : ' — بدون أخطاء'}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSettingsOpen(false)} className="rounded-lg border border-line px-4 py-2 text-sm font-bold text-ink-secondary">إلغاء</button>
            <button type="button" disabled={savingGw} onClick={() => void saveSettings()}
              className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
              {savingGw ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlugZap className="h-4 w-4" />} حفظ
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default FactoryMonitorPage;
