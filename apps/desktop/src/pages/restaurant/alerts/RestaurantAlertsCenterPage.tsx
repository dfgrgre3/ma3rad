import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BellRing, BellOff, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  RestaurantAlertsService,
  type AlertLogEntry, type AlertScan, type AlertSeverity, type AlertState, type DashboardAlert,
} from '../../../services/domains/restaurant/RestaurantAlertsService';
import { createRoutedRestaurantAlertsService } from '../../../services/domains/restaurant/restaurantOpsLanOps';
import { addLocalDays, localDateString } from '../../../utils/shared/date';

type PeriodKey = 'today' | 'last7' | 'last30';
const PERIOD_LABEL: Record<PeriodKey, string> = { today: 'اليوم', last7: 'آخر 7 أيام', last30: 'آخر 30 يومًا' };
const SEVERITY_LABEL: Record<AlertSeverity, string> = { CRITICAL: 'حرج', HIGH: 'مرتفع', MEDIUM: 'متوسط', WARNING: 'متوسط', LOW: 'منخفض', INFO: 'معلوماتي' };
const SEVERITY_TONE: Record<AlertSeverity, string> = {
  CRITICAL: 'border-danger-border bg-danger-soft text-danger',
  HIGH: 'border-danger-border bg-danger-soft text-danger',
  MEDIUM: 'border-warning-border bg-warning-soft text-warning',
  WARNING: 'border-warning-border bg-warning-soft text-warning',
  LOW: 'border-border bg-surface-muted',
  INFO: 'border-border bg-surface-muted',
};
const SEVERITIES: AlertSeverity[] = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO'];
const SNOOZE_MS = 60 * 60 * 1000;
const REFRESH_MS = 60_000;

const rangeOf = (period: PeriodKey) => {
  const today = new Date();
  const to = localDateString(today);
  if (period === 'today') return { from: to, to };
  return { from: localDateString(addLocalDays(today, period === 'last7' ? -6 : -29)), to };
};

const snoozeKey = (userId: string | undefined) => `restaurant.alerts.snoozed.v1.${userId ?? 'anon'}`;
const loadSnoozed = (userId: string | undefined): Record<string, number> => {
  try {
    const raw = JSON.parse(localStorage.getItem(snoozeKey(userId)) ?? '{}') as Record<string, number>;
    const now = Date.now();
    return Object.fromEntries(Object.entries(raw).filter(([, until]) => typeof until === 'number' && until > now));
  } catch { return {}; }
};

