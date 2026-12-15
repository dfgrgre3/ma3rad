import React, { useEffect, useMemo, useState } from 'react';
import { restaurantSettingsRouted } from '../../../services/domains/restaurant/restaurantSettingsRouted';
import { Gift, Plus, Snowflake, Sun, RefreshCw, TimerOff, Ticket, Award } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { RestaurantCrmService, type LoyaltyReward, type LoyaltyTier } from '../../../services/domains/restaurant/RestaurantCrmService';
import { RestaurantEngagementService, type RestaurantOfferCandidate, type RestaurantPersonalizedOffer } from '../../../services/domains/restaurant/RestaurantEngagementService';
import {
  restaurantSettingsService,
  RESTAURANT_SETTINGS_DEFAULTS,
  type RestaurantPolicySettings,
} from '../../../services/domains/restaurant/RestaurantSettingsService';
import type { RestaurantLoyaltyAccount, RestaurantLoyaltyTransaction } from '../../../services/domains/restaurant/types';
import { ConfirmModal } from '../shared/ConfirmModal';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { createRoutedRestaurantEngagementService, createRoutedRestaurantCrmService } from '../../../services/domains/restaurant/restaurantCrmLanOps';

type Tier = 'BRONZE' | 'SILVER' | 'GOLD';
const TIER_LABEL: Record<Tier, string> = { BRONZE: 'برونزي', SILVER: 'فضي', GOLD: 'ذهبي' };
const TIER_CLASS: Record<Tier, string> = {
  BRONZE: 'bg-warning-soft text-warning',
  SILVER: 'bg-muted/40 text-foreground',
  GOLD: 'bg-primary/10 text-primary',
};

const tierOf = (balance: number, policy: RestaurantPolicySettings): Tier =>
  balance >= policy.loyaltyGoldAt ? 'GOLD' : balance >= policy.loyaltySilverAt ? 'SILVER' : 'BRONZE';

type PointsForm = { customerId: string; points: number; type: 'EARN' | 'REDEEM' | 'ADJUST'; notes: string; approvalId: string };
type StatusFilter = 'ALL' | 'ACTIVE' | 'FROZEN';

