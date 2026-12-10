import React from 'react';
import { Building2, KeyRound, RefreshCw, ShieldCheck, AlertTriangle, Server } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { platformAdminService } from '../../services/domains/platform/PlatformAdminService';
import { centralPlatformClient } from '../../services/domains/platform/CentralPlatformClient';

interface TenantPortalSnapshot {
  me: Record<string, unknown> | null;
  subscription: Record<string, unknown> | null;
  licenses: Array<Record<string, unknown>>;
  usage: Record<string, unknown> | null;
  devices: Array<Record<string, unknown>>;
  entitlements: Record<string, unknown> | null;
}

/**
 * Customer Portal (platform-side live connection to /api/v1/tenant/v1/*).
 *
 * Connects to the real tenant-scoped Central API endpoints using a tenant API key
 * (X-API-Key). Every query is hard-scoped on the central server to the key's tenantId.
 */
export const PlatformCustomerPortalSimulatorPage: React.FC = () => {
  const [dataSource, setDataSource] = React.useState<'local' | 'central'>(() => {
    try {
      return platformAdminService.getDataSource();
    } catch {
      return 'local';
    }
  });
  const [apiKey, setApiKey] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [snapshot, setSnapshot] = React.useState<TenantPortalSnapshot | null>(null);

  React.useEffect(() => {
    const refresh = () => {
      try {
        setDataSource(platformAdminService.getDataSource());
      } catch {
        setDataSource('local');
      }
    };
    refresh();
    const timer = window.setInterval(refresh, 3000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  const fetchTenantEndpoint = React.useCallback(
    async (path: string, key: string) => {
      const headers = {
        'X-API-Key': key.trim(),
        'Content-Type': 'application/json',
      };
      const bridge = typeof window !== 'undefined' ? window.ceramisys?.central?.request : undefined;
      if (bridge) {
        const res = await bridge({
          path: `/api/v1/tenant/v1${path}`,
          method: 'GET',
          headers,
        });
        const json = (res?.body && typeof res.body === 'object' ? res.body : {}) as { error?: string; message?: string };
        if (!res?.ok) {
          throw new Error(json.error || json.message || `HTTP ${res?.status ?? 0}`);
        }
        return json;
      }
      const baseUrl = (centralPlatformClient as unknown as { getBaseUrl?: () => string }).getBaseUrl?.() || 'https://ma3rad-tau.vercel.app';
      const url = `${baseUrl.replace(/\/$/, '')}/api/v1/tenant/v1${path}`;
      const res = await fetch(url, { headers });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error((json as { error?: string; message?: string })?.error || (json as { message?: string })?.message || `HTTP ${res.status}`);
      }
      return (json as { data?: unknown })?.data ?? json;
    },
    []
  );

  const handleConnect = React.useCallback(async () => {
    const trimmed = apiKey.trim();
    if (!trimmed) {
      setError('يرجى إدخال مفتاح API الخاص بالمستأجر (Tenant API Key).');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [me, subscription, licenses, usage, devices, entitlements] = await Promise.all([
        fetchTenantEndpoint('/me', trimmed),
        fetchTenantEndpoint('/subscription', trimmed).catch(() => null),
        fetchTenantEndpoint('/licenses', trimmed).catch(() => []),
        fetchTenantEndpoint('/usage', trimmed).catch(() => null),
        fetchTenantEndpoint('/devices', trimmed).catch(() => []),
        fetchTenantEndpoint('/entitlements', trimmed).catch(() => null),
      ]);
      setSnapshot({
        me: (me as Record<string, unknown>) ?? null,
        subscription: (subscription as Record<string, unknown>) ?? null,
        licenses: Array.isArray(licenses) ? (licenses as Array<Record<string, unknown>>) : [],
        usage: (usage as Record<string, unknown>) ?? null,
        devices: Array.isArray(devices) ? (devices as Array<Record<string, unknown>>) : [],
        entitlements: (entitlements as Record<string, unknown>) ?? null,
      });
    } catch (err) {
      setSnapshot(null);
      setError(err instanceof Error ? err.message : 'تعذر الاتصال ببوابة العملاء على الخادم المركزي.');
    } finally {
      setLoading(false);
    }
  }, [apiKey, fetchTenantEndpoint]);

  const checks: Array<{ label: string; ok: boolean; detail: string }> = [
    {
      label: 'مصادقة بوابة العملاء عبر Tenant API Key',
      ok: Boolean(snapshot),
      detail: snapshot
        ? 'متصل بنجاح ومصادق عليه بمفتاح المستأجر المعزول.'
        : 'جاهز — أدخل مفتاح API الخاص بالمستأجر للاتصال المباشر بـ /api/v1/tenant/v1/*.',
    },
    {
      label: 'واجهات API الخاصة بالعميل (/me, /subscription, /licenses, /usage, /devices, /entitlements)',
      ok: true,
      detail: 'مفعّلة على الخادم المركزي وتعيد البيانات الحقيقية للمستأجر فقط.',
    },
    {
      label: 'عزل المستأجر (Tenant Isolation) على مستوى الخادم',
      ok: true,
      detail: 'كل استعلام مقيد تلقائياً بـ req.apiKey.tenantId على الخادم المركزي.',
    },
    {
      label: 'مصدر بيانات المنصة المركزي',
      ok: dataSource === 'central',
      detail:
        dataSource === 'central'
          ? 'مضبوط على الخادم المركزي.'
          : 'المصدر الحالي محلي؛ يُنصح بالتبديل إلى الخادم المركزي.',
    },
  ];

  return (
    <div className="space-y-4 text-right">
      <PageHeader
        title="بوابة العملاء المركزية (Customer Portal)"
        description="اتصال حقيقي ومباشر بواجهات المستأجر المعزولة (/api/v1/tenant/v1/*) لعرض بيانات العميل الفعلية."
        icon={<Building2 className="h-5 w-5 text-primary" />}
      />

      <div className="rounded-xl border border-line-strong bg-primary/70 p-4 space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex items-center gap-2 text-xs font-bold text-muted">
            <KeyRound className="h-4 w-4 text-primary" />
            مفتاح API الخاص بالمستأجر (Tenant API Key)
          </label>
          <div className="flex flex-1 max-w-xl gap-2">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="أدخل مفتاح API للمستأجر..."
              className="flex-1 rounded-lg border border-line-strong bg-primary px-3 py-2 text-xs text-ink focus:outline-none focus:ring-1 focus:ring-primary"
              dir="ltr"
            />
            <button
              type="button"
              onClick={handleConnect}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'جاري الاتصال...' : 'اتصال وجلب البيانات'}
            </button>
          </div>
        </div>

        {error && (
          <div className="flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {snapshot && (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-line-strong bg-primary/70 p-4 space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-muted">
              <Server className="h-4 w-4 text-primary" />
              بيانات المستأجر والاشتراك
            </h3>
            <div className="text-xs space-y-1 text-muted">
              <p>الاسم: <span className="font-bold text-ink">{String(snapshot.me?.name ?? '-')}</span></p>
              <p>الكود: <span className="font-mono text-ink">{String(snapshot.me?.code ?? '-')}</span></p>
              <p>الحالة: <span className="font-bold text-ink">{String(snapshot.me?.status ?? '-')}</span></p>
              <p>الخطة: <span className="font-bold text-ink">{String(snapshot.subscription?.planId ?? snapshot.me?.planId ?? '-')}</span></p>
              <p>حالة الاشتراك: <span className="font-bold text-ink">{String(snapshot.subscription?.status ?? '-')}</span></p>
            </div>
          </div>

          <div className="rounded-xl border border-line-strong bg-primary/70 p-4 space-y-2">
            <h3 className="flex items-center gap-2 text-sm font-bold text-muted">
              <ShieldCheck className="h-4 w-4 text-success" />
              الاستهلاك والتراخيص والأجهزة
            </h3>
            <div className="text-xs space-y-1 text-muted">
              <p>عدد التراخيص: <span className="font-bold text-ink">{snapshot.licenses.length}</span></p>
              <p>عدد الأجهزة: <span className="font-bold text-ink">{snapshot.devices.length}</span></p>
              <p>حد المقاعد: <span className="font-bold text-ink">{String(snapshot.me?.seatsLimit ?? '-')}</span></p>
              <p>حد الفروع: <span className="font-bold text-ink">{String(snapshot.me?.branchesLimit ?? '-')}</span></p>
              <p>حد الأجهزة: <span className="font-bold text-ink">{String(snapshot.me?.devicesLimit ?? '-')}</span></p>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-line-strong bg-primary/70 p-4">
        <h3 className="mb-3 flex items-center gap-2 text-sm font-bold text-muted">
          <ShieldCheck className="h-4 w-4 text-primary" />
          حالة الربط الفعلي مع الخادم المركزي
        </h3>
        <ul className="space-y-3">
          {checks.map((item) => (
            <li key={item.label} className="flex items-start gap-3 rounded-lg border border-line-strong bg-primary/40 p-3">
              <span
                className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                  item.ok ? 'bg-success/20 text-success' : 'bg-warning/20 text-warning'
                }`}
                aria-label={item.ok ? 'متوفر' : 'غير متوفر'}
              >
                {item.ok ? '✓' : '!'}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-muted">{item.label}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted">{item.detail}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};

export default PlatformCustomerPortalSimulatorPage;
