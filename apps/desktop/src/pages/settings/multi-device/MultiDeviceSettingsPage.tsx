import React, { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Network, RefreshCw, ShieldOff, Server, MonitorSmartphone, Link2 } from 'lucide-react';
import type { LanHostStatus } from '../../../types/electron';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import {
  dismissOutboxConflict, flushOutbox, getLanClientSnapshot, getOutbox, pairWithHost, refreshLanConfig, subscribeLanClient,
  syncFromHost, testHostConnection, unpairFromHost,
} from '../../../services/domains/lan/LanClientService';

const inputCls = 'w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm';
const btnCls = 'rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50';
const ghostCls = 'rounded-xl border border-line px-4 py-2 text-sm font-semibold hover:bg-surface-alt disabled:opacity-50';

type Role = 'standalone' | 'host' | 'client';
const ROLES: Array<{ value: Role; label: string; hint: string }> = [
  { value: 'standalone', label: 'جهاز مستقل', hint: 'قاعدة بيانات محلية، بدون ربط بأجهزة أخرى.' },
  { value: 'host', label: 'الجهاز الرئيسي', hint: 'يملك القاعدة الأصلية وتتصل به باقي الأجهزة. يجب أن يبقى مفتوحاً أثناء العمل.' },
  { value: 'client', label: 'جهاز فرعي', hint: 'يرسل كل عمليات البيع للجهاز الرئيسي ويقرأ منه.' },
];

