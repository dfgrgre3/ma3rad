import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isLanClient } from '../../../../services/domains/lan/LanClientService';
import {
  Activity, AlertTriangle, Clock3, Factory, Gauge, Loader2, PlugZap,
  RefreshCw, Settings2, Wifi, WifiOff, Wrench,
} from 'lucide-react';
import { PageHeader } from '../../../../components/ui/PageHeader';
import { Modal } from '../../../../components/ui/Modal';
import { DataTable } from '../../../../components/ui/DataTable';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../../components/ui/Toast';
import { AuditService } from '../../../../services/domains/security/AuditService';
import {
  type FactoryMonitorSnapshot,
  type MachineGatewayConfig,
  type MachineMonitorCard,
  type MachineLiveStatus,
  type MachineTelemetryEventRow,
} from '../../../../services/domains/manufacturing/ManufacturingService';
import { createRoutedManufacturingService } from '../../../../services/domains/manufacturing/manufacturingLanOps';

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
  // صلاحيات منفصلة: عرض الصفحة، إعداد البوابة، وتغيير ربط الإشارة بالماكينة.
  const canChangeSignal = canManage || can('manufacturing.maintenance.manage');
  const canIngest = canManage || can('manufacturing.orders.execute');

  const [snapshot, setSnapshot] = useState<FactoryMonitorSnapshot | null>(null);
  const [gateway, setGateway] = useState<MachineGatewayConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [gwForm, setGwForm] = useState({ enabled: false, url: '', token: '', pollSeconds: 5 });
  const [savingGw, setSavingGw] = useState(false);
  const [events, setEvents] = useState<MachineTelemetryEventRow[]>([]);
  const [eventCenter, setEventCenter] = useState('');
  const [interventions, setInterventions] = useState<any[]>([]);
  const [lastPoll, setLastPoll] = useState<{ ingested: number; duplicates: number; unresolved: number; error: string | null } | null>(null);
  const [controllerDrafts, setControllerDrafts] = useState<Record<string, string>>({});
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const loadInterventions = useCallback(() => {
    try {
      const result = new AuditService().getAuditLogs({ pageSize: 25 });
      setInterventions(result.logs.filter((log) =>
        log.module === 'MANUFACTURING'
        || /ماكين|بوابة|gateway|controller|كنترول|تحكم/i.test(`${log.action} ${log.module}`)));
    } catch {
      setInterventions([]);
    }
  }, []);

  useEffect(() => { loadInterventions(); }, [loadInterventions]);

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      // The gateway is polled by the Host's own monitor page; a client only reads the synced snapshot.
      if (!isLanClient() && canIngest) {
        const poll = await service.pollMachineGateway();
        setLastPoll({ ingested: poll.ingested, duplicates: poll.duplicates, unresolved: poll.unresolved, error: poll.error });
      }
      const snap = service.getFactoryMonitorSnapshot();
      setSnapshot(snap);
      setGateway(service.getMachineGatewayConfig());
      try { setEvents(service.getMachineTelemetryEvents({ limit: 80 })); } catch { setEvents([]); }
    } catch (error: any) {
      if (!silent) toast.error(error?.message || 'تعذر تحميل لقطة المصنع.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [service, toast, canIngest]);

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
      loadInterventions();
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

  const allCards = useMemo(
    () => snapshot ? [...snapshot.lines.flatMap((line) => line.machines), ...snapshot.unassignedMachines] : [],
    [snapshot],
  );

  const gatewayPollAgeSeconds = gateway?.lastPollAt
    ? Math.max(0, Math.round((now - new Date(gateway.lastPollAt).getTime()) / 1000))
    : null;
  const gatewayStopped = !!gateway?.enabled && (
    !!gateway.lastPollError
    || (gatewayPollAgeSeconds != null && gatewayPollAgeSeconds > Math.max(15, (gateway.pollSeconds || 5) * 3))
  );
  const lateEvents = events.filter((event) => event.occurredAt && event.receivedAt
    && (new Date(event.receivedAt).getTime() - new Date(event.occurredAt).getTime()) > 5 * 60 * 1000);
  const staleMachines = allCards.filter((card) => card.stale || card.status === 'OFFLINE');

  const outOfLimit = useMemo(() => {
    const rows: Array<{ id: string; machine: string; kind: string; detail: string; severity: 'CRITICAL' | 'WARNING' }> = [];
    for (const card of allCards) {
      if (card.stale || card.status === 'OFFLINE') rows.push({ id: `conn-${card.workCenterId}`, machine: card.name, kind: 'اتصال', detail: card.lastSeenAt ? `آخر إشارة ${card.lastSeenAt.slice(0, 16).replace('T', ' ')}` : 'لا توجد إشارة', severity: 'WARNING' });
      if (card.targetQty && card.producedQty > card.targetQty) rows.push({ id: `prod-${card.workCenterId}`, machine: card.name, kind: 'إنتاج', detail: `المنتج ${card.producedQty} تجاوز المستهدف ${card.targetQty}`, severity: 'WARNING' });
      const scrapRate = card.producedQty > 0 ? (card.scrapQty / card.producedQty) * 100 : null;
      if (scrapRate != null && scrapRate > 5) rows.push({ id: `scrap-${card.workCenterId}`, machine: card.name, kind: 'هالك', detail: `نسبة الهالك ${scrapRate.toFixed(1)}%`, severity: scrapRate > 10 ? 'CRITICAL' : 'WARNING' });
      if (card.downtimeMinutes > 60) rows.push({ id: `down-${card.workCenterId}`, machine: card.name, kind: 'توقف', detail: `${card.downtimeMinutes} دقيقة${card.downtimeReason ? ` — ${card.downtimeReason}` : ''}`, severity: 'WARNING' });
    }
    return rows;
  }, [allCards]);

  const eventCenters = useMemo(() => {
    const map = new Map<string, string>();
    events.forEach((event) => { if (event.workCenterId) map.set(event.workCenterId, event.controllerRef || event.workCenterId); });
    return [...map.entries()];
  }, [events]);

  const filteredEvents = eventCenter ? events.filter((event) => event.workCenterId === eventCenter) : events;

  const saveControllerRef = async (card: MachineMonitorCard) => {
    const value = controllerDrafts[card.workCenterId] ?? card.controllerRef ?? '';
    try {
      await service.setWorkCenterControllerRef(card.workCenterId, value.trim() || null);
      setControllerDrafts((prev) => { const next = { ...prev }; delete next[card.workCenterId]; return next; });
      toast.success('تم حفظ مرجع الكنترولر للماكينة.');
      loadInterventions();
      void refresh(true);
    } catch (error: any) {
      toast.error(error?.message || 'تعذر حفظ مرجع الكنترولر.');
    }
  };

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

        {/* صحة التكامل ومعالجة الأخطاء */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {([
            ['تأخر المعالجة', gatewayPollAgeSeconds == null ? '—' : `${gatewayPollAgeSeconds} ث`, gatewayStopped ? 'text-danger' : 'text-ink'],
            ['آخر سحب: مستلم', lastPoll?.ingested ?? '—', 'text-success'],
            ['مكرر (منع التكرار)', lastPoll?.duplicates ?? '—', 'text-primary'],
            ['غير محلول', lastPoll?.unresolved ?? '—', (lastPoll?.unresolved ?? 0) > 0 ? 'text-warning' : 'text-ink'],
            ['ماكينات منقطعة', staleMachines.length, staleMachines.length ? 'text-danger' : 'text-success'],
            ['أحداث متأخرة', lateEvents.length, lateEvents.length ? 'text-warning' : 'text-success'],
          ] as Array<[string, React.ReactNode, string]>).map(([label, value, cls]) => (
            <div key={label} className="rounded-xl border border-line bg-surface p-3 text-center">
              <p className="text-[10px] text-muted">{label}</p>
              <p className={`mt-1 text-lg font-black ${cls}`}>{value}</p>
            </div>
          ))}
        </div>

        {gatewayStopped && (
          <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs text-danger">
            <p className="flex items-center gap-1 font-black"><WifiOff className="h-4 w-4" /> توقف إرسال القياسات أو تأخرت المعالجة</p>
            <p className="mt-1">
              {gateway?.lastPollError ? `آخر خطأ: ${gateway.lastPollError}` : `آخر سحب منذ ${gatewayPollAgeSeconds ?? '—'} ثانية (الفترة ${gateway?.pollSeconds ?? 5} ث).`}
              {' '}تحقق من اتصال البوابة والشبكة وأهلية الرمز.
            </p>
          </div>
        )}

        {outOfLimit.length > 0 && (
          <div className="rounded-xl border border-warning-border bg-warning-soft/40 p-3">
            <p className="mb-1 flex items-center gap-1 text-xs font-black text-warning"><AlertTriangle className="h-4 w-4" /> قيم تشغيل خارج الحدود ({outOfLimit.length})</p>
            <div className="flex flex-wrap gap-1">
              {outOfLimit.slice(0, 12).map((row) => (
                <span key={row.id} className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row.severity === 'CRITICAL' ? 'bg-danger-soft text-danger' : 'bg-surface text-warning'}`}>
                  {row.machine} · {row.kind}: {row.detail}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* سجل موحد للماكينات ووحدات التحكم */}
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-ink"><Factory className="h-4 w-4 text-primary" /> سجل الماكينات ووحدات التحكم</h2>
            <span className="text-[11px] text-muted">{allCards.length} ماكينة · مرجع الكنترولر يربط الإشارة بالماكينة</span>
          </div>
          <DataTable
            ariaLabel="سجل الماكينات ووحدات التحكم"
            rows={allCards}
            rowKey={(card) => card.workCenterId}
            dense
            minWidth={900}
            columns={[
              { key: 'name', header: 'الماكينة', render: (card) => <span className="font-bold text-ink">{card.name}<span className="block font-mono text-[10px] text-muted">{card.code}{card.lineName ? ` · ${card.lineName}` : ''}</span></span> },
              {
                key: 'controller', header: 'مرجع الكنترولر / Signal',
                render: (card) => canChangeSignal ? (
                  <span className="flex items-center gap-1">
                    <input
                      value={controllerDrafts[card.workCenterId] ?? card.controllerRef ?? ''}
                      onChange={(e) => setControllerDrafts((prev) => ({ ...prev, [card.workCenterId]: e.target.value }))}
                      placeholder="PRESS-01"
                      dir="ltr"
                      className="w-28 rounded border border-line px-1.5 py-0.5 font-mono text-[11px]"
                    />
                    <button className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary" onClick={() => void saveControllerRef(card)}>حفظ</button>
                  </span>
                ) : <span className="font-mono text-[11px]">{card.controllerRef || '—'}</span>,
              },
              { key: 'source', header: 'المصدر / البوابة', render: (card) => card.source || '—' },
              { key: 'status', header: 'الحالة', render: (card) => <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${STATUS_META[card.status].badge}`}>{STATUS_META[card.status].label}</span> },
              { key: 'order', header: 'الأمر الحالي', render: (card) => card.currentOrder ? <span className="font-mono text-[11px]">{card.currentOrder.orderNumber}</span> : '—' },
              { key: 'output', header: 'منتج/مستهدف', render: (card) => `${fmtNum(card.producedQty)}/${fmtNum(card.targetQty)}` },
              { key: 'oee', header: 'OEE', render: (card) => card.oeeToday?.oeePercent ?? '—' },
              { key: 'seen', header: 'آخر إشارة', render: (card) => <span className={card.stale ? 'font-bold text-danger' : ''}>{timeAgo(card.lastSeenAt, now)}</span> },
              { key: 'attention', header: 'تنبيه', render: (card) => card.attentionReason ? <span className="text-[10px] font-bold text-danger">{card.attentionReason}</span> : '—' },
            ]}
            emptyTitle="لا توجد ماكينات معرفة."
          />
        </div>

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

        {/* Historian: سجل القياسات والأحداث */}
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-sm font-black text-ink"><Activity className="h-4 w-4 text-primary" /> سجل القياسات التاريخي (Historian)</h2>
            <div className="flex items-center gap-2 text-[11px]">
              <select value={eventCenter} onChange={(e) => setEventCenter(e.target.value)} className="rounded-lg border border-line bg-surface px-2 py-1">
                <option value="">كل الماكينات</option>
                {eventCenters.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
              <span className="text-muted">{filteredEvents.length} حدث</span>
            </div>
          </div>
          <DataTable
            ariaLabel="سجل أحداث القياسات"
            rows={filteredEvents}
            rowKey={(event) => event.id}
            dense
            minWidth={900}
            columns={[
              { key: 'received', header: 'وقت الاستلام', render: (event) => event.receivedAt?.slice(0, 19).replace('T', ' ') || '—' },
              { key: 'occurred', header: 'وقت الحدث', render: (event) => event.occurredAt?.slice(0, 19).replace('T', ' ') || '—' },
              { key: 'machine', header: 'الماكينة', render: (event) => event.controllerRef || event.workCenterId || '—' },
              { key: 'type', header: 'النوع/الحالة', render: (event) => <span>{event.eventType}{event.status ? ` · ${event.status}` : ''}</span> },
              { key: 'order', header: 'الأمر', render: (event) => event.orderRef || '—' },
              { key: 'produced', header: 'منتج/سليم/هالك', render: (event) => `${fmtNum(event.producedQty)}/${fmtNum(event.goodQty)}/${fmtNum(event.scrapQty)}` },
              { key: 'downtime', header: 'توقف', render: (event) => event.downtimeMinutes ? `${event.downtimeMinutes} د${event.downtimeReason ? ` — ${event.downtimeReason}` : ''}` : '—' },
              { key: 'source', header: 'المصدر', render: (event) => event.source || '—' },
              {
                key: 'quality', header: 'جودة البيانات',
                render: (event) => {
                  if (!event.occurredAt) return <span className="text-warning">بلا وقت حدث</span>;
                  const lag = new Date(event.receivedAt).getTime() - new Date(event.occurredAt).getTime();
                  return lag > 5 * 60 * 1000
                    ? <span className="font-bold text-warning">متأخر {Math.round(lag / 60000)} د</span>
                    : <span className="text-success">سليم</span>;
                },
              },
            ]}
            emptyTitle="لا توجد أحداث قياسات مسجلة."
          />
        </div>

        {/* سجل تدخلات المستخدمين */}
        <div className="rounded-xl border border-line bg-surface p-3">
          <h2 className="mb-2 flex items-center gap-1.5 text-sm font-black text-ink"><Clock3 className="h-4 w-4 text-primary" /> سجل تدخلات المستخدمين ومسؤولي المعدات</h2>
          <DataTable
            ariaLabel="سجل تدخلات المستخدمين على الماكينات والبوابة"
            rows={interventions}
            rowKey={(log) => log.id}
            dense
            columns={[
              { key: 'date', header: 'التاريخ', render: (log) => (log.createdAt || '').slice(0, 19).replace('T', ' ') },
              { key: 'user', header: 'المستخدم', render: (log) => log.userName || '—' },
              { key: 'action', header: 'الإجراء', render: (log) => log.action },
              { key: 'module', header: 'الوحدة', render: (log) => log.module },
              { key: 'record', header: 'المرجع', render: (log) => log.recordId || '—' },
              { key: 'details', header: 'التفاصيل', render: (log) => <span className="line-clamp-2 text-[10px] text-muted">{log.newValues || log.reason || '—'}</span> },
            ]}
            emptyTitle="لا توجد تدخلات مسجلة أو لا تملك صلاحية عرض سجل التدقيق."
          />
        </div>

        <p className="text-center text-[10px] text-muted">
          يتحدث تلقائياً كل {gateway?.pollSeconds ?? 5} ثوانٍ{gateway?.enabled ? ' مع سحب أحداث البوابة' : ' — فعّل بوابة البيانات لربط أجهزة PLC/SCADA/IoT'}
        </p>
      </div>

      <Modal open={settingsOpen} onClose={() => setSettingsOpen(false)} title="إعدادات بوابة بيانات الماكينات">
        <div className="space-y-4 p-5">
          <div className="rounded-lg bg-surface-sunken p-3 text-xs leading-6 text-ink-secondary">
            شغّل سكربت البوابة على جهاز الكمبيوتر الصناعي بالمعمل برمز قوي (16 حرفاً على الأقل) وTLS، وقيّد مصادر الاتصال:
            <code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">
              MACHINE_GATEWAY_CLIENTS_FILE=clients.json node scripts/machine-gateway.mjs --port 8800 --host 0.0.0.0 --cert gw.crt --key gw.key --ca devices-ca.crt --allow 192.168.1.0/24
            </code>
            البوابة ترفض الربط على واجهة شبكة دون TLS ودون قائمة مصادر مسموحة، وترفض رمز الدخول الافتراضي القديم.
            لكل جهاز/بوابة هوية مستقلة بملف
            <code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">clients.json</code>
            بالشكل <code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">[{'{'}"id":"gw-line-a","name":"Line A","token":"&lt;secret&gt;"{'}'}]</code>
            — يمكن سحب جهاز واحد بتعديل الملف دون المساس بالباقي.
            ثم أدخل رابط البوابة ورمز الوصول هنا. الأجهزة تدفع الأحداث إلى
            <code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">POST /telemetry</code>
            والتطبيق يسحبها تلقائياً ثم يؤكد المؤشر عبر <code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">POST /telemetry/ack</code>.
            الرابط الخارجي يجب أن يكون <code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">https://</code> — و<code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">http://</code> مسموح فقط على localhost.
            <br />
            لربط PLC مباشرة أضف موصلات محلية:
            <code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">--connector-config connectors.json</code>
            (المدمج: Modbus TCP وMQTT وS7 وOPC UA bridge)، و<code className="mx-1 rounded bg-surface px-1.5 py-0.5 font-mono" dir="ltr">--connector-module</code>
            لبروتوكولات مثل OPC UA المباشر وEtherNet/IP.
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
              placeholder="https://192.168.1.50:8800"
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-xs font-bold text-ink-secondary">
            رمز الوصول (Bearer token — 16 حرفاً على الأقل){gateway?.hasToken ? ' — محفوظ، اتركه فارغاً للإبقاء عليه' : ''}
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
