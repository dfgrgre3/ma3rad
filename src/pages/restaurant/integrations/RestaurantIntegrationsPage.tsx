import React, { useMemo, useState } from 'react';
import {
  CheckCircle2, KeyRound, Link2, RefreshCw, Save, Send, ShieldCheck, Smartphone, Truck, Zap, RotateCcw,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import {
  restaurantSettingsService,
  type RestaurantExternalIntegrationConfig,
} from '../../../services/domains/restaurant/RestaurantSettingsService';
import { maskSecret } from '../../../services/domains/restaurant/SecretManager';

type IntegrationConfig = RestaurantExternalIntegrationConfig;

const STORAGE_KEY = 'restaurant_external_integrations_v1';

const DEFAULT_INTEGRATIONS: IntegrationConfig[] = [
  { id: 'talabat', name: 'طلبات (Talabat)', category: 'DELIVERY', enabled: false, apiKey: '', merchantId: '', autoAccept: true },
  { id: 'jahez', name: 'جاهز (Jahez)', category: 'DELIVERY', enabled: false, apiKey: '', merchantId: '', autoAccept: true },
  { id: 'mrsool', name: 'مرسول (Mrsool)', category: 'DELIVERY', enabled: false, apiKey: '', merchantId: '', autoAccept: false },
  { id: 'careem', name: 'كريم فود (Careem)', category: 'DELIVERY', enabled: false, apiKey: '', merchantId: '', autoAccept: false },
  { id: 'paymob', name: 'Paymob / مدى وفيزا', category: 'PAYMENT', enabled: false, apiKey: '', merchantId: '', autoAccept: true },
  { id: 'stcpay', name: 'STC Pay / محفظة', category: 'PAYMENT', enabled: false, apiKey: '', merchantId: '', autoAccept: true },
  { id: 'whatsapp', name: 'WhatsApp Business API', category: 'MESSAGING', enabled: false, apiKey: '', merchantId: '', autoAccept: true },
];

/** Per-integration hints for the credential fields. */
const FIELD_HINTS: Record<string, { merchant: string; key: string }> = {
  talabat: { merchant: 'معرّف المتجر / Restaurant ID', key: 'مفتاح API المخصص للمتجر' },
  jahez: { merchant: 'معرّف المتجر', key: 'مفتاح API' },
  mrsool: { merchant: 'معرّف حساب المطعم', key: 'مفتاح API' },
  careem: { merchant: 'معرّف مطعم كريم', key: 'مفتاح API' },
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
      if (fromDb && fromDb.length > 0) return fromDb;
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_KEY) : null;
      if (raw) {
        const parsed = JSON.parse(raw) as IntegrationConfig[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          void restaurantSettingsService.saveIntegrations(parsed).catch(() => { /* migration is best-effort */ });
          window.localStorage.removeItem(STORAGE_KEY);
          return parsed;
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
      await restaurantSettingsService.saveIntegrations(next);
      setConfigs(next);
      setEditing(null);
      toast.success(`تم حفظ إعدادات ${editing.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ إعدادات التكامل');
    }
  };

  const syncMenuNow = async (cfg: IntegrationConfig) => {
    const items = menuService.getMenuItems().filter((i) => i.isAvailable);
    const now = new Date().toISOString();
    const next = configs.map((c) => (
      c.id === cfg.id ? { ...c, lastSyncAt: now, syncedItemsCount: items.length } : c
    ));
    try {
      await restaurantSettingsService.saveIntegrations(next);
      setConfigs(next);
      toast.success(`تمت مزامنة ${items.length} صنف متاح مع ${cfg.name}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'تعذر حفظ إعدادات التكامل');
    }
  };

  const simulateIncomingOrder = (cfg: IntegrationConfig) => {
    const items = menuService.getMenuItems().filter((i) => i.isAvailable);
    if (items.length === 0) {
      toast.error('لا توجد أصناف متاحة في المنيو لإنشاء طلب تجريبي');
      return;
    }
    const sample = items[0];
    try {
      const order = restaurantService.createOrder({
        serviceMode: 'DELIVERY',
        customerId: '',
        warehouseId: '',
        guestName: `عميل ${cfg.name}`,
        guestPhone: '0500000000',
        deliveryZone: cfg.name,
        notes: `طلب وارد تلقائياً من ${cfg.name}`,
        items: [{
          productId: sample.productId,
          menuItemId: sample.id,
          quantity: 1,
          unitPrice: sample.unitPrice,
        }],
      });
      toast.success(`تم استقبال طلب #${order.orderNumber} من ${cfg.name} وإرساله للمطبخ`);
    } catch (e: unknown) {
      toast.error(e instanceof Error ? e.message : 'تعذر إنشاء الطلب التجريبي');
    }
  };

  const visible = configs.filter((c) => catFilter === 'ALL' || c.category === catFilter);

  return (
    <div className="space-y-4 p-4" dir="rtl">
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
                  <Button size="sm" variant="ghost" leadingIcon={<RefreshCw size={13} />} onClick={() => syncMenuNow(cfg)}>
                    مزامنة المنيو
                  </Button>
                  <Button size="sm" variant="ghost" leadingIcon={<Send size={13} />} onClick={() => simulateIncomingOrder(cfg)}>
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
            {editing.category === 'DELIVERY' && (
              <label className="block text-xs">
                <span className="mb-1 block font-medium">رابط Central Server (لاستقبال طلبات المنصة)</span>
                <input
                  className="w-full rounded-lg border px-3 py-1.5"
                  dir="ltr"
                  value={editing.webhookBaseUrl ?? ''}
                  onChange={(e) => setEditing({ ...editing, webhookBaseUrl: e.target.value })}
                  placeholder="https://central.example.com"
                />
              </label>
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
