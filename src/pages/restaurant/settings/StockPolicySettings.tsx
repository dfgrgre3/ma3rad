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
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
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
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [scopeBranch, setScopeBranch] = useState('');
  const [scopeChannel, setScopeChannel] = useState('');
  const [resolved, setResolved] = useState<ReturnType<typeof stockPolicyService.resolvePolicy> | null>(null);
  const [stats, setStats] = useState<ReturnType<typeof stockPolicyService.getOverrideStats> | null>(null);
  const [reserveForm, setReserveForm] = useState({ productId: '', qty: '', critical: false });
  const [subForm, setSubForm] = useState({ original: '', substitute: '', factor: '1', requiresApproval: true });
  const refreshScoped = () => {
    try { setBranches(new BranchAccessService().getSelectableBranches()); } catch { setBranches([]); }
    try { setResolved(stockPolicyService.resolvePolicy(scopeBranch || undefined, scopeChannel || undefined)); } catch { setResolved(null); }
    try { setStats(stockPolicyService.getOverrideStats()); } catch { setStats(null); }
  };
  React.useEffect(() => { refreshScoped(); }, [scopeBranch, scopeChannel]); // eslint-disable-line react-hooks/exhaustive-deps
  const actScoped = async (fn: () => unknown, ok: string) => { try { await fn(); toast.success(ok); refreshScoped(); } catch (e: any) { toast.error(e?.message || 'تعذر التنفيذ'); } };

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
                      تحذير فقط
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

      <Card className="space-y-3 p-5">
        <h3 className="font-bold">سياسات حسب الفرع والقناة + احتياطي وحرجية وبدائل معتمدة</h3>
        <div className="flex flex-wrap items-end gap-2">
          <FormField label="الفرع"><select className="rounded-lg border px-2 py-1.5 text-sm" value={scopeBranch} onChange={(e) => setScopeBranch(e.target.value)}><option value="">افتراضي الفرع الحالي/العام</option>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></FormField>
          <FormField label="القناة"><select className="rounded-lg border px-2 py-1.5 text-sm" value={scopeChannel} onChange={(e) => setScopeChannel(e.target.value)}><option value="">كل القنوات</option><option value="POS">POS</option><option value="QR">QR</option></select></FormField>
          <FormField label="سياسة هذا النطاق"><select className="rounded-lg border px-2 py-1.5 text-sm" value={resolved?.policy ?? policy} onChange={(e) => setPolicy(e.target.value as StockShortagePolicy)} disabled={!canManage}><option value="WARN">تحذير فقط</option><option value="BLOCK">منع البيع</option><option value="MANAGER_OVERRIDE">تجاوز بموافقة</option></select></FormField>
          <FormField label="مستوى التجاوز المسموح"><select className="rounded-lg border px-2 py-1.5 text-sm" value={resolved?.overrideLevel ?? 'MANAGER'} onChange={(e) => actScoped(() => restaurantSettingsRouted.saveResolvedStockPolicy({ branchId: scopeBranch || undefined, channel: scopeChannel || undefined, policy: resolved?.policy ?? policy, overrideLevel: e.target.value as any }), 'حُفظ مستوى التجاوز')} disabled={!canManage}><option value="NONE">لا أحد</option><option value="SUPERVISOR">مشرف (restaurant.manage)</option><option value="MANAGER">مدير (settings.manage)</option></select></FormField>
          <Button size="sm" variant="primary" disabled={!canManage} onClick={() => actScoped(() => restaurantSettingsRouted.saveResolvedStockPolicy({ branchId: scopeBranch || undefined, channel: scopeChannel || undefined, policy, enabled, warningThreshold }), 'حُفظت سياسة النطاق')}>حفظ سياسة النطاق</Button>
        </div>
        {resolved && <p className="text-xs text-muted">السياسة الفعالة الآن للنطاق المختار: <b>{resolved.policy}</b> — تجاوز: {resolved.overrideLevel} — حظر الحرج: {resolved.criticalBlock ? 'مفعّل' : 'معطّل'} — المصدر: {resolved.scopeBranchId || 'عام'}{resolved.scopeChannel ? ` / ${resolved.scopeChannel}` : ''}</p>}
        <div className="flex flex-wrap items-end gap-2 border-t pt-3">
          <FormField label="مكوّن (معرّف المنتج)"><input className="rounded-lg border px-2 py-1.5 text-sm" value={reserveForm.productId} onChange={(e) => setReserveForm({ ...reserveForm, productId: e.target.value })} /></FormField>
          <FormField label="كمية احتياطية"><input type="number" min={0} className="w-28 rounded-lg border px-2 py-1.5 text-sm" value={reserveForm.qty} onChange={(e) => setReserveForm({ ...reserveForm, qty: e.target.value })} /></FormField>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={reserveForm.critical} onChange={(e) => setReserveForm({ ...reserveForm, critical: e.target.checked })} />مكوّن حرج (يُمنع البيع عند نقصه دائمًا)</label>
          <Button size="sm" variant="secondary" disabled={!canManage || !reserveForm.productId} onClick={() => actScoped(() => restaurantSettingsRouted.saveReserveLevel({ productId: reserveForm.productId, branchId: scopeBranch || undefined, reserveQty: Number(reserveForm.qty) || 0, isCritical: reserveForm.critical }), 'حُفظ الاحتياطي')}>حفظ الاحتياطي/الحرجية</Button>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <FormField label="مكوّن أصلي"><input className="rounded-lg border px-2 py-1.5 text-sm" value={subForm.original} onChange={(e) => setSubForm({ ...subForm, original: e.target.value })} /></FormField>
          <FormField label="بديل معتمد"><input className="rounded-lg border px-2 py-1.5 text-sm" value={subForm.substitute} onChange={(e) => setSubForm({ ...subForm, substitute: e.target.value })} /></FormField>
          <FormField label="معامل تحويل"><input type="number" min={0.01} step="0.01" className="w-24 rounded-lg border px-2 py-1.5 text-sm" value={subForm.factor} onChange={(e) => setSubForm({ ...subForm, factor: e.target.value })} /></FormField>
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={subForm.requiresApproval} onChange={(e) => setSubForm({ ...subForm, requiresApproval: e.target.checked })} />يتطلب صلاحية تجاوز</label>
          <Button size="sm" variant="secondary" disabled={!canManage || !subForm.original || !subForm.substitute} onClick={() => actScoped(() => restaurantSettingsRouted.saveSubstitute({ originalProductId: subForm.original, substituteProductId: subForm.substitute, conversionFactor: Number(subForm.factor) || 1, requiresApproval: subForm.requiresApproval }), 'حُفظ البديل المعتمد')}>حفظ بديل</Button>
        </div>
        {stats && <div className="border-t pt-2 text-xs">تجاوزات: <b>{stats.total}</b> — أكثر الأصناف تسببًا في إيقاف البيع: {stats.byItem.slice(0, 3).map((i) => `${i.menuItemName} ×${i.count}`).join(' • ') || '—'} — أكثر المتجاوزين: {stats.byUser.slice(0, 3).map((u) => `${u.name} ×${u.count}`).join(' • ') || '—'}{stats.frequentAlert && <span className="font-bold text-danger"> ⚠ تجاوزات متكررة تستدعي مراجعة</span>}</div>}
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