export function MultiDeviceSettingsPage() {
  const toast = useToast();
  const client = useSyncExternalStore(subscribeLanClient, getLanClientSnapshot, getLanClientSnapshot);
  const [host, setHost] = useState<LanHostStatus | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [hostUrl, setHostUrl] = useState('');
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState('');
  const [busy, setBusy] = useState(false);
  const [probe, setProbe] = useState<{ ok: boolean; message: string } | null>(null);

  const role = client.config.role;
  const outbox = getOutbox();
  const lanHost = window.ceramisys?.lanHost;
  const lanClient = window.ceramisys?.lanClient;
  const available = Boolean(lanHost && lanClient);

  const refreshHost = useCallback(async () => {
    const info = await lanHost?.getInfo?.();
    if (info) setHost(info);
  }, [lanHost]);

  useEffect(() => { void refreshLanConfig(); }, []);
  useEffect(() => {
    if (role !== 'host') return undefined;
    void refreshHost();
    const timer = setInterval(() => { void refreshHost(); }, 4000);
    return () => clearInterval(timer);
  }, [role, refreshHost]);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    try { await task(); } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر تنفيذ العملية.');
    } finally { setBusy(false); }
  };

  const changeRole = (next: Role) => run(async () => {
    if (next === 'client' && !client.config.paired) {
      toast.warning('اقرن الجهاز بالجهاز الرئيسي أولاً من النموذج أدناه.');
      return;
    }
    await lanClient?.setRole?.(next);
    await lanHost?.configure?.({ enabled: next === 'host' });
    DatabaseManager.setDeviceCode(next === 'client' ? client.config.deviceCode : '');
    await refreshLanConfig();
    if (next === 'host') await refreshHost();
    toast.success('تم حفظ دور الجهاز.');
  });

  const makeCode = () => run(async () => {
    const result = await lanHost?.createPairingCode?.();
    if (result) setPairingCode(result.code);
  });

  const pair = () => run(async () => {
    const cfg = await pairWithHost(hostUrl, code, deviceName);
    DatabaseManager.setDeviceCode(cfg.deviceCode);
    setCode('');
    toast.success(`تم الاقتران. رمز هذا الجهاز: ${cfg.deviceCode}`);
  });

  if (!available) {
    return (
      <div className="space-y-6 p-6">
        <PageHeader icon={<Network className="h-5 w-5" />} title="تعدد الأجهزة" description="متاح في نسخة سطح المكتب فقط." />
      </div>
    );
  }

  return (
    <div className="space-y-6 p-6" dir="rtl">
      <PageHeader
        icon={<Network className="h-5 w-5" />}
        title="تعدد الأجهزة في المحل"
        description="جهاز رئيسي واحد يضمن عدم تكرار أرقام الفواتير وعدم بيع مخزون غير متاح عند البيع من أكثر من جهاز."
      />

      <section className="grid gap-3 md:grid-cols-3">
        {ROLES.map((r) => (
          <button
            key={r.value}
            disabled={busy}
            onClick={() => void changeRole(r.value)}
            className={`rounded-2xl border p-4 text-right transition ${role === r.value ? 'border-primary bg-primary/5' : 'border-line hover:bg-surface-alt'}`}
          >
            <div className="mb-1 flex items-center gap-2 font-bold">
              {r.value === 'host' ? <Server className="h-4 w-4" /> : r.value === 'client' ? <MonitorSmartphone className="h-4 w-4" /> : <Link2 className="h-4 w-4" />}
              {r.label}
            </div>
            <p className="text-xs text-muted">{r.hint}</p>
          </button>
        ))}
      </section>

      {role === 'host' && (
        <section className="space-y-4 rounded-2xl border border-line p-4">
          <h2 className="font-bold">حالة الجهاز الرئيسي</h2>
          <div className="text-sm">
            الخدمة: <b>{host?.running ? 'تعمل' : 'متوقفة'}</b>
            {host?.error && <span className="mr-2 text-danger">({host.error})</span>}
            {host?.running && (
              <div className="mt-1 text-xs text-muted" dir="ltr">
                {host.addresses.map((a) => `${a}:${host.port}`).join('   |   ')}
              </div>
            )}
          </div>
          {host?.fingerprint && (
            <div className="text-xs text-muted">
              بصمة الشهادة (للتحقق عند الاقتران): <span className="font-mono" dir="ltr">{host.fingerprint.slice(0, 16).toUpperCase()}…</span>
            </div>
          )}
          {host?.queueStats && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
              <span>طابور التنفيذ الآن: <b className={host.queueStats.depth >= 150 ? 'text-warning' : ''}>{host.queueStats.depth}/{host.queueStats.maxQueueLength}</b></span>
              <span>ذروة الضغط: <b>{host.queueStats.peakDepth}</b></span>
              <span>أطول انتظار: <b>{Math.round(host.queueStats.maxWaitMs / 100) / 10} ث</b></span>
              <span>عمليات منجزة: <b>{host.queueStats.completed}</b></span>
              <span>مرفوضة (ازدحام): <b className={host.queueStats.rejected > 0 ? 'text-warning' : ''}>{host.queueStats.rejected}</b></span>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button className={btnCls} disabled={busy || !host?.running} onClick={() => void makeCode()}>إنشاء رمز اقتران</button>
            {pairingCode && (
              <span className="rounded-lg bg-surface-alt px-4 py-2 font-mono text-lg tracking-widest" dir="ltr">{pairingCode}</span>
            )}
            {pairingCode && <span className="text-xs text-muted">صالح 5 دقائق ولمرة واحدة.</span>}
          </div>
          <details className="text-xs text-muted">
            <summary className="cursor-pointer">فتح المنفذ في جدار حماية Windows (مرة واحدة على الجهاز الرئيسي)</summary>
            <pre className="mt-2 rounded-lg bg-surface-alt p-2 font-mono" dir="ltr">{`netsh advfirewall firewall add rule name="CeramiSys LAN Host" dir=in action=allow protocol=TCP localport=${host?.port ?? 47900} profile=private`}</pre>
            <p className="mt-1">شغّله من نافذة أوامر بصلاحية المسؤول، وتأكد أن شبكة المحل معرّفة كـ«خاصة».</p>
          </details>
          <div>
            <h3 className="mb-2 text-sm font-bold">الأجهزة المقترنة</h3>
            {host?.devices.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line">
                {host.devices.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span>
                      <b>{d.name}</b> <span className="font-mono text-xs text-muted">({d.deviceCode})</span>
                      {d.revoked && <span className="mr-2 text-xs text-danger">موقوف</span>}
                      <span className="mr-2 text-xs text-muted">آخر اتصال: {d.lastSeenAt ? new Date(d.lastSeenAt).toLocaleString('ar-EG') : '—'}</span>
                    </span>
                    {!d.revoked && (
                      <button className="flex items-center gap-1 text-xs text-danger" disabled={busy}
                        onClick={() => void run(async () => { await lanHost?.revokeDevice?.(d.id); await refreshHost(); })}>
                        <ShieldOff className="h-3.5 w-3.5" /> إيقاف
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="text-xs text-muted">لا توجد أجهزة مقترنة بعد.</p>}
          </div>
        </section>
      )}

      {role !== 'host' && (
        <section className="space-y-4 rounded-2xl border border-line p-4">
          <h2 className="font-bold">الاقتران بجهاز رئيسي</h2>
          {client.config.paired ? (
            <div className="space-y-3 text-sm">
              <div>
                متصل بـ <b dir="ltr">{client.config.hostUrl}</b> {client.config.hostName && `(${client.config.hostName})`} — رمز هذا الجهاز: <b>{client.config.deviceCode}</b>
                {client.config.hostFingerprint && (
                  <div className="mt-1 text-xs text-muted">اتصال مشفّر (TLS) مثبّت على الشهادة: <span className="font-mono" dir="ltr">{client.config.hostFingerprint.slice(0, 16).toUpperCase()}…</span></div>
                )}
              </div>
              <div className="text-xs text-muted">
                الاتصال اللحظي: {client.connected ? 'متصل' : 'غير متصل'} · آخر مزامنة: {client.lastSyncAt ? new Date(client.lastSyncAt).toLocaleTimeString('ar-EG') : '—'}
                {client.lastError && <span className="mr-2 text-danger">{client.lastError}</span>}
              </div>
              {probe && (
                <div className={`rounded-xl border p-3 text-xs ${probe.ok ? 'border-success-border bg-success-soft' : 'border-danger-border bg-danger-soft'}`}>{probe.message}</div>
              )}
              {outbox.length > 0 && (
                <div className="rounded-xl border border-warning-border bg-warning-soft p-3 text-xs">
                  <div className="mb-2 font-bold">فواتير بيعت أثناء انقطاع الجهاز الرئيسي ({outbox.length})</div>
                  <ul className="space-y-1">
                    {outbox.map((item) => (
                      <li key={item.key} className="flex items-center justify-between gap-2">
                        <span>
                          <span className="font-mono" dir="ltr">{item.offlineNumber}</span>
                          {' — '}
                          {item.status === 'PENDING' ? 'بانتظار الإرسال' : <span className="text-danger">رُفضت: {item.message}</span>}
                        </span>
                        {item.status === 'CONFLICT' && (
                          <button className="text-danger underline" onClick={() => { dismissOutboxConflict(item.key); }}>تمت المعالجة يدوياً</button>
                        )}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-muted">تُرسل تلقائياً عند عودة الاتصال بنفس رقم الفاتورة الذي استلمه العميل. الفاتورة المرفوضة تحتاج معالجة المدير (البضاعة سُلّمت فعلاً).</p>
                </div>
              )}
              <div className="flex gap-2">
                <button className={ghostCls} disabled={busy || client.state === 'syncing'} onClick={() => void run(async () => { await flushOutbox(); await syncFromHost(); })}>
                  <RefreshCw className="ml-1 inline h-4 w-4" /> مزامنة الآن
                </button>
                <button className={ghostCls} disabled={busy} onClick={() => void run(async () => { setProbe(await testHostConnection()); })}>
                  اختبار الاتصال
                </button>
                <button className={ghostCls} disabled={busy} onClick={() => void run(async () => { await unpairFromHost(); DatabaseManager.setDeviceCode(''); })}>
                  فك الاقتران
                </button>
              </div>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-4">
              <input className={inputCls} dir="ltr" placeholder="192.168.1.10:47900" value={hostUrl} onChange={(e) => setHostUrl(e.target.value)} />
              <input className={inputCls} dir="ltr" placeholder="رمز الاقتران (10 خانات)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
              <input className={inputCls} placeholder="اسم هذا الجهاز (كاشير 2)" value={deviceName} onChange={(e) => setDeviceName(e.target.value)} />
              <button className={btnCls} disabled={busy || !hostUrl || !code} onClick={() => void pair()}>اقتران</button>
            </div>
          )}
          {!client.config.paired && <p className="text-xs text-muted">أنشئ الرمز من الجهاز الرئيسي (دور: الجهاز الرئيسي) ثم أدخله هنا مع عنوانه.</p>}
        </section>
      )}
    </div>
  );
}

export default MultiDeviceSettingsPage;
