import React, { useEffect, useState } from 'react';
import { pricingDomain } from '../../../services/domains/lan/routedDomains';
import { Star, Plus, Search, Calendar, Tag, Loader2, X, Power, Trash2 } from 'lucide-react';
import { PricingService, Promotion } from '../../../services/domains/sales/PricingService';
import { localDateString } from '../../../utils/shared/date';
import { usePermission } from '../../../hooks/domains/auth/usePermission';

import { useToast } from '../../../components/ui/Toast';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';
import { prodTpl } from '../../../config/productsActivityCopy';
const fmt = (n: number) => new Intl.NumberFormat('ar-EG').format(n) + ' ج';

export const PromotionsPage: React.FC = () => {
  const pc = useProductsActivityCopy();
  const tpl = (t: string, vars: Record<string, string | number>) => prodTpl(t, vars);
  const TYPE_LABELS: Record<Promotion['promotionType'], string> = {
    PERCENTAGE: pc.promoTypePercentage,
    FIXED_AMOUNT: pc.promoTypeFixedAmount,
    BUY_X_GET_Y: pc.promoTypeBuyXGetY,
    BUNDLE_PRICE: pc.promoTypeBundlePrice,
  };
  const APPLIES_LABELS: Record<Promotion['appliesTo'], string> = {
    ALL: pc.promoAppliesAll,
    PRODUCTS: pc.promoAppliesProducts,
    CATEGORIES: pc.promoAppliesCategories,
    BRANDS: pc.promoAppliesBrands,
  };
  const toast = useToast();
  const newPromotionLabel = useBusinessTerm('actions.newPromotion');
  const service = pricingDomain.create();
  const canManage = usePermission()('promotions.manage');
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const today = localDateString();
  const [form, setForm] = useState({
    name: '', promotionType: 'PERCENTAGE', discountPercentage: '', discountAmount: '', bundlePrice: '',
    buyQuantity: '', getQuantity: '', minOrderAmount: '', appliesTo: 'ALL', targetIds: '', couponCode: '',
    startsAt: today, endsAt: today, usageLimit: '', notes: '',
  });

  const load = () => {
    setLoading(true);
    try {
      setPromotions(service.getPromotions(search));
      setError(null);
    } catch (e: any) {
      setError(e?.message || pc.promoLoadError);
    } finally {
      setLoading(false);
    }
  };

  // Initial data load only; subsequent loads are triggered by user actions.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setSaving(true);
    try {
      await service.createPromotion({
        name: form.name,
        promotionType: form.promotionType as any,
        discountPercentage: Number(form.discountPercentage) || 0,
        discountAmount: Number(form.discountAmount) || 0,
        bundlePrice: Number(form.bundlePrice) || 0,
        buyQuantity: Number(form.buyQuantity) || 0,
        getQuantity: Number(form.getQuantity) || 0,
        minOrderAmount: Number(form.minOrderAmount) || 0,
        appliesTo: form.appliesTo as any,
        targetIds: form.targetIds.split(',').map((value) => value.trim()).filter(Boolean),
        couponCode: form.couponCode.trim() || undefined,
        startsAt: form.startsAt,
        endsAt: form.endsAt,
        usageLimit: form.usageLimit ? Number(form.usageLimit) : undefined,
        notes: form.notes || undefined,
      });
      setModalOpen(false);
      setForm({ name: '', promotionType: 'PERCENTAGE', discountPercentage: '', discountAmount: '', bundlePrice: '', buyQuantity: '', getQuantity: '', minOrderAmount: '', appliesTo: 'ALL', targetIds: '', couponCode: '', startsAt: today, endsAt: today, usageLimit: '', notes: '' });
      load();
    } catch (err: any) {
      toast.error(err?.message || pc.promoCreateError);
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (p: Promotion) => {
    if (!canManage) return;
    try { await service.togglePromotion(p.id, !p.isActive); load(); } catch (e: any) { toast.warning(e?.message); }
  };

  const remove = async (p: Promotion) => {
    if (!canManage) return;
    if (!confirm(tpl(pc.promoDeleteConfirmTemplate, { name: p.name }))) return;
    try { await service.deletePromotion(p.id); load(); } catch (e: any) { toast.warning(e?.message); }
  };

  const describe = (p: Promotion) => {
    switch (p.promotionType) {
      case 'PERCENTAGE': return tpl(pc.promoDescribePercentage, { pct: p.discountPercentage });
      case 'FIXED_AMOUNT': return tpl(pc.promoDescribeFixed, { amount: fmt(p.discountAmount) });
      case 'BUY_X_GET_Y': return tpl(pc.promoDescribeBuyX, { buy: p.buyQuantity, get: p.getQuantity });
      case 'BUNDLE_PRICE': return pc.promoDescribeBundle;
      default: return '';
    }
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <div className="bg-surface border-b border-line px-6 pt-4">
        <PageHeader
          icon={<Star className="w-5 h-5" />}
          title={pc.promoPageTitle}
          description={pc.promoPageDesc}
          actions={canManage && (
            <ActivityGate element="new-promotion"><button onClick={() => setModalOpen(true)} className="flex items-center gap-2 px-4 py-2 bg-warning hover:bg-warning text-white rounded-xl text-sm font-semibold transition shrink-0">
              <Plus className="w-4 h-4" /> {newPromotionLabel}
            </button></ActivityGate>
          )}
        />
      </div>

      <div className="p-4 bg-surface border-b border-line">
        <form onSubmit={(e) => { e.preventDefault(); load(); }} className="relative">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={pc.promoSearchPlaceholder} className="w-full pl-4 pr-10 py-2.5 bg-surface border border-line rounded-xl text-sm focus:outline-none focus:border-warning" />
        </form>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {error && <div className="mb-3 px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold">{error}</div>}
        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-warning" /></div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {promotions.map((p) => (
              <div key={p.id} className="bg-surface border border-line hover:border-line-strong rounded-xl p-5 transition flex flex-col justify-between group">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[10px] px-2.5 py-1 rounded-full font-bold bg-warning-soft text-warning border border-warning-border flex items-center gap-1">
                      <Tag className="w-3 h-3" /> {describe(p)}
                    </span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${p.currentlyRunning ? 'bg-success-soft text-success border-success-border' : p.isActive ? 'bg-accent-soft text-primary border-accent-border' : 'bg-surface-sunken text-muted border-line'}`}>
                      {p.currentlyRunning ? pc.promoStatusRunning : p.isActive ? pc.promoStatusEnabled : pc.promoStatusDisabled}
                    </span>
                  </div>
                  <h3 className="font-extrabold text-ink group-hover:text-warning transition mb-1">{p.name}</h3>
                  <p className="text-[10px] font-mono text-muted mb-2">{p.code}</p>
                  {p.notes && <p className="text-xs text-muted leading-relaxed mb-3">{p.notes}</p>}
                  <div className="space-y-1.5 text-xs text-muted">
                    <div className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" />
                      <span>{tpl(pc.promoPeriodTemplate, { from: p.startsAt, to: p.endsAt })}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Star className="w-3.5 h-3.5" />
                      <span>{tpl(pc.promoAppliesTemplate, { applies: APPLIES_LABELS[p.appliesTo] })}</span>
                    </div>
                    {p.minOrderAmount > 0 && <div className="text-[10px]">{tpl(pc.promoMinOrderTemplate, { amount: fmt(p.minOrderAmount) })}</div>}
                  </div>
                </div>

                {canManage && (
                  <div className="mt-4 pt-3 border-t border-line flex justify-end gap-2">
                    <button onClick={() => toggle(p)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition flex items-center gap-1 ${p.isActive ? 'bg-surface-muted text-ink-secondary border-line hover:bg-surface-sunken' : 'bg-success-soft text-success border-success-border hover:bg-success-soft'}`}>
                      <Power className="w-3 h-3" /> {p.isActive ? pc.priceDisableBtn : pc.priceEnableBtn}
                    </button>
                    <button onClick={() => remove(p)} className="px-3 py-1.5 bg-danger-soft hover:bg-danger-soft text-danger border border-danger-border rounded-lg text-xs font-bold transition flex items-center gap-1">
                      <Trash2 className="w-3 h-3" /> {pc.actionDelete}
                    </button>
                  </div>
                )}
              </div>
            ))}
            {promotions.length === 0 && (
              <div className="col-span-full py-16 text-center text-muted border-2 border-dashed border-line rounded-2xl bg-surface">
                <Star className="w-12 h-12 text-muted mx-auto mb-3" />
                <p className="text-sm">{pc.promoEmpty}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {canManage && modalOpen && (
        <div className="fixed inset-0 bg-primary/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-surface rounded-2xl border border-line shadow-2xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-extrabold text-ink">{pc.promoCreateModalTitle}</h3>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-ink block mb-1">{pc.promoNameLabel}</label>
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-semibold" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="font-bold text-ink block mb-1">{pc.promoTypeLabel}</label>
                  <select value={form.promotionType} onChange={(e) => setForm({ ...form, promotionType: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                    {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">{pc.promoAppliesLabel}</label>
                  <select value={form.appliesTo} onChange={(e) => setForm({ ...form, appliesTo: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                    {Object.entries(APPLIES_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </div>
                {form.promotionType === 'PERCENTAGE' && (
                  <div>
                    <label className="font-bold text-ink block mb-1">{pc.promoPctLabel}</label>
                    <input type="number" min="0" max="100" step="0.01" value={form.discountPercentage} onChange={(e) => setForm({ ...form, discountPercentage: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                  </div>
                )}
                {form.promotionType === 'FIXED_AMOUNT' && (
                  <div>
                    <label className="font-bold text-ink block mb-1">{pc.promoAmountLabel}</label>
                    <input type="number" min="0" step="0.01" value={form.discountAmount} onChange={(e) => setForm({ ...form, discountAmount: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                  </div>
                )}
                {form.promotionType === 'BUNDLE_PRICE' && (
                  <>
                    <div>
                      <label className="font-bold text-ink block mb-1">{pc.promoBundlePriceLabel}</label>
                      <input type="number" min="0.01" step="0.01" value={form.bundlePrice} onChange={(e) => setForm({ ...form, bundlePrice: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">{pc.promoBundleUnitsLabel}</label>
                      <input type="number" min="1" step="1" value={form.buyQuantity} onChange={(e) => setForm({ ...form, buyQuantity: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                    </div>
                  </>
                )}
                {form.promotionType === 'BUY_X_GET_Y' && (
                  <>
                    <div>
                      <label className="font-bold text-ink block mb-1">{pc.promoBuyLabel}</label>
                      <input type="number" min="0" value={form.buyQuantity} onChange={(e) => setForm({ ...form, buyQuantity: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                    </div>
                    <div>
                      <label className="font-bold text-ink block mb-1">{pc.promoGetLabel}</label>
                      <input type="number" min="0" value={form.getQuantity} onChange={(e) => setForm({ ...form, getQuantity: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                    </div>
                  </>
                )}
                {form.appliesTo !== 'ALL' && (
                  <div className="sm:col-span-2">
                    <label className="font-bold text-ink block mb-1">{pc.promoTargetIdsLabel}</label>
                    <input required value={form.targetIds} onChange={(e) => setForm({ ...form, targetIds: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                  </div>
                )}
                <div className="sm:col-span-2">
                  <label className="font-bold text-ink block mb-1">{pc.promoCouponLabel}</label>
                  <input value={form.couponCode} onChange={(e) => setForm({ ...form, couponCode: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">{pc.promoMinOrderLabel}</label>
                  <input type="number" min="0" step="0.01" value={form.minOrderAmount} onChange={(e) => setForm({ ...form, minOrderAmount: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">{pc.promoUsageLimitLabel}</label>
                  <input type="number" min="0" value={form.usageLimit} onChange={(e) => setForm({ ...form, usageLimit: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">{pc.promoFromLabel}</label>
                  <input required type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">{pc.promoToLabel}</label>
                  <input required type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                </div>
              </div>
              <div>
                <label className="font-bold text-ink block mb-1">{pc.promoNotesLabel}</label>
                <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-line">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">{pc.cancelLabel}</button>
                <button type="submit" disabled={saving} className="px-5 py-2 bg-warning hover:bg-warning disabled:opacity-60 text-white font-bold rounded-xl flex items-center gap-2">
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {pc.priceCreateBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
