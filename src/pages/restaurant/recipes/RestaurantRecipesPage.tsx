import React, { useEffect, useMemo, useState } from 'react';
import { ChefHat, Plus, Pencil, Trash2, AlertTriangle, Percent, Building2, History } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { RestaurantRecipeService, type BranchStandardRow, type FailedRecipeConsumption, type RestaurantRecipe, type RestaurantRecipeVersion } from '../../../services/domains/restaurant/RestaurantRecipeService';
import { RestaurantFoodCostService, type FoodCostReport, type FoodCostSettings } from '../../../services/domains/restaurant/RestaurantFoodCostService';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { ProductService } from '../../../services/domains/products/ProductService';
import type { RestaurantMenuItem } from '../../../services/domains/restaurant/types';
import type { Product } from '../../../types/products';
import { ConfirmModal } from '../shared/ConfirmModal';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { createRoutedRestaurantRecipeService } from '../../../services/domains/restaurant/restaurantRecipeWasteLanOps';
import { ApprovalRetryModal, extractApprovalId, isApprovalRequiredError } from '../shared/ApprovalRetryModal';
import { createRoutedRestaurantFoodCostService } from '../../../services/domains/restaurant/restaurantOpsLanOps';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

interface BranchOverrideForm {
  recipe: RestaurantRecipe; branchId: string;
  items: Array<{ productId: string; standardQuantity: number | null; quantity: string; removed: boolean }>;
}
interface SizePlanForm { sizeId: string; sizeName: string; multiplier: number; overrides: Record<string, string> }
interface RecipeForm {
  deductStock: boolean;
  sizePlans: SizePlanForm[];
  menuItemId: string; yieldQuantity: number; yieldUnit: string; notes: string; packagingCost: number;
  items: Array<{ productId: string; quantity: number; unit: string; notes: string; yieldPercent: number }>;
}
const emptyForm: RecipeForm = { deductStock: false, sizePlans: [], menuItemId: '', yieldQuantity: 1, yieldUnit: 'PIECE', notes: '', packagingCost: 0, items: [] };

