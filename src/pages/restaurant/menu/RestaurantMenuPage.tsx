import React, { useEffect, useMemo, useState } from 'react';
import { DAY_LABELS, normalizeTimePriceRule, applyTimePricing, type RestaurantTimePriceRule } from '../../../services/domains/restaurant/timePricing';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { restaurantSettingsRouted } from '../../../services/domains/restaurant/restaurantSettingsRouted';
import { Upload, Plus, Pencil, Trash2, EyeOff, Eye, Copy, ArrowUp, ArrowDown, Percent, UtensilsCrossed, History, Layers, ArrowLeftRight, MonitorSmartphone, GripVertical, CheckCircle2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import {
  restaurantSettingsService,
  RESTAURANT_MULTI_MENUS_DEFAULTS,
  type RestaurantMultiMenuConfig,
} from '../../../services/domains/restaurant/RestaurantSettingsService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { UnitsService, type UnitOfMeasure } from '../../../services/domains/products/UnitsService';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { CategoryService, type CategoryWithCount } from '../../../services/domains/products/CategoryService';
import { BrandService, type BrandWithCount } from '../../../services/domains/products/BrandService';
import { RestaurantRecipeService, type RestaurantRecipe } from '../../../services/domains/restaurant/RestaurantRecipeService';
import { RestaurantProductBuilderService, type RestaurantProductBuilderInput } from '../../../services/domains/restaurant/RestaurantProductBuilderService';
import type { RestaurantMenuCategory, RestaurantMenuItem, RestaurantModifierGroup, RestaurantServiceMode, RestaurantStation } from '../../../services/domains/restaurant/types';
import type { Product } from '../../../types/products';
import { MenuImportModal } from './MenuImportModal';
import { PriceListsModal } from './PriceListsModal';
import { ConfirmModal } from '../shared/ConfirmModal';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { RestaurantProductBuilderModal } from './RestaurantProductBuilderModal';
import { createRoutedRestaurantMenuService, createRoutedRestaurantProductBuilderService } from '../../../services/domains/restaurant/restaurantMenuLanOps';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

interface SizeForm { id?: string; name: string; price: number; sku: string; volumeMl: number | ''; isAvailable: boolean; isDefault: boolean }
interface ItemForm {
  sizes: SizeForm[];
  ownerBranchId: string; branchIds: string[];
  /** Branch price overrides keyed `${slot}|${branchId}` where slot = 'base' or the size index; '' = use base. */
  branchPrices: Record<string, string>;
  id?: string; productId: string; menuCategoryId: string; unitPrice: number;
  description: string; descriptionEn: string; spiceLevel: number | '' ; isFeatured: boolean;
  isAvailable: boolean; isHidden: boolean; stationId: string;
  imagePath: string; allergens: string; sortOrder: number; modifierGroupIds: string[];
}
const emptyItem: ItemForm = {
  productId: '', menuCategoryId: '', unitPrice: 0, description: '', descriptionEn: '', spiceLevel: '',
  isFeatured: false, isAvailable: true, isHidden: false, stationId: '',
  imagePath: '', allergens: '', sortOrder: 0, modifierGroupIds: [], sizes: [], ownerBranchId: '', branchIds: [], branchPrices: {},
};
const catInput = (c: RestaurantMenuCategory, patch: { sortOrder?: number; isActive?: boolean } = {}) => ({
  id: c.id, name: c.name, nameEn: c.nameEn ?? undefined, icon: c.icon ?? undefined,
  availableFrom: c.availableFrom ?? undefined, availableUntil: c.availableUntil ?? undefined,
  sortOrder: patch.sortOrder ?? c.sortOrder, isActive: patch.isActive ?? c.isActive,
});

interface CategoryForm { allBranches: boolean; ownerBranchId: string; branchIds: string[]; id?: string; name: string; nameEn: string; sortOrder: number; isActive: boolean; icon?: string; availableFrom?: string; availableUntil?: string }
const emptyCategory: CategoryForm = { allBranches: true, ownerBranchId: '', branchIds: [], name: '', nameEn: '', sortOrder: 0, isActive: true };

export const RestaurantMenuPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantMenuService(), []);
  const productsService = useMemo(() => new ProductService(), []);
  const recipeService = useMemo(() => new RestaurantRecipeService(), []);
  const unitsService = useMemo(() => new UnitsService(), []);
  const inventoryService = useMemo(() => new InventoryService(), []);
  const productBuilderService = useMemo(() => createRoutedRestaurantProductBuilderService(), []);
  const categoryService = useMemo(() => new CategoryService(), []);
  const brandService = useMemo(() => new BrandService(), []);
  const [tab, setTab] = useState<'items' | 'categories'>('items');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<RestaurantMenuItem[]>([]);
  const [categories, setCategories] = useState<RestaurantMenuCategory[]>([]);
  const [stations, setStations] = useState<RestaurantStation[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [itemForm, setItemForm] = useState<ItemForm | null>(null);
  const [builder, setBuilder] = useState<{
    key: string;
    item: RestaurantMenuItem | null;
    product: Product | null;
    recipe: RestaurantRecipe | null;
    units: UnitOfMeasure[];
    productCategories: CategoryWithCount[];
    brands: BrandWithCount[];
    warehouses: Array<{ id: string; name: string; isDefault: boolean }>;
    stockRows: Array<{
      warehouseId: string; warehouseName: string; productId: string;
      quantity: number; reserved: number; available: number; baseUnit: string; customUnit: string;
    }>;
    priceLists: ReturnType<RestaurantMenuService['listPriceLists']>;
    priceListPrices: Record<string, string>;
  } | null>(null);
  const [catForm, setCatForm] = useState<CategoryForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{ title: string; message: string; run: () => void } | null>(null);
  const [catFilter, setCatFilter] = useState('');
  const [availFilter, setAvailFilter] = useState<'ALL' | 'AVAILABLE' | 'UNAVAILABLE' | 'HIDDEN'>('ALL');
  const [search, setSearch] = useState('');
  const [groups, setGroups] = useState<RestaurantModifierGroup[]>([]);
  const [branches, setBranches] = useState<Array<{ id: string; name: string; isCurrent: boolean }>>([]);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [priceListsOpen, setPriceListsOpen] = useState(false);
  const [pricingRulesOpen, setPricingRulesOpen] = useState(false);
  const [timeRules, setTimeRules] = useState<RestaurantTimePriceRule[]>(() => {
    try { return restaurantSettingsService.getTimePriceRules(); } catch { return []; }
  });
  const [multiMenus, setMultiMenus] = useState<RestaurantMultiMenuConfig[]>(() => {
    try {
      return restaurantSettingsService.getMultiMenus();
    } catch { return RESTAURANT_MULTI_MENUS_DEFAULTS; }
  });
  const [bulkMode, setBulkMode] = useState<'percent' | 'amount'>('percent');
  const [bulkValue, setBulkValue] = useState('');
  const canManageMenu = usePermission()('restaurant.menu.manage');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewChannel, setPreviewChannel] = useState<'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'QR' | 'COUNTER'>('DINE_IN');
  const [previewBranchId, setPreviewBranchId] = useState('');
  const [previewPriceMap, setPreviewPriceMap] = useState<Record<string, number>>({});
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState<Array<{ id: string; label: string; createdAt: string; createdByName: string | null; itemsCount: number }>>([]);
  const [newVersionLabel, setNewVersionLabel] = useState('');
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareRows, setCompareRows] = useState<Array<{ menuItemId: string; productName: string; prices: Array<{ branchId: string; branchName: string; price: number }>; minPrice: number; maxPrice: number; diffPct: number }>>([]);
  const [historyItem, setHistoryItem] = useState<RestaurantMenuItem | null>(null);
  const [historyEntries, setHistoryEntries] = useState<Array<{ id: string; action: string; userName: string; createdAt: string; oldValues: Record<string, unknown> | null; newValues: Record<string, unknown> | null }>>([]);
  const [dragCatId, setDragCatId] = useState<string | null>(null);

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      setItems(service.getMenuItems({ includeHidden: true }));
      setCategories(service.getCategories());
      setStations(service.getStations());
      setGroups(service.getModifierGroups());
      setBranches(service.getBranchOptions());
      setProducts(productsService.getAllProducts());
    } catch (e: any) {
      toast.error('تعذر تحميل المنيو', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
    if (canManageMenu) {
      void service.refreshStockAvailability()
        .then((r) => { if (r.hidden > 0 || r.restored > 0) load(true); })
        .catch(() => { /* auto-availability is best-effort on open */ });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const openPreview = () => {
    setPreviewBranchId(currentBranchId);
    setPreviewOpen(true);
  };

  useEffect(() => {
    if (!previewOpen || !previewBranchId) return;
    const mapped = previewChannel === 'QR' ? 'DINE_IN' : previewChannel === 'COUNTER' ? 'TAKEAWAY' : previewChannel;
    try {
      setPreviewPriceMap(service.resolveEffectivePriceMap(previewBranchId, mapped as 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'COUNTER'));
    } catch { setPreviewPriceMap({}); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewOpen, previewChannel, previewBranchId]);

  const openVersions = () => {
    try { setVersions(service.listMenuVersions()); } catch (e: any) { toast.error(e?.message); return; }
    setVersionsOpen(true);
  };

  const createVersion = async () => {
    try {
      await service.createMenuVersion(newVersionLabel.trim() || undefined);
      toast.success('تم حفظ نسخة المنيو');
      setNewVersionLabel('');
      setVersions(service.listMenuVersions());
    } catch (e: any) { toast.error('تعذر حفظ النسخة', e?.message); }
  };

  const restoreVersion = async (id: string, label: string) => {
    if (!window.confirm(`استعادة نسخة «${label}»؟ ستُستبدل بيانات المنيو الحالية بها (لن تُحذف الطلبات التاريخية).`)) return;
    try {
      const r = await service.restoreMenuVersion(id);
      toast.success(`تمت استعادة النسخة — حُدّث ${r.restoredItems} صنفاً وأُخفي ${r.hiddenItems}`);
      setVersionsOpen(false);
      load();
    } catch (e: any) { toast.error('تعذر الاستعادة', e?.message); }
  };

  const openCompare = () => {
    try { setCompareRows(service.getBranchPriceComparison()); } catch (e: any) { toast.error(e?.message); return; }
    setCompareOpen(true);
  };

  const openItemHistory = (item: RestaurantMenuItem) => {
    try {
      setHistoryEntries(service.getMenuItemHistory(item.id));
      setHistoryItem(item);
    } catch (e: any) { toast.error('تعذر تحميل سجل الصنف', e?.message); }
  };

  const filtered = items.filter((i) => {
    if (search && !i.productName.includes(search) && !(i.productSku ?? '').includes(search)) return false;
    if (catFilter && (i.menuCategoryId ?? '') !== catFilter) return false;
    if (availFilter === 'AVAILABLE') return i.isAvailable && !i.isHidden;
    if (availFilter === 'UNAVAILABLE') return !i.isAvailable;
    if (availFilter === 'HIDDEN') return i.isHidden;
    return true;
  });

  const costOf = (productId: string) => Number(products.find((p) => p.id === productId)?.costPrice ?? 0);
  const currentBranchId = branches.find((b) => b.isCurrent)?.id ?? '';
  const branchLabel = (ids: string[]) => {
    if (branches.length > 1 && ids.length >= branches.length) return 'كل الفروع';
    return ids.map((id) => branches.find((b) => b.id === id)?.name ?? '—').join('، ') || '—';
  };
  const itemCount = (catId: string) => items.filter((i) => i.menuCategoryId === catId).length;

  const openBuilder = (item: RestaurantMenuItem | null = null) => {
    try {
      const product = item ? productsService.getProductById(item.productId) : null;
      if (item && !product) throw new Error('المنتج المرتبط بالصنف غير موجود أو لا يمكن الوصول إليه.');
      const ownerBranchId = item?.branchId ?? currentBranchId;
      const priceLists = service.listPriceLists(ownerBranchId);
      const priceListPrices: Record<string, string> = {};
      if (product) {
        for (const list of priceLists) {
          const row = service.listPriceListItems(list.id).find((entry) => entry.productId === product.id);
          if (row) priceListPrices[list.id] = String(row.price);
        }
      }
      setBuilder({
        key: `${item?.id ?? 'new'}-${Date.now()}`,
        item,
        product,
        recipe: item ? recipeService.getRecipeForMenuItem(item.id) : null,
        units: unitsService.getUnits(false),
        productCategories: categoryService.getAllCategories(),
        brands: brandService.getAllBrands(),
        warehouses: inventoryService.getAllWarehouses().map(({ id, name, isDefault }) => ({ id, name, isDefault })),
        stockRows: inventoryService.getWarehouseStock().map((row) => ({
          warehouseId: row.warehouseId,
          warehouseName: row.warehouseName ?? '',
          productId: row.productId,
          quantity: row.quantityM2,
          reserved: row.reservedM2,
          available: row.availableM2,
          baseUnit: row.baseUnit,
          customUnit: row.customUnit,
        })),
        priceLists,
        priceListPrices,
      });
    } catch (error) {
      toast.error('تعذر فتح منشئ المنتج', error instanceof Error ? error.message : String(error));
    }
  };

  const saveBuilder = async (input: RestaurantProductBuilderInput) => {
    await productBuilderService.save(input);
    toast.success(input.menu.publicationStatus === 'DRAFT'
      ? 'تم حفظ مسودة المنتج'
      : 'تم حفظ المنتج والمنيو والوصفة والإضافات ونشرها');
    setBuilder(null);
    load();
  };

  const saveItem = async (andNew = false) => {
    if (!itemForm) return;
    if (!itemForm.productId) { toast.error('اختر المنتج'); return; }
    setBusy(true);
    try {
      const saved = await service.saveMenuItem({
        id: itemForm.id, productId: itemForm.productId,
        menuCategoryId: itemForm.menuCategoryId || null,
        unitPrice: itemForm.unitPrice, description: itemForm.description || undefined, descriptionEn: itemForm.descriptionEn || undefined,
        spiceLevel: itemForm.spiceLevel === '' ? null : Number(itemForm.spiceLevel),
        isFeatured: itemForm.isFeatured,
        stationId: itemForm.stationId || null,
        imagePath: itemForm.imagePath, allergens: itemForm.allergens, sortOrder: itemForm.sortOrder,
        modifierGroupIds: itemForm.modifierGroupIds,
      });
      await service.setMenuItemBranches(saved.id, itemForm.branchIds);
      const savedSizes = await service.saveMenuItemSizes(saved.id, itemForm.sizes.map((z) => ({
        id: z.id, name: z.name, price: z.price, sku: z.sku, volumeMl: z.volumeMl === '' ? null : Number(z.volumeMl),
        isAvailable: z.isAvailable, isDefault: z.isDefault,
      })));
      // Per-branch prices: sizes keep their order, so the form's size index maps to the saved size id.
      const visible = new Set([itemForm.ownerBranchId || currentBranchId, ...itemForm.branchIds]);
      const overrides: Array<{ branchId: string; sizeId: string | null; price: number | null }> = [];
      Object.entries(itemForm.branchPrices).forEach(([key, raw]) => {
        const [slot, branchId] = key.split('|');
        if (raw === '' || !visible.has(branchId)) return;
        const sizeId = slot === 'base' ? null : (savedSizes[Number(slot)]?.id ?? null);
        if (slot !== 'base' && !sizeId) return;
        if (slot === 'base' && savedSizes.length > 0) return;
        overrides.push({ branchId, sizeId, price: Number(raw) });
      });
      await service.saveMenuItemBranchPrices(saved.id, overrides);
      await service.setMenuItemAvailability(saved.id, itemForm.isAvailable);
      await service.setMenuItemHidden(saved.id, itemForm.isHidden);
      toast.success('تم حفظ الصنف');
      setItemForm(andNew ? { ...emptyItem, menuCategoryId: itemForm.menuCategoryId } : null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const applyBulk = async () => {
    const v = Number(bulkValue);
    if (!Number.isFinite(v) || v === 0) { toast.error('أدخل قيمة صحيحة'); return; }
    try {
      const n = await service.bulkUpdatePrices(filtered.map((i) => i.id), bulkMode === 'percent' ? { percent: v } : { amount: v });
      toast.success(`تم تعديل أسعار ${n} صنف`);
      setBulkOpen(false); setBulkValue(''); load();
    } catch (e: any) { toast.error('تعذر التعديل', e?.message); }
  };

  const moveCategory = async (c: RestaurantMenuCategory, dir: -1 | 1) => {
    const sorted = [...categories].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    const idx = sorted.findIndex((x) => x.id === c.id);
    const other = sorted[idx + dir];
    if (!other) return;
    try {
      // Re-number the whole list so ties never block reordering.
      const next = [...sorted];
      next[idx] = other; next[idx + dir] = c;
      for (const [n, cat] of next.entries()) { if (cat.sortOrder !== n + 1) await service.saveCategory(catInput(cat, { sortOrder: n + 1 })); }
      load(true);
    } catch (e: any) { toast.error('تعذر الترتيب', e?.message); }
  };

  const saveCategory = async () => {
    if (!catForm) return;
    setBusy(true);
    try {
      const saved = await service.saveCategory({
        id: catForm.id, name: catForm.name, nameEn: catForm.nameEn, sortOrder: catForm.sortOrder, isActive: catForm.isActive,
        icon: catForm.icon, availableFrom: catForm.availableFrom, availableUntil: catForm.availableUntil,
        // a new category with an explicit branch list is owned by the current branch; "all branches" has no owner
        branchId: catForm.id || branches.length <= 1 ? undefined : (catForm.allBranches ? null : (catForm.ownerBranchId || currentBranchId)),
      });
      if (branches.length > 1) {
        await service.setCategoryBranches(saved.id, catForm.allBranches ? { allBranches: true } : { allBranches: false, branchIds: catForm.branchIds });
      }
      toast.success('تم حفظ الفئة');
      setCatForm(null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const itemColumns: DataTableColumn<RestaurantMenuItem>[] = [
    { key: 'img', header: '', render: (i) => i.imagePath
      ? <img src={i.imagePath} alt="" className="h-9 w-9 rounded object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
      : <span className="flex h-9 w-9 items-center justify-center rounded bg-surface-muted text-muted"><UtensilsCrossed size={14} /></span> },
    { key: 'name', header: 'الصنف', render: (i) => <span className="font-medium">{i.productName}</span> },
    { key: 'sku', header: 'SKU', render: (i) => i.productSku ?? '—' },
    { key: 'cat', header: 'الفئة', render: (i) => i.categoryName ?? '—' },
    { key: 'station', header: 'المحطة', render: (i) => i.stationName ?? '—' },
    { key: 'branches', header: 'الفروع', render: (i) => branchLabel(i.visibleBranchIds) },
    { key: 'price', header: 'السعر', render: (i) => i.sizes.length > 0
      ? <span title={i.sizes.map((z) => `${z.name}: ${currency.format(z.price)}`).join(' — ')}>{currency.format(Math.min(...i.sizes.map((z) => z.price)))}+ <span className="text-xs text-muted">({i.sizes.length} أحجام)</span></span>
      : currency.format(i.unitPrice) },
    { key: 'cost', header: 'التكلفة', render: (i) => currency.format(costOf(i.productId)) },
    { key: 'margin', header: 'الهامش', render: (i) => {
      if (!i.unitPrice) return '—';
      const refPrice = i.sizes.length > 0 ? Math.min(...i.sizes.map((z) => z.price)) : i.unitPrice;
      const m = ((refPrice - costOf(i.productId)) / (refPrice || 1)) * 100;
      return <span className={m < 30 ? 'text-danger' : 'text-success'}>{m.toFixed(0)}%</span>;
    } },
    { key: 'flags', header: 'الحالة', render: (i) => (
      <div className="flex gap-1">
        {i.publicationStatus === 'DRAFT' && <span className="rounded bg-warning-soft px-1.5 text-xs text-warning">مسودة</span>}
        {!i.isAvailable && <span className="rounded bg-danger-soft px-1.5 text-xs text-danger">غير متاح</span>}
        {i.isHidden && <span className="rounded bg-surface-muted px-1.5 text-xs">مخفي</span>}
        {i.isFeatured && <span className="rounded bg-warning-soft px-1.5 text-xs text-warning">مميز</span>}
        {i.publicationStatus !== 'DRAFT' && i.isAvailable && !i.isHidden && <span className="rounded bg-success-soft px-1.5 text-xs text-success">متاح</span>}
    </div>
    )},
    {
      key: 'actions', header: '', render: (i) => (
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" iconOnly title="تعديل" leadingIcon={<Pencil size={14} />}
            onClick={() => openBuilder(i)} />
          <Button size="sm" variant="ghost" iconOnly title={i.publicationStatus === 'DRAFT' ? 'نشر الصنف' : 'تحويل لمسودة'} leadingIcon={<CheckCircle2 size={14} className={i.publicationStatus === 'DRAFT' ? 'text-warning' : 'text-success'} />}
            onClick={async () => { try { await service.setMenuItemPublicationStatus(i.id, i.publicationStatus === 'DRAFT' ? 'PUBLISHED' : 'DRAFT'); load(); } catch (e: any) { toast.error(e?.message); } }} />
          <Button size="sm" variant="ghost" iconOnly title="تقديم في الترتيب" leadingIcon={<ArrowUp size={14} />}
            onClick={async () => { try { await service.moveMenuItem(i.id, -1); load(true); } catch (e: any) { toast.error(e?.message); } }} />
          <Button size="sm" variant="ghost" iconOnly title="تأخير في الترتيب" leadingIcon={<ArrowDown size={14} />}
            onClick={async () => { try { await service.moveMenuItem(i.id, 1); load(true); } catch (e: any) { toast.error(e?.message); } }} />
          <Button size="sm" variant="ghost" iconOnly title="سجل تغييرات الصنف" leadingIcon={<History size={14} />} onClick={() => openItemHistory(i)} />
          <Button size="sm" variant="ghost" iconOnly title="نسخ الصنف" leadingIcon={<Copy size={14} />}
            onClick={async () => { try { await service.duplicateMenuItem(i.id); toast.success('تم النسخ (الصنف الجديد مخفي)'); load(); } catch (e: any) { toast.error(e?.message); } }} />
          <Button size="sm" variant="ghost" iconOnly title={i.isAvailable ? 'تعطيل' : 'تفعيل'}
            leadingIcon={i.isAvailable ? <EyeOff size={14} className="text-danger" /> : <Eye size={14} className="text-success" />}
            onClick={async () => { try { await service.setMenuItemAvailability(i.id, !i.isAvailable); load(); } catch (e: any) { toast.error(e?.message); } }} />
          <Button size="sm" variant="ghost" iconOnly title={i.isHidden ? 'إظهار' : 'إخفاء'}
            leadingIcon={i.isHidden ? <Eye size={14} /> : <EyeOff size={14} />}
            onClick={async () => { try { await service.setMenuItemHidden(i.id, !i.isHidden); load(); } catch (e: any) { toast.error(e?.message); } }} />
          <Button size="sm" variant="ghost" iconOnly title="حذف" leadingIcon={<Trash2 size={14} className="text-danger" />}
            onClick={() => setPendingConfirm({ title: 'حذف صنف', message: `حذف «${i.productName}» من المنيو؟`, run: async () => { try { await service.deleteMenuItem(i.id); load(); } catch (e: any) { toast.error(e?.message); } } })} />
    </div>
      ),
    },
  ];

  const catColumns: DataTableColumn<RestaurantMenuCategory>[] = [
    { key: 'name', header: 'الفئة', render: (c) => <span className="font-medium">{c.name}</span> },
    { key: 'en', header: 'الاسم الإنجليزي', render: (c) => c.nameEn ?? '—' },
    { key: 'count', header: 'عدد المنتجات', render: (c) => itemCount(c.id) },
    { key: 'branches', header: 'الفروع التي يظهر فيها', render: (c) => c.allBranches ? 'كل الفروع' : branchLabel(c.visibleBranchIds) },
    { key: 'order', header: 'الترتيب', render: (c) => c.sortOrder },
    { key: 'window', header: 'أوقات التوفر', render: (c) => c.availableFrom || c.availableUntil ? `${c.availableFrom ?? '…'} → ${c.availableUntil ?? '…'}` : 'طوال اليوم' },
    { key: 'status', header: 'الحالة', render: (c) => <span className={`rounded-full px-2 py-0.5 text-xs ${c.isActive ? 'bg-success-soft text-success' : 'bg-surface-muted'}`}>{c.isActive ? 'نشطة' : 'موقوفة'}</span> },
    {
      key: 'actions', header: '', render: (c) => (
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" iconOnly title="تعديل" leadingIcon={<Pencil size={14} />}
            onClick={() => setCatForm({ id: c.id, name: c.name, nameEn: c.nameEn ?? '', sortOrder: c.sortOrder, isActive: c.isActive, icon: c.icon ?? '', availableFrom: c.availableFrom ?? '', availableUntil: c.availableUntil ?? '', allBranches: c.allBranches, ownerBranchId: c.branchId ?? '', branchIds: c.visibleBranchIds })} />
          <Button size="sm" variant="ghost" iconOnly title="أعلى" leadingIcon={<ArrowUp size={14} />} onClick={() => moveCategory(c, -1)} />
          <Button size="sm" variant="ghost" iconOnly title="أسفل" leadingIcon={<ArrowDown size={14} />} onClick={() => moveCategory(c, 1)} />
          <Button size="sm" variant="ghost" iconOnly title={c.isActive ? 'إخفاء التصنيف' : 'تفعيل التصنيف'} leadingIcon={c.isActive ? <EyeOff size={14} /> : <Eye size={14} className="text-success" />}
            onClick={async () => { try { await service.saveCategory(catInput(c, { isActive: !c.isActive })); load(true); } catch (e: any) { toast.error(e?.message); } }} />
          <Button size="sm" variant="ghost" iconOnly title="حذف" leadingIcon={<Trash2 size={14} className="text-danger" />}
            onClick={() => setPendingConfirm({ title: 'حذف فئة', message: `حذف الفئة «${c.name}»؟`, run: async () => { try { await service.deleteCategory(c.id); load(); } catch (e: any) { toast.error(e?.message); } } })} />
    </div>
      ),
    },
  ];

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="إدارة المنيو" description="أصناف المنيو وفئاتها وتوفرها اليومي"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="المنيو" fileName="restaurant-menu"
              kpis={[{ label: 'عدد الأصناف', value: filtered.length }, { label: 'غير متاح', value: items.filter((i) => !i.isAvailable).length }]}
              columns={[{ key: 'name', label: 'الصنف' }, { key: 'sku', label: 'SKU' }, { key: 'cat', label: 'الفئة' }, { key: 'station', label: 'المحطة' },
                { key: 'price', label: 'السعر', type: 'number' }, { key: 'status', label: 'الحالة' }]}
              rows={filtered.map((i) => ({ name: i.productName, sku: i.productSku ?? '', cat: i.categoryName ?? '', station: i.stationName ?? '', price: i.unitPrice,
                status: !i.isAvailable ? 'غير متاح' : i.isHidden ? 'مخفي' : 'متاح' }))}
              disabled={tab !== 'items'}
            />
            {tab === 'items'
              ? <>
                <Button variant="secondary" leadingIcon={<Upload size={16} />} onClick={() => setImportOpen(true)}>استيراد Excel</Button>
                <Button variant="secondary" onClick={() => setPriceListsOpen(true)}>قوائم الأسعار</Button>
                <Button variant="secondary" leadingIcon={<Percent size={16} />} onClick={() => setBulkOpen(true)}>تعديل الأسعار الجماعي</Button>
                <Button variant="secondary" onClick={() => setPricingRulesOpen(true)}>القوائم والتسعير الزمني</Button>
                <Button variant="secondary" leadingIcon={<MonitorSmartphone size={15} />} onClick={openPreview}>معاينة المنيو</Button>
                <Button variant="secondary" leadingIcon={<ArrowLeftRight size={15} />} onClick={openCompare}>مقارنة أسعار الفروع</Button>
                <Button variant="secondary" leadingIcon={<Layers size={15} />} onClick={openVersions}>نسخ المنيو</Button>
                <Button variant="primary" leadingIcon={<Plus size={16} />} onClick={() => openBuilder()}>صنف جديد</Button>
              </>
              : <Button variant="primary" leadingIcon={<Plus size={16} />} onClick={() => setCatForm({ ...emptyCategory, ownerBranchId: currentBranchId, branchIds: [currentBranchId] })}>فئة جديدة</Button>}
    </div>
        } />
      <Modal open={pricingRulesOpen} onClose={() => setPricingRulesOpen(false)} title="تعدد القوائم والتسعير الزمني (Happy Hour)" size="md"
        footer={<><Button variant="secondary" onClick={() => setPricingRulesOpen(false)}>إغلاق</Button>
          <Button onClick={async () => {
            try {
              await restaurantSettingsRouted.saveTimePriceRules(timeRules);
              await restaurantSettingsRouted.saveMultiMenus(multiMenus);
              toast.success('تم حفظ قواعد التسعير والقوائم');
              setPricingRulesOpen(false);
            } catch (e: any) { toast.error(e?.message ?? 'تعذر الحفظ'); }
          }}>حفظ</Button></>}>
        <div className="space-y-4">
          <div className="rounded-xl border border-line p-3 space-y-2">
            <div className="flex items-center justify-between">
              <div className="font-bold text-sm">التسعير الزمني (Happy Hour / فترات اليوم)</div>
              <Button size="sm" variant="secondary" onClick={() => setTimeRules([...timeRules, normalizeTimePriceRule({ name: `قاعدة ${timeRules.length + 1}`, from: '14:00', until: '17:00', adjustPct: -20 }, timeRules.length)])}>+ قاعدة</Button>
            </div>
            <p className="text-[11px] text-muted">تُطبَّق أول قاعدة سارية تطابق تصنيف الصنف (الترتيب = الأولوية). خصم = رقم سالب، زيادة = رقم موجب.</p>
            {timeRules.length === 0 && <div className="text-xs text-muted">لا توجد قواعد.</div>}
            {timeRules.map((r, idx) => {
              const patch = (v: Partial<RestaurantTimePriceRule>) => setTimeRules(timeRules.map((x, i) => i === idx ? { ...x, ...v } : x));
              return (
                <div key={r.id} className="space-y-2 rounded-lg border border-line p-2 text-xs">
                  <div className="flex items-center gap-2">
                    <input type="checkbox" checked={r.active} onChange={(e) => patch({ active: e.target.checked })} />
                    <input className="flex-1 rounded border px-2 py-1" value={r.name} onChange={(e) => patch({ name: e.target.value })} />
                    <Button size="sm" variant="ghost" disabled={idx === 0} onClick={() => setTimeRules(timeRules.map((x, i) => i === idx - 1 ? timeRules[idx] : i === idx ? timeRules[idx - 1] : x))}>↑</Button>
                    <Button size="sm" variant="ghost" onClick={() => setTimeRules(timeRules.filter((_, i) => i !== idx))}>حذف</Button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <FormField label="نسبة التعديل %"><input type="number" min={-90} max={100} className="w-full rounded-lg border px-2 py-1" value={r.adjustPct} onChange={(e) => patch({ adjustPct: Number(e.target.value) })} /></FormField>
                    <FormField label="من الساعة"><input type="time" className="w-full rounded-lg border px-2 py-1" value={r.from} onChange={(e) => patch({ from: e.target.value })} /></FormField>
                    <FormField label="إلى الساعة"><input type="time" className="w-full rounded-lg border px-2 py-1" value={r.until} onChange={(e) => patch({ until: e.target.value })} /></FormField>
                    <FormField label="صالحة من تاريخ"><input type="date" className="w-full rounded-lg border px-2 py-1" value={r.validFrom ?? ''} onChange={(e) => patch({ validFrom: e.target.value || '' })} /></FormField>
                    <FormField label="صالحة حتى تاريخ"><input type="date" className="w-full rounded-lg border px-2 py-1" value={r.validTo ?? ''} onChange={(e) => patch({ validTo: e.target.value || '' })} /></FormField>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted">الأيام (فارغ = كل الأيام):</span>
                    {DAY_LABELS.map((label, d) => (
                      <label key={d} className="flex items-center gap-1">
                        <input type="checkbox" checked={r.days.includes(d)} onChange={(e) => patch({ days: e.target.checked ? [...r.days, d].sort() : r.days.filter((x) => x !== d) })} />{label}
                      </label>
                    ))}
                  </div>
                  <div>
                    <div className="mb-1 text-muted">التصنيفات (فارغ = كل الأصناف):</div>
                    <div className="flex flex-wrap gap-2">
                      {categories.map((c) => (
                        <label key={c.id} className="flex items-center gap-1 rounded border px-1.5 py-0.5">
                          <input type="checkbox" checked={r.categoryIds.includes(c.id)} onChange={(e) => patch({ categoryIds: e.target.checked ? [...r.categoryIds, c.id] : r.categoryIds.filter((x) => x !== c.id) })} />{c.name}
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="rounded-xl border border-line p-3 space-y-2">
            <div className="font-bold text-sm">القوائم المتعددة (Multi-Menu)</div>
            {multiMenus.map((m, idx) => (
              <div key={m.id} className="flex items-center justify-between gap-2 rounded-lg border border-line px-2.5 py-1.5 text-xs">
                <label className="flex items-center gap-2 font-semibold">
                  <input type="checkbox" checked={m.active} onChange={(e) => {
                    const next = [...multiMenus]; next[idx] = { ...m, active: e.target.checked }; setMultiMenus(next);
                  }} />
                  {m.name}
                </label>
                <div className="flex items-center gap-1">
                  <span className="text-muted">تعديل السعر %:</span>
                  <input type="number" className="w-16 rounded border px-1.5 py-0.5 text-center" value={m.priceAdjPct} onChange={(e) => {
                    const next = [...multiMenus]; next[idx] = { ...m, priceAdjPct: Number(e.target.value) }; setMultiMenus(next);
                  }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </Modal>
      <ConfirmModal open={!!pendingConfirm} title={pendingConfirm?.title ?? ''} message={pendingConfirm?.message ?? ''} confirmLabel="حذف"
        onConfirm={() => { const c = pendingConfirm; setPendingConfirm(null); c?.run(); }} onClose={() => setPendingConfirm(null)} />

      {builder && (
        <RestaurantProductBuilderModal
          key={builder.key}
          open
          onClose={() => setBuilder(null)}
          onSave={saveBuilder}
          item={builder.item}
          product={builder.product}
          recipe={builder.recipe}
          units={builder.units}
          groups={groups}
          products={products}
          categories={builder.productCategories}
          brands={builder.brands}
          menuCategories={categories}
          stations={stations}
          branches={branches}
          currentBranchId={currentBranchId}
          warehouses={builder.warehouses}
          stockRows={builder.stockRows}
          priceLists={builder.priceLists}
          priceListPrices={builder.priceListPrices}
        />
      )}

      <div className="flex gap-2">
        {([['items', 'الأصناف'], ['categories', 'الفئات']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-1.5 text-sm border ${tab === k ? 'bg-[var(--cerami-primary)] text-white border-transparent' : 'bg-white'}`}>{l}</button>
        ))}
        {tab === 'items' && (
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <select className="rounded-lg border px-2 py-1.5 text-sm" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
              <option value="">كل الفئات</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select className="rounded-lg border px-2 py-1.5 text-sm" value={availFilter} onChange={(e) => setAvailFilter(e.target.value as typeof availFilter)}>
              <option value="ALL">كل الحالات</option>
              <option value="AVAILABLE">متاح</option>
              <option value="UNAVAILABLE">غير متاح</option>
              <option value="HIDDEN">مخفي</option>
            </select>
            <input className="rounded-lg border px-3 py-1.5 text-sm" placeholder="بحث…" value={search} onChange={(e) => setSearch(e.target.value)} />
    </div>
        )}
    </div>

      <Card className="p-4">
        {loading ? <LoadingState /> : tab === 'items' ? (
          <DataTable ariaLabel="أصناف المنيو" columns={itemColumns} rows={filtered} rowKey={(i) => i.id}
            emptyTitle="لا توجد أصناف" emptyDescription="أضف صنفاً واربطه بمنتج مخزون" />
        ) : categories.length === 0 ? (
          <div className="py-10 text-center text-sm text-muted">لا توجد فئات — أنشئ فئات مثل: مقبلات، مشروبات ساخنة…</div>
        ) : (
          <div className="space-y-1.5">
            <p className="text-[11px] text-muted">اسحب الفئة من المقبض لإعادة ترتيب ظهورها في المنيو.</p>
            {[...categories].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name)).map((c) => (
              <div
                key={c.id}
                draggable
                onDragStart={() => setDragCatId(c.id)}
                onDragEnd={() => setDragCatId(null)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={async (e) => {
                  e.preventDefault();
                  const fromId = dragCatId;
                  setDragCatId(null);
                  if (!fromId || fromId === c.id) return;
                  try {
                    const sorted = [...categories].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
                    const fromIdx = sorted.findIndex((x) => x.id === fromId);
                    const toIdx = sorted.findIndex((x) => x.id === c.id);
                    if (fromIdx < 0 || toIdx < 0) return;
                    const [moved] = sorted.splice(fromIdx, 1);
                    sorted.splice(toIdx, 0, moved);
                    for (const [n, cat] of sorted.entries()) {
                      if (cat.sortOrder !== n + 1) await service.saveCategory(catInput(cat, { sortOrder: n + 1 }));
                    }
                    load(true);
                  } catch (err: any) { toast.error('تعذر إعادة الترتيب', err?.message); }
                }}
                className={`flex cursor-grab flex-wrap items-center gap-2 rounded-lg border bg-white px-3 py-2 text-sm active:cursor-grabbing ${dragCatId === c.id ? 'opacity-50' : ''}`}
              >
                <GripVertical size={15} className="text-muted" />
                <span className="font-bold">{c.name}</span>
                {c.nameEn && <span className="text-xs text-muted">{c.nameEn}</span>}
                <span className="text-xs text-muted">{itemCount(c.id)} صنف</span>
                <span className="text-xs text-muted">{c.allBranches ? 'كل الفروع' : branchLabel(c.visibleBranchIds)}</span>
                <span className="text-xs text-muted">{c.availableFrom || c.availableUntil ? `${c.availableFrom ?? '…'} → ${c.availableUntil ?? '…'}` : 'طوال اليوم'}</span>
                <span className={`rounded-full px-2 py-0.5 text-xs ${c.isActive ? 'bg-success-soft text-success' : 'bg-surface-muted'}`}>{c.isActive ? 'نشطة' : 'موقوفة'}</span>
                <span className="ms-auto flex gap-1">
                  <Button size="sm" variant="ghost" iconOnly title="تعديل" leadingIcon={<Pencil size={13} />}
                    onClick={() => setCatForm({ id: c.id, name: c.name, nameEn: c.nameEn ?? '', sortOrder: c.sortOrder, isActive: c.isActive, icon: c.icon ?? '', availableFrom: c.availableFrom ?? '', availableUntil: c.availableUntil ?? '', allBranches: c.allBranches, ownerBranchId: c.branchId ?? '', branchIds: c.visibleBranchIds })} />
                  <Button size="sm" variant="ghost" iconOnly title="أعلى" leadingIcon={<ArrowUp size={13} />} onClick={() => moveCategory(c, -1)} />
                  <Button size="sm" variant="ghost" iconOnly title="أسفل" leadingIcon={<ArrowDown size={13} />} onClick={() => moveCategory(c, 1)} />
                  <Button size="sm" variant="ghost" iconOnly title={c.isActive ? 'إيقاف التصنيف' : 'تفعيل التصنيف'} leadingIcon={c.isActive ? <EyeOff size={13} /> : <Eye size={13} className="text-success" />}
                    onClick={async () => { try { await service.saveCategory(catInput(c, { isActive: !c.isActive })); load(true); } catch (e: any) { toast.error(e?.message); } }} />
                  <Button size="sm" variant="ghost" iconOnly title="حذف" leadingIcon={<Trash2 size={13} className="text-danger" />}
                    onClick={() => setPendingConfirm({ title: 'حذف فئة', message: `حذف الفئة «${c.name}»؟`, run: async () => { try { await service.deleteCategory(c.id); load(); } catch (e: any) { toast.error(e?.message); } } })} />
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={!!itemForm} onClose={() => setItemForm(null)} title={itemForm?.id ? 'تعديل صنف' : 'صنف جديد'} size="lg"
        footer={<><Button variant="secondary" onClick={() => setItemForm(null)}>إلغاء</Button>{!itemForm?.id && <Button variant="secondary" loading={busy} onClick={() => saveItem(true)}>حفظ وإضافة آخر</Button>}<Button variant="primary" loading={busy} onClick={() => saveItem()}>حفظ</Button></>}>
        {itemForm && (
          <div className="grid grid-cols-2 gap-3">
            <FormField label="المنتج" required>
              <select className="w-full rounded-lg border px-2 py-1.5" value={itemForm.productId} onChange={(e) => {
                const p = products.find((x) => x.id === e.target.value);
                setItemForm({ ...itemForm, productId: e.target.value, unitPrice: itemForm.unitPrice || Number(p?.sellingPriceM2 ?? 0) });
              }}>
                <option value="">اختر منتجاً…</option>
                {products.filter((p) => p.isActive !== false).map((p) => <option key={p.id} value={p.id}>{p.name} {p.sku ? `(${p.sku})` : ''}</option>)}
              </select>
            </FormField>
            <FormField label="الفئة">
              <select className="w-full rounded-lg border px-2 py-1.5" value={itemForm.menuCategoryId} onChange={(e) => setItemForm({ ...itemForm, menuCategoryId: e.target.value })}>
                <option value="">بدون فئة</option>
                {categories.filter((c) => c.isActive).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </FormField>
            <FormField label="سعر البيع" required><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={itemForm.unitPrice} onChange={(e) => setItemForm({ ...itemForm, unitPrice: Number(e.target.value) })} /></FormField>
            <FormField label="محطة التحضير">
              <select className="w-full rounded-lg border px-2 py-1.5" value={itemForm.stationId} onChange={(e) => setItemForm({ ...itemForm, stationId: e.target.value })}>
                <option value="">افتراضي</option>
                {stations.filter((s) => s.isActive).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </FormField>
            <FormField label="مستوى الحدة (0-5)"><input type="number" min={0} max={5} className="w-full rounded-lg border px-2 py-1.5" value={itemForm.spiceLevel} onChange={(e) => setItemForm({ ...itemForm, spiceLevel: e.target.value === '' ? '' : Number(e.target.value) })} /></FormField>
            <FormField label="الوصف"><input className="w-full rounded-lg border px-2 py-1.5" value={itemForm.description} onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })} /></FormField>
            <FormField label="الوصف (English)"><input dir="ltr" className="w-full rounded-lg border px-2 py-1.5 text-left" value={itemForm.descriptionEn} onChange={(e) => setItemForm({ ...itemForm, descriptionEn: e.target.value })} /></FormField>
            <FormField label="رابط الصورة"><input className="w-full rounded-lg border px-2 py-1.5" value={itemForm.imagePath} onChange={(e) => setItemForm({ ...itemForm, imagePath: e.target.value })} placeholder="https://… أو مسار محلي" /></FormField>
            <FormField label="مسببات الحساسية"><input className="w-full rounded-lg border px-2 py-1.5" value={itemForm.allergens} onChange={(e) => setItemForm({ ...itemForm, allergens: e.target.value })} placeholder="مكسرات، ألبان…" /></FormField>
            <FormField label="ترتيب الظهور"><input type="number" className="w-full rounded-lg border px-2 py-1.5" value={itemForm.sortOrder} onChange={(e) => setItemForm({ ...itemForm, sortOrder: Number(e.target.value) })} /></FormField>
            {branches.length > 1 && (
              <div className="col-span-2 rounded-lg border p-2">
                <div className="mb-1 flex items-center justify-between">
                  <div className="text-sm font-bold">الفروع التي يظهر فيها</div>
                  <Button size="sm" variant="ghost" onClick={() => setItemForm({ ...itemForm, branchIds: branches.map((b) => b.id) })}>كل الفروع</Button>
    </div>
                <div className="flex flex-wrap gap-2 text-sm">
                  {branches.map((b) => {
                    const isOwner = b.id === (itemForm.ownerBranchId || currentBranchId);
                    return (
                      <label key={b.id} className="flex items-center gap-1 rounded-lg border px-2 py-1">
                        <input type="checkbox" disabled={isOwner} checked={isOwner || itemForm.branchIds.includes(b.id)}
                          onChange={(e) => setItemForm({ ...itemForm, branchIds: e.target.checked ? [...itemForm.branchIds, b.id] : itemForm.branchIds.filter((x) => x !== b.id) })} />
                        {b.name}{isOwner ? ' (الفرع المالك)' : ''}
                      </label>
                    );
                  })}
    </div>
    </div>
            )}
            {branches.length > 1 && (() => {
              const shown = branches.filter((b) => b.id === (itemForm.ownerBranchId || currentBranchId) || itemForm.branchIds.includes(b.id));
              if (shown.length < 2) return null;
              const rows = itemForm.sizes.length > 0
                ? itemForm.sizes.map((z, idx) => ({ slot: String(idx), label: z.name || `حجم ${idx + 1}`, base: z.price }))
                : [{ slot: 'base', label: 'السعر الأساسي', base: itemForm.unitPrice }];
              return (
                <div className="col-span-2 rounded-lg border p-2">
                  <div className="mb-1 text-sm font-bold">أسعار الفروع <span className="text-xs font-normal text-muted">(اتركه فارغًا لاستخدام السعر الأساسي)</span></div>
                  <table className="w-full text-xs">
                    <thead><tr className="text-muted"><th className="text-start">&nbsp;</th><th className="text-start">الأساسي</th>{shown.map((b) => <th key={b.id} className="text-start">{b.name}</th>)}</tr></thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.slot}>
                          <td className="py-1 font-medium">{r.label}</td>
                          <td className="py-1">{currency.format(r.base)}</td>
                          {shown.map((b) => (
                            <td key={b.id} className="py-1">
                              <input type="number" min={0} step="0.01" className="w-20 rounded border px-1 py-1" placeholder={String(r.base)}
                                value={itemForm.branchPrices[`${r.slot}|${b.id}`] ?? ''}
                                onChange={(e) => setItemForm({ ...itemForm, branchPrices: { ...itemForm.branchPrices, [`${r.slot}|${b.id}`]: e.target.value } })} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
    </div>
              );
            })()}
            <div className="col-span-2 rounded-lg border p-2">
              <div className="mb-1 flex items-center justify-between">
                <div className="text-sm font-bold">الأحجام <span className="text-xs font-normal text-muted">(سعر مستقل لكل حجم — اتركها فارغة لصنف بسعر واحد)</span></div>
                <Button size="sm" variant="secondary" leadingIcon={<Plus size={13} />}
                  onClick={() => setItemForm({ ...itemForm, sizes: [...itemForm.sizes, { name: '', price: itemForm.unitPrice, sku: '', volumeMl: '', isAvailable: true, isDefault: itemForm.sizes.length === 0 }] })}>إضافة حجم</Button>
    </div>
              {itemForm.sizes.length > 0 && (
                <table className="w-full text-xs">
                  <thead><tr className="text-muted"><th className="text-start">الحجم</th><th className="text-start">السعر</th><th className="text-start">الكود</th><th className="text-start">الكوب (مل)</th><th>متاح</th><th>افتراضي</th><th /></tr></thead>
                  <tbody>
                    {itemForm.sizes.map((z, idx) => {
                      const upd = (patch: Partial<SizeForm>) => setItemForm({ ...itemForm, sizes: itemForm.sizes.map((x, n) => (n === idx ? { ...x, ...patch } : x)) });
                      return (
                        <tr key={idx}>
                          <td><input className="w-full rounded border px-1 py-1" value={z.name} onChange={(e) => upd({ name: e.target.value })} placeholder="صغير" /></td>
                          <td><input type="number" min={0} step="0.01" className="w-20 rounded border px-1 py-1" value={z.price} onChange={(e) => upd({ price: Number(e.target.value) })} /></td>
                          <td><input className="w-24 rounded border px-1 py-1" value={z.sku} onChange={(e) => upd({ sku: e.target.value })} /></td>
                          <td><input type="number" min={0} className="w-20 rounded border px-1 py-1" value={z.volumeMl} onChange={(e) => upd({ volumeMl: e.target.value === '' ? '' : Number(e.target.value) })} /></td>
                          <td className="text-center"><input type="checkbox" checked={z.isAvailable} onChange={(e) => upd({ isAvailable: e.target.checked })} /></td>
                          <td className="text-center"><input type="radio" name="size-default" checked={z.isDefault} onChange={() => setItemForm({ ...itemForm, sizes: itemForm.sizes.map((x, n) => ({ ...x, isDefault: n === idx })) })} /></td>
                          <td><Button size="sm" variant="ghost" iconOnly leadingIcon={<Trash2 size={12} className="text-danger" />} onClick={() => setItemForm({ ...itemForm, sizes: itemForm.sizes.filter((_, n) => n !== idx) })} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
    </div>
            <div className="col-span-2">
              <div className="mb-1 text-sm font-bold">مجموعات الإضافات المرتبطة</div>
              <div className="flex flex-wrap gap-2 text-sm">
                {groups.length === 0 && <span className="text-xs text-muted">لا توجد مجموعات — أنشئها من صفحة الإضافات</span>}
                {groups.map((g) => (
                  <label key={g.id} className="flex items-center gap-1 rounded-lg border px-2 py-1">
                    <input type="checkbox" checked={itemForm.modifierGroupIds.includes(g.id)}
                      onChange={(e) => setItemForm({ ...itemForm, modifierGroupIds: e.target.checked ? [...itemForm.modifierGroupIds, g.id] : itemForm.modifierGroupIds.filter((x) => x !== g.id) })} />
                    {g.name}
                  </label>
                ))}
    </div>
    </div>
            <FormField label="الحالة">
              <div className="flex gap-4 text-sm">
                <label className="flex items-center gap-1"><input type="checkbox" checked={itemForm.isAvailable} onChange={(e) => setItemForm({ ...itemForm, isAvailable: e.target.checked })} /> متاح</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={itemForm.isFeatured} onChange={(e) => setItemForm({ ...itemForm, isFeatured: e.target.checked })} /> مميز</label>
                <label className="flex items-center gap-1"><input type="checkbox" checked={itemForm.isHidden} onChange={(e) => setItemForm({ ...itemForm, isHidden: e.target.checked })} /> مخفي</label>
    </div>
            </FormField>
    </div>
        )}
      </Modal>

      <MenuImportModal open={importOpen} onClose={() => setImportOpen(false)} service={service} onDone={() => load()} />
      <PriceListsModal open={priceListsOpen} onClose={() => setPriceListsOpen(false)} service={service} items={items} />

      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="تعديل الأسعار الجماعي" size="sm"
        footer={<><Button variant="secondary" onClick={() => setBulkOpen(false)}>إلغاء</Button><Button variant="primary" onClick={applyBulk}>تطبيق على {filtered.length} صنف</Button></>}>
        <div className="space-y-3">
          <p className="text-xs text-muted">يُطبَّق على الأصناف الظاهرة حاليًا بعد الفلاتر ({filtered.length}). استخدم قيمة سالبة للخفض.</p>
          <FormField label="نوع التعديل">
            <select className="w-full rounded-lg border px-2 py-1.5" value={bulkMode} onChange={(e) => setBulkMode(e.target.value as 'percent' | 'amount')}>
              <option value="percent">نسبة %</option><option value="amount">مبلغ ثابت</option>
            </select>
          </FormField>
          <FormField label="القيمة"><input type="number" step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={bulkValue} onChange={(e) => setBulkValue(e.target.value)} placeholder="10" /></FormField>
    </div>
      </Modal>

      <Modal open={!!catForm} onClose={() => setCatForm(null)} title={catForm?.id ? 'تعديل فئة' : 'فئة جديدة'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setCatForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveCategory}>حفظ</Button></>}>
        {catForm && (
          <div className="space-y-3">
            <FormField label="الاسم" required><input className="w-full rounded-lg border px-2 py-1.5" value={catForm.name} onChange={(e) => setCatForm({ ...catForm, name: e.target.value })} /></FormField>
            <FormField label="الاسم الإنجليزي"><input className="w-full rounded-lg border px-2 py-1.5" value={catForm.nameEn} onChange={(e) => setCatForm({ ...catForm, nameEn: e.target.value })} /></FormField>
            {branches.length > 1 && (
              <FormField label="الفروع التي يظهر فيها">
                <div className="space-y-1 text-sm">
                  <label className="flex items-center gap-1"><input type="checkbox" checked={catForm.allBranches} onChange={(e) => setCatForm({ ...catForm, allBranches: e.target.checked })} /> كل الفروع</label>
                  {!catForm.allBranches && branches.map((b) => {
                    const isOwner = b.id === (catForm.ownerBranchId || currentBranchId);
                    return (
                      <label key={b.id} className="flex items-center gap-1">
                        <input type="checkbox" disabled={isOwner} checked={isOwner || catForm.branchIds.includes(b.id)}
                          onChange={(e) => setCatForm({ ...catForm, branchIds: e.target.checked ? [...catForm.branchIds, b.id] : catForm.branchIds.filter((x) => x !== b.id) })} />
                        {b.name}{isOwner ? ' (الفرع المالك)' : ''}
                      </label>
                    );
                  })}
    </div>
              </FormField>
            )}
            <FormField label="الترتيب"><input type="number" className="w-full rounded-lg border px-2 py-1.5" value={catForm.sortOrder} onChange={(e) => setCatForm({ ...catForm, sortOrder: Number(e.target.value) })} /></FormField>
    </div>
        )}
      </Modal>

      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title="معاينة المنيو كما يظهر للعميل" size="lg">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <select className="rounded-lg border px-2 py-1.5 text-sm" value={previewChannel} onChange={(e) => setPreviewChannel(e.target.value as typeof previewChannel)} aria-label="قناة المعاينة">
              <option value="DINE_IN">POS — صالة</option>
              <option value="TAKEAWAY">POS — سفري</option>
              <option value="DELIVERY">توصيل</option>
              <option value="COUNTER">كاونتر</option>
              <option value="QR">QR — طلب ذاتي</option>
            </select>
            <select className="rounded-lg border px-2 py-1.5 text-sm" value={previewBranchId} onChange={(e) => setPreviewBranchId(e.target.value)} aria-label="فرع المعاينة">
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div className={`space-y-3 overflow-y-auto pe-1 ${previewChannel === 'QR' ? 'mx-auto max-w-sm rounded-3xl border-4 border-line bg-white p-3' : 'max-h-[55vh]'}`}>
            {(() => {
              const mappedMode = previewChannel === 'QR' ? 'DINE_IN' : previewChannel;
              const visible = items.filter((i) =>
                i.publicationStatus !== 'DRAFT' && i.isAvailable && !i.isHidden
                && (i.serviceModes ?? []).includes(mappedMode as RestaurantServiceMode)
                && i.visibleBranchIds.includes(previewBranchId));
              if (!visible.length) return <p className="py-8 text-center text-sm text-muted">لا أصناف ظاهرة في هذه القناة لهذا الفرع.</p>;
              return categories.filter((c) => c.isActive).map((c) => {
                const catItems = visible.filter((i) => i.menuCategoryId === c.id);
                if (!catItems.length) return null;
                return (
                  <div key={c.id}>
                    <h3 className="mb-1.5 border-b pb-1 text-sm font-black">{c.name}</h3>
                    <div className="space-y-1.5">
                      {catItems.map((i) => {
                        const branchOverride = i.branchPrices.find((bp) => bp.branchId === previewBranchId && !bp.sizeId);
                        const listed = previewPriceMap[i.productId] ?? branchOverride?.price ?? i.basePrice;
                        const priced = applyTimePricing(listed, i.menuCategoryId, timeRules);
                        return (
                          <div key={i.id} className="flex items-start justify-between gap-2 rounded-lg bg-surface-muted/50 px-2 py-1.5 text-xs">
                            <div>
                              <div className="font-bold">{i.productName}{i.isFeatured ? ' ★' : ''}</div>
                              <div className="text-muted">{previewChannel === 'QR' ? (i.descriptionEn || i.description || '') : (i.description || '')}</div>
                              {i.allergens && <div className="text-danger">حساسية: {i.allergens}</div>}
                            </div>
                            <span className="font-black">{currency.format(priced.price)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              });
            })()}
          </div>
          <p className="text-[11px] text-muted">معاينة ببيانات هذا الفرع والقناة: المنشور المتاح فقط، بالأسعار الفعالة (فروع/قوائم أسعار/تسعير زمني).</p>
        </div>
      </Modal>

      <Modal open={versionsOpen} onClose={() => setVersionsOpen(false)} title="نسخ المنيو (Version History)" size="lg"
        footer={<>
          <input className="me-auto w-52 rounded-lg border px-2 py-1.5 text-sm" placeholder="اسم النسخة (اختياري)" value={newVersionLabel} onChange={(e) => setNewVersionLabel(e.target.value)} />
          <Button variant="secondary" onClick={() => setVersionsOpen(false)}>إغلاق</Button>
          <Button variant="primary" onClick={() => void createVersion()}>حفظ نسخة حالية</Button>
        </>}>
        <div className="space-y-2">
          {versions.length === 0 && <p className="py-6 text-center text-sm text-muted">لا نسخ محفوظة بعد.</p>}
          {versions.map((v) => (
            <div key={v.id} className="flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm">
              <span className="font-bold">{v.label}</span>
              <span className="text-xs text-muted">{v.itemsCount} صنف — {new Date(v.createdAt).toLocaleString('ar-EG')}{v.createdByName ? ` — ${v.createdByName}` : ''}</span>
              <Button size="sm" variant="secondary" className="ms-auto" onClick={() => void restoreVersion(v.id, v.label)}>استعادة</Button>
            </div>
          ))}
          <p className="text-[11px] text-muted">الاستعادة تُحدّث الأصناف والفئات والأسعار والأحجام وقنوات البيع من النسخة، وتخفي (لا تحذف) الأصناف الحالية غير الموجودة فيها.</p>
        </div>
      </Modal>

      <Modal open={compareOpen} onClose={() => setCompareOpen(false)} title="مقارنة أسعار الفروع" size="lg">
        <DataTable
          ariaLabel="مقارنة أسعار الفروع"
          columns={[
            { key: 'name', header: 'الصنف', render: (r) => <span className="font-medium">{r.productName}</span> },
            { key: 'prices', header: 'الأسعار حسب الفرع', render: (r) => r.prices.map((p) => `${p.branchName}: ${currency.format(p.price)}`).join(' · ') },
            { key: 'diff', header: 'الفرق', render: (r) => <span className="font-bold text-warning">{r.diffPct}%</span> },
          ]}
          rows={compareRows}
          rowKey={(r) => r.menuItemId}
          emptyTitle="لا فروق أسعار بين الفروع"
          emptyDescription="كل الأصناف بسعر موحد أو بأسعار فروع متطابقة."
        />
      </Modal>

      <Modal open={!!historyItem} onClose={() => setHistoryItem(null)} title={`سجل تغييرات: ${historyItem?.productName ?? ''}`} size="lg">
        <div className="max-h-[60vh] space-y-2 overflow-y-auto">
          {historyEntries.length === 0 && <p className="py-6 text-center text-sm text-muted">لا تغييرات مسجلة لهذا الصنف.</p>}
          {historyEntries.map((h) => (
            <div key={h.id} className="rounded-lg border p-2 text-xs">
              <div className="flex flex-wrap gap-x-2"><span className="font-bold">{h.action}</span><span className="text-muted">{h.userName} — {new Date(h.createdAt).toLocaleString('ar-EG')}</span></div>
              {(h.oldValues || h.newValues) && (
                <div className="mt-1 grid grid-cols-2 gap-2 text-muted">
                  {h.oldValues && <div><b>قبل:</b> <span dir="ltr" className="break-all">{JSON.stringify(h.oldValues)}</span></div>}
                  {h.newValues && <div><b>بعد:</b> <span dir="ltr" className="break-all">{JSON.stringify(h.newValues)}</span></div>}
                </div>
              )}
            </div>
          ))}
        </div>
      </Modal>
    </div>
  );
};