export const RestaurantLoyaltyPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantEngagementService(), []);
  const crm = useMemo(() => createRoutedRestaurantCrmService(), []);
  const hasPermission = usePermission();
  const canManage = hasPermission('restaurant.loyalty.manage');
  const navigate = useNavigate();
  const [rewards, setRewards] = useState<LoyaltyReward[]>([]);
  const [tiers, setTiers] = useState<LoyaltyTier[]>([]);
  const [rewardForm, setRewardForm] = useState<{ id?: string; name: string; description: string; pointsCost: number } | null>(null);
  const [tierForm, setTierForm] = useState<{ id?: string; name: string; minPoints: number; earnMultiplier: number } | null>(null);
  const [rules, setRules] = useState<{ rate: number; value: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [accounts, setAccounts] = useState<RestaurantLoyaltyAccount[]>([]);
  const [policy, setPolicy] = useState<RestaurantPolicySettings>(RESTAURANT_SETTINGS_DEFAULTS);
  const [selected, setSelected] = useState<RestaurantLoyaltyAccount | null>(null);
  const [transactions, setTransactions] = useState<RestaurantLoyaltyTransaction[]>([]);
  const [offerCandidates, setOfferCandidates] = useState<RestaurantOfferCandidate[]>([]);
  const [personalOffers, setPersonalOffers] = useState<RestaurantPersonalizedOffer[]>([]);
  const [offerDiscountPct, setOfferDiscountPct] = useState(10);
  const [offerExpiryDays, setOfferExpiryDays] = useState(14);
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'ALL' | Tier>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [pointsForm, setPointsForm] = useState<PointsForm | null>(null);
  const [confirmExpire, setConfirmExpire] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    try {
      setAccounts(service.getLoyaltyAccounts(search || undefined));
      setPolicy(restaurantSettingsService.getPolicySettings());
      setRewards(crm.getRewards());
      setTiers(crm.getTiers());
      setError(null);
    } catch (e) { setError(e instanceof Error ? e.message : 'تعذر تحميل حسابات الولاء.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [search]);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(load, 60000, false);

  const openAccount = (a: RestaurantLoyaltyAccount) => {
    setSelected(a);
    setTransactions([]);
    setOfferCandidates([]);
    setPersonalOffers([]);
    try {
      setTransactions(service.getLoyaltyTransactions(a.id));
      if (canManage) {
        setOfferCandidates(service.getPersonalizedOfferCandidates(a.customerId));
        setPersonalOffers(service.getPersonalizedOffers(a.customerId));
      } else {
        setOfferCandidates([]);
        setPersonalOffers([]);
      }
    }
    catch (e) {
      toast.error('تعذر تحميل بيانات العميل', e instanceof Error ? e.message : undefined);
    }
  };

  const createPersonalOffer = async (candidate: RestaurantOfferCandidate) => {
    if (!selected) return;
    try {
      const expiresAt = new Date(Date.now() + offerExpiryDays * 24 * 60 * 60 * 1000).toISOString();
      const offer = await service.createPersonalizedOffer({
        customerId: selected.customerId,
        productId: candidate.productId,
        discountPct: offerDiscountPct,
        expiresAt,
      });
      setPersonalOffers((current) => [offer, ...current]);
      toast.success(`تم إنشاء العرض الشخصي: ${offer.code}`);
    } catch (e) {
      toast.error('تعذر إنشاء العرض الشخصي', e instanceof Error ? e.message : undefined);
    }
  };

  const applyPoints = async () => {
    if (!pointsForm) return;
    try {
      await service.adjustPoints(pointsForm.customerId, pointsForm.points, pointsForm.type, pointsForm.notes || undefined, pointsForm.approvalId || undefined);
      toast.success('تم تحديث النقاط.');
      setPointsForm(null);
      load();
      if (selected) openAccount(selected);
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل التحديث.'); }
  };

  const guard = async (fn: () => void | Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); load(); } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل التنفيذ.'); }
  };
  const saveReward = async () => { if (!rewardForm) return; guard(async () => { await crm.saveReward(rewardForm); setRewardForm(null); }, 'تم حفظ المكافأة.'); };
  const saveTier = async () => { if (!tierForm) return; guard(async () => { await crm.saveTier(tierForm); setTierForm(null); }, 'تم حفظ المستوى.'); };
  const saveRules = () => {
    if (!rules) return;
    if (!(rules.rate >= 0) || !(rules.value >= 0)) { toast.error('قيم غير صالحة.'); return; }
    guard(async () => {
      await restaurantSettingsRouted.saveSettings({ ...restaurantSettingsService.getSettings(), loyaltyPointsPerCurrency: rules.rate, loyaltyRedeemValue: rules.value });
      setRules(null);
    }, 'تم حفظ قواعد النقاط.');
  };

  const runExpiry = async () => {
    try {
      const r = await service.expireInactivePoints(policy.loyaltyExpiryDays);
      toast.success(r.accounts ? `انتهت صلاحية ${r.points} نقطة في ${r.accounts} حساب.` : 'لا توجد حسابات منتهية الصلاحية.');
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل تطبيق انتهاء الصلاحية.'); }
    finally { setConfirmExpire(false); }
  };

  const shown = useMemo(() => accounts.filter((a) => {
    if (tierFilter !== 'ALL' && tierOf(a.pointsBalance, policy) !== tierFilter) return false;
    if (statusFilter === 'ACTIVE' && a.isFrozen) return false;
    if (statusFilter === 'FROZEN' && !a.isFrozen) return false;
    return true;
  }), [accounts, tierFilter, statusFilter, policy]);

  const totalPoints = accounts.reduce((s, a) => s + a.pointsBalance, 0);
  const activeCount = accounts.filter((a) => !a.isFrozen).length;
  const frozenCount = accounts.length - activeCount;
  const liability = totalPoints * policy.loyaltyRedeemValue;
  const tierCounts = accounts.reduce<Record<Tier, number>>((m, a) => { m[tierOf(a.pointsBalance, policy)] += 1; return m; }, { BRONZE: 0, SILVER: 0, GOLD: 0 });

  const customTier = (balance: number) =>
    tiers.filter((t) => t.isActive && t.minPoints <= balance).sort((a, b) => b.minPoints - a.minPoints)[0];
  const redeemFor = (a: RestaurantLoyaltyAccount, r: LoyaltyReward) => guard(async () => {
    await service.redeemReward(a.customerId, r.id);
    openAccount({ ...a, pointsBalance: a.pointsBalance - r.pointsCost });
  }, `تم استبدال "${r.name}".`);

  const columns: DataTableColumn<RestaurantLoyaltyAccount>[] = [
    { key: 'name', header: 'العميل', render: (a) => <span className="font-bold">{a.customerName}</span> },
    { key: 'phone', header: 'الهاتف', render: (a) => a.customerPhone ?? '—' },
    { key: 'tier', header: 'المستوى', render: (a) => { const ct = customTier(a.pointsBalance); if (ct) return <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">{ct.name} ×{ct.earnMultiplier}</span>; const t = tierOf(a.pointsBalance, policy); return <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${TIER_CLASS[t]}`}>{TIER_LABEL[t]}</span>; } },
    { key: 'points', header: 'الرصيد', align: 'end', render: (a) => <span className="font-extrabold text-primary">{a.pointsBalance}</span> },
    { key: 'value', header: 'القيمة', align: 'end', render: (a) => (a.pointsBalance * policy.loyaltyRedeemValue).toFixed(2) },
    { key: 'status', header: 'الحالة', render: (a) => (a.isFrozen ? 'مجمّد' : 'نشط') },
    {
      key: 'actions', header: '', render: (a) => (
        <div className="flex gap-1">
          <Button size="sm" variant="secondary" onClick={() => openAccount(a)}>السجل</Button>
          <Button size="sm" variant="ghost" title="تعديل النقاط" onClick={() => setPointsForm({ customerId: a.customerId, points: 0, type: 'ADJUST', notes: '', approvalId: '' })}><Plus className="h-3.5 w-3.5" /></Button>
          <Button size="sm" variant="ghost" title={a.isFrozen ? 'تفعيل' : 'تجميد'} onClick={async () => {
            try { await service.setLoyaltyFrozen(a.customerId, !a.isFrozen); toast.success(a.isFrozen ? 'تم تفعيل الحساب.' : 'تم تجميد الحساب.'); load(); }
            catch (e) { toast.error(e instanceof Error ? e.message : 'فشل.'); }
          }}>{a.isFrozen ? <Sun className="h-3.5 w-3.5 text-warning" /> : <Snowflake className="h-3.5 w-3.5 text-primary" />}</Button>
        </div>
      ),
    },
  ];

  const txCols: DataTableColumn<RestaurantLoyaltyTransaction>[] = [
    { key: 'type', header: 'النوع', render: (t) => ({ EARN: 'كسب', REDEEM: 'استبدال', ADJUST: 'تعديل' }[t.type]) },
    { key: 'points', header: 'النقاط', align: 'end', render: (t) => t.points },
    { key: 'balance', header: 'الرصيد بعد', align: 'end', render: (t) => t.balanceAfter },
    { key: 'notes', header: 'ملاحظات', render: (t) => t.notes ?? '—' },
    { key: 'date', header: 'التاريخ', render: (t) => new Date(t.createdAt).toLocaleString('ar-EG') },
  ];

  if (loading && !accounts.length) return <LoadingState />;

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <PageHeader
        title="نقاط الولاء"
        description="أرصدة العملاء ومستوياتهم وسجل المعاملات — تُضبط القواعد من إعدادات المطعم"
        icon={<Gift className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input className="rounded-lg border px-2 py-1 text-xs" placeholder="بحث بالاسم أو الهاتف" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="rounded-lg border px-2 py-1 text-xs" value={tierFilter} onChange={(e) => setTierFilter(e.target.value as 'ALL' | Tier)}>
              <option value="ALL">كل المستويات</option>
              <option value="GOLD">ذهبي</option>
              <option value="SILVER">فضي</option>
              <option value="BRONZE">برونزي</option>
            </select>
            <select className="rounded-lg border px-2 py-1 text-xs" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}>
              <option value="ALL">كل الحالات</option>
              <option value="ACTIVE">نشط</option>
              <option value="FROZEN">مجمّد</option>
            </select>
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            {policy.loyaltyExpiryDays > 0 && (
              <Button size="sm" variant="secondary" leadingIcon={<TimerOff size={14} />} onClick={() => setConfirmExpire(true)}>تطبيق انتهاء الصلاحية</Button>
            )}
            <RestaurantExportBar
              title="حسابات الولاء" fileName="restaurant-loyalty"
              kpis={[{ label: 'الحسابات', value: accounts.length }, { label: 'إجمالي النقاط', value: totalPoints }, { label: 'قيمة الالتزام', value: liability.toFixed(2) }]}
              columns={[{ key: 'name', label: 'العميل' }, { key: 'phone', label: 'الهاتف' }, { key: 'tier', label: 'المستوى' },
                { key: 'points', label: 'الرصيد', type: 'number' }, { key: 'value', label: 'القيمة', type: 'number' }, { key: 'status', label: 'الحالة' }]}
              rows={shown.map((a) => ({
                name: a.customerName, phone: a.customerPhone ?? '', tier: TIER_LABEL[tierOf(a.pointsBalance, policy)],
                points: a.pointsBalance, value: (a.pointsBalance * policy.loyaltyRedeemValue).toFixed(2), status: a.isFrozen ? 'مجمّد' : 'نشط',
              }))}
            />
            <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-4 w-4" /></Button>
          </div>
        }
      />
      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Card><div className="text-[11px] text-muted">الحسابات النشطة</div><div className="text-xl font-extrabold">{activeCount}</div><div className="text-[10px] text-muted">مجمّد: {frozenCount}</div></Card>
        <Card><div className="text-[11px] text-muted">إجمالي النقاط</div><div className="text-xl font-extrabold text-primary">{totalPoints}</div></Card>
        <Card><div className="text-[11px] text-muted">قيمة النقاط (التزام)</div><div className="text-xl font-extrabold">{liability.toFixed(2)}</div></Card>
        <Card><div className="text-[11px] text-muted">ذهبي / فضي</div><div className="text-xl font-extrabold">{tierCounts.GOLD} / {tierCounts.SILVER}</div></Card>
        <Card><div className="text-[11px] text-muted">برونزي</div><div className="text-xl font-extrabold">{tierCounts.BRONZE}</div></Card>
      </div>

      {(() => {
        try {
          const econ = service.getProgramEconomics(policy.loyaltyRedeemValue);
          const integ = service.getIntegrityReport();
          const expiring = policy.loyaltyExpiryDays > 0 ? service.getExpiringSoon(policy.loyaltyExpiryDays, 7) : [];
          const birthdays = service.getBirthdayCustomers(7);
          const top = service.getTopCustomers(5);
          return (
            <Card className="space-y-2">
              <div className="text-sm"><b>اقتصاد البرنامج:</b> صادر {econ.earnedPoints} • مستبدل {econ.redeemedPoints} بقيمة {econ.redeemedValue.toFixed(2)} • منتهٍ {econ.expiredPoints} • التزام قائم {econ.liability.toFixed(2)} • تكلفة المستبدل من إيراد عملاء الولاء: {econ.costPctOfLoyaltyRevenue == null ? '—' : `${econ.costPctOfLoyaltyRevenue}%`}</div>
              <div className="text-sm">{integ.mismatches.length ? <span className="font-bold text-danger">سلامة الرصيد: ⛔ {integ.mismatches.length} حساب مخالف لدفتره (من {integ.checked}) — راجع السجل قبل أي تسوية.</span> : <span className="font-bold text-success">سلامة الرصيد: ✓ كل الأرصدة تطابق دفاترها ({integ.checked} حسابًا)</span>}</div>
              {expiring.length > 0 && <div className="text-sm text-warning"><b>تنتهي نقاطهم خلال 7 أيام (أبلغهم):</b> {expiring.slice(0, 8).map((e) => `${e.customerName}: ${e.points} نقطة`).join(' · ')}</div>}
              {birthdays.length > 0 && <div className="text-sm"><b>أعياد ميلاد قريبة (7 أيام):</b> {birthdays.map((b) => `${b.name} (بعد ${b.inDays} يوم)`).join(' · ')}</div>}
              <div className="text-xs text-muted">الأعلى رصيدًا: {top.byValue.map((t) => `${t.name} (${t.points})`).join(' · ')} — الأكثر استبدالًا: {top.byRedemption.map((t) => `${t.name} (${t.redeemedPoints})`).join(' · ') || 'لا شيء بعد'}</div>
            </Card>
          );
        } catch { return null; }
      })()}

      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1 text-sm font-extrabold"><Award className="h-4 w-4" />برنامج الولاء</h3>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setRules({ rate: policy.loyaltyPointsPerCurrency, value: policy.loyaltyRedeemValue })}>نسبة النقاط وقيمة النقطة</Button>
            <Button size="sm" variant="secondary" onClick={() => setTierForm({ name: '', minPoints: 0, earnMultiplier: 1 })}>إضافة مستوى</Button>
            <Button size="sm" variant="secondary" onClick={() => setRewardForm({ name: '', description: '', pointsCost: 100 })}>إنشاء مكافأة</Button>
            <Button size="sm" variant="secondary" leadingIcon={<Ticket size={14} />} onClick={() => navigate('/restaurant/coupons')}>إصدار كوبون</Button>
          </div>
        </div>
        <p className="mb-3 text-xs text-muted">كل {1} وحدة عملة = {policy.loyaltyPointsPerCurrency} نقطة · قيمة النقطة عند الاستبدال = {policy.loyaltyRedeemValue}</p>
        <div className="grid gap-4 md:grid-cols-2">
          <DataTable ariaLabel="مستويات الولاء" rows={tiers} rowKey={(t) => t.id} emptyTitle="لا توجد مستويات مخصصة (تُستخدم حدود برونزي/فضي/ذهبي من الإعدادات)" columns={[
            { key: 'n', header: 'المستوى', render: (t) => <span className={t.isActive ? 'font-bold' : 'text-muted line-through'}>{t.name}</span> },
            { key: 'm', header: 'من نقطة', align: 'end', render: (t) => t.minPoints },
            { key: 'x', header: 'معامل الكسب', align: 'end', render: (t) => `×${t.earnMultiplier}` },
            { key: 'a', header: '', render: (t) => (<div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setTierForm({ id: t.id, name: t.name, minPoints: t.minPoints, earnMultiplier: t.earnMultiplier })}>تعديل</Button>
              <Button size="sm" variant="ghost" onClick={() => guard(async () => await crm.setTierActive(t.id, !t.isActive), 'تم التحديث.')}>{t.isActive ? 'إيقاف' : 'تفعيل'}</Button></div>) },
          ]} />
          <DataTable ariaLabel="مكافآت الولاء" rows={rewards} rowKey={(r) => r.id} emptyTitle="لا توجد مكافآت" columns={[
            { key: 'n', header: 'المكافأة', render: (r) => <span className={r.isActive ? 'font-bold' : 'text-muted line-through'}>{r.name}</span> },
            { key: 'c', header: 'التكلفة (نقطة)', align: 'end', render: (r) => r.pointsCost },
            { key: 'a', header: '', render: (r) => (<div className="flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => setRewardForm({ id: r.id, name: r.name, description: r.description ?? '', pointsCost: r.pointsCost })}>تعديل</Button>
              <Button size="sm" variant="ghost" onClick={() => guard(async () => await crm.setRewardActive(r.id, !r.isActive), 'تم التحديث.')}>{r.isActive ? 'إيقاف' : 'تفعيل'}</Button></div>) },
          ]} />
        </div>
      </Card>

      <Modal open={!!rules} onClose={() => setRules(null)} title="قواعد النقاط" size="sm"
        footer={<><Button variant="secondary" onClick={() => setRules(null)}>إلغاء</Button><Button onClick={saveRules}>حفظ</Button></>}>
        {rules && (<div className="space-y-3">
          <FormField label="نقاط لكل وحدة عملة" required><input type="number" min={0} step="0.1" className="w-full rounded-lg border px-2 py-1.5" value={rules.rate} onChange={(e) => setRules({ ...rules, rate: Number(e.target.value) })} /></FormField>
          <FormField label="قيمة النقطة عند الاستبدال" required><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={rules.value} onChange={(e) => setRules({ ...rules, value: Number(e.target.value) })} /></FormField>
        </div>)}
      </Modal>
      <Modal open={!!tierForm} onClose={() => setTierForm(null)} title={tierForm?.id ? 'تعديل مستوى' : 'إضافة مستوى'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setTierForm(null)}>إلغاء</Button><Button onClick={saveTier}>حفظ</Button></>}>
        {tierForm && (<div className="space-y-3">
          <FormField label="اسم المستوى" required><input className="w-full rounded-lg border px-2 py-1.5" value={tierForm.name} onChange={(e) => setTierForm({ ...tierForm, name: e.target.value })} /></FormField>
          <FormField label="الحد الأدنى للنقاط" required><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={tierForm.minPoints} onChange={(e) => setTierForm({ ...tierForm, minPoints: Number(e.target.value) })} /></FormField>
          <FormField label="معامل كسب النقاط" required><input type="number" min={0.1} step="0.1" className="w-full rounded-lg border px-2 py-1.5" value={tierForm.earnMultiplier} onChange={(e) => setTierForm({ ...tierForm, earnMultiplier: Number(e.target.value) })} /></FormField>
        </div>)}
      </Modal>
      <Modal open={!!rewardForm} onClose={() => setRewardForm(null)} title={rewardForm?.id ? 'تعديل مكافأة' : 'إنشاء مكافأة'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setRewardForm(null)}>إلغاء</Button><Button onClick={saveReward}>حفظ</Button></>}>
        {rewardForm && (<div className="space-y-3">
          <FormField label="اسم المكافأة" required><input className="w-full rounded-lg border px-2 py-1.5" value={rewardForm.name} onChange={(e) => setRewardForm({ ...rewardForm, name: e.target.value })} /></FormField>
          <FormField label="الوصف"><input className="w-full rounded-lg border px-2 py-1.5" value={rewardForm.description} onChange={(e) => setRewardForm({ ...rewardForm, description: e.target.value })} /></FormField>
          <FormField label="تكلفة النقاط" required><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={rewardForm.pointsCost} onChange={(e) => setRewardForm({ ...rewardForm, pointsCost: Number(e.target.value) })} /></FormField>
        </div>)}
      </Modal>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card>
          <DataTable ariaLabel="حسابات الولاء" columns={columns} rows={shown} rowKey={(a) => a.id} emptyTitle="لا توجد حسابات ولاء" />
        </Card>
        <Card>
          <h3 className="mb-3 text-sm font-extrabold">{selected ? `سجل: ${selected.customerName}` : 'سجل المعاملات'}</h3>
          {selected ? (
            <>
            {canManage && (
              <div className="mb-3 rounded-lg border border-primary/20 bg-primary/5 p-3">
                <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h4 className="font-bold">عروض مبنية على مشتريات العميل</h4>
                    <p className="text-xs text-muted">تظهر الأصناف الأكثر شراءً لهذا العميل فقط. الكود مرتبط بحسابه وبالصنف، ويُقبل مرة واحدة عند التحصيل.</p>
                  </div>
                  <div className="flex gap-2">
                    <FormField label="الخصم %"><input type="number" min={1} max={100} className="w-20 rounded border px-2 py-1 text-xs" value={offerDiscountPct} onChange={(e) => setOfferDiscountPct(Number(e.target.value))} /></FormField>
                    <FormField label="الصلاحية بالأيام"><input type="number" min={1} max={90} className="w-24 rounded border px-2 py-1 text-xs" value={offerExpiryDays} onChange={(e) => setOfferExpiryDays(Number(e.target.value))} /></FormField>
                  </div>
                </div>
                <div className="space-y-1">
                  {offerCandidates.map((candidate) => (
                    <div key={candidate.productId} className="flex items-center justify-between gap-2 rounded bg-surface px-2 py-1.5 text-xs">
                      <span>{candidate.productName} — {candidate.quantity} مرة/وحدة عبر {candidate.orders} طلب</span>
                      <Button size="sm" variant="secondary" onClick={() => createPersonalOffer(candidate)}>إنشاء عرض {offerDiscountPct}%</Button>
                    </div>
                  ))}
                  {offerCandidates.length === 0 && <p className="text-xs text-muted">لا توجد أصناف مباعة مؤهلة لإنشاء عرض شخصي.</p>}
                </div>
                {personalOffers.length > 0 && (
                  <div className="mt-3 border-t pt-2">
                    <h5 className="mb-1 text-xs font-bold">العروض الصادرة</h5>
                    <div className="space-y-1">
                      {personalOffers.map((offer) => (
                        <div key={offer.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span>{offer.productName} · {offer.discountPct}% · ينتهي {new Date(offer.expiresAt).toLocaleDateString('ar-EG')}</span>
                          <span className="font-mono font-bold">{offer.code}</span>
                          <span>{offer.status === 'OFFERED' ? 'متاح' : offer.status === 'REDEEMED' ? 'مستخدم' : offer.status === 'EXPIRED' ? 'منتهي' : 'ملغى'}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className="mb-3 flex flex-wrap gap-2">
              {rewards.filter((r) => r.isActive).map((r) => (
                <Button key={r.id} size="sm" variant="secondary" disabled={selected.isFrozen || selected.pointsBalance < r.pointsCost} onClick={() => redeemFor(selected, r)}>استبدال: {r.name} ({r.pointsCost})</Button>
              ))}
            </div>
            <DataTable ariaLabel="سجل نقاط الولاء" columns={txCols} rows={transactions} rowKey={(t) => t.id} emptyTitle="لا توجد معاملات" />
            </>
          ) : (
            <p className="py-8 text-center text-xs text-muted">اختر حسابًا لعرض سجل النقاط.</p>
          )}
        </Card>
      </div>

      <ConfirmModal open={confirmExpire} title="انتهاء صلاحية النقاط"
        message={`ستُصفَّر أرصدة الحسابات النشطة التي لم تسجل أي حركة منذ ${policy.loyaltyExpiryDays} يومًا. لا يمكن التراجع تلقائيًا.`}
        confirmLabel="تطبيق" onConfirm={runExpiry} onClose={() => setConfirmExpire(false)} />

      <Modal open={!!pointsForm} onClose={() => setPointsForm(null)} title="تعديل النقاط" size="sm"
        footer={<><Button variant="secondary" onClick={() => setPointsForm(null)}>إلغاء</Button><Button onClick={applyPoints}>تطبيق</Button></>}>
        {pointsForm && (
          <div className="space-y-3">
            <FormField label="نوع الحركة" required>
              <select className="w-full rounded-lg border px-2 py-1.5" value={pointsForm.type} onChange={(e) => setPointsForm({ ...pointsForm, type: e.target.value as PointsForm['type'] })}>
                <option value="ADJUST">تعديل يدوي</option>
                <option value="EARN">إضافة (كسب)</option>
                <option value="REDEEM">خصم (استبدال)</option>
              </select>
            </FormField>
            <FormField label="عدد النقاط" required hint={`قيمة الاستبدال: ${(Math.abs(pointsForm.points) * policy.loyaltyRedeemValue).toFixed(2)}`}>
              <input type="number" className="w-full rounded-lg border px-2 py-1.5" value={pointsForm.points} onChange={(e) => setPointsForm({ ...pointsForm, points: Number(e.target.value) })} />
            </FormField>
            <FormField label="ملاحظات">
              <input className="w-full rounded-lg border px-2 py-1.5" value={pointsForm.notes} onChange={(e) => setPointsForm({ ...pointsForm, notes: e.target.value })} />
            </FormField>
            {pointsForm.type === 'ADJUST' && Math.abs(pointsForm.points) >= 5000 && (
              <FormField label="رقم اعتماد التعديل الكبير (إن طلبته السياسة)" hint="التعديلات ≥5000 نقطة تُرسل للاعتماد عند تفعيل سياسة الموافقات">
                <input className="w-full rounded-lg border px-2 py-1.5" value={pointsForm.approvalId} onChange={(e) => setPointsForm({ ...pointsForm, approvalId: e.target.value })} placeholder="apr_…" />
              </FormField>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};

export default RestaurantLoyaltyPage;
