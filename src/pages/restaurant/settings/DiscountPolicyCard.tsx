import React, { useEffect, useMemo, useState } from 'react';
import { Percent } from 'lucide-react';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { restaurantSettingsRouted } from '../../../services/domains/restaurant/restaurantSettingsRouted';
import {
  RestaurantSettingsService, restaurantSettingsService,
  type RestaurantDiscountPolicy, type RestaurantDiscountPreset, type RestaurantDiscountPresetKind,
} from '../../../services/domains/restaurant/RestaurantSettingsService';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';

const KINDS: Record<RestaurantDiscountPresetKind, string> = { CATEGORY: 'فئة', MEAL: 'وجبة', EMPLOYEE: 'موظف', VIP: 'VIP', PAYMENT: 'طريقة دفع' };
const METHODS = ['CASH', 'CARD', 'WALLET', 'BANK_TRANSFER', 'ONLINE'];
const input = 'rounded-lg border border-line px-2 py-1 text-xs';

export const DiscountPolicyCard: React.FC = () => {
  const toast = useToast();
  const [policy, setPolicy] = useState<RestaurantDiscountPolicy>(() => restaurantSettingsService.getDiscountPolicy());
  const [dirty, setDirty] = useState(false);
  const menu = useMemo(() => new RestaurantMenuService(), []);
  const categories = useMemo(() => { try { return menu.getCategories(); } catch { return []; } }, [menu]);
  const items = useMemo(() => { try { return menu.getMenuItems(); } catch { return []; } }, [menu]);
  const roles = useMemo(() => { try { return PermissionService.getRoles().filter((r) => r.code !== 'ADMIN' && r.code !== 'SUPER_ADMIN'); } catch { return []; } }, []);
  useEffect(() => { setPolicy(restaurantSettingsService.getDiscountPolicy()); }, []);

  const patch = (next: Partial<RestaurantDiscountPolicy>) => { setPolicy({ ...policy, ...next }); setDirty(true); };
  const setPreset = (id: string, next: Partial<RestaurantDiscountPreset>) =>
    patch({ presets: policy.presets.map((p) => (p.id === id ? { ...p, ...next } : p)) });
  const addPreset = () => patch({ presets: [...policy.presets, { id: `dp_${Date.now().toString(36)}`, name: '', kind: 'EMPLOYEE', pct: 10, active: true }] });

  const save = async () => {
    const bad = policy.presets.find((p) => !p.name.trim() || !(p.pct > 0 && p.pct <= 100)
      || (p.kind === 'CATEGORY' && !p.menuCategoryId) || (p.kind === 'MEAL' && !p.menuItemId) || (p.kind === 'PAYMENT' && !p.paymentMethod));
    if (bad) { toast.error('أكمل بيانات الخصومات الجاهزة', 'الاسم والنسبة (1–100) والنطاق مطلوبة.'); return; }
    try {
      await restaurantSettingsRouted.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.discountPolicy, policy, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.settings);
      setDirty(false);
      toast.success('تم حفظ سياسة الخصم');
    } catch (e: any) { toast.error('تعذر حفظ سياسة الخصم', e?.message); }
  };

  return (
    <Card className="p-4">
      <h3 className="mb-1 flex items-center gap-2 font-semibold"><Percent size={16} /> سياسة الخصومات</h3>
      <p className="mb-3 text-xs text-[var(--cerami-muted)]">حدود الخصم حسب الدور، وقواعد الجمع والسبب، والخصومات الجاهزة التي تظهر للكاشير في نافذة الخصم.</p>
      <div className="mb-3 flex flex-wrap gap-4 text-xs">
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={policy.allowStacking} onChange={(e) => patch({ allowStacking: e.target.checked })} /> السماح بالجمع بين الخصم اليدوي والكوبون</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={policy.requireReason} onChange={(e) => patch({ requireReason: e.target.checked })} /> رفض الخصم بدون سبب (على الخادم)</label>
      </div>

      <div className="mb-3">
        <div className="mb-1 text-xs font-bold">الحد الأقصى للخصم لكل دور (% من الأصناف — فارغ = بلا حد)</div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {roles.map((r) => (
            <label key={r.code} className="flex items-center justify-between gap-2 text-xs">
              {r.name}
              <input type="number" min={0} max={100} className={`${input} w-16`} value={policy.roleMaxPct[r.code] ?? ''}
                onChange={(e) => {
                  const next = { ...policy.roleMaxPct };
                  if (e.target.value === '') delete next[r.code]; else next[r.code] = Math.min(100, Math.max(0, Number(e.target.value) || 0));
                  patch({ roleMaxPct: next });
                }} />
            </label>
          ))}
        </div>
      </div>

      <div className="mb-1 text-xs font-bold">خصومات جاهزة</div>
      <div className="space-y-1.5">
        {policy.presets.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line p-1.5">
            <input className={`${input} w-32`} placeholder="الاسم" value={p.name} onChange={(e) => setPreset(p.id, { name: e.target.value })} />
            <select className={input} value={p.kind} onChange={(e) => setPreset(p.id, { kind: e.target.value as RestaurantDiscountPresetKind })}>
              {Object.entries(KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            <input type="number" min={1} max={100} className={`${input} w-16`} value={p.pct} onChange={(e) => setPreset(p.id, { pct: Number(e.target.value) || 0 })} />%
            {p.kind === 'CATEGORY' && (
              <select className={input} value={p.menuCategoryId ?? ''} onChange={(e) => setPreset(p.id, { menuCategoryId: e.target.value })}>
                <option value="">— الفئة —</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
            {p.kind === 'MEAL' && (
              <select className={input} value={p.menuItemId ?? ''} onChange={(e) => setPreset(p.id, { menuItemId: e.target.value })}>
                <option value="">— الوجبة —</option>{items.map((m) => <option key={m.id} value={m.id}>{m.productName}</option>)}
              </select>
            )}
            {p.kind === 'PAYMENT' && (
              <select className={input} value={p.paymentMethod ?? ''} onChange={(e) => setPreset(p.id, { paymentMethod: e.target.value })}>
                <option value="">— الطريقة —</option>{METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            )}
            {p.kind === 'VIP' && (
              <label className="flex items-center gap-1 text-[11px]">نقاط ≥ <input type="number" min={0} className={`${input} w-20`} value={p.vipMinPoints ?? 0} onChange={(e) => setPreset(p.id, { vipMinPoints: Number(e.target.value) || 0 })} /></label>
            )}
            <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={p.active} onChange={(e) => setPreset(p.id, { active: e.target.checked })} /> فعّال</label>
            <button type="button" className="ms-auto text-xs font-bold text-danger" onClick={() => patch({ presets: policy.presets.filter((x) => x.id !== p.id) })}>حذف</button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" onClick={addPreset}>إضافة خصم جاهز</Button>
        <Button onClick={save} disabled={!dirty}>حفظ السياسة</Button>
      </div>
    </Card>
  );
};
