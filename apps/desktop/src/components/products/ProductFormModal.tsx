import React from 'react';
import {
  AlertTriangle, Banknote, Boxes, CheckCircle, GitBranch, ImagePlus,
  Layers, Loader2, Package, Plus, RefreshCw, Ruler, Save, SlidersHorizontal, Trash2, X, ClipboardList,
} from 'lucide-react';
import type {
  Product, CeramicGrade, UnitType, Warehouse, ItemClass, InventoryValuationMethod,
} from '../../types';
import type { ProductImage } from '../../services/domains/products/ProductExtraService';
import type { AttributeCategory } from '../../services/domains/products/AttributeService';
import type { CategoryWithCount } from '../../services/domains/products/CategoryService';
import type { BrandWithCount } from '../../services/domains/products/BrandService';
import type { BusinessConfiguration } from '../../config/businessProfiles';
import type { ProductCatalogActivityConfig } from '../../config/productCatalogActivity';
import { CeramicMath } from '../../utils/products/ceramicMath';
import { Field } from './ProductUi';
import { useActivityPathHidden } from '../../hooks/domains/config/useActivityUi';
import { OperationalFieldsForm } from './OperationalFieldsForm';
import type { OperationalFieldDefinition, ProductGradeOption } from '../../services/domains/products/OperationalFieldService';
import {
  SURFACES, round,
  type ProductEntryFormState, type OpeningStockRow, type TabId, type VariantDraft,
} from './productFormModel';
import {
  ITEM_CLASSES, INVENTORY_VALUATION_METHODS, buildProductQrCode,
} from './ProductsView/itemsMasterConstants';

export interface ProductFormModalProps {
  open: boolean;
  canCreate: boolean;
  canUpdate: boolean;
  editingProduct: Product | null;
  rememberedFields: Record<string, string | number>;
  fieldPreferenceOptions: { key: string; label: string }[];
  onSaveSelectedFields: (fieldKeys: string[]) => boolean;
  onRegenerateBarcode: () => void;
  onRegenerateSku: () => void;
  toneOptions: string[];
  onAddTone: (tone: string) => boolean;
  onDeleteTone: (tone: string) => void;
  productSingularLabel: string;
  onClose: () => void;
  tabs: { id: TabId; label: string; icon: React.ReactNode }[];
  activeTab: TabId;
  setActiveTab: (tab: TabId) => void;
  onSubmit: (event: React.FormEvent) => void;
  formData: ProductEntryFormState;
  setFormData: (value: ProductEntryFormState | ((previous: ProductEntryFormState) => ProductEntryFormState)) => void;
  canCreateCategory: boolean;
  showNewCategory: boolean;
  setShowNewCategory: (value: boolean) => void;
  newCategory: string;
  setNewCategory: (value: string) => void;
  onAddCategory: () => void;
  canCreateBrand: boolean;
  showNewBrand: boolean;
  setShowNewBrand: (value: boolean) => void;
  newBrand: string;
  setNewBrand: (value: string) => void;
  onAddBrand: () => void;
  imageInputRef: React.RefObject<HTMLInputElement>;
  onImageFiles: (files: FileList | null) => void;
  existingImages: ProductImage[];
  onRemoveExistingImage: (image: ProductImage) => void;
  pendingImages: string[];
  setPendingImages: React.Dispatch<React.SetStateAction<string[]>>;
  categories: CategoryWithCount[];
  brands: BrandWithCount[];
  profileUnitOptions: { value: string; label: string }[];
  businessConfig: BusinessConfiguration;
  productCatalogActivity: ProductCatalogActivityConfig;
  unitLabel: string;
  autoMeters: number | null;
  onUpdateSizeDimension: (dimension: 0 | 1, value: string) => void;
  onMetersPerBoxChange: (meters: number) => void;
  onPiecesPerBoxChange: (pieces: number) => void;
  areaPerPiece: number;
  costPerPiece: number;
  canManagePricing: boolean;
  profitPerMeter: number;
  profitMargin: number;
  stockValue: number;
  onAddOpeningRow: () => void;
  openingRows: OpeningStockRow[];
  warehouses: Warehouse[];
  /** Suppliers available for the approved-suppliers selector (Items Master). */
  supplierOptions: { id: string; name: string }[];
  editStock: { warehouseName: string; quantityM2: number }[];
  setOpeningRows: React.Dispatch<React.SetStateAction<OpeningStockRow[]>>;
  onSetOpeningBy: (index: number, basis: 'boxes' | 'pieces' | 'meters', value: number) => void;
  onRemoveOpeningRow: (index: number) => void;
  variants: VariantDraft[];
  onAddVariantDraft: () => void;
  onUpdateVariantDraft: (index: number, patch: Partial<VariantDraft>) => void;
  onRemoveVariantDraft: (index: number) => void;
  attributes: AttributeCategory[];
  attributeValues: Record<string, string>;
  setAttributeValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  operationalFields: OperationalFieldDefinition[];
  operationalFieldValues: Record<string, string>;
  setOperationalFieldValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  gradeOptions: ProductGradeOption[];
  isSaving: boolean;
}