export const RestaurantRecipesPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantRecipeService(), []);
  const foodCostService = useMemo(() => createRoutedRestaurantFoodCostService(), []);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; isCurrent: boolean }>>([]);
  const [standards, setStandards] = useState<BranchStandardRow[]>([]);
  const [branchForm, setBranchForm] = useState<BranchOverrideForm | null>(null);
  const [fcSettings, setFcSettings] = useState<FoodCostSettings | null>(null);
  const [foodCost, setFoodCost] = useState<FoodCostReport | null>(null);
  const menuService = useMemo(() => new RestaurantMenuService(), []);
  const productsService = useMemo(() => new ProductService(), []);
  const [loading, setLoading] = useState(true);
  const [pendingConfirm, setPendingConfirm] = useState<{ title: string; message: string; run: () => void } | null>(null);
  const [recipeSearch, setRecipeSearch] = useState('');
  const [marginFilter, setMarginFilter] = useState<'ALL' | 'LOW' | 'MID' | 'HIGH'>('ALL');
  const [recipes, setRecipes] = useState<RestaurantRecipe[]>([]);
  const [missing, setMissing] = useState<Array<{ menuItemId: string; productName: string; categoryName: string | null }>>([]);
  const [menuItems, setMenuItems] = useState<RestaurantMenuItem[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState<RecipeForm | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ name: string; versions: RestaurantRecipeVersion[] } | null>(null);
  const [failedDeductions, setFailedDeductions] = useState<FailedRecipeConsumption[]>([]);
  const [variance, setVariance] = useState<ReturnType<RestaurantRecipeService['getUsageVariance']>>([]);
  const [varDim, setVarDim] = useState<'product' | 'employee' | 'branch' | 'shift'>('product');
  const [varDimRows, setVarDimRows] = useState<Array<{ key: string; label: string; theoreticalValue: number; unexplainedValue: number; variancePct: number | null }>>([]);
  const [approvalRetry, setApprovalRetry] = useState<{ approvalId: string; message: string } | null>(null);

  useEffect(() => {
    if (varDim === 'product') { setVarDimRows([]); return; }
    try { setVarDimRows(service.getUsageVarianceByDimension(varDim, 30)); } catch { setVarDimRows([]); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [varDim]);

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      try { setRecipes(service.getRecipes()); } catch (e: any) { setRecipes([]); console.error('[restaurant-recipes] getRecipes failed', e); }
      try { setFailedDeductions(service.getFailedConsumptions()); } catch (e: any) { setFailedDeductions([]); console.error('[restaurant-recipes] getFailedConsumptions failed', e); }
      try { setVariance(service.getUsageVariance(30)); } catch { setVariance([]); }
      try { setFoodCost(foodCostService.getReport(30)); } catch { setFoodCost(null); }
      try { setBranches(menuService.getBranchOptions()); setStandards(service.getBranchStandards()); } catch { setStandards([]); }
      try { setMissing(service.getItemsWithoutRecipe()); } catch (e: any) { setMissing([]); console.error('[restaurant-recipes] getItemsWithoutRecipe failed', e); }
      try { setMenuItems(menuService.getMenuItems({ availableOnly: true })); } catch (e: any) { setMenuItems([]); console.error('[restaurant-menu] getMenuItems failed', e); }
      try { setProducts(productsService.getAllProducts()); } catch (e: any) { setProducts([]); console.error('[restaurant-recipes] getAllProducts failed', e); }
    } catch (e: any) {
      toast.error('تعذر تحميل الوصفات', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  /** One plan per size of the menu item, seeded from the saved plans (if any). */
  const plansFor = (menuItemId: string, saved: RestaurantRecipe['sizePlans'] = []): SizePlanForm[] => {
    const item = menuItems.find((m) => m.id === menuItemId);
    return (item?.sizes ?? []).map((z) => {
      const plan = saved.find((p) => p.sizeId === z.id);
      return {
        sizeId: z.id, sizeName: z.name, multiplier: plan?.multiplier ?? 1,
        overrides: Object.fromEntries((plan?.overrides ?? []).map((o) => [o.productId, String(o.quantity)])),
      };
    });
  };

  const openEdit = (recipe: RestaurantRecipe) => {
    setForm({
      deductStock: recipe.deductStock,
      sizePlans: plansFor(recipe.menuItemId, recipe.sizePlans),
      menuItemId: recipe.menuItemId, yieldQuantity: recipe.yieldQuantity, yieldUnit: recipe.yieldUnit,
      notes: recipe.notes ?? '', packagingCost: recipe.packagingCost ?? 0,
      items: recipe.baseItems.map((i) => ({ productId: i.productId, quantity: i.quantity, unit: i.unit ?? '', notes: i.notes ?? '', yieldPercent: i.yieldPercent ?? 100 })),
    });
  };

  const openNew = (menuItemId?: string) => {
    setForm({ ...emptyForm, menuItemId: menuItemId ?? '', items: [{ productId: '', quantity: 1, unit: '', notes: '', yieldPercent: 100 }] });
  };

  const doSave = async (approvalId?: string) => {
    if (!form) return;
    if (!form.menuItemId) { toast.error('اختر صنف المنيو'); return; }
    if (form.items.some((i) => !i.productId || !(i.quantity > 0))) { toast.error('أكمل بيانات المكونات'); return; }
    setBusy(true);
    try {
      const hasSizes = form.sizePlans.length > 0;
      await service.saveRecipe({
        menuItemId: form.menuItemId, yieldQuantity: form.yieldQuantity, yieldUnit: form.yieldUnit,
        notes: form.notes || undefined, deductStock: form.deductStock, packagingCost: form.packagingCost, approvalId,
        items: form.items.map((i) => ({ productId: i.productId, quantity: i.quantity, unit: i.unit || undefined, notes: i.notes || undefined, wastePercent: (i as { wastePercent?: number }).wastePercent, yieldPercent: i.yieldPercent })),
      });
      if (hasSizes) {
        const ingredientIds = new Set(form.items.map((i) => i.productId));
        await service.saveRecipeSizePlans(form.menuItemId, form.sizePlans.map((p) => ({
          sizeId: p.sizeId,
          multiplier: p.multiplier,
          overrides: Object.entries(p.overrides)
            .filter(([productId, v]) => v !== '' && ingredientIds.has(productId))
            .map(([productId, v]) => ({ productId, quantity: Number(v) })),
        })));
      }
      toast.success('تم حفظ الوصفة');
      setApprovalRetry(null);
      setForm(null); load();
    } catch (e: any) {
      if (isApprovalRequiredError(e?.message)) {
        setApprovalRetry({ approvalId: extractApprovalId(e.message), message: e.message });
      } else {
        toast.error('تعذر الحفظ', e?.message);
      }
    }
    finally { setBusy(false); }
  };

  const save = () => void doSave();

  /** Opens the branch customisation editor, seeded with the branch's current deviations. */
  const openBranchForm = (recipe: RestaurantRecipe, branchId: string) => {
    const overrides = service.getBranchRecipeOverrides(recipe.menuItemId, branchId);
    const items = recipe.baseItems.map((b) => {
      const o = overrides.find((x) => x.productId === b.productId);
      return { productId: b.productId, standardQuantity: b.quantity as number | null, quantity: String(o && !o.removed ? o.quantity : b.quantity), removed: !!o?.removed };
    });
    for (const o of overrides) {
      if (o.standardQuantity == null && !o.removed) items.push({ productId: o.productId, standardQuantity: null, quantity: String(o.quantity), removed: false });
    }
    setBranchForm({ recipe, branchId, items });
  };

  const saveBranchForm = async () => {
    if (!branchForm) return;
    setBusy(true);
    try {
      await service.saveBranchRecipeOverride(branchForm.recipe.menuItemId, branchForm.branchId, branchForm.items.map((i) => ({
        productId: i.productId, quantity: Number(i.quantity), removed: i.removed,
      })));
      toast.success('تم حفظ تخصيص الفرع');
      setBranchForm(null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const resetBranch = async (menuItemId: string, branchId: string) => {
    try {
      await service.resetBranchToStandard(menuItemId, branchId, { recipe: true, prices: true });
      toast.success('أُعيد الفرع إلى المعيار الموحد');
      setBranchForm(null); load();
    } catch (e: any) { toast.error('تعذر إعادة الفرع', e?.message); }
  };

  const shownRecipes = recipes.filter((r) => {
    if (recipeSearch.trim() && !r.productName.toLowerCase().includes(recipeSearch.trim().toLowerCase())) return false;
    if (marginFilter === 'LOW') return r.marginPercent < 30;
    if (marginFilter === 'MID') return r.marginPercent >= 30 && r.marginPercent < 60;
    if (marginFilter === 'HIGH') return r.marginPercent >= 60;
    return true;
  });

  const columns: DataTableColumn<RestaurantRecipe>[] = [
    { key: 'item', header: 'صنف المنيو', render: (r) => <span className="font-medium">{r.productName}</span> },
    { key: 'cat', header: 'الفئة', render: (r) => r.menuCategoryName ?? '—' },
    { key: 'components', header: 'المكونات', render: (r) => `${r.items.length} مكوّن` },
    { key: 'cost', header: 'تكلفة الحصة', render: (r) => currency.format(r.totalCost) },
    { key: 'price', header: 'سعر البيع', render: (r) => currency.format(r.sellingPrice) },
    {
      key: 'foodCost',
      header: 'Food Cost %',
      render: (r) => {
        const fc = r.sellingPrice > 0 ? (r.totalCost / r.sellingPrice) * 100 : 0;
        return (
          <span className={`font-semibold ${fc <= 30 ? 'text-success' : fc <= 40 ? 'text-warning' : 'text-danger'}`}>
            {fc.toFixed(1)}%
          </span>
        );
      },
    },
    { key: 'margin', header: 'الهامش', render: (r) => (
      <span className={`font-semibold ${r.marginPercent >= 60 ? 'text-success' : r.marginPercent >= 30 ? 'text-warning' : 'text-danger'}`}>
        {r.marginPercent.toFixed(0)}%
      </span>
    )},
    {
      key: 'actions', header: '', render: (r) => (
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" iconOnly title="عرض المكونات" leadingIcon={<ChefHat size={14} />} onClick={() => setExpanded(expanded === r.id ? null : r.id)} />
          {branches.length > 1 && <Button size="sm" variant="ghost" iconOnly title="تخصيص حسب الفرع" leadingIcon={<Building2 size={14} />} onClick={() => openBranchForm(r, branches.find((b) => !b.isCurrent)?.id ?? branches[0].id)} />}
          <Button size="sm" variant="ghost" iconOnly title="سجل الإصدارات والتكلفة" leadingIcon={<History size={14} />} onClick={() => { try { setHistory({ name: r.productName, versions: service.getVersionHistory(r.menuItemId) }); } catch (e: any) { toast.error(e?.message); } }} />
          <Button size="sm" variant="ghost" iconOnly title="تعديل" leadingIcon={<Pencil size={14} />} onClick={() => openEdit(r)} />
          <Button size="sm" variant="ghost" iconOnly title="حذف" leadingIcon={<Trash2 size={14} className="text-danger" />}
            onClick={() => setPendingConfirm({ title: 'حذف وصفة', message: `حذف وصفة «${r.productName}»؟`, run: async () => { try { await service.deleteRecipe(r.id); load(); } catch (e: any) { toast.error(e?.message); } } })} />
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="الوصفات (BOM)" description="مكونات كل صنف منيو وحساب التكلفة والهامش تلقائياً"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <input className="rounded-lg border px-2 py-1 text-xs" placeholder="بحث باسم الصنف" value={recipeSearch} onChange={(e) => setRecipeSearch(e.target.value)} />
            <select className="rounded-lg border px-2 py-1 text-xs" value={marginFilter} onChange={(e) => setMarginFilter(e.target.value as typeof marginFilter)}>
              <option value="ALL">كل الهوامش</option>
              <option value="LOW">أقل من 30%</option>
              <option value="MID">30% – 60%</option>
              <option value="HIGH">60% فأكثر</option>
            </select>
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="الوصفات وتكلفتها" fileName="restaurant-recipes"
              columns={[{ key: 'item', label: 'الصنف' }, { key: 'cat', label: 'الفئة' }, { key: 'components', label: 'المكونات', type: 'number' },
                { key: 'cost', label: 'التكلفة', type: 'number' }, { key: 'price', label: 'سعر البيع', type: 'number' }, { key: 'margin', label: 'الهامش %', type: 'number' }]}
              rows={shownRecipes.map((r) => ({ item: r.productName, cat: r.menuCategoryName ?? '', components: r.items.length, cost: r.totalCost,
                price: r.sellingPrice, margin: Number(r.marginPercent.toFixed(1)) }))}
            />
            <Button variant="secondary" onClick={() => { try { setFcSettings(foodCostService.getSettings()); } catch (e: any) { toast.error(e?.message); } }}>عتبات التكلفة</Button>
            <Button variant="primary" leadingIcon={<Plus size={16} />} onClick={() => openNew()}>وصفة جديدة</Button>
          </div>
        )} />
      <ConfirmModal open={!!pendingConfirm} title={pendingConfirm?.title ?? ''} message={pendingConfirm?.message ?? ''} confirmLabel="حذف"
        onConfirm={() => { const c = pendingConfirm; setPendingConfirm(null); c?.run(); }} onClose={() => setPendingConfirm(null)} />

      <ApprovalRetryModal
        open={!!approvalRetry}
        onClose={() => setApprovalRetry(null)}
        message={approvalRetry?.message}
        approvalId={approvalRetry?.approvalId ?? ''}
        onApprovalIdChange={(value) => setApprovalRetry((prev) => prev ? { ...prev, approvalId: value } : prev)}
        onRetry={() => { void doSave(approvalRetry?.approvalId || undefined); }}
        busy={busy}
      />


      {failedDeductions.length > 0 && (
        <Card className="border-danger-border bg-danger-soft p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-danger"><AlertTriangle size={16} /> {failedDeductions.length} خصم مكونات لم يُنفَّذ (غالبًا نقص رصيد)</div>
            <Button size="sm" variant="primary" onClick={async () => {
              try {
                const r = await routeCall('restaurantRecipes.retryFailedConsumptions', service, 'retryFailedConsumptions', []);
                if (r.stillFailed > 0) toast.warning('بعض الخصومات ما زالت متعثرة', `نُفّذ ${r.done} وتعثّر ${r.stillFailed}`);
                else toast.success(`تم خصم ${r.done} سطر`);
                load();
              } catch (e: any) { toast.error('تعذر إعادة المحاولة', e?.message); }
            }}>إعادة المحاولة</Button>
          </div>
          <ul className="mt-1 space-y-0.5 text-xs">
            {failedDeductions.slice(0, 6).map((f) => (
              <li key={f.id}>
                <b>{f.orderNumber ?? f.orderId}</b>
                {f.invoiceNumber ? ` · فاتورة ${f.invoiceNumber}` : ''}
                {f.invoiceStatus ? ` · الحالة ${f.invoiceStatus}` : ''}
                : {f.lines.map((l) => `${l.productName} ${Number(l.quantity.toFixed(3))}`).join('، ')} — {f.error}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {missing.length > 0 && (
        <Card className="border-warning-border bg-warning-soft p-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-warning"><AlertTriangle size={16} /> {missing.length} صنف بلا وصفة</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {missing.slice(0, 12).map((m) => (
              <button key={m.menuItemId} onClick={() => openNew(m.menuItemId)}
                className="rounded-full bg-white border border-warning-border px-2 py-0.5 text-xs hover:bg-warning-soft">
                {m.productName}
              </button>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-3 gap-3">
        <StatCard label="وصفات معرفة" value={recipes.length} icon={<ChefHat size={18} />} />
        <StatCard label="أصناف بلا وصفة" value={missing.length} icon={<AlertTriangle size={18} />} tone={missing.length ? 'warning' : 'default'} />
        <StatCard label="متوسط الهامش" value={`${recipes.length ? (recipes.reduce((s, r) => s + r.marginPercent, 0) / recipes.length).toFixed(0) : 0}%`} icon={<Percent size={18} />} />
      </div>

      {variance.some((v) => Math.abs(v.varianceQty) > 0) && (
        <Card className="p-4">
          <div className="mb-2 font-semibold">الاستهلاك الفعلي مقابل النظري (آخر 30 يوم)</div>
          <table className="w-full text-sm">
            <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">المكوّن</th><th>نظري (حسب المبيعات)</th><th>فعلي (صرف المخزون)</th><th>الفرق</th><th>%</th><th>قيمة الفرق</th></tr></thead>
            <tbody>
              {variance.slice(0, 15).map((v) => (
                <tr key={v.productId} className="border-t">
                  <td className="p-1.5">{v.productName}</td><td>{currency.format(v.theoreticalQty)}</td><td>{currency.format(v.actualQty)}</td>
                  <td className={v.varianceQty > 0 ? 'text-danger' : ''}>{currency.format(v.varianceQty)}</td>
                  <td>{v.variancePct == null ? '—' : `${currency.format(v.variancePct)}٪`}</td><td>{currency.format(v.varianceValue)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-muted">الفرق الموجب = صرف لا تفسره المبيعات (هالك، تلف، تفاوت حصص، صرف يدوي).</p>
        </Card>
      )}
      <Card className="p-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <span className="font-semibold">انحراف الاستهلاك حسب البُعد (آخر 30 يوم)</span>
          <select className="rounded-lg border px-2 py-1 text-xs" value={varDim} onChange={(e) => setVarDim(e.target.value as typeof varDim)} aria-label="بُعد تحليل الفروقات">
            <option value="product">حسب المنتج (أعلاه)</option>
            <option value="employee">حسب الموظف</option>
            <option value="branch">حسب الفرع</option>
            <option value="shift">حسب الوردية</option>
          </select>
        </div>
        {varDim === 'product' ? (
          <p className="text-xs text-muted">اختر الموظف أو الفرع أو الوردية لعرض الفروقات مجمعة بالقيمة حسب ذلك البُعد.</p>
        ) : varDimRows.length === 0 ? (
          <p className="text-xs text-muted">لا بيانات كافية لهذا البُعد في الفترة.</p>
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">{varDim === 'employee' ? 'الموظف' : varDim === 'branch' ? 'الفرع' : 'الوردية'}</th><th>قيمة نظري</th><th>غير مفسّر</th><th>% الانحراف</th></tr></thead>
            <tbody>
              {varDimRows.slice(0, 15).map((r) => (
                <tr key={r.key} className="border-t">
                  <td className="p-1.5">{r.label}</td>
                  <td>{currency.format(r.theoreticalValue)}</td>
                  <td className={r.unexplainedValue > 0 ? 'font-bold text-danger' : ''}>{currency.format(r.unexplainedValue)}</td>
                  <td>{r.variancePct == null ? '—' : `${r.variancePct}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {foodCost && (foodCost.changes.length > 0 || foodCost.lowMarginRecipes.length > 0) && (
        <Card className="p-4 space-y-3">
          <div className="font-semibold">ذكاء تكلفة الوجبات (آخر {foodCost.days} يوم)</div>
          {foodCost.lowMarginRecipes.length > 0 && (
            <div className="text-sm">
              <div className="mb-1 text-warning">وجبات هامشها أقل من {foodCost.settings.minMarginPct}%:</div>
              <ul className="list-disc pr-5">
                {foodCost.lowMarginRecipes.map((r) => (
                  <li key={r.recipeId}>{r.productName} — الهامش {currency.format(r.marginPct)}% (التكلفة {currency.format(r.totalCost)} من السعر {currency.format(r.sellingPrice)})</li>
                ))}
              </ul>
            </div>
          )}
          {foodCost.changes.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-right text-muted"><th className="py-1">المكوّن</th><th>التكلفة السابقة</th><th>التكلفة الحالية</th><th>التغير</th><th>الوصفات المتأثرة (الهامش قبل ← بعد)</th></tr></thead>
                <tbody>
                  {foodCost.changes.map((c) => (
                    <tr key={c.productId} className="border-t">
                      <td className="py-1 font-medium">{c.productName}</td>
                      <td>{currency.format(c.oldCost)}</td>
                      <td>{currency.format(c.newCost)}</td>
                      <td className={c.changePct > 0 ? 'text-danger' : 'text-success'}>{c.changePct > 0 ? '+' : ''}{currency.format(c.changePct)}%</td>
                      <td>{c.affectedRecipes.length === 0 ? '—' : c.affectedRecipes.map((a) => `${a.productName} (${currency.format(a.marginBeforePct)}% ← ${currency.format(a.marginAfterPct)}%)`).join('، ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {standards.some((r) => r.priceDeviationPct !== 0 || r.recipeOverrides > 0) && (
        <Card className="p-4">
          <div className="mb-2 font-semibold">المعيار الموحد مقابل الفروع</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-right text-muted"><th className="py-1">الصنف</th><th>الفرع</th><th>السعر القياسي</th><th>سعر الفرع</th><th>الانحراف</th><th>تخصيصات الوصفة</th><th>الهامش القياسي</th><th>هامش الفرع</th><th></th></tr></thead>
              <tbody>
                {standards.filter((r) => r.priceDeviationPct !== 0 || r.recipeOverrides > 0).map((r) => (
                  <tr key={`${r.menuItemId}|${r.branchId}`} className="border-t">
                    <td className="py-1 font-medium">{r.productName}</td>
                    <td>{r.branchName}</td>
                    <td>{currency.format(r.standardPrice)}</td>
                    <td>{currency.format(r.price)}</td>
                    <td className={r.priceDeviationPct === 0 ? '' : 'font-semibold text-warning'}>{r.priceDeviationPct > 0 ? '+' : ''}{currency.format(r.priceDeviationPct)}%</td>
                    <td>{r.recipeOverrides || '—'}</td>
                    <td>{currency.format(r.standardMarginPct)}%</td>
                    <td className={r.marginPct < r.standardMarginPct - 5 ? 'font-semibold text-danger' : ''}>{currency.format(r.marginPct)}%</td>
                    <td><Button size="sm" variant="ghost" onClick={() => setPendingConfirm({ title: 'إعادة إلى المعيار', message: `إعادة «${r.productName}» في فرع «${r.branchName}» إلى السعر والوصفة القياسيين؟`, run: () => resetBranch(r.menuItemId, r.branchId) })}>إعادة للمعيار</Button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="p-4">
        {loading ? <LoadingState /> : (
          <DataTable ariaLabel="وصفات المطعم" columns={columns} rows={shownRecipes} rowKey={(r) => r.id}
            isRowExpanded={(r) => expanded === r.id}
            renderExpandedRow={(r) => (
              <div className="p-3 text-sm">
                <table className="w-full">
                  <thead><tr className="text-[var(--cerami-muted)]"><th className="py-1 text-start">المكوّن</th><th className="py-1 text-start">الكمية</th><th className="py-1 text-start">تكلفة الوحدة</th><th className="py-1 text-start">إجمالي</th></tr></thead>
                  <tbody>
                    {r.items.map((i) => (
                      <tr key={i.id} className="border-t">
                        <td className="py-1">{i.productName} {i.productSku ? <span className="text-xs text-[var(--cerami-muted)]">({i.productSku})</span> : ''}</td>
                        <td className="py-1">{i.quantity} {i.unit ?? ''}</td>
                        <td className="py-1">{currency.format(i.unitCost)}</td>
                        <td className="py-1 font-semibold">{currency.format(i.lineCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {r.sizePlans.length > 0 && (
                  <div className="mt-4">
                    <h4 className="mb-1 font-semibold">الأحجام — الكميات والتكلفة والمخزون</h4>
                    <table className="w-full">
                      <thead><tr className="text-[var(--cerami-muted)]">
                        <th className="py-1 text-start">الحجم</th><th className="py-1 text-start">المكونات (كمية الحصة)</th><th className="py-1 text-start">التكلفة</th>
                        <th className="py-1 text-start">السعر</th><th className="py-1 text-start">الهامش</th><th className="py-1 text-start">يكفي المخزون لـ</th>
                      </tr></thead>
                      <tbody>
                        {r.sizePlans.map((p) => {
                          let servings: number | null = null;
                          try { servings = service.checkIngredientStock(r.menuItemId, p.sizeId, 1).servings; } catch { /* stock read is best-effort */ }
                          return (
                            <tr key={p.sizeId} className="border-t align-top">
                              <td className="py-1 font-medium">{p.sizeName}{p.multiplier !== 1 ? <span className="text-xs text-[var(--cerami-muted)]"> ×{p.multiplier}</span> : null}</td>
                              <td className="py-1 text-xs">{p.items.map((i) => `${i.productName} ${Number(i.quantity.toFixed(3))}${i.unit ? ` ${i.unit}` : ''}${i.overridden ? ' *' : ''}`).join(' · ')}</td>
                              <td className="py-1">{currency.format(p.totalCost)}</td>
                              <td className="py-1">{currency.format(p.price)}</td>
                              <td className={`py-1 font-semibold ${p.marginPercent >= 60 ? 'text-success' : p.marginPercent >= 30 ? 'text-warning' : 'text-danger'}`}>{p.marginPercent.toFixed(0)}%</td>
                              <td className={`py-1 ${servings != null && servings < 5 ? 'font-bold text-danger' : ''}`}>{servings == null ? '—' : `${servings} حصة`}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    <p className="mt-1 text-[11px] text-[var(--cerami-muted)]">* كمية محددة يدويًا لهذا الحجم. المخزون محسوب من أرصدة مخازن الفرع المتاحة بعد الحجز.</p>
                  </div>
                )}
              </div>
            )}
            emptyTitle="لا توجد وصفات" emptyDescription="أنشئ وصفة لربط مكونات المخزون بأصناف المنيو" />
        )}
      </Card>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.menuItemId ? 'تعديل وصفة' : 'وصفة جديدة'} size="xl"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={save}>حفظ الوصفة</Button></>}>
        {form && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <FormField label="صنف المنيو" required>
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.menuItemId} onChange={(e) => setForm({ ...form, menuItemId: e.target.value, sizePlans: plansFor(e.target.value) })}>
                  <option value="">اختر…</option>
                  {menuItems.map((m) => <option key={m.id} value={m.id}>{m.productName} — {currency.format(m.unitPrice)}</option>)}
                </select>
              </FormField>
              <FormField label="الكمية المنتجة"><input type="number" min={0.01} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={form.yieldQuantity} onChange={(e) => setForm({ ...form, yieldQuantity: Number(e.target.value) })} /></FormField>
              <FormField label="وحدة الإنتاج"><input className="w-full rounded-lg border px-2 py-1.5" value={form.yieldUnit} onChange={(e) => setForm({ ...form, yieldUnit: e.target.value })} placeholder="PIECE" /></FormField>
              <FormField label="تكلفة التعبئة للقطعة"><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={form.packagingCost} onChange={(e) => setForm({ ...form, packagingCost: Number(e.target.value) })} /></FormField>
            </div>
            <FormField label="ملاحظات"><input className="w-full rounded-lg border px-2 py-1.5" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></FormField>
            <label className="flex items-start gap-2 rounded-lg border p-2 text-sm">
              <input type="checkbox" className="mt-1" checked={form.deductStock} onChange={(e) => setForm({ ...form, deductStock: e.target.checked })} />
              <span>
                <b>خصم المكونات من المخزون عند الفوترة</b>
                <span className="block text-xs text-[var(--cerami-muted)]">
                  عند تحصيل الطلب تُخصم كميات المكونات (حسب الحجم المباع) من مخزن الطلب بسند صرف تلقائي وقيد تكلفة. متاح فقط للصنف من نوع «خدمة» وبدون BOM فعّال، حتى لا تُحتسب التكلفة مرتين.
                </span>
              </span>
            </label>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <h4 className="text-sm font-semibold">المكونات</h4>
                <div className="flex items-center gap-2">
                  <select
                    className="rounded-lg border px-2 py-1 text-xs"
                    value=""
                    onChange={(e) => {
                      const sub = recipes.find((r) => r.id === e.target.value);
                      if (!sub) return;
                      const factor = sub.yieldQuantity > 0 ? 1 / sub.yieldQuantity : 1;
                      const subItems = sub.items.map((si) => ({
                        productId: si.productId,
                        quantity: Math.round(si.quantity * factor * 1000) / 1000,
                        unit: si.unit ?? '',
                        notes: `وصفة فرعية: ${sub.productName}`,
                        yieldPercent: si.yieldPercent ?? 100,
                      }));
                      setForm({ ...form, items: [...form.items.filter((i) => i.productId), ...subItems] });
                      toast.success(`تم إدراج مكونات الوصفة الفرعية «${sub.productName}»`);
                    }}
                  >
                    <option value="">+ إدراج وصفة فرعية...</option>
                    {recipes
                      .filter((r) => r.menuItemId !== form.menuItemId && r.items.length > 0)
                      .map((r) => (
                        <option key={r.id} value={r.id}>{r.productName} ({r.items.length} مكوّن)</option>
                      ))}
                  </select>
                  <Button size="sm" variant="secondary" leadingIcon={<Plus size={13} />} onClick={() => setForm({ ...form, items: [...form.items, { productId: '', quantity: 1, unit: '', notes: '', yieldPercent: 100 }] })}>مكوّن</Button>
                </div>
              </div>
              <div className="space-y-2">
                {form.items.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-end">
                    <div className="col-span-4">
                      <FormField label="المنتج" visuallyHidden={idx > 0}>
                        <select className="w-full rounded-lg border px-2 py-1.5 text-sm" value={item.productId}
                          onChange={(e) => { const items = [...form.items]; items[idx] = { ...item, productId: e.target.value }; setForm({ ...form, items }); }}>
                          <option value="">اختر منتجاً…</option>
                          {products.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.id}>{p.name} {p.sku ? `(${p.sku})` : ''}</option>)}
                        </select>
                      </FormField>
                    </div>
                    <div className="col-span-2">
                      <FormField label="الكمية" visuallyHidden={idx > 0}>
                        <input type="number" min={0.001} step="0.001" className="w-full rounded-lg border px-2 py-1.5 text-sm" value={item.quantity}
                          onChange={(e) => { const items = [...form.items]; items[idx] = { ...item, quantity: Number(e.target.value) }; setForm({ ...form, items }); }} />
                      </FormField>
                    </div>
                    <div className="col-span-2">
                      <FormField label="الوحدة" visuallyHidden={idx > 0}>
                        <input className="w-full rounded-lg border px-2 py-1.5 text-sm" value={item.unit} placeholder="g / ml…"
                          onChange={(e) => { const items = [...form.items]; items[idx] = { ...item, unit: e.target.value }; setForm({ ...form, items }); }} />
                      </FormField>
                    </div>
                    <div className="col-span-1">
                      <FormField label="عائد الطهي %" visuallyHidden={idx > 0}>
                        <input type="number" min={1} max={300} step="0.1" title="عائد الطهي: المطهي ÷ الخام %" className="w-full rounded-lg border px-2 py-1.5 text-sm" value={item.yieldPercent}
                          onChange={(e) => { const items = [...form.items]; items[idx] = { ...item, yieldPercent: Number(e.target.value) }; setForm({ ...form, items }); }} />
                      </FormField>
                    </div>
                    <div className="col-span-2">
                      <FormField label="ملاحظة" visuallyHidden={idx > 0}>
                        <input className="w-full rounded-lg border px-2 py-1.5 text-sm" value={item.notes}
                          onChange={(e) => { const items = [...form.items]; items[idx] = { ...item, notes: e.target.value }; setForm({ ...form, items }); }} />
                      </FormField>
                    </div>
                    <div className="col-span-1">
                      <Button size="sm" variant="ghost" iconOnly leadingIcon={<Trash2 size={14} className="text-danger" />}
                        onClick={() => setForm({ ...form, items: form.items.filter((_, j) => j !== idx) })} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {form.sizePlans.length > 0 && (
              <div className="rounded-lg border p-3">
                <h4 className="mb-1 text-sm font-semibold">الكميات حسب الحجم</h4>
                <p className="mb-2 text-xs text-[var(--cerami-muted)]">
                  المعامل يضرب كل كميات الوصفة (صغير 0.75، كبير 1.5…). ويمكن تحديد كمية مكوّن بعينه للحجم، وهي تتفوق على المعامل (مثال: شوت الإسبريسو 1 للصغير و2 للكبير).
                </p>
                <div className="space-y-3">
                  {form.sizePlans.map((plan, pi) => {
                    const setPlan = (patch: Partial<SizePlanForm>) => setForm({ ...form, sizePlans: form.sizePlans.map((x, n) => (n === pi ? { ...x, ...patch } : x)) });
                    return (
                      <div key={plan.sizeId} className="rounded-lg bg-[var(--cerami-surface-2)] p-2">
                        <div className="mb-1 flex items-center gap-3 text-sm">
                          <b>{plan.sizeName}</b>
                          <label className="flex items-center gap-1 text-xs">المعامل
                            <input type="number" min={0.01} step="0.05" className="w-20 rounded border px-1 py-1" value={plan.multiplier}
                              onChange={(e) => setPlan({ multiplier: Number(e.target.value) })} />
                          </label>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {form.items.filter((i) => i.productId).map((i) => {
                            const name = products.find((p) => p.id === i.productId)?.name ?? i.productId;
                            return (
                              <label key={i.productId} className="flex items-center gap-1 rounded border bg-white px-2 py-1 text-xs">
                                {name}
                                <input type="number" min={0} step="0.001" className="w-20 rounded border px-1 py-0.5"
                                  placeholder={String(Number((i.quantity * plan.multiplier).toFixed(3)))}
                                  value={plan.overrides[i.productId] ?? ''}
                                  onChange={(e) => setPlan({ overrides: { ...plan.overrides, [i.productId]: e.target.value } })} />
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={!!branchForm} onClose={() => setBranchForm(null)} title={`تخصيص وصفة «${branchForm?.recipe.productName ?? ''}» حسب الفرع`} size="lg"
        footer={<>
          <Button variant="secondary" onClick={() => setBranchForm(null)}>إلغاء</Button>
          {branchForm && <Button variant="ghost" onClick={() => resetBranch(branchForm.recipe.menuItemId, branchForm.branchId)}>إعادة للمعيار</Button>}
          <Button variant="primary" loading={busy} onClick={saveBranchForm}>حفظ</Button>
        </>}>
        {branchForm && (
          <div className="space-y-3">
            <FormField label="الفرع">
              <select className="w-full rounded-lg border px-2 py-1.5" value={branchForm.branchId} onChange={(e) => openBranchForm(branchForm.recipe, e.target.value)}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </FormField>
            <p className="text-xs text-[var(--cerami-muted)]">الوصفة القياسية هي الأساس. غيّر الكمية أو استبعد مكوّناً أو أضف مكوّناً خاصاً بهذا الفرع؛ ما يطابق المعيار لا يُحفظ كتخصيص.</p>
            <div className="space-y-2">
              {branchForm.items.map((i, idx) => {
                const name = products.find((p) => p.id === i.productId)?.name ?? i.productId;
                const patch = (v: Partial<typeof i>) => setBranchForm({ ...branchForm, items: branchForm.items.map((x, n) => (n === idx ? { ...x, ...v } : x)) });
                return (
                  <div key={i.productId} className="grid grid-cols-12 items-center gap-2 text-sm">
                    <div className="col-span-5">{name}{i.standardQuantity == null && <span className="text-xs text-warning"> (خاص بالفرع)</span>}</div>
                    <div className="col-span-3 text-xs text-[var(--cerami-muted)]">{i.standardQuantity == null ? '—' : `القياسي ${Number(i.standardQuantity.toFixed(3))}`}</div>
                    <input type="number" min={0.001} step="0.001" disabled={i.removed} className="col-span-2 rounded-lg border px-2 py-1" value={i.quantity} onChange={(e) => patch({ quantity: e.target.value })} />
                    <label className="col-span-2 flex items-center gap-1 text-xs"><input type="checkbox" checked={i.removed} onChange={(e) => patch({ removed: e.target.checked })} />استبعاد</label>
                  </div>
                );
              })}
            </div>
            <select className="rounded-lg border px-2 py-1 text-xs" value="" onChange={(e) => {
              if (!e.target.value || branchForm.items.some((x) => x.productId === e.target.value)) return;
              setBranchForm({ ...branchForm, items: [...branchForm.items, { productId: e.target.value, standardQuantity: null, quantity: '1', removed: false }] });
            }}>
              <option value="">+ إضافة مكوّن خاص بالفرع…</option>
              {products.filter((p) => p.isActive).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
        )}
      </Modal>

      <Modal open={!!history} onClose={() => setHistory(null)} title={`سجل إصدارات وصفة «${history?.name ?? ''}»`} size="lg"
        footer={<Button variant="secondary" onClick={() => setHistory(null)}>إغلاق</Button>}>
        {history && (history.versions.length === 0 ? <div className="text-sm text-muted">لا توجد إصدارات مسجلة بعد؛ يبدأ التسجيل من أول حفظ للوصفة.</div> : (
          <div className="space-y-3">
            {history.versions.map((v) => (
              <div key={v.id} className="rounded-lg border p-3 text-sm">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <b>الإصدار {v.versionNo}</b>
                  <span className="text-xs text-muted">{new Date(v.createdAt).toLocaleString('ar-EG')}{v.changedByName ? ` · ${v.changedByName}` : ''}</span>
                </div>
                <div className="mb-1">
                  تكلفة الوحدة: <b>{v.totalCost.toFixed(2)}</b>
                  {v.costDelta != null && v.costDelta !== 0 && <span className={v.costDelta > 0 ? 'mr-2 text-danger' : 'mr-2 text-success'}>{v.costDelta > 0 ? '▲' : '▼'} {Math.abs(v.costDelta).toFixed(2)}</span>}
                  <span className="mr-3 text-xs text-muted">سعر البيع وقتها: {v.sellingPrice.toFixed(2)}</span>
                </div>
                {v.changeNote && <div className="mb-1 text-xs text-muted">{v.changeNote}</div>}
                <div className="text-xs">{v.items.map((i) => `${i.productName} ×${i.quantity}${i.unit ? ' ' + i.unit : ''}`).join(' · ')}</div>
                <div className="mt-2">
                  <Button size="sm" variant="secondary" onClick={() => setPendingConfirm({
                    title: 'استعادة إصدار الوصفة',
                    message: `استعادة مكونات وتكلفة الإصدار ${v.versionNo} كإصدار جديد؟ لن تتغير الإصدارات السابقة ولن تتأثر الطلبات التاريخية.`,
                    run: async () => {
                      try {
                        await service.restoreRecipeVersion(v.id);
                        toast.success('تمت استعادة الإصدار كنسخة جديدة');
                        setHistory(null);
                        load();
                      } catch (e: any) { toast.error('تعذرت الاستعادة', e?.message); }
                    },
                  })}>استعادة هذا الإصدار</Button>
                </div>
              </div>
            ))}
          </div>
        ))}
      </Modal>

      <Modal open={!!fcSettings} onClose={() => setFcSettings(null)} title="عتبات تكلفة الوجبات" size="md"
        footer={<><Button variant="secondary" onClick={() => setFcSettings(null)}>إلغاء</Button><Button variant="primary" onClick={async () => {
          if (!fcSettings) return;
          try { await foodCostService.setSettings(fcSettings); toast.success('تم حفظ العتبات'); setFcSettings(null); load(); }
          catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
        }}>حفظ</Button></>}>
        {fcSettings && (
          <div className="space-y-3">
            <FormField label="الحد الأدنى لهامش الوجبة (%)">
              <input type="number" min={0} max={100} step={1} className="w-full rounded-lg border px-3 py-2" value={fcSettings.minMarginPct}
                onChange={(e) => setFcSettings({ ...fcSettings, minMarginPct: Number(e.target.value) })} />
            </FormField>
            <FormField label="ارتفاع تكلفة المكوّن المنبّه (%)">
              <input type="number" min={0} step={1} className="w-full rounded-lg border px-3 py-2" value={fcSettings.ingredientRisePct}
                onChange={(e) => setFcSettings({ ...fcSettings, ingredientRisePct: Number(e.target.value) })} />
            </FormField>
            <p className="text-xs text-[var(--cerami-muted)]">وجبة هامشها أقل من الحد الأول، أو مكوّن ارتفعت تكلفته بالنسبة الثانية خلال 7 أيام، يظهران في مركز التنبيهات.</p>
          </div>
        )}
      </Modal>
    </div>
  );
};