export const RestaurantAlertsCenterPage: React.FC = () => {
  const navigate = useNavigate();
  const can = usePermission();
  const user = AuthService.getCurrentUser();
  const service = useMemo(() => new RestaurantAlertsService(), []);
  const routed = useMemo(() => createRoutedRestaurantAlertsService(), []);
  const toast = useToast();
  const canHandle = can('restaurant.manage');
  const [states, setStates] = useState<Record<string, AlertState>>({});
  const [showClosed, setShowClosed] = useState(false);
  const [users, setUsers] = useState<Array<{ id: string; fullName: string }>>([]);
  const [handling, setHandling] = useState<{ alert: DashboardAlert; assignee: string; note: string } | null>(null);
  const [logView, setLogView] = useState<{ title: string; entries: AlertLogEntry[] } | null>(null);
  const LIFECYCLE_LABEL: Record<string, string> = { OPEN: 'مفتوح', ACKNOWLEDGED: 'قيد المعالجة', CLOSED: 'مغلق' };
  const ACTION_LABEL: Record<string, string> = { FIRST_SEEN: 'ظهر', ACKNOWLEDGE: 'استلام', ASSIGN: 'تعيين', CLOSE: 'إغلاق', REOPEN: 'إعادة فتح' };
  const branchAccess = useMemo(() => new BranchAccessService(), []);

  const [period, setPeriod] = useState<PeriodKey>('today');
  const [scan, setScan] = useState<AlertScan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [severity, setSeverity] = useState<AlertSeverity | ''>('');
  const [owner, setOwner] = useState('');
  const [showSnoozed, setShowSnoozed] = useState(false);
  const [snoozed, setSnoozed] = useState<Record<string, number>>(() => loadSnoozed(user?.id));

  const branchName = useMemo(() => {
    try {
      const id = branchAccess.getCurrentBranchId();
      return branchAccess.getSelectableBranches().find((b) => b.id === id)?.name ?? '';
    } catch { return ''; }
  }, [branchAccess]);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const range = rangeOf(period);
      let lanDevices: Array<{ name: string; deviceCode: string; lastSeenAt: string | null; online: boolean }> | null = null;
      try {
        const info = await window.ceramisys?.lanHost?.getInfo?.();
        if (info?.running) lanDevices = info.devices.filter((d) => !d.revoked);
      } catch { lanDevices = null; }
      const result = service.scan({
        dateFrom: range.from, dateTo: range.to, canPurchase: can('purchases.create'), lanDevices,
      });
      setScan(result);
      try { await routed.autoEscalateOverdue(); } catch { /* escalation is best-effort on scan */ }
      try { setStates(await routed.syncStates(result.alerts.map((a) => a.id), result.alerts)); } catch { setStates(service.getStates()); }
      try { setStats(service.getAlertStats()); } catch { setStats(null); }
      try { setRules(service.getRules()); } catch { setRules([]); }
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر فحص التنبيهات.');
    } finally {
      setLoading(false);
      setSnoozed(loadSnoozed(user?.id));
    }
  }, [period, service, routed, can, user?.id]);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(); }, REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const snooze = (id: string) => {
    const next = { ...loadSnoozed(user?.id), [id]: Date.now() + SNOOZE_MS };
    try { localStorage.setItem(snoozeKey(user?.id), JSON.stringify(next)); } catch { /* storage unavailable */ }
    setSnoozed(next);
  };
  const unsnooze = (id: string) => {
    const next = { ...loadSnoozed(user?.id) };
    delete next[id];
    try { localStorage.setItem(snoozeKey(user?.id), JSON.stringify(next)); } catch { /* storage unavailable */ }
    setSnoozed(next);
  };

  const all = useMemo(() => scan?.alerts ?? [], [scan]);
  const owners = useMemo(() => [...new Set(all.map((a) => a.owner))], [all]);
  const counts = useMemo(() => ({
    CRITICAL: all.filter((a) => a.severity === 'CRITICAL').length,
    HIGH: all.filter((a) => a.severity === 'HIGH').length,
    MEDIUM: all.filter((a) => a.severity === 'MEDIUM' || a.severity === 'WARNING').length,
    LOW: all.filter((a) => a.severity === 'LOW').length,
    INFO: all.filter((a) => a.severity === 'INFO').length,
  }), [all]);
  const [stats, setStats] = useState<ReturnType<RestaurantAlertsService['getAlertStats']> | null>(null);
  const [rules, setRules] = useState<ReturnType<RestaurantAlertsService['getRules']>>([]);
  const [ruleForm, setRuleForm] = useState({ alertKey: '', severity: 'HIGH', slaMinutes: '60', escalateAfterMinutes: '120', channels: 'IN_APP', cooldownMinutes: '60', enabled: true });
  const visible: DashboardAlert[] = all.filter((a) =>
    (!severity || a.severity === severity)
    && (!owner || a.owner === owner)
    && (showSnoozed || !snoozed[a.id])
    && (showClosed || states[a.id]?.status !== 'CLOSED'));
  const hiddenBySnooze = all.filter((a) => snoozed[a.id]).length;
  const openHandling = (alert: DashboardAlert) => {
    try { setUsers(service.getAssignableUsers()); } catch { setUsers([]); }
    setHandling({ alert, assignee: states[alert.id]?.assigneeId ?? '', note: '' });
  };
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); setHandling(null); void refresh(); }
    catch (e) { toast.error('تعذر تنفيذ الإجراء', e instanceof Error ? e.message : undefined); }
  };
  const showLog = (alert: DashboardAlert) => {
    try { setLogView({ title: alert.title, entries: service.getLog(alert.id, 50) }); } catch (e) { toast.error('تعذر تحميل السجل', e instanceof Error ? e.message : undefined); }
  };
  const time = scan ? new Date(scan.scannedAt).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) : '—';

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <PageHeader
        title="مركز التنبيهات"
        description={`كل ما يحتاج تدخلًا الآن${branchName ? ` · ${branchName}` : ''} · آخر فحص ${time}`}
        icon={<BellRing className="h-5 w-5" />}
        actions={(
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => navigate('/restaurant')}>لوحة التحكم</Button>
            <Button size="sm" variant="secondary" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw className="ml-1 h-3.5 w-3.5" /> تحديث
            </Button>
          </div>
        )}
      />

      <div className="grid grid-cols-5 gap-3">
        {SEVERITIES.map((s) => (
          <button
            key={s} type="button" onClick={() => setSeverity(severity === s ? '' : s)}
            className={`rounded-xl border p-3 text-right transition ${SEVERITY_TONE[s]} ${severity === s ? 'ring-2 ring-[var(--win-accent)]' : ''}`}
          >
            <div className="text-[11px] font-semibold">{SEVERITY_LABEL[s]}</div>
            <div className="text-2xl font-extrabold">{(counts as Record<string, number>)[s] ?? 0}</div>
          </button>
        ))}
      </div>

      {stats && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
          <span>متوسط زمن الحل: <b>{stats.avgResolutionMinutes !== null ? `${stats.avgResolutionMinutes} دقيقة` : '—'}</b></span>
          <span>متوسط زمن الاستلام: <b>{stats.avgAckMinutes !== null ? `${stats.avgAckMinutes} دقيقة` : '—'}</b></span>
          <span>اختراقات SLA مفتوحة: <b className={stats.slaBreaches > 0 ? 'text-danger' : ''}>{stats.slaBreaches}</b></span>
          <span>مغلقة: <b>{stats.closedCount}</b></span>
          {stats.recurring.length > 0 && <span className="text-warning">متكررة: {stats.recurring.slice(0, 3).map((r) => `${r.alertKey} (×${r.occurrences}، إعادة فتح ${r.reopens})`).join(' • ')}</span>}
        </div>
      )}

      <Card className="space-y-2 p-3">
        <div className="text-xs font-bold">قواعد تنبيه قابلة للتخصيص (خطورة/SLA/تصعيد/قنوات إشعار)</div>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[11px]">التنبيه<select className="mt-1 block rounded-lg border px-2 py-1.5 text-xs" value={ruleForm.alertKey} onChange={(e) => setRuleForm({ ...ruleForm, alertKey: e.target.value })}><option value="">اختر…</option>{[...new Set(all.map((a) => a.id))].map((id) => <option key={id} value={id}>{id}</option>)}</select></label>
          <label className="text-[11px]">الخطورة<select className="mt-1 block rounded-lg border px-2 py-1.5 text-xs" value={ruleForm.severity} onChange={(e) => setRuleForm({ ...ruleForm, severity: e.target.value })}>{SEVERITIES.map((s) => <option key={s} value={s}>{SEVERITY_LABEL[s]}</option>)}</select></label>
          <label className="text-[11px]">SLA (دقيقة)<input type="number" min={0} className="mt-1 block w-20 rounded-lg border px-2 py-1.5 text-xs" value={ruleForm.slaMinutes} onChange={(e) => setRuleForm({ ...ruleForm, slaMinutes: e.target.value })} /></label>
          <label className="text-[11px]">تصعيد بعد (دقيقة)<input type="number" min={0} className="mt-1 block w-24 rounded-lg border px-2 py-1.5 text-xs" value={ruleForm.escalateAfterMinutes} onChange={(e) => setRuleForm({ ...ruleForm, escalateAfterMinutes: e.target.value })} /></label>
          <label className="text-[11px]">القنوات (IN_APP,PUSH,EMAIL)<input className="mt-1 block w-40 rounded-lg border px-2 py-1.5 text-xs" value={ruleForm.channels} onChange={(e) => setRuleForm({ ...ruleForm, channels: e.target.value })} /></label>
          <label className="text-[11px]">تبريد الإشعار (دقيقة)<input type="number" min={0} className="mt-1 block w-24 rounded-lg border px-2 py-1.5 text-xs" value={ruleForm.cooldownMinutes} onChange={(e) => setRuleForm({ ...ruleForm, cooldownMinutes: e.target.value })} /></label>
          <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={ruleForm.enabled} onChange={(e) => setRuleForm({ ...ruleForm, enabled: e.target.checked })} />مفعّلة</label>
          <Button size="sm" variant="primary" disabled={!canHandle || !ruleForm.alertKey} onClick={() => run(async () => routed.saveRule({ alertKey: ruleForm.alertKey, severity: ruleForm.severity as AlertSeverity, slaMinutes: ruleForm.slaMinutes ? Number(ruleForm.slaMinutes) : null, escalateAfterMinutes: ruleForm.escalateAfterMinutes ? Number(ruleForm.escalateAfterMinutes) : null, channels: ruleForm.channels.split(',').map((c) => c.trim()).filter(Boolean) as any, cooldownMinutes: Number(ruleForm.cooldownMinutes) || 60, enabled: ruleForm.enabled }), 'حُفظت القاعدة')}>حفظ القاعدة</Button>
        </div>
        {rules.length > 0 && <div className="text-[11px] text-muted">قواعد محفوظة: {rules.map((r) => `${r.alertKey} (${r.severity ?? 'افتراضي'}، SLA ${r.slaMinutes ?? 'افتراضي'}د، ${r.enabled ? 'مفعّلة' : 'معطلة'})`).join(' • ')}</div>}
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex rounded-lg border p-0.5" role="group" aria-label="فترة الفحص">
          {(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((p) => (
            <button
              key={p} type="button" onClick={() => setPeriod(p)}
              className={`rounded-md px-3 py-1 text-xs font-bold ${period === p ? 'bg-[var(--win-accent)] text-white' : 'text-muted hover:bg-surface'}`}
            >{PERIOD_LABEL[p]}</button>
          ))}
        </div>
        <select className="rounded-lg border px-2 py-1.5 text-xs" value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="المسؤول">
          <option value="">كل الجهات المسؤولة</option>
          {owners.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        <label className="flex items-center gap-1 text-[11px] font-bold">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> إظهار المغلقة
        </label>
        {hiddenBySnooze > 0 && (
          <label className="flex items-center gap-1 text-[11px] font-bold">
            <input type="checkbox" checked={showSnoozed} onChange={(e) => setShowSnoozed(e.target.checked)} />
            إظهار المؤجلة ({hiddenBySnooze})
          </label>
        )}
        <span className="mr-auto text-[10px] text-muted">يتجدد الفحص كل دقيقة · التأجيل ساعة واحدة ويُحفظ على هذا الجهاز</span>
      </div>

      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}
      {scan && scan.unavailable.length > 0 && (
        <div className="rounded-xl border border-warning-border bg-warning-soft p-3 text-[11px] text-warning">
          لم يُفحص: {scan.unavailable.join('، ')} — قد يكون السبب نقص صلاحية أو تعطيل الوحدة، وبالتالي لا تظهر تنبيهاتها.
        </div>
      )}

      {visible.length === 0 ? (
        <Card className="p-8 text-center text-xs text-muted">
          {loading ? 'جارٍ الفحص…' : all.length === 0 ? 'لا توجد تنبيهات تتطلب تدخلًا الآن' : 'لا توجد تنبيهات تطابق الفلاتر'}
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((a) => {
            const isSnoozed = Boolean(snoozed[a.id]);
            return (
              <div key={a.id} className={`rounded-xl border p-3 ${SEVERITY_TONE[a.severity]} ${isSnoozed ? 'opacity-60' : ''}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs font-bold">{a.title}</div>
                  <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10px] font-bold">{SEVERITY_LABEL[a.severity]}</span>
                </div>
                <p className="mt-1 text-[11px] leading-5">{a.detail}</p>
                <div className="mt-1 flex flex-wrap gap-x-3 text-[10px] opacity-80">
                  <span>الفرع: {branchName || '—'}</span>
                  <span>ظهر: {states[a.id]?.firstSeenAt ? new Date(String(states[a.id].firstSeenAt).replace(' ', 'T') + 'Z').toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : time}</span>
                  <span>الجهة: {a.owner}</span>
                  {states[a.id] && <span>الحالة: <b>{LIFECYCLE_LABEL[states[a.id].status]}</b></span>}
                  {states[a.id]?.assigneeName && <span>المسؤول: <b>{states[a.id].assigneeName}</b></span>}
                  {(states[a.id]?.occurrenceCount ?? 1) > 1 && <span>تكرر: <b>{states[a.id]?.occurrenceCount} مرة</b></span>}
                  {states[a.id]?.slaDueAt && <span className={new Date(states[a.id]!.slaDueAt!).getTime() < Date.now() && states[a.id]?.status !== 'CLOSED' ? 'font-bold text-danger' : ''}>SLA: {new Date(states[a.id]!.slaDueAt!).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}</span>}
                  {(states[a.id]?.escalationLevel ?? 0) > 0 && <span>مُصعَّد ×{states[a.id]?.escalationLevel}</span>}
                  {states[a.id]?.acknowledgedAt && <span>استُلم: {states[a.id]?.acknowledgedAt}</span>}
                </div>
                {states[a.id]?.status === 'CLOSED' && states[a.id].closeNote && <p className="mt-1 text-[10px]">أُغلق: {states[a.id].closeNote}{states[a.id].closeOutcome ? ` — النتيجة: ${states[a.id].closeOutcome}` : ''}</p>}
                <div className="mt-2 flex items-center gap-3">
                  <button className="text-[11px] font-bold underline" onClick={() => navigate(a.actionPath)}>{a.actionLabel}</button>
                  {canHandle && states[a.id] && states[a.id].status !== 'CLOSED' && (
                    <>
                      <button className="text-[11px] font-bold underline" onClick={() => openHandling(a)}>معالجة</button>
                      <button className="text-[11px] underline" onClick={() => run(() => routed.escalateAlert(a.id), 'تم تصعيد التنبيه')}>تصعيد</button>
                      <button className="text-[11px] underline" onClick={async () => { try { const r = await routed.notifyAlert(a.id); toast.success(r.skipped ? 'في فترة التبريد — لم يُرسل إشعار مكرر' : `أُرسل ${r.sent} إشعارًا داخل النظام`); } catch (e) { toast.error('تعذر الإشعار', e instanceof Error ? e.message : undefined); } }}>إشعار المسؤول</button>
                    </>
                  )}
                  <button className="text-[11px] underline" onClick={() => showLog(a)}>السجل</button>
                  {isSnoozed ? (
                    <button className="text-[11px] underline" onClick={() => unsnooze(a.id)}>إلغاء التأجيل</button>
                  ) : (
                    <button className="flex items-center gap-1 text-[11px] underline" onClick={() => snooze(a.id)}>
                      <BellOff className="h-3 w-3" />تأجيل ساعة
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal open={!!handling} onClose={() => setHandling(null)} title={`معالجة — ${handling?.alert.title ?? ''}`} size="md"
        footer={<Button variant="secondary" onClick={() => setHandling(null)}>إلغاء</Button>}>
        {handling && (
          <div className="space-y-3 text-sm">
            {states[handling.alert.id]?.status === 'OPEN' && (
              <Button size="sm" variant="secondary" onClick={() => run(() => routed.acknowledge(handling.alert.id), 'تم الاستلام')}>استلام التنبيه</Button>
            )}
            <div className="flex items-end gap-2">
              <label className="flex-1 text-xs">تعيين مسؤول
                <select className="mt-1 w-full rounded-lg border bg-surface px-3 py-2 text-sm" value={handling.assignee} onChange={(e) => setHandling({ ...handling, assignee: e.target.value })}>
                  <option value="">اختر…</option>{users.map((u) => <option key={u.id} value={u.id}>{u.fullName}</option>)}
                </select>
              </label>
              <Button size="sm" variant="secondary" disabled={!handling.assignee} onClick={() => run(() => routed.assign(handling.alert.id, handling.assignee), 'تم التعيين')}>تعيين</Button>
            </div>
            <label className="block text-xs">سبب التنبيه وما تم لمعالجته (إلزامي للإغلاق)
              <input className="mt-1 w-full rounded-lg border bg-surface px-3 py-2 text-sm" value={handling.note} onChange={(e) => setHandling({ ...handling, note: e.target.value })} />
            </label>
            <label className="block text-xs">نتيجة المعالجة الموثقة (إلزامية للإغلاق)
              <input className="mt-1 w-full rounded-lg border bg-surface px-3 py-2 text-sm" value={(handling as any).outcome ?? ''} onChange={(e) => setHandling({ ...handling, outcome: e.target.value } as any)} placeholder="مثال: استُبدل الجزء وعاد الجهاز للعمل وتحققت القراءة" />
            </label>
            <Button size="sm" variant="primary" disabled={!handling.note.trim() || !((handling as any).outcome ?? '').trim()} onClick={() => run(() => routed.close(handling.alert.id, handling.note, (handling as any).outcome), 'أُغلق التنبيه ونتيجة المعالجة موثقة')}>إغلاق التنبيه</Button>
          </div>
        )}
      </Modal>

      <Modal open={!!logView} onClose={() => setLogView(null)} title={`سجل المعالجة — ${logView?.title ?? ''}`} size="md"
        footer={<Button variant="secondary" onClick={() => setLogView(null)}>إغلاق</Button>}>
        {logView && (logView.entries.length === 0 ? <div className="text-sm text-muted">لا يوجد سجل.</div> : (
          <ul className="space-y-2 text-sm">
            {logView.entries.map((e) => (
              <li key={e.id} className="rounded border p-2">
                <div className="flex justify-between text-xs text-muted"><b>{ACTION_LABEL[e.action]}{e.assigneeName ? ` → ${e.assigneeName}` : ''}</b><span>{new Date(String(e.createdAt).replace(' ', 'T') + 'Z').toLocaleString('ar-EG')}</span></div>
                <div className="text-xs">{e.actorName ?? 'النظام'}{e.note ? ` — ${e.note}` : ''}</div>
              </li>
            ))}
          </ul>
        ))}
      </Modal>
    </div>
  );
};

export default RestaurantAlertsCenterPage;