export const ProductFormModal: React.FC<ProductFormModalProps> = ({
  open,
  canCreate,
  canUpdate,
  editingProduct,
  rememberedFields,
  fieldPreferenceOptions,
  onSaveSelectedFields,
  onRegenerateBarcode,
  onRegenerateSku,
  toneOptions,
  onAddTone,
  onDeleteTone,
  productSingularLabel,
  onClose,
  tabs,
  activeTab,
  setActiveTab,
  onSubmit,
  formData,
  setFormData,
  canCreateCategory,
  showNewCategory,
  setShowNewCategory,
  newCategory,
  setNewCategory,
  onAddCategory,
  canCreateBrand,
  showNewBrand,
  setShowNewBrand,
  newBrand,
  setNewBrand,
  onAddBrand,
  imageInputRef,
  onImageFiles,
  existingImages,
  onRemoveExistingImage,
  pendingImages,
  setPendingImages,
  categories,
  brands,
  profileUnitOptions,
  businessConfig,
  productCatalogActivity,
  unitLabel,
  autoMeters,
  onUpdateSizeDimension,
  onMetersPerBoxChange,
  onPiecesPerBoxChange,
  areaPerPiece,
  costPerPiece,
  canManagePricing,
  profitPerMeter,
  profitMargin,
  stockValue,
  onAddOpeningRow,
  openingRows,
  warehouses,
  supplierOptions,
  editStock,
  setOpeningRows,
  onSetOpeningBy,
  onRemoveOpeningRow,
  variants,
  onAddVariantDraft,
  onUpdateVariantDraft,
  onRemoveVariantDraft,
  attributes,
  attributeValues,
  setAttributeValues,
  operationalFields,
  operationalFieldValues,
  setOperationalFieldValues,
  gradeOptions,
  isSaving,
}) => {
  const barcodesHidden = useActivityPathHidden('/products/barcodes');
  const fc = productCatalogActivity.form;
  const [newTone, setNewTone] = React.useState('');
  const [showFieldPreferences, setShowFieldPreferences] = React.useState(false);
  const [selectedFieldKeys, setSelectedFieldKeys] = React.useState<string[]>([]);
  const itemClassOptions = React.useMemo(() => ITEM_CLASSES.filter((itemClass) =>
    productCatalogActivity.itemClasses.includes(itemClass.value)
    || itemClass.value === formData.itemClass), [productCatalogActivity.itemClasses, formData.itemClass]);

  React.useEffect(() => {
    if (!open || editingProduct) {
      setShowFieldPreferences(false);
      return;
    }
    setSelectedFieldKeys(Object.keys(rememberedFields));
  }, [open, editingProduct, rememberedFields]);

  if (!open || !(editingProduct ? canUpdate : canCreate)) return null;

  return (

        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-primary/50 p-4 backdrop-blur-sm">
          <div className="my-6 w-full max-w-5xl rounded-3xl border border-line bg-surface shadow-2xl">
            <div className="flex items-center justify-between border-b border-line px-6 py-4">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent-soft text-primary"><Package className="w-5 h-5" /></div>
                <div>
                  <h3 className="text-base font-extrabold text-ink">{editingProduct ? `تعديل ${productSingularLabel}` : `إضافة ${productSingularLabel} جديد`}</h3>
                  <p className="text-[11px] text-muted">{editingProduct ? editingProduct.name : fc.subtitle}</p>
                  {!editingProduct && <p className="mt-0.5 text-[10px] text-primary">اختر الخانات التي تريد الاحتفاظ بقيمها للمنتجات التالية</p>}
                  {!editingProduct && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFieldKeys(Object.keys(rememberedFields));
                        setShowFieldPreferences(true);
                      }}
                      className="mt-2 rounded-lg border border-accent-border bg-accent-soft px-3 py-1.5 text-[11px] font-bold text-primary hover:bg-accent-soft"
                    >
                      اختيار الخانات المحفوظة ({Object.keys(rememberedFields).length})
                    </button>
                  )}
                </div>
              </div>
              <button onClick={() => onClose()} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
            </div>

            <div className="flex flex-wrap gap-1 border-b border-line px-4 pt-3">
              {tabs.map((tab) => (
                <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} className={`flex items-center gap-1.5 rounded-t-xl px-3.5 py-2 text-xs font-bold transition ${activeTab === tab.id ? 'bg-accent-soft text-primary border-b-2 border-primary' : 'text-muted hover:bg-surface-muted'}`}>
                  {tab.icon}{tab.label}
                </button>
              ))}
            </div>

            <form onSubmit={onSubmit} className="space-y-5 p-6 text-xs">
              {activeTab === 'basic' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
                    <div className="md:col-span-3 space-y-3">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {productCatalogActivity.showProductTypeSelector && <Field label={`نوع ${productSingularLabel}`}>
                          <select required value={formData.productType} onChange={(e) => setFormData({ ...formData, productType: e.target.value as ProductEntryFormState['productType'] })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                            <option value="">— اختر النوع —</option>
                            {productCatalogActivity.productTypeOptions.map((option) => (
                              <option key={option.value} value={option.value}>{option.label}</option>
                            ))}
                          </select>
                        </Field>}
                        <Field label={`اسم ${productSingularLabel}`} required>
                          <input required value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold focus:outline-none focus:ring-2 focus:ring-primary" />
                        </Field>
                        {fc.showBarcode && (
                        <Field label="الباركود" required>
                          <div className="flex gap-2">
                            <input required value={formData.barcode} onChange={(e) => setFormData({ ...formData, barcode: e.target.value })} className="min-w-0 flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono font-bold focus:outline-none focus:ring-2 focus:ring-primary" />
                            {!editingProduct && !barcodesHidden && <button type="button" onClick={onRegenerateBarcode} aria-label="توليد باركود جديد" title="توليد باركود جديد يبدأ من أول رقم غير مستخدم" className="rounded-xl border border-accent-border px-3 text-primary hover:bg-accent-soft"><RefreshCw className="h-4 w-4" /></button>}
                          </div>
                        </Field>
                        )}
                        <Field label="كود الصنف (SKU)" required>
                          <div className="flex gap-2">
                            <input required value={formData.sku} onChange={(e) => setFormData({ ...formData, sku: e.target.value })} className="min-w-0 flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono font-bold focus:outline-none focus:ring-2 focus:ring-primary" />
                            {!editingProduct && <button type="button" onClick={onRegenerateSku} aria-label="توليد كود صنف جديد" title="توليد كود صنف جديد" className="rounded-xl border border-accent-border px-3 text-primary hover:bg-accent-soft"><RefreshCw className="h-4 w-4" /></button>}
                          </div>
                        </Field>
                        {formData.productType === 'CERAMIC' && <Field label="الفرز والدرجة">
                          <select required value={formData.grade} onChange={(e) => setFormData({ ...formData, grade: e.target.value as CeramicGrade | '' })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                            <option value="">— اختر الدرجة —</option>
                            {gradeOptions.filter((option) => option.isActive || option.value === formData.grade).map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                          </select>
                        </Field>}
                        <Field label={fc.categoryLabel} required>
                          {showNewCategory ? (
                            <div className="flex gap-2">
                              <input value={newCategory} onChange={(e) => setNewCategory(e.target.value)} placeholder="اسم النوع الجديد" className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-accent-border font-bold focus:outline-none" />
                              {canCreateCategory && <button type="button" onClick={onAddCategory} className="rounded-xl bg-primary px-3 font-bold text-white hover:bg-primary">حفظ</button>}
                              <button type="button" onClick={() => setShowNewCategory(false)} className="rounded-xl border border-line px-2 text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
                            </div>
                          ) : (
                            <div className="flex gap-2">
                              <select value={formData.categoryId} onChange={(e) => setFormData({ ...formData, categoryId: e.target.value })} className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold focus:outline-none focus:ring-2 focus:ring-primary">
                                <option value="">— اختر النوع —</option>
                                {categories.map((cat) => <option key={cat.id} value={cat.id}>{cat.name} ({cat.productCount})</option>)}
                              </select>
                              {canCreateCategory && <button type="button" onClick={() => setShowNewCategory(true)} className="rounded-xl border border-dashed border-accent-border px-2.5 text-primary hover:bg-accent-soft" title="إضافة نوع"><Plus className="w-4 h-4" /></button>}
                            </div>
                          )}
                        </Field>
                        {productCatalogActivity.showItemClassInBasic && <Field label={productCatalogActivity.itemClassLabel} required={productCatalogActivity.requireItemClass}>
                          <select
                            required={productCatalogActivity.requireItemClass}
                            value={formData.itemClass}
                            onChange={(e) => setFormData({ ...formData, itemClass: e.target.value as ItemClass | '' })}
                            className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold"
                          >
                            <option value="">— اختر التصنيف —</option>
                            {itemClassOptions.map((itemClass) => (
                              <option key={itemClass.value} value={itemClass.value}>{itemClass.label}</option>
                            ))}
                          </select>
                        </Field>}
                        {(fc.showBrand || formData.productType === 'CERAMIC') && (
                        <Field label={fc.brandLabel} required={formData.productType === 'CERAMIC'}>
                          {showNewBrand ? (
                            <div className="flex gap-2">
                              <input value={newBrand} onChange={(e) => setNewBrand(e.target.value)} placeholder="اسم الماركة الجديدة" className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-accent-border font-bold focus:outline-none" />
                              {canCreateBrand && <button type="button" onClick={onAddBrand} className="rounded-xl bg-primary px-3 font-bold text-white hover:bg-primary">حفظ</button>}
                              <button type="button" onClick={() => setShowNewBrand(false)} className="rounded-xl border border-line px-2 text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
                            </div>
                          ) : (
                            <div className="flex gap-2">
                              <select value={formData.brandId} onChange={(e) => setFormData({ ...formData, brandId: e.target.value })} className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold focus:outline-none focus:ring-2 focus:ring-primary">
                                <option value="">— اختر الماركة —</option>
                                {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name} ({brand.productCount})</option>)}
                              </select>
                              {canCreateBrand && <button type="button" onClick={() => setShowNewBrand(true)} className="rounded-xl border border-dashed border-accent-border px-2.5 text-primary hover:bg-accent-soft" title="إضافة ماركة"><Plus className="w-4 h-4" /></button>}
                            </div>
                          )}
                        </Field>
                        )}
                        {formData.productType === 'CERAMIC' && <Field label="الاستخدام / السطح">
                          <select required value={formData.surfaceLocation} onChange={(e) => setFormData({ ...formData, surfaceLocation: e.target.value as ProductEntryFormState['surfaceLocation'] })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                            <option value="">— اختر الاستخدام —</option>
                            {SURFACES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                          </select>
                        </Field>}
                      </div>
                      <Field label="ملاحظات">
                        <input value={formData.notes} onChange={(e) => setFormData({ ...formData, notes: e.target.value })} placeholder={fc.notesPlaceholder} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                      </Field>
                    </div>
                    <div className="space-y-2">
                      <label htmlFor="product-image-upload" className="mb-1 block font-bold text-ink">صورة الصنف</label>
                      <button type="button" onClick={() => imageInputRef.current?.click()} className="flex h-40 w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-surface-muted text-muted hover:border-primary hover:text-primary">
                        <ImagePlus className="w-7 h-7" />
                        <span className="text-[10px] font-bold">اضغط لإضافة صور</span>
                      </button>
                      <input id="product-image-upload" ref={imageInputRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => onImageFiles(e.target.files)} />
                      {(existingImages.length > 0 || pendingImages.length > 0) && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                          {existingImages.map((img) => (
                            <div key={img.id} className="relative overflow-hidden rounded-lg border border-line">
                              <img src={img.filePath} alt={img.caption || ''} className="h-14 w-full object-cover" />
                              <button type="button" onClick={() => onRemoveExistingImage(img)} className="absolute left-0.5 top-0.5 rounded bg-danger p-0.5 text-white"><X className="w-3 h-3" /></button>
                              {img.isPrimary && <span className="absolute bottom-0.5 right-0.5 rounded bg-success px-1 text-[8px] font-bold text-white">رئيسية</span>}
                            </div>
                          ))}
                          {pendingImages.map((src, i) => (
                            <div key={`pending-${i}`} className="relative overflow-hidden rounded-lg border border-line">
                              <img src={src} alt="" className="h-14 w-full object-cover" />
                              <button type="button" onClick={() => setPendingImages((prev) => prev.filter((_, idx) => idx !== i))} className="absolute left-0.5 top-0.5 rounded bg-danger p-0.5 text-white"><X className="w-3 h-3" /></button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-muted px-3 py-2 text-[11px] text-muted">
                    <SlidersHorizontal className="w-4 h-4" />
                    تابع التبويبات لإدخال المقاس والعدد والكمية والمترات والتسعير والمخزون الافتتاحي والمتغيرات.
                  </div>
                </div>
              )}

              {activeTab === 'units' && (
                <div className="space-y-4">
                  {formData.productType === 'GENERAL' ? (
                    <section className="space-y-3 rounded-2xl border border-accent-border bg-accent-soft/70 p-4">
                      <div className="flex items-center gap-1.5 text-sm font-extrabold text-primary"><Ruler className="w-4 h-4" /> وحدة الصنف العام</div>
                      <p className="text-xs text-ink-secondary">اختر الوحدة التي ستُسجل بها الكميات في المخزون والفواتير.</p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <Field label="وحدة المخزون والبيع">
                          <select required value={formData.baseUnit} onChange={(e) => setFormData({ ...formData, baseUnit: e.target.value as UnitType | '', sellUnit: e.target.value as UnitType | '' })} className="w-full px-3 py-2 bg-surface rounded-xl border border-accent-border font-bold">
                            <option value="">— اختر الوحدة —</option>
                            {profileUnitOptions.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                          </select>
                        </Field>
                        {formData.baseUnit === ('CUSTOM' as UnitType) && <Field label="اسم الوحدة" required>
                          <>
                            <input
                              required
                              list="business-custom-units"
                              value={formData.customUnit}
                              onChange={(e) => setFormData({ ...formData, customUnit: e.target.value })}
                              placeholder="اختر من وحدات النشاط أو اكتب وحدة جديدة"
                              className="w-full px-3 py-2 bg-surface rounded-xl border border-accent-border font-bold"
                            />
                            <datalist id="business-custom-units">
                              {businessConfig.customUnits.map((unit) => <option key={unit} value={unit} />)}
                            </datalist>
                          </>
                        </Field>}
                        <Field label={`سعر البيع / ${unitLabel}`}>
                          <input type="number" min="0" step="0.01" value={formData.sellingPriceM2 || ''} onChange={(e) => setFormData({ ...formData, sellingPriceM2: Number.parseFloat(e.target.value) || 0, sellingPriceBox: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface rounded-xl border border-accent-border font-bold" />
                        </Field>
                      </div>
                    </section>
                  ) : <>
                  <section className="space-y-3 rounded-2xl border border-line bg-surface-muted/60 p-4">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-ink"><Ruler className="w-4 h-4 text-primary" /> المقاس والمواصفات</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                      <Field label="المقاس (سم)" hint={autoMeters !== null ? `المساحة المحسوبة: ${autoMeters} م²/كرتونة` : 'أدخل الطول والعرض بالسنتيمتر'}>
                        <div className="flex items-center gap-2">
                          <input type="number" min="0" step="any" aria-label="الطول بالسنتيمتر" value={(formData.size || '').split(/[x×*]/i)[0] || ''} onChange={(e) => onUpdateSizeDimension(0, e.target.value)} className="w-full min-w-0 px-3 py-2 bg-surface rounded-xl border border-line font-bold" />
                          <span className="text-muted">×</span>
                          <input type="number" min="0" step="any" aria-label="العرض بالسنتيمتر" value={(formData.size || '').split(/[x×*]/i)[1] || ''} onChange={(e) => onUpdateSizeDimension(1, e.target.value)} className="w-full min-w-0 px-3 py-2 bg-surface rounded-xl border border-line font-bold" />
                        </div>
                      </Field>
                      <Field label="السمك (مم)">
                        <input type="number" step="0.1" value={formData.thickness || ''} onChange={(e) => setFormData({ ...formData, thickness: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface rounded-xl border border-line font-bold" />
                      </Field>
                      <Field label="اللون">
                        <input value={formData.color} onChange={(e) => setFormData({ ...formData, color: e.target.value })} className="w-full px-3 py-2 bg-surface rounded-xl border border-line font-bold" />
                      </Field>
                      <Field label="التون">
                        <div className="space-y-2">
                          <div className="flex gap-2">
                            <select value={formData.tone} onChange={(e) => setFormData({ ...formData, tone: e.target.value })} className="min-w-0 flex-1 px-3 py-2 bg-surface rounded-xl border border-line font-bold">
                              <option value="">— اختر التون —</option>
                              {Array.from(new Set([...toneOptions, ...(formData.tone ? [formData.tone] : [])])).map((tone) => (
                                <option key={tone} value={tone}>{tone}</option>
                              ))}
                            </select>
                            <button type="button" onClick={() => formData.tone && onDeleteTone(formData.tone)} disabled={!formData.tone || !toneOptions.includes(formData.tone)} className="rounded-xl border border-danger-border px-2.5 font-bold text-danger hover:bg-danger-soft disabled:cursor-not-allowed disabled:opacity-40">حذف التون</button>
                          </div>
                          <div className="flex gap-2">
                            <input value={newTone} onChange={(event) => setNewTone(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (onAddTone(newTone)) setNewTone(''); } }} placeholder="أدخل تونًا جديدًا" className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 font-bold" />
                            <button type="button" onClick={() => { if (onAddTone(newTone)) setNewTone(''); }} disabled={!newTone.trim()} className="rounded-xl border border-accent-border px-2.5 font-bold text-primary hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-40">إضافة تون</button>
                          </div>
                        </div>
                      </Field>
                      <Field label="التشطيب">
                        <input value={formData.finish} onChange={(e) => setFormData({ ...formData, finish: e.target.value })} className="w-full px-3 py-2 bg-surface rounded-xl border border-line font-bold" />
                      </Field>
                    </div>
                  </section>

                  <section className="space-y-3 rounded-2xl border border-accent-border bg-accent-soft/70 p-4">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-primary"><Layers className="w-4 h-4" /> الوحدات والعدد والمترات</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                      <Field label="وحدة الأساس">
                        <select required value={formData.baseUnit} onChange={(e) => setFormData({ ...formData, baseUnit: e.target.value as UnitType | '' })} className="w-full px-3 py-2 bg-surface rounded-xl border border-accent-border font-bold">
                          <option value="">— اختر الوحدة —</option>
                          {profileUnitOptions.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                        </select>
                      </Field>
                      <Field label="وحدة البيع">
                        <select required value={formData.sellUnit} onChange={(e) => setFormData({ ...formData, sellUnit: e.target.value as UnitType | '' })} className="w-full px-3 py-2 bg-surface rounded-xl border border-accent-border font-bold">
                          <option value="">— اختر وحدة البيع —</option>
                          {profileUnitOptions.map((u) => <option key={u.value} value={u.value}>{u.label}</option>)}
                        </select>
                      </Field>
                      <Field label={`المترات / ${unitLabel} بالكرتونة`}>
                        <input type="number" step="0.001" value={formData.metersPerBox || ''} onChange={(e) => onMetersPerBoxChange(Number.parseFloat(e.target.value) || 0)} className="w-full px-3 py-2 bg-surface rounded-xl border border-accent-border font-bold" />
                      </Field>
                      <Field label="عدد القطع بالكرتونة">
                        <input type="number" min="1" step="1" value={formData.piecesPerBox || ''} onChange={(e) => onPiecesPerBoxChange(Number.parseInt(e.target.value, 10) || 0)} className="w-full px-3 py-2 bg-surface rounded-xl border border-accent-border font-bold" />
                      </Field>
                      <Field label="وزن الكرتونة (كجم)">
                        <input type="number" step="0.01" value={formData.weightPerBox || ''} onChange={(e) => setFormData({ ...formData, weightPerBox: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface rounded-xl border border-accent-border font-bold" />
                      </Field>
                      <div className="md:col-span-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="rounded-xl border border-accent-border bg-surface px-3 py-2">
                          <div className="text-[10px] font-bold text-muted">مساحة القطعة</div>
                          <div className="font-black text-primary">{round(areaPerPiece, 4)} م²</div>
                        </div>
                        <div className="rounded-xl border border-accent-border bg-surface px-3 py-2">
                          <div className="text-[10px] font-bold text-muted">تكلفة القطعة</div>
                          <div className="font-black text-primary">{CeramicMath.formatCurrency(costPerPiece)}</div>
                        </div>
                        <div className="rounded-xl border border-accent-border bg-surface px-3 py-2">
                          <div className="text-[10px] font-bold text-muted">قطع / متر</div>
                          <div className="font-black text-primary">{areaPerPiece > 0 ? round(1 / areaPerPiece, 2) : 0}</div>
                        </div>
                      </div>
                    </div>
                  </section>
                  </>}
                </div>
              )}

              {activeTab === 'pricing' && canManagePricing && (
                <section className="space-y-3">
                  <div className="flex items-center gap-1.5 text-sm font-extrabold text-ink"><Banknote className="w-4 h-4 text-success" /> {fc.pricingTitle}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                    <Field label={`${fc.costLabel} (${unitLabel})`}>
                      <input type="number" step="0.01" value={formData.costPrice || ''} onChange={(e) => setFormData({ ...formData, costPrice: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                    </Field>
                    <Field label={`${fc.sellingLabel} (${unitLabel})`}>
                      <input type="number" step="0.01" value={formData.sellingPriceM2 || ''} onChange={(e) => { const price = Number.parseFloat(e.target.value) || 0; setFormData({ ...formData, sellingPriceM2: price, sellingPriceBox: round(price * formData.metersPerBox) }); }} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold text-primary" />
                    </Field>
                    {formData.productType === 'CERAMIC' && <Field label="سعر الكرتونة">
                      <input type="number" step="0.01" value={formData.sellingPriceBox || ''} onChange={(e) => setFormData({ ...formData, sellingPriceBox: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                    </Field>}
                    {fc.showWholesalePrice && (
                    <Field label={`سعر الجملة (${unitLabel})`}>
                      <input type="number" step="0.01" value={formData.wholesalePriceM2 || ''} onChange={(e) => setFormData({ ...formData, wholesalePriceM2: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                    </Field>
                    )}
                    {fc.showMinSellingPrice && (
                    <Field label={`الحد الأدنى لسعر البيع (${unitLabel})`}>
                      <input type="number" step="0.01" value={formData.minSellingPriceM2 || ''} onChange={(e) => setFormData({ ...formData, minSellingPriceM2: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                    </Field>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-success-border bg-success-soft px-3 py-2">
                      <div>
                        <div className="text-[10px] font-bold text-success">ربح الوحدة</div>
                        <div className="font-black text-success">{CeramicMath.formatCurrency(profitPerMeter)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] font-bold text-success">هامش الربح</div>
                        <div className="font-black text-success">{round(profitMargin, 1)}%</div>
                      </div>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:grid-cols-3">
                    {fc.showStockLimits && (<>
                    <Field label={`حد الطلب الأدنى (${unitLabel})`}>
                      <input type="number" step="0.01" value={formData.minStockLevel || ''} onChange={(e) => setFormData({ ...formData, minStockLevel: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                    </Field>
                    <Field label="الحد الأقصى للمخزون">
                      <input type="number" step="0.01" value={formData.maxStockLevel || ''} onChange={(e) => setFormData({ ...formData, maxStockLevel: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                    </Field>
                    </>)}
                    <div className="rounded-xl border border-accent-border bg-accent-soft px-3 py-2">
                      <div className="text-[10px] font-bold text-primary">قيمة المخزون الافتتاحي</div>
                      <div className="font-black text-primary">{CeramicMath.formatCurrency(stockValue)}</div>
                    </div>
                  </div>
                </section>
              )}

              {activeTab === 'stock' && (
                <section className="space-y-3 rounded-2xl border border-warning-border bg-warning-soft/60 p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-warning"><Boxes className="w-4 h-4" /> المخزون الافتتاحي (عدد / كمية / مترات)</div>
                    {!editingProduct && <button type="button" onClick={onAddOpeningRow} disabled={openingRows.length >= warehouses.length} className="rounded-lg border border-warning bg-surface px-2.5 py-1 text-[11px] font-bold text-warning hover:bg-warning-soft disabled:cursor-not-allowed disabled:opacity-50">+ مخزن آخر</button>}
                  </div>

                  {editingProduct ? (
                    <div className="space-y-2">
                      {editStock.length === 0 ? (
                        <p className="rounded-xl border border-warning-border bg-surface px-3 py-3 text-[11px] text-muted">لا يوجد رصيد مسجل. استخدم زر "إضافة كمية للمخزون" من قائمة الأصناف.</p>
                      ) : editStock.map((row, i) => (
                        <div key={i} className="flex items-center justify-between rounded-xl border border-warning-border bg-surface px-3 py-2 text-[11px] font-bold">
                          <span className="text-ink-secondary">{row.warehouseName}</span>
                          <span className="text-warning">{CeramicMath.formatM2(row.quantityM2)}</span>
                        </div>
                      ))}
                      <p className="text-[10px] text-warning">لتعديل الرصيد استخدم زر إضافة كمية (PackagePlus) بجانب الصنف في القائمة.</p>
                    </div>
                  ) : (
                    <>
                      {openingRows.map((row, index) => (
                        <div key={index} className={`grid grid-cols-1 sm:grid-cols-2 items-end gap-2 rounded-xl border border-warning-border bg-surface p-3 ${formData.productType === 'CERAMIC' ? 'md:grid-cols-5' : 'md:grid-cols-3'}`}>
                          <Field label="المخزن">
                            <select value={row.warehouseId} onChange={(e) => setOpeningRows((rows) => rows.map((r, i) => i === index ? { ...r, warehouseId: e.target.value } : r))} className="w-full px-3 py-2 rounded-xl border border-warning font-bold">
                              <option value="">— اختر المخزن —</option>
                              {warehouses.filter((w) => w.id === row.warehouseId || !openingRows.some((other, otherIndex) => otherIndex !== index && other.warehouseId === w.id)).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                            </select>
                          </Field>
                          {formData.productType === 'CERAMIC' && <Field label="عدد الكراتين">
                            <input type="number" min="0" step="0.01" value={row.boxes || ''} onChange={(e) => onSetOpeningBy(index, 'boxes', Number.parseFloat(e.target.value) || 0)} className="w-full px-3 py-2 rounded-xl border border-warning font-bold" />
                          </Field>}
                          {formData.productType === 'CERAMIC' && <Field label="عدد القطع">
                            <input type="number" min="0" step="1" value={row.pieces || ''} onChange={(e) => onSetOpeningBy(index, 'pieces', Number.parseFloat(e.target.value) || 0)} className="w-full px-3 py-2 rounded-xl border border-warning font-bold" />
                          </Field>}
                          <Field label={`الكمية (${unitLabel})`}>
                            <input type="number" min="0" step="0.001" value={row.meters || ''} onChange={(e) => formData.productType === 'CERAMIC' ? onSetOpeningBy(index, 'meters', Number.parseFloat(e.target.value) || 0) : setOpeningRows((rows) => rows.map((r, i) => i === index ? { ...r, meters: Math.max(0, Number.parseFloat(e.target.value) || 0) } : r))} className="w-full px-3 py-2 rounded-xl border border-warning font-bold" />
                          </Field>
                          <button type="button" onClick={() => onRemoveOpeningRow(index)} className="rounded-xl border border-danger-border px-2 py-2 text-danger hover:bg-danger-soft" title="حذف السطر"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      ))}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-border bg-surface px-3 py-2 text-[11px]">
                        <span className="font-bold text-ink-secondary">قيمة المخزون الافتتاحي: <span className="text-warning">{CeramicMath.formatCurrency(stockValue)}</span></span>
                        {formData.productType === 'CERAMIC' && <span className="font-bold text-ink-secondary">إجمالي الكراتين: <span className="text-warning">{round(openingRows.reduce((s, r) => s + r.boxes, 0), 3)}</span> · القطع: <span className="text-warning">{Math.round(openingRows.reduce((s, r) => s + r.pieces, 0))}</span></span>}
                        <span className="font-bold text-ink-secondary">إجمالي المترات: <span className="text-warning">{round(openingRows.reduce((s, r) => s + r.meters, 0), 3)} {unitLabel}</span></span>
                      </div>
                    </>
                  )}
                </section>
              )}

              {activeTab === 'itemsMaster' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                    {[
                      { ok: !!formData.name.trim(), label: 'الاسم' },
                      { ok: !!formData.categoryId, label: 'التصنيف' },
                      { ok: !productCatalogActivity.requireItemClass || !!formData.itemClass, label: productCatalogActivity.itemClassLabel },
                      { ok: !!formData.baseUnit && !!formData.sellUnit, label: 'الوحدات' },
                      { ok: !fc.showSuppliers || formData.approvedSupplierIds.length > 0, label: 'مورد معتمد' },
                      { ok: !formData.trackExpiry || !!formData.expiryDate || formData.storageDurationDays > 0, label: 'الصلاحية' },
                    ].map((item) => (
                      <span key={item.label} className={`rounded-full border px-3 py-1 ${item.ok ? 'border-success-border bg-success-soft text-success' : 'border-warning-border bg-warning-soft text-warning'}`}>
                        {item.ok ? '✓' : '!'} {item.label}
                      </span>
                    ))}
                  </div>
                  <section className="space-y-3 rounded-2xl border border-primary/30 bg-accent-soft/60 p-4">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-primary"><ClipboardList className="w-4 h-4" /> التعريف والتصنيف</div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                      <Field label="اسم الصنف (عربي)">
                        <input value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                      </Field>
                      <Field label="اسم الصنف (إنجليزي)">
                        <input dir="ltr" value={formData.nameEn} onChange={(e) => setFormData({ ...formData, nameEn: e.target.value })} placeholder="English name" className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                      </Field>
                      {!productCatalogActivity.showItemClassInBasic && <Field label={productCatalogActivity.itemClassLabel}>
                        <select value={formData.itemClass} onChange={(e) => setFormData({ ...formData, itemClass: e.target.value as ItemClass | '' })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                          <option value="">— اختر —</option>
                          {itemClassOptions.map((itemClass) => <option key={itemClass.value} value={itemClass.value}>{itemClass.label}</option>)}
                        </select>
                      </Field>}
                    </div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {fc.showQr && (
                      <Field label="رمز QR">
                        <div className="flex gap-2">
                          <input dir="ltr" readOnly value={formData.qrCode || buildProductQrCode(formData.sku, formData.barcode)} className="min-w-0 flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono text-[11px]" />
                          <button type="button" title="توليد رمز QR جديد" onClick={() => setFormData({ ...formData, qrCode: buildProductQrCode(formData.sku, formData.barcode) })} className="rounded-xl border border-accent-border px-3 text-primary hover:bg-accent-soft"><RefreshCw className="h-4 w-4" /></button>
                        </div>
                      </Field>
                      )}
                      {fc.showValuation && (
                      <Field label="طريقة تقييم المخزون">
                        <select value={formData.valuationMethod} onChange={(e) => setFormData({ ...formData, valuationMethod: e.target.value as InventoryValuationMethod })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                          {INVENTORY_VALUATION_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                        </select>
                      </Field>
                      )}
                    </div>
                  </section>

                  <section className="space-y-3 rounded-2xl border border-warning-border bg-warning-soft/60 p-4">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-warning"><Boxes className="w-4 h-4" /> حدود المخزون والتوريد</div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
                      <Field label="الحد الأدنى للمخزون">
                        <input type="number" min="0" step="0.01" value={formData.minStockLevel || ''} onChange={(e) => setFormData({ ...formData, minStockLevel: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                      </Field>
                      <Field label="الحد الأقصى للمخزون">
                        <input type="number" min="0" step="0.01" value={formData.maxStockLevel || ''} onChange={(e) => setFormData({ ...formData, maxStockLevel: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                      </Field>
                      <Field label="نقطة إعادة الطلب">
                        <input type="number" min="0" step="0.01" value={formData.reorderPoint || ''} onChange={(e) => setFormData({ ...formData, reorderPoint: Number.parseFloat(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                      </Field>
                      {fc.showLeadTime && (
                      <Field label="مدة التوريد (يوم)">
                        <input type="number" min="0" step="1" value={formData.leadTimeDays || ''} onChange={(e) => setFormData({ ...formData, leadTimeDays: Number.parseInt(e.target.value, 10) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                      </Field>
                      )}
                    </div>
                  </section>

                  <section className="space-y-3 rounded-2xl border border-success-border bg-success-soft/60 p-4">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-success"><Layers className="w-4 h-4" /> {fc.trackingTitle}</div>
                    <div className="flex flex-wrap gap-4">
                      {fc.showLotTracking && <label className="flex items-center gap-2 text-xs font-bold">
                        <input type="checkbox" checked={formData.trackLot} onChange={(e) => setFormData({ ...formData, trackLot: e.target.checked })} className="h-4 w-4" /> يحتاج رقم تشغيلة (Lot)
                      </label>}
                      {fc.showSerialTracking && <label className="flex items-center gap-2 text-xs font-bold">
                        <input type="checkbox" checked={formData.trackSerials} onChange={(e) => setFormData({ ...formData, trackSerials: e.target.checked })} className="h-4 w-4" /> يحتاج رقمًا تسلسليًا (Serial)
                      </label>}
                      {fc.showExpiryTracking && <label className="flex items-center gap-2 text-xs font-bold">
                        <input type="checkbox" checked={formData.trackExpiry} onChange={(e) => setFormData({ ...formData, trackExpiry: e.target.checked, ...(e.target.checked ? {} : { expiryDate: '', storageDurationDays: 0 }) })} className="h-4 w-4" /> للصنف تاريخ صلاحية
                      </label>}
                    </div>
                    {fc.showExpiryTracking && (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <Field label="تاريخ الصلاحية" hint={formData.trackExpiry ? undefined : 'فعّل «للصنف تاريخ صلاحية» لإدخال التاريخ'}>
                        <input type="date" disabled={!formData.trackExpiry} value={formData.expiryDate} onChange={(e) => setFormData({ ...formData, expiryDate: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                      </Field>
                      <Field label="مدة التخزين (يوم)">
                        <input type="number" min="0" step="1" disabled={!formData.trackExpiry} value={formData.storageDurationDays || ''} onChange={(e) => setFormData({ ...formData, storageDurationDays: Number.parseInt(e.target.value, 10) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold" />
                      </Field>
                    </div>
                    )}
                  </section>

                  {fc.showSuppliers && (
                  <section className="space-y-3 rounded-2xl border border-line bg-surface-muted p-4">
                    <div className="text-sm font-extrabold text-ink">الموردون المعتمدون وأماكن التخزين</div>
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      <Field label="الموردون المعتمدون">
                        <select multiple value={formData.approvedSupplierIds} onChange={(e) => setFormData({ ...formData, approvedSupplierIds: Array.from(e.target.selectedOptions, (o) => o.value) })} className="h-28 w-full px-2 py-1 bg-surface rounded-xl border border-line font-bold">
                          {supplierOptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>
                      </Field>
                      <Field label="المخزن الافتراضي">
                        <select value={formData.defaultWarehouseId} onChange={(e) => setFormData({ ...formData, defaultWarehouseId: e.target.value })} className="w-full px-3 py-2 bg-surface rounded-xl border border-line font-bold">
                          <option value="">— بدون —</option>
                          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                        </select>
                      </Field>
                      <Field label="أماكن التخزين المناسبة">
                        <select multiple value={formData.storageLocationIds} onChange={(e) => setFormData({ ...formData, storageLocationIds: Array.from(e.target.selectedOptions, (o) => o.value) })} className="h-28 w-full px-2 py-1 bg-surface rounded-xl border border-line font-bold">
                          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                        </select>
                      </Field>
                    </div>
                  </section>
                  )}

                  {fc.showAltUnits && (
                  <section className="space-y-3 rounded-2xl border border-accent-border bg-accent-soft/50 p-4">
                    <div className="flex items-center justify-between">
                      <div className="text-sm font-extrabold text-primary">وحدات القياس البديلة ومعامل التحويل</div>
                      <button type="button" onClick={() => setFormData({ ...formData, altUnits: [...formData.altUnits, { unit: '', factor: 1 }] })} className="rounded-lg border border-primary px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-accent-soft">+ وحدة بديلة</button>
                    </div>
                    <datalist id="alt-unit-options">{[...profileUnitOptions.map((u) => u.label), ...businessConfig.customUnits].map((label) => <option key={label} value={label} />)}</datalist>
                    {formData.altUnits.length === 0 && <p className="text-[11px] text-muted">لا توجد وحدات بديلة. أضف وحدة لتحديد معامل التحويل إلى وحدة الأساس.</p>}
                    {formData.altUnits.map((alt, index) => (
                      <div key={index} className="grid grid-cols-1 gap-2 sm:grid-cols-3 items-end rounded-xl border border-accent-border bg-surface p-3">
                        <Field label="الوحدة">
                          <input list="alt-unit-options" value={alt.unit} placeholder="مثال: كرتونة" onChange={(e) => setFormData({ ...formData, altUnits: formData.altUnits.map((a, i) => i === index ? { ...a, unit: e.target.value } : a) })} className="w-full px-2 py-1.5 rounded-lg border border-line font-bold" />
                        </Field>
                        <Field label="معامل التحويل إلى الأساس" hint={alt.unit && alt.factor > 0 ? `1 ${alt.unit} = ${alt.factor} ${unitLabel}` : undefined}>
                          <input type="number" min="0" step="0.0001" value={alt.factor || ''} onChange={(e) => setFormData({ ...formData, altUnits: formData.altUnits.map((a, i) => i === index ? { ...a, factor: Number.parseFloat(e.target.value) || 0 } : a) })} className="w-full px-2 py-1.5 rounded-lg border border-line font-bold" />
                        </Field>
                        <button type="button" onClick={() => setFormData({ ...formData, altUnits: formData.altUnits.filter((_, i) => i !== index) })} className="rounded-lg border border-danger-border px-2 py-1.5 text-danger hover:bg-danger-soft" title="حذف"><Trash2 className="h-4 w-4" /></button>
                      </div>
                    ))}
                  </section>
                  )}
                </div>
              )}

              {activeTab === 'extras' && (
                <div className="space-y-5">
                  {(formData.productType === 'CERAMIC' || fc.showVariants) && (
                  <section className="space-y-3 rounded-2xl border border-accent-border bg-accent-soft/50 p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 text-sm font-extrabold text-primary"><GitBranch className="w-4 h-4" /> متغيرات الصنف (خصائص الصنف)</div>
                      <button type="button" onClick={onAddVariantDraft} className="rounded-lg border border-accent-border bg-surface px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-accent-soft">+ إضافة متغير</button>
                    </div>
                    {variants.length === 0 ? (
                      <p className="rounded-xl border border-accent-border bg-surface px-3 py-3 text-[11px] text-muted">لا توجد متغيرات. أضف متغيرات لتتبع الألوان والمقاسات المختلفة بنفس الصنف.</p>
                    ) : variants.map((v, index) => (
                      <div key={index} className="grid grid-cols-1 sm:grid-cols-2 items-end gap-2 rounded-xl border border-accent-border bg-surface p-3 md:grid-cols-7">
                        <Field label="اسم المتغير"><input value={v.variantName} onChange={(e) => onUpdateVariantDraft(index, { variantName: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-accent-border font-bold" /></Field>
                        <Field label="SKU"><input value={v.sku} onChange={(e) => onUpdateVariantDraft(index, { sku: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-accent-border font-mono" /></Field>
                        <Field label="الباركود"><input value={v.barcode} onChange={(e) => onUpdateVariantDraft(index, { barcode: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-accent-border font-mono" /></Field>
                        <Field label="اللون"><input value={v.color} onChange={(e) => onUpdateVariantDraft(index, { color: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-accent-border" /></Field>
                        <Field label="المقاس"><input value={v.size} onChange={(e) => onUpdateVariantDraft(index, { size: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-accent-border" /></Field>
                        <Field label="الفرز">
                          <select value={v.grade} onChange={(e) => onUpdateVariantDraft(index, { grade: e.target.value })} className="w-full px-2.5 py-2 rounded-lg border border-accent-border font-bold">
                            <option value="">— اختر الفرز —</option>
                            {gradeOptions.filter((option) => option.isActive || option.value === v.grade).map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
                          </select>
                        </Field>
                        <div className="flex items-end gap-1">
                          <Field label="سعر المتر"><input type="number" value={v.sellingPriceM2 || ''} onChange={(e) => onUpdateVariantDraft(index, { sellingPriceM2: Number.parseFloat(e.target.value) || 0 })} className="w-full px-2.5 py-2 rounded-lg border border-accent-border" /></Field>
                          <button type="button" onClick={() => onRemoveVariantDraft(index)} className="mb-0.5 rounded-lg border border-danger-border p-2 text-danger hover:bg-danger-soft"><Trash2 className="w-4 h-4" /></button>
                        </div>
                      </div>
                    ))}
                  </section>
                  )}

                  <section className="space-y-3 rounded-2xl border border-accent-border bg-accent-soft/50 p-4">
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-primary"><SlidersHorizontal className="w-4 h-4" /> خصائص ومواصفات إضافية</div>
                    {attributes.filter((attribute) => !attribute.appliesToCategoryId || attribute.appliesToCategoryId === formData.categoryId).length === 0 ? (
                      <p className="rounded-xl border border-accent-border bg-surface px-3 py-3 text-[11px] text-muted">لا توجد خصائص معرّفة. يمكنك إدارتها من صفحة خصائص المنتجات.</p>
                    ) : (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 md:grid-cols-3">
                        {attributes
                          .filter((attribute) => !attribute.appliesToCategoryId || attribute.appliesToCategoryId === formData.categoryId)
                          .map((attr) => {
                            const value = attributeValues[attr.id] || '';
                            const options = attr.values;
                            const update = (next: string) => setAttributeValues((previous) => ({
                              ...previous,
                              [attr.id]: next,
                            }));
                            const commonClass = 'w-full px-3 py-2 bg-surface rounded-xl border border-accent-border font-bold';
                            let control: React.ReactNode;

                            if (attr.dataType === 'BOOLEAN') {
                              control = (
                                <select value={value} onChange={(event) => update(event.target.value)} className={commonClass}>
                                  <option value="">— بدون —</option>
                                  <option value="true">نعم</option>
                                  <option value="false">لا</option>
                                </select>
                              );
                            } else if (attr.dataType === 'MULTI_SELECT' && options.length > 0) {
                              let selected: string[] = [];
                              try {
                                const parsed: unknown = value ? JSON.parse(value) : [];
                                if (Array.isArray(parsed)) selected = parsed.filter((item): item is string => typeof item === 'string');
                              } catch {
                                selected = value ? value.split(',').map((item) => item.trim()).filter(Boolean) : [];
                              }
                              control = (
                                <select
                                  multiple
                                  value={selected}
                                  onChange={(event) => update(JSON.stringify(
                                    Array.from(event.currentTarget.selectedOptions, (option) => option.value),
                                  ))}
                                  className={`${commonClass} min-h-24`}
                                >
                                  {options.map((option) => <option key={option.id} value={option.value}>{option.label}</option>)}
                                </select>
                              );
                            } else if (attr.dataType === 'SELECT' && options.length > 0) {
                              control = (
                                <select value={value} onChange={(event) => update(event.target.value)} className={commonClass}>
                                  <option value="">— بدون —</option>
                                  {options.map((option) => <option key={option.id} value={option.value}>{option.label}</option>)}
                                </select>
                              );
                            } else {
                              const inputType = attr.dataType === 'NUMBER'
                                ? 'number'
                                : attr.dataType === 'DATE'
                                  ? 'date'
                                  : 'text';
                              control = (
                                <input
                                  type={inputType}
                                  step={inputType === 'number' ? 'any' : undefined}
                                  value={value}
                                  onChange={(event) => update(event.target.value)}
                                  className={commonClass}
                                />
                              );
                            }

                            return (
                              <Field
                                key={attr.id}
                                label={`${attr.name}${attr.isRequired ? ' *' : ''}${attr.unit ? ` (${attr.unit})` : ''}`}
                              >
                                {control}
                              </Field>
                            );
                          })}
                      </div>
                    )}
                  </section>
                  <OperationalFieldsForm
                    fields={operationalFields}
                    values={operationalFieldValues}
                    onChange={setOperationalFieldValues}
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                <div className="flex items-center gap-1.5 text-[11px] text-muted">
                  {formData.categoryId && (formData.brandId || !(fc.showBrand || formData.productType === 'CERAMIC')) ? <CheckCircle className="w-3.5 h-3.5 text-success" /> : <AlertTriangle className="w-3.5 h-3.5 text-warning" />}
                  <span>{formData.categoryId && (formData.brandId || !(fc.showBrand || formData.productType === 'CERAMIC')) ? 'البيانات الأساسية مكتملة وجاهزة للحفظ' : (fc.showBrand || formData.productType === 'CERAMIC') ? 'يجب تحديد النوع والماركة قبل الحفظ' : 'يجب تحديد التصنيف قبل الحفظ'}</span>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => onClose()} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl hover:bg-surface-sunken">إلغاء</button>
                  <button type="submit" disabled={isSaving} className="flex items-center gap-2 px-6 py-2 bg-primary hover:bg-primary disabled:opacity-60 text-white font-black rounded-xl shadow-lg shadow-primary/30">
                    {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    {editingProduct ? 'حفظ التعديلات' : 'حفظ الصنف'}
                  </button>
                </div>
              </div>
            </form>
          </div>
          {showFieldPreferences && !editingProduct && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-primary/50 p-4" role="dialog" aria-modal="true" aria-labelledby="product-field-preferences-title">
              <section className="flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-surface shadow-2xl">
                <header className="border-b border-line px-5 py-4">
                  <h4 id="product-field-preferences-title" className="font-extrabold text-ink">اختيار الخانات المحفوظة</h4>
                  <p className="mt-1 text-xs text-muted">حدد الخانات التي تريد تكرار قيمها في المنتجات التالية. عند إلغاء تحديد خانة ستعود إلى وضعها الافتراضي.</p>
                </header>
                <div className="grid gap-2 overflow-y-auto p-5 sm:grid-cols-2">
                  {fieldPreferenceOptions.map((option) => (
                    <label key={option.key} className="flex cursor-pointer items-center gap-2 rounded-lg border border-line px-3 py-2 text-xs font-bold text-ink hover:bg-surface-muted">
                      <input
                        type="checkbox"
                        checked={selectedFieldKeys.includes(option.key)}
                        onChange={(event) => setSelectedFieldKeys((current) => event.target.checked
                          ? [...new Set([...current, option.key])]
                          : current.filter((key) => key !== option.key))}
                        className="h-4 w-4 accent-primary"
                      />
                      {option.label}
                    </label>
                  ))}
                </div>
                <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-4">
                  <span className="text-xs text-muted">المحدد: {selectedFieldKeys.length}</span>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setShowFieldPreferences(false)} className="rounded-lg bg-surface-sunken px-4 py-2 text-xs font-bold text-ink hover:bg-surface-sunken">رجوع</button>
                    <button type="button" onClick={() => { if (onSaveSelectedFields(selectedFieldKeys)) setShowFieldPreferences(false); }} className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-primary">حفظ الاختيار</button>
                  </div>
                </footer>
              </section>
            </div>
          )}
        </div>
  );
};
