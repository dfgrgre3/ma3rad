import React, { useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { restaurantSettingsRouted } from '../../../services/domains/restaurant/restaurantSettingsRouted';
import { ShieldAlert, AlertTriangle, UserCheck, Settings } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { stockPolicyService, type StockShortagePolicy } from '../../../services/domains/restaurant/StockPolicyService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';

export const StockPolicySettings: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canManage = can('restaurant.settings.manage');

  const settings = useMemo(() => stockPolicyService.getSettings(), []);
  const [policy, setPolicy] = useState<StockShortagePolicy>(settings.policy);
  const [enabled, setEnabled] = useState(settings.enabled);
  const [warningThreshold, setWarningThreshold] = useState(settings.warningThreshold);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (!canManage) {
      toast.error('ليس لديك صلاحية تعديل إعدادات سياسة المخزون');
      return;
    }

    setBusy(true);
    try {
      await restaurantSettingsRouted.saveStockPolicy({
        policy,
        enabled,
        warningThreshold,
      });
      toast.success('تم حفظ إعدادات سياسة المخزون');
    } catch (e: any) {
      toast.error(e?.message || 'تعذر حفظ الإعدادات');
    } finally {
      setBusy(false);
    }
  };

  const canOverride = can('restaurant.manage') || can('restaurant.settings.manage');

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <RestaurantTabStrip group="settings" />
      <PageHeader
        title="سياسة نقص المخزون"
        description="تحديد كيفية تعامل النظام عند نقص مكونات الوصفات"
        icon={<ShieldAlert className="h-5 w-5" />}
      />

      <Card className="p-5 space-y-4">
        <FormField label="تفعيل فحص المخزون">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              disabled={!canManage}
            />
            <span>فحص مخزون المكونات قبل إضافة الأصناف للسلة</span>
          </label>
          <p className="text-[11px] text-muted mt-1">
            عند التعطيل، لن يتم فحص المخزون (مناسب للمطاعم التي لا تستخدم نظام المخزون)
          </p>
        </FormField>

        {enabled && (
          <>
            <FormField label="سياسة عند نقص المخزون">
              <div className="space-y-2">
                <label className="flex items-start gap-3 p-3 border rounded-lg cursor-pointer hover:bg-surface-muted transition">
                  <input
                    type="radio"
                    name="policy"
                    value="WARN"
                    checked={policy === 'WARN'}
                    onChange={(e) => setPolicy(e.target.value as StockShortagePolicy)}
                    disabled={!canManage}
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 font-bold">
                      <AlertTriangle className="h-4 w-4 text-warning" />
                      تحذير فقط (السلوك الحالي)
                    </div>
                    <p className="text-xs text-muted mt-1">
                      السماح بالبيع مع عرض تحذير عن نقص المكونات. مناسب للمطاعم التي ترغب في المرونة.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 border rounded-lg cursor-pointer hover:bg-surface-muted transition">
                  <input
                    type="radio"
                    name="policy"
                    value="BLOCK"
                    checked={policy === 'BLOCK'}
                    onChange={(e) => setPolicy(e.target.value as StockShortagePolicy)}
                    disabled={!canManage}
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 font-bold">
                      <ShieldAlert className="h-4 w-4 text-danger" />
                      منع البيع
                    </div>
                    <p className="text-xs text-muted mt-1">
                      منع إضافة الصنف للسلة تمامًا عند نقص المكونات. مناسب للمطاعم التي تريد منع بيع الأصناف غير المتوفرة.
                    </p>
                  </div>
                </label>

                <label className="flex items-start gap-3 p-3 border rounded-lg cursor-pointer hover:bg-surface-muted transition">
                  <input
                    type="radio"
                    name="policy"
                    value="MANAGER_OVERRIDE"
                    checked={policy === 'MANAGER_OVERRIDE'}
                    onChange={(e) => setPolicy(e.target.value as StockShortagePolicy)}
                    disabled={!canManage}
                  />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 font-bold">
                      <UserCheck className="h-4 w-4 text-primary" />
                      تجاوز بموافقة المدير
                    </div>
                    <p className="text-xs text-muted mt-1">
                      منع البيع للموظفين العاديين، لكن السماح للمديرين بتجاوز القيد مع تسجيل السبب.
                      {!canOverride && (
                        <span className="text-danger font-bold block mt-1">
                          ⚠️ ليس لديك صلاحية التجاوز حاليًا
                        </span>
                      )}
                    </p>
                  </div>
                </label>
              </div>
            </FormField>

            <FormField label="نسبة التحذير (%)">
              <input
                type="number"
                min={0}
                max={100}
                className="w-full rounded-lg border px-2 py-1.5"
                value={warningThreshold}
                onChange={(e) => setWarningThreshold(Number(e.target.value))}
                disabled={!canManage}
              />
              <p className="text-[11px] text-muted mt-1">
                عرض تحذير عندما يصل المخزون لهذه النسبة (مثلاً: 10 = تحذير عند أقل من 10%)
              </p>
            </FormField>
          </>
        )}

        {canManage && (
          <div className="flex justify-end pt-2">
            <Button variant="primary" loading={busy} onClick={save}>
              حفظ الإعدادات
            </Button>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <h3 className="font-bold flex items-center gap-2 mb-3">
          <Settings className="h-4 w-4" />
          معلومات إضافية
        </h3>
        <div className="text-xs text-muted space-y-2">
          <p>
            <strong>كيف يعمل الفحص:</strong> النظام يتحقق من مخزون مكونات الوصفة للمقاس المختار.
            إذا لم يكن المخزون كافيًا، يتم تطبيق السياسة المحددة.
          </p>
          <p>
            <strong>سجل التجاوزات:</strong> عند استخدام سياسة "تجاوز بموافقة المدير"، يتم تسجيل جميع حالات التجاوز مع السبب
            ويمكن مراجعتها في تقارير المخزون.
          </p>
          <p>
            <strong>توصية:</strong> للمطاعم التي تبيع وجبات معقدة بوصفات متعددة، يُنصح بسياسة "منع البيع" أو "تجاوز بموافقة المدير"
            لتجنب بيع وجبات غير متوفرة فعليًا.
          </p>
        </div>
      </Card>
    </div>
  );
};
