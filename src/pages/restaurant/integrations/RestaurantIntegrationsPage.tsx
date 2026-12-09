import React, { useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import {
  CheckCircle2, KeyRound, Link2, RefreshCw, Save, Send, ShieldCheck, Smartphone, Truck, Zap, RotateCcw,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import {
  restaurantSettingsService,
  type RestaurantExternalIntegrationConfig,
} from '../../../services/domains/restaurant/RestaurantSettingsService';
import { maskSecret } from '../../../services/domains/restaurant/SecretManager';
import { createRoutedRestaurantDeliveryService } from '../../../services/domains/restaurant/restaurantDeliveryLanOps';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';

type IntegrationConfig = RestaurantExternalIntegrationConfig;

const UNSUPPORTED_IDS = new Set(['jahez', 'mrsool', 'careem']);
const supportedOnly = (list: IntegrationConfig[]) => list.filter((c) => !UNSUPPORTED_IDS.has(c.id));

const STORAGE_KEY = 'restaurant_external_integrations_v1';

const DEFAULT_INTEGRATIONS: IntegrationConfig[] = [
  { id: 'talabat', name: 'طلبات (Talabat)', category: 'DELIVERY', enabled: false, apiKey: '', merchantId: '', autoAccept: true },
  { id: 'paymob', name: 'Paymob / مدى وفيزا', category: 'PAYMENT', enabled: false, apiKey: '', merchantId: '', autoAccept: true },
  { id: 'stcpay', name: 'STC Pay / محفظة', category: 'PAYMENT', enabled: false, apiKey: '', merchantId: '', autoAccept: true },
  { id: 'whatsapp', name: 'WhatsApp Business API', category: 'MESSAGING', enabled: false, apiKey: '', merchantId: '', autoAccept: true },
];

/** Tenant id used to route payment callbacks back to this installation. */
const tenantQuery = () => {
  try {
    const t = localStorage.getItem('central_tenant_id');
    return t ? `?tenant=${encodeURIComponent(t)}` : '';
  } catch {
    return '';
  }
};

/** Per-integration hints for the credential fields. */
const FIELD_HINTS: Record<string, { merchant: string; key: string }> = {
  talabat: { merchant: 'معرّف المتجر / Restaurant ID', key: 'مفتاح API المخصص للمتجر' },
  paymob: { merchant: 'Integration ID (أو ID للإعداد)', key: 'مفتاح Paymob API (Secret Key)' },
  stcpay: { merchant: 'Merchant ID الخاص بـ STC Pay', key: 'مفتاح API / Client Secret' },
  whatsapp: { merchant: 'Phone Number ID (من Meta Business)', key: 'Meta Access Token' },
};

export const RestaurantIntegrationsPage: React.FC = () => {
  const toast = useToast();
  const menuService = useMemo(() => new RestaurantMenuService(), []);
  const restaurantService = useMemo(() => new RestaurantService(), []);

  const [configs, setConfigs] = useState<IntegrationConfig[]>(() => {
    try {
      const fromDb = restaurantSettingsService.getIntegrations();
      if (fromDb && fromDb.length > 0) return supportedOnly(fromDb);
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null;
      if (raw) {
        const parsed = JSON.parse(raw) as IntegrationConfig[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          void restaurantSettingsService.saveIntegrations(parsed).catch(() => { /* migration is best-effort */ });
          window.localStorage.removeItem(STORAGE_KEY);
          return supportedOnly(parsed);
        }
      }
    } catch { /* fallback to defaults */ }
    return DEFAULT_INTEGRATIONS;
  });

  const [catFilter, setCatFilter] = useState<'ALL' | 'DELIVERY' | 'PAYMENT' | 'MESSAGING'>('ALL');
  const [editing, setEditing] = useState<IntegrationConfig | null>(null);
  /** Stored (encrypted) apiKey of the config being edited — preserved when the field is left blank. */
  const [storedKey, setStoredKey] = useState('');

  const openEditor = (cfg: IntegrationConfig) => {
    setStoredKey(cfg.apiKey ?? '');
    // Never render the stored (encrypted) secret back into the input.
    setEditing({ ...cfg, apiKey: '' });
  };

  const activeCount = configs.filter((c) => c.enabled).length;
  const deliveryActive = configs.filter((c) => c.category === 'DELIVERY' && c.enabled).length;

  const saveEdit = async () => {
    if (!editing) return;
    const apiKey = editing.apiKey.trim() || storedKey;
    if (editing.enabled && !apiKey && !editing.merchantId?.trim()) {
      toast.error('أدخل مفتاح API أو معرف التاجر قبل تفعيل التكامل');
      return;
    }
    const next = configs.map((c) => (c.id === editing.id ? { ...editing, apiKey } : c));
    try {
      await routeCall('restaurantSettings.saveIntegrations', restaurantSettingsService, 'saveIntegrations', [next]);
      setConfigs(next);
      setEditing(null);
      toast.success(`تم حفظ إعدادات ${editing.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ إعدادات التكامل');
    }
  };

  /**
   * Exports the live menu as a normalized JSON file for manual upload to the
   * delivery platform's merchant portal (Talabat/Jahez don't expose a public
   * menu-push API for self-serve restaurants).
   */
  const exportMenuJson = (cfg: IntegrationConfig) => {
    const items = menuService.getMenuItems({ availableOnly: true, includeHidden: false })
      .filter((i) => i.isAvailable);
    const categories = menuService.getCategories().filter((c) => c.isActive !== false);
    const toExport = (i: (typeof items)[number]) => ({
      id: i.id,
      name: i.productName,
      sku: i.productSku,
      description: i.description,
      price: i.unitPrice,
      image: i.imagePath,
      available: i.isAvailable,
      ...(i.sizes?.length
        ? { sizes: i.sizes.filter((s) => s.isAvailable).map((s) => ({ id: s.id, name: s.name, price: s.price, sku: s.sku })) }
        : {}),
    });
    const payload = {
      platform: cfg.id,
      restaurant: cfg.name,
      exportedAt: new Date().toISOString(),
      currency: 'EGP',
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        nameEn: c.nameEn,
        image: c.imagePath,
        items: items.filter((i) => i.menuCategoryId === c.id).map(toExport),
      })),
      uncategorized: items.filter((i) => !i.menuCategoryId).map(toExport),
    };
    try {
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `menu-${cfg.id}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`تم تصدير ${items.length} صنف — ارفعه يدوياً من بوابة ${cfg.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر تصدير المنيو');
    }
  };

  /**
   * Exercises the real external-order pipeline locally: imports a synthetic
   * platform order through `importExternalOrder` (same path webhook events
   * take) then accepts it into the kitchen.
   */
  const simulateIncomingOrder = async (cfg: IntegrationConfig) => {
    const items = menuService.getMenuItems().filter((i) => i.isAvailable);
    if (items.length === 0) {
      toast.error('لا توجد أصناف متاحة في المنيو لإنشاء طلب تجريبي');
      return;
    }
    const sample = items[0];
    try {
      const delivery = createRoutedRestaurantDeliveryService();
      const external = await delivery.importExternalOrder({
        platform: cfg.id.toUpperCase(),
        externalRef: `TEST-${Date.now().toString(36).toUpperCase()}`,
        customerName: `عميل تجريبي — ${cfg.name}`,
        phone: '0500000000',
        address: 'عنوان تجريبي',
        items: [{
          name: sample.productName,
          quantity: 1,
          unitPrice: sample.unitPrice,
        }],
        total: sample.unitPrice,
        raw: { test: true, source: 'integrations-page' },
      });
      const created = await routeRestaurant(restaurantService, 'acceptExternalOrder', external.id);
      toast.success(`طلب تجريبي ${external.externalRef} — تحوّل إلى طلب مطعم ${created.orderNumber}`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'تعذر إنشاء الطلب التجريبي');
    }
  };

  const visible = configs.filter((c) => catFilter === 'ALL' || c.category === catFilter);

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <RestaurantTabStrip group="delivery" />
      <PageHeader
        title="التكاملات الخارجية (External Integrations)"
        description="ربط تطبيقات التوصيل، بوابات الدفع، وإشعارات WhatsApp مباشرة مع المنيو والمطبخ"
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card className="flex items-center justify-between p-3">
          <div><div className="text-xs text-[var(--cerami-muted)]">إجمالي التكاملات</div><div className="text-lg font-black">{configs.length}</div></div>
          <Link2 size={18} className="text-primary" />
        </Card>
        <Card className="flex items-center justify-between p-3">
          <div><div className="text-xs text-[var(--cerami-muted)]">تكاملات مفعّلة</div><div className="text-lg font-black text-success">{activeCount}</div></div>
          <CheckCircle2 size={18} className="text-success" />
        </Card>
        <Card className="flex items-center justify-between p-3">
          <div><div className="text-xs text-[var(--cerami-muted)]">منصات توصيل متصلة</div><div className="text-lg font-black">{deliveryActive}</div></div>
          <Truck size={18} className="text-primary" />
        </Card>
        <Card className="flex items-center justify-between p-3">
          <div><div className="text-xs text-[var(--cerami-muted)]">أصناف جاهزة للمزامنة</div><div className="text-lg font-black">{menuService.getMenuItems().filter((i) => i.isAvailable).length}</div></div>
          <Zap size={18} className="text-primary" />
        </Card>
      </div>

      <div className="flex flex-wrap gap-2">
        {[
          { key: 'ALL', label: 'الكل' },
          { key: 'DELIVERY', label: 'منصات التوصيل' },
          { key: 'PAYMENT', label: 'بوابات الدفع' },
          { key: 'MESSAGING', label: 'الرسائل والإشعارات' },
        ].map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setCatFilter(t.key as typeof catFilter)}
            className={`rounded-full border px-3 py-1 text-xs font-bold transition ${catFilter === t.key ? 'border-primary bg-primary text-white' : 'border-line bg-white text-ink'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {visible.map((cfg) => (
          <Card key={cfg.id} className="flex flex-col justify-between gap-3 p-4">
            <div className="space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  {cfg.category === 'DELIVERY' ? <Truck size={18} className="text-primary" /> : cfg.category === 'PAYMENT' ? <ShieldCheck size={18} className="text-primary" /> : <Smartphone size={18} className="text-primary" />}
                  <h3 className="font-bold">{cfg.name}</h3>
                </div>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${cfg.enabled ? 'bg-success/10 text-success' : 'bg-surface-muted text-[var(--cerami-muted)]'}`}>
                  {cfg.enabled ? 'متصل' : 'غير مفعّل'}
                </span>
              </div>
              <div className="text-xs text-[var(--cerami-muted)]">
                {cfg.merchantId ? `معرّف المتجر: ${cfg.merchantId}` : 'لم يتم إدخال بيانات الربط بعد'}
              </div>
              {cfg.apiKey && (
                <div className="text-[11px] text-muted mt-1">
                  مفتاح API: {maskSecret(cfg.apiKey)}
                </div>
              )}
              {cfg.lastSyncAt && (
                <div className="text-[11px] text-success">
                  آخر مزامنة: {new Date(cfg.lastSyncAt).toLocaleTimeString('ar-EG')} ({cfg.syncedItemsCount ?? 0} صنف)
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5 border-t border-line pt-3">
              <Button size="sm" variant="primary" leadingIcon={<KeyRound size={13} />} onClick={() => openEditor(cfg)}>
                إعداد الربط
              </Button>
              {cfg.category === 'DELIVERY' && (
                <>
                  <Button size="sm" variant="ghost" leadingIcon={<RefreshCw size={13} />} onClick={() => exportMenuJson(cfg)}
                    title="تصدير المنيو كملف JSON للرفع اليدوي على بوابة المنصة">
                    تصدير المنيو
                  </Button>
                  <Button size="sm" variant="ghost" leadingIcon={<Send size={13} />} onClick={() => simulateIncomingOrder(cfg)}
                    title="إنشاء طلب تجريبي عبر مسار الاستيراد الحقيقي">
                    اختبار طلب
                  </Button>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <Card className="w-full max-w-md space-y-3 p-5">
            <h3 className="text-base font-bold">إعدادات الربط — {editing.name}</h3>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={editing.enabled}
                onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })}
              />
              تفعيل التكامل
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium">معرّف المتجر (Merchant / Store ID)</span>
              <input
                className="w-full rounded-lg border px-3 py-1.5"
                value={editing.merchantId}
                onChange={(e) => setEditing({ ...editing, merchantId: e.target.value })}
                placeholder={FIELD_HINTS[editing.id]?.merchant ?? 'مثال: STR-99412'}
              />
            </label>
            <label className="block text-xs">
              <span className="mb-1 block font-medium">مفتاح الربط (API Key / Secret){storedKey ? ' — محفوظ' : ''}</span>
              <input
                type="password"
                className="w-full rounded-lg border px-3 py-1.5"
                value={editing.apiKey}
                onChange={(e) => setEditing({ ...editing, apiKey: e.target.value })}
                placeholder={FIELD_HINTS[editing.id]?.key ?? (storedKey ? '•••••••••••• (اتركه فارغاً للإبقاء)' : '••••••••••••')}
              />
            </label>
            {(editing.category === 'DELIVERY' || editing.category === 'PAYMENT') && (
              <label className="block text-xs">
                <span className="mb-1 block font-medium">
                  {editing.category === 'DELIVERY' ? 'رابط Central Server (لاستقبال طلبات المنصة)' : 'رابط Central Server (لاستقبال إشعارات الدفع)'}
                </span>
                <input
                  className="w-full rounded-lg border px-3 py-1.5"
                  dir="ltr"
                  value={editing.webhookBaseUrl ?? ''}
                  onChange={(e) => setEditing({ ...editing, webhookBaseUrl: e.target.value })}
                  placeholder="https://central.example.com"
                />
              </label>
            )}
            {editing.category === 'PAYMENT' && editing.webhookBaseUrl?.trim() && (
              <p className="rounded-lg bg-surface-sunken p-2 text-[11px] text-[var(--cerami-muted)]" dir="ltr">
                Callback URL:{' '}
                {`${editing.webhookBaseUrl.trim().replace(/\/+$/, '')}/api/v1/admin/integrations/restaurant/payment-webhook/${editing.id}${tenantQuery()}`}
              </p>
            )}
            {editing.category === 'DELIVERY' && (
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={editing.autoAccept}
                  onChange={(e) => setEditing({ ...editing, autoAccept: e.target.checked })}
                />
                قبول الطلبات الواردة تلقائياً وإرسالها للمطبخ
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setEditing(null)}>إلغاء</Button>
              <Button variant="primary" leadingIcon={<Save size={14} />} onClick={saveEdit}>حفظ</Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
};
