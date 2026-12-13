import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Save, Trash2, Plug } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  restaurantSettingsService,
  type RestaurantIntegrationConfig,
} from '../../../services/domains/restaurant/RestaurantSettingsService';

const inputCls = 'w-full rounded-lg border bg-surface px-3 py-2 text-sm';
const emptyConfig = (): RestaurantIntegrationConfig => ({
  id: 'whatsapp',
  name: 'WhatsApp Business',
  category: 'MESSAGING',
  enabled: false,
  apiKey: '',
  merchantId: '',
});

export const RestaurantIntegrationsPage: React.FC = () => {
  const toast = useToast();
  const canManage = usePermission()('restaurant.settings.manage');
  const [configs, setConfigs] = useState<RestaurantIntegrationConfig[]>([]);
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

  const patch = (id: string, changes: Partial<RestaurantIntegrationConfig>) => {
    setConfigs((current) => current.map((c) => (c.id === id ? { ...c, ...changes } : c)));
  };

  const save = async () => {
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

  return (
    <div className="space-y-4">
      <PageHeader
        title="إعداد واتساب للمطعم"
        description="إعداد إرسال رسائل WhatsApp Business للعملاء. يُحفظ رمز الوصول مشفّرًا على الجهاز."
      />

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" disabled={!canManage || configs.length > 0} onClick={() => setConfigs([emptyConfig()])}>
            <Plus size={14} /> إعداد واتساب
          </Button>
          <Button size="sm" variant="primary" disabled={!canManage || saving} onClick={save}>
            <Save size={14} /> {saving ? 'جارٍ الحفظ…' : 'حفظ الكل'}
          </Button>
        </div>

        {loading ? <LoadingState /> : configs.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">
            <Plug className="mx-auto mb-2" size={20} />
            لا يوجد إعداد واتساب محفوظ.
          </p>
        ) : (
          <div className="space-y-3">
            {configs.map((cfg) => (
              <div key={cfg.id} className="rounded-xl border p-3">
                <div className="grid gap-3 md:grid-cols-2">
                  <FormField label="الاسم" required>
                    <input className={inputCls} value={cfg.name} disabled={!canManage}
                      onChange={(e) => patch(cfg.id, { name: e.target.value })} />
                  </FormField>
                  <FormField label="مفتاح API (اتركه فارغًا للإبقاء على المحفوظ)">
                    <input className={inputCls} type="password" value={cfg.apiKey} disabled={!canManage}
                      placeholder="رمز وصول WhatsApp Business" onChange={(e) => patch(cfg.id, { apiKey: e.target.value })} />
                  </FormField>
                  <FormField label="معرّف رقم هاتف WhatsApp (Phone Number ID)">
                    <input className={inputCls} value={cfg.merchantId ?? ''} disabled={!canManage}
                      onChange={(e) => patch(cfg.id, { merchantId: e.target.value })} />
                  </FormField>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-4 text-xs">
                  <label className="flex items-center gap-1">
                    <input type="checkbox" checked={cfg.enabled} disabled={!canManage}
                      onChange={(e) => patch(cfg.id, { enabled: e.target.checked })} /> مفعّل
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
