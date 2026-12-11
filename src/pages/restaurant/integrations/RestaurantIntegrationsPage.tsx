import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Save, Trash2, Plug } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  restaurantSettingsService,
  type RestaurantExternalIntegrationConfig,
} from '../../../services/domains/restaurant/RestaurantSettingsService';

const inputCls = 'w-full rounded-lg border bg-surface px-3 py-2 text-sm';
const CATEGORIES: Array<{ id: RestaurantExternalIntegrationConfig['category']; label: string; hint: string }> = [
  { id: 'DELIVERY', label: 'توصيل', hint: 'Talabat / HungerStation / Jahez — سحب الأحداث وإرسال الحالات' },
  { id: 'PAYMENT', label: 'دفع', hint: 'Paymob / STC Pay — تأكيد عمليات الدفع الإلكتروني' },
  { id: 'MESSAGING', label: 'رسائل', hint: 'WhatsApp / SMS — إشعارات العملاء' },
];

const emptyConfig = (index: number): RestaurantExternalIntegrationConfig => ({
  id: `int_${Date.now()}_${index}`,
  name: '',
  category: 'DELIVERY',
  enabled: true,
  apiKey: '',
  merchantId: '',
  autoAccept: false,
  webhookBaseUrl: '',
  statusPushUrl: '',
});

/**
 * Restaurant integrations settings: the credentials the delivery/payment loops use.
 *
 * The API key is write-only — it is stored encrypted with a device-bound key, so the
 * field starts empty and only a newly typed value replaces the stored one.
 */
export const RestaurantIntegrationsPage: React.FC = () => {
  const toast = useToast();
  const canManage = usePermission()('restaurant.settings.manage');
  const [configs, setConfigs] = useState<RestaurantExternalIntegrationConfig[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setConfigs(restaurantSettingsService.getIntegrations() ?? []);
    } catch (e) {
      toast.error('تعذر تحميل التكاملات', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const patch = (id: string, changes: Partial<RestaurantExternalIntegrationConfig>) => {
    setConfigs((current) => current.map((c) => (c.id === id ? { ...c, ...changes } : c)));
  };

  const save = async () => {
    const invalid = configs.find((c) => !c.name.trim());
    if (invalid) { toast.error('كل تكامل يحتاج اسمًا.'); return; }
    setSaving(true);
    try {
      await restaurantSettingsService.saveIntegrations(configs);
      toast.success('تم حفظ التكاملات.');
      load();
    } catch (e) {
      toast.error('تعذر حفظ التكاملات', e instanceof Error ? e.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const delivery = configs.filter((c) => c.category === 'DELIVERY');
  const ready = delivery.filter((c) => c.enabled && c.webhookBaseUrl?.trim() && c.apiKey?.trim()).length;
  const pushReady = delivery.filter((c) => c.enabled && c.statusPushUrl?.trim() && c.apiKey?.trim()).length;

  return (
    <div className="space-y-4">
      <PageHeader
        title="تكاملات المطعم"
        description="بيانات المنصات الخارجية التي يستخدمها المطعم: سحب طلبات التوصيل من المركز، إرسال تحديثات الحالة للمنصة، وتأكيد عمليات الدفع. المفتاح يُحفظ مشفّرًا على الجهاز."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="تكاملات التوصيل" value={String(delivery.length)} tone="default" />
        <StatCard label="جاهز لسحب الطلبات" value={String(ready)} tone={ready ? 'success' : 'warning'} />
        <StatCard label="جاهز لإرسال الحالات" value={String(pushReady)} tone={pushReady ? 'success' : 'warning'} />
      </div>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={!canManage} onClick={() => setConfigs((c) => [...c, emptyConfig(c.length)])}>
            <Plus size={14} /> إضافة تكامل
          </Button>
          <Button size="sm" variant="primary" disabled={!canManage || saving} onClick={save}>
            <Save size={14} /> {saving ? 'جارٍ الحفظ…' : 'حفظ الكل'}
          </Button>
          <span className="text-xs text-muted">لإرسال حالات الطلب إلى المنصة، املأ «عنوان إرسال الحالات» لكل منصة.</span>
        </div>

        {loading ? <LoadingState /> : configs.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">
            <Plug className="mx-auto mb-2" size={20} />
            لا توجد تكاملات بعد — أضف تكامل توصيل لتشغيل صفحة وارد الطلبات الخارجية.
          </p>
        ) : (
          <div className="space-y-3">
            {configs.map((cfg) => (
              <div key={cfg.id} className="rounded-xl border p-3">
                <div className="grid gap-3 md:grid-cols-2">
                  <FormField label="الاسم" required>
                    <input className={inputCls} value={cfg.name} disabled={!canManage}
                      placeholder="Talabat" onChange={(e) => patch(cfg.id, { name: e.target.value })} />
                  </FormField>
                  <FormField label="النوع">
                    <select className={inputCls} value={cfg.category} disabled={!canManage}
                      onChange={(e) => patch(cfg.id, { category: e.target.value as RestaurantExternalIntegrationConfig['category'] })}>
                      {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
                    </select>
                  </FormField>
                  <FormField label="مفتاح API (اتركه فارغًا للإبقاء على المحفوظ)">
                    <input className={inputCls} type="password" value={cfg.apiKey} disabled={!canManage}
                      placeholder="pk_…" onChange={(e) => patch(cfg.id, { apiKey: e.target.value })} />
                  </FormField>
                  <FormField label="رقم التاجر / Merchant ID">
                    <input className={inputCls} value={cfg.merchantId ?? ''} disabled={!canManage}
                      onChange={(e) => patch(cfg.id, { merchantId: e.target.value })} />
                  </FormField>
                  <FormField label="عنوان المركز (لسحب الأحداث)">
                    <input className={inputCls} dir="ltr" value={cfg.webhookBaseUrl ?? ''} disabled={!canManage}
                      placeholder="https://central.example.com" onChange={(e) => patch(cfg.id, { webhookBaseUrl: e.target.value })} />
                  </FormField>
                  <FormField label="عنوان إرسال الحالات (للمنصة)">
                    <input className={inputCls} dir="ltr" value={cfg.statusPushUrl ?? ''} disabled={!canManage}
                      placeholder="https://api.platform.example.com/orders/status" onChange={(e) => patch(cfg.id, { statusPushUrl: e.target.value })} />
                  </FormField>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={cfg.enabled} disabled={!canManage}
                      onChange={(e) => patch(cfg.id, { enabled: e.target.checked })} /> مفعّل
                  </label>
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={cfg.autoAccept} disabled={!canManage}
                      onChange={(e) => patch(cfg.id, { autoAccept: e.target.checked })} /> قبول الطلبات تلقائيًا بعد الاستيراد
                  </label>
                  <Button size="sm" variant="ghost" disabled={!canManage}
                    onClick={() => setConfigs((current) => current.filter((c) => c.id !== cfg.id))}>
                    <Trash2 size={14} /> حذف
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
