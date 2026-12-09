import React, { useState } from 'react';
import { Landmark, ArrowUp, ArrowDown } from 'lucide-react';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { restaurantSettingsRouted } from '../../../services/domains/restaurant/restaurantSettingsRouted';
import { RestaurantSettingsService, restaurantSettingsService } from '../../../services/domains/restaurant/RestaurantSettingsService';
import type { RestaurantExtraTax, RestaurantTaxRules } from '../../../services/domains/restaurant/restaurantTax';

const input = 'rounded-lg border border-line px-2 py-1 text-xs';

export const TaxRulesCard: React.FC = () => {
  const toast = useToast();
  const [rules, setRules] = useState<RestaurantTaxRules>(() => restaurantSettingsService.getTaxRules());
  const [dirty, setDirty] = useState(false);
  const patch = (next: Partial<RestaurantTaxRules>) => { setRules({ ...rules, ...next }); setDirty(true); };
  const setExtra = (id: string, next: Partial<RestaurantExtraTax>) => patch({ extra: rules.extra.map((t) => (t.id === id ? { ...t, ...next } : t)) });
  const move = (i: number, d: -1 | 1) => {
    const list = [...rules.extra]; const j = i + d;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    patch({ extra: list });
  };

  const save = async () => {
    if (!rules.vatLabel.trim()) { toast.error('اسم الضريبة الأساسية مطلوب'); return; }
    if (rules.extra.some((t) => !t.name.trim() || !(t.pct > 0 && t.pct <= 100))) { toast.error('أكمل الضرائب الإضافية', 'الاسم والنسبة (1–100) مطلوبان.'); return; }
    try {
      await restaurantSettingsRouted.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.taxRules, rules, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.settings);
      setDirty(false);
      toast.success('تم حفظ قواعد الضريبة');
    } catch (e: any) { toast.error('تعذر حفظ قواعد الضريبة', e?.message); }
  };

  return (
    <Card className="p-4">
      <h3 className="mb-1 flex items-center gap-2 font-semibold"><Landmark size={16} /> قواعد الضريبة المرتبة</h3>
      <p className="mb-3 text-xs text-[var(--cerami-muted)]">الترتيب: الأصناف بعد الخصم، ثم رسوم الخدمة، ثم الضريبة الأساسية، ثم الضرائب الإضافية بالترتيب أدناه. بدون ضبط تبقى الضريبة نسبة واحدة على الأصناف كما كانت.</p>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-xs">
        <label className="flex items-center gap-1.5">اسم الضريبة الأساسية <input className={`${input} w-32`} value={rules.vatLabel} onChange={(e) => patch({ vatLabel: e.target.value })} /></label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={rules.serviceTaxable} onChange={(e) => patch({ serviceTaxable: e.target.checked })} /> تشمل رسوم الخدمة</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={rules.deliveryTaxable} onChange={(e) => patch({ deliveryTaxable: e.target.checked })} /> تشمل رسوم التوصيل</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={rules.packagingTaxable} onChange={(e) => patch({ packagingTaxable: e.target.checked })} /> تشمل رسوم التغليف</label>
      </div>
      <div className="mb-1 text-xs font-bold">ضرائب إضافية (تُطبَّق على أنواع الطلب الخاضعة للضريبة)</div>
      <div className="space-y-1.5">
        {rules.extra.map((t, i) => (
          <div key={t.id} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line p-1.5">
            <span className="w-5 text-center text-[11px] font-bold">{i + 1}</span>
            <input className={`${input} w-32`} placeholder="الاسم" value={t.name} onChange={(e) => setExtra(t.id, { name: e.target.value })} />
            <input type="number" min={0} max={100} step="0.5" className={`${input} w-16`} value={t.pct} onChange={(e) => setExtra(t.id, { pct: Number(e.target.value) || 0 })} />%
            <select className={input} value={t.base} onChange={(e) => setExtra(t.id, { base: e.target.value as 'NET' | 'RUNNING' })}>
              <option value="NET">على صافي الأصناف</option>
              <option value="RUNNING">على الإجمالي حتى الآن (مركّبة)</option>
            </select>
            <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={t.enabled} onChange={(e) => setExtra(t.id, { enabled: e.target.checked })} /> فعّالة</label>
            <button type="button" aria-label="أعلى" onClick={() => move(i, -1)}><ArrowUp size={13} /></button>
            <button type="button" aria-label="أسفل" onClick={() => move(i, 1)}><ArrowDown size={13} /></button>
            <button type="button" className="ms-auto text-xs font-bold text-danger" onClick={() => patch({ extra: rules.extra.filter((x) => x.id !== t.id) })}>حذف</button>
          </div>
        ))}
      </div>
      <div className="mt-3 flex gap-2">
        <Button variant="secondary" onClick={() => patch({ extra: [...rules.extra, { id: `tx_${Date.now().toString(36)}`, name: '', pct: 5, base: 'NET', enabled: true }] })}>إضافة ضريبة</Button>
        <Button onClick={save} disabled={!dirty}>حفظ القواعد</Button>
      </div>
    </Card>
  );
};
