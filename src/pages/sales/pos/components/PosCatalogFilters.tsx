import React, { useId, useState } from 'react';
import {
  Calculator, Camera, ChevronDown, Layers, ListFilter, Package, Search, X, Scale } from 'lucide-react';
import type { Product, Warehouse } from '../../../../types';
import type { CategoryWithCount } from '../../../../services/domains/products/CategoryService';
import type { SortMode } from '../../../../types/pos';
import type { ProductGradeOption } from '../../../../services/domains/products/OperationalFieldService';
import { formatProductQuantity } from '../../../../utils/products/productUnits';
import { ActivityGate } from '../../../../components/ui/ActivityGate';
import { usePosActivityCopy } from '../../../../hooks/pages/sales/pos/usePosActivityCopy';
import { posTpl } from '../../../../config/posActivityCopy';
import { CeramicMath } from '../../../../utils/products/ceramicMath';

export interface PosCatalogFiltersProps {
  barcodeInputRef: React.RefObject<HTMLInputElement>;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onSearchSubmit: (event: React.FormEvent) => void;
  /** Present only when an electronic scale is configured and available. */
  onReadScale?: () => void;
  warehouses: Warehouse[];
  selectedWarehouseId: string;
  onWarehouseChange: (warehouseId: string) => void;
  sortMode: SortMode;
  onSortModeChange: (mode: SortMode) => void;
  inStockOnly: boolean;
  onToggleInStockOnly: () => void;
  visibleBrands: [string, string][];
  selectedBrand: string;
  onBrandChange: (brandId: string) => void;
  hasCeramicCatalog: boolean;
  selectedGrade: string;
  gradeOptions: ProductGradeOption[];
  onGradeChange: (grade: string) => void;
  visibleSizes: string[];
  selectedSize: string;
  onSizeChange: (size: string) => void;
  visibleColors: string[];
  selectedColor: string;
  onColorChange: (color: string) => void;
  onOpenCalculator: () => void;
  productsCount: number;
  visibleCategories: CategoryWithCount[];
  selectedCategory: string;
  onCategoryChange: (categoryId: string) => void;
  resultCount: number;
  hasActiveFilters: boolean;
  onClearFilters: () => void;
  searchSuggestions?: Product[];
  onSelectSuggestion?: (product: Product) => void;
  stockOf?: (productId: string) => number;
  onOpenCameraScanner?: () => void;
  suppliers?: { id: string; name: string }[];
  selectedSupplier?: string;
  onSupplierChange?: (supplierId: string) => void;
  minPrice?: string;
  maxPrice?: string;
  onMinPriceChange?: (value: string) => void;
  onMaxPriceChange?: (value: string) => void;
  minStock?: string;
  maxStock?: string;
  onMinStockChange?: (value: string) => void;
  onMaxStockChange?: (value: string) => void;
  priceBounds?: { min: number; max: number };
}

const controlCls = 'h-10 px-3 bg-surface-muted border border-line rounded-xl text-xs font-bold text-ink focus:outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition';

export const PosCatalogFilters: React.FC<PosCatalogFiltersProps> = ({
  barcodeInputRef,
  searchQuery,
  onSearchQueryChange,
  onSearchSubmit,
  onReadScale,
  warehouses,
  selectedWarehouseId,
  onWarehouseChange,
  sortMode,
  onSortModeChange,
  inStockOnly,
  onToggleInStockOnly,
  visibleBrands,
  selectedBrand,
  onBrandChange,
  hasCeramicCatalog,
  selectedGrade,
  gradeOptions,
  onGradeChange,
  visibleSizes,
  selectedSize,
  onSizeChange,
  visibleColors,
  selectedColor,
  onColorChange,
  onOpenCalculator,
  productsCount,
  visibleCategories,
  selectedCategory,
  onCategoryChange,
  resultCount,
  hasActiveFilters,
  onClearFilters,
  searchSuggestions = [],
  onSelectSuggestion,
  stockOf = () => 0,
  onOpenCameraScanner,
  suppliers = [],
  selectedSupplier = 'ALL',
  onSupplierChange,
  minPrice = '',
  maxPrice = '',
  onMinPriceChange,
  onMaxPriceChange,
  minStock = '',
  maxStock = '',
  onMinStockChange,
  onMaxStockChange,
  priceBounds,
}) => {
  const copy = usePosActivityCopy();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const suggestionListId = useId();
  const suggestions = searchSuggestions.slice(0, 8);
  const suggestionsOpen = Boolean(searchQuery.trim() && suggestions.length && onSelectSuggestion);
  const closeSuggestions = () => setActiveSuggestionIndex(-1);
  const advancedActiveCount = [
    inStockOnly,
    selectedBrand !== 'ALL',
    selectedGrade !== 'ALL',
    selectedSize !== 'ALL',
    selectedColor !== 'ALL',
    selectedSupplier !== 'ALL',
    minPrice !== '',
    maxPrice !== '',
    minStock !== '',
    maxStock !== '',
  ].filter(Boolean).length;

  return (
    <div className="shrink-0 space-y-2 border-b border-line bg-surface px-3 pb-2 pt-2">
      {/* ═══ الصف الأول: البحث (مركز العمل) + المخزن + الترتيب ═══ */}
      <div className="flex items-center gap-2">
        <div className="flex-1 min-w-0 relative">
          <form onSubmit={onSearchSubmit} className="relative">
            <label htmlFor="pos-product-search" className="sr-only">{copy.searchAriaLabel}</label>
            <Search className="w-5 h-5 absolute right-3.5 top-1/2 -translate-y-1/2 text-primary pointer-events-none" />
            <input
              id="pos-product-search"
              ref={barcodeInputRef}
              type="text"
              aria-label={copy.searchAriaLabel}
              placeholder={copy.searchPlaceholder}
              value={searchQuery}
              onChange={(e) => { onSearchQueryChange(e.target.value); closeSuggestions(); }}
              className="w-full h-11 pl-10 pr-11 bg-accent-soft/60 border-2 border-accent-border rounded-2xl text-sm font-bold placeholder-muted focus:outline-none focus:ring-2 focus:ring-primary/40 focus:border-primary transition"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={suggestionsOpen}
              aria-controls={suggestionListId}
              aria-activedescendant={activeSuggestionIndex >= 0 ? `${suggestionListId}-option-${activeSuggestionIndex}` : undefined}
              onKeyDown={(event) => {
                if (!suggestionsOpen) return;
                if (event.key === 'ArrowDown') {
                  event.preventDefault();
                  setActiveSuggestionIndex((index) => Math.min(index + 1, suggestions.length - 1));
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault();
                  setActiveSuggestionIndex((index) => Math.max(index - 1, 0));
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setActiveSuggestionIndex(-1);
                  if (activeSuggestionIndex >= 0) return;
                  onSearchQueryChange('');
                } else if (event.key === 'Enter' && activeSuggestionIndex >= 0) {
                  event.preventDefault();
                  onSelectSuggestion?.(suggestions[activeSuggestionIndex]);
                  setActiveSuggestionIndex(-1);
                }
              }}
            />
            {searchQuery && (
              <button
                type="button"
                aria-label={copy.clearSearchAriaLabel}
                onClick={() => { onSearchQueryChange(''); closeSuggestions(); }}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink p-1"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </form>
          {onReadScale && (
            <button type="button" onClick={onReadScale} title="قراءة الوزن من الميزان وتطبيقه على آخر صنف"
              className="absolute left-12 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-lg bg-primary/10 px-2 py-1 text-[11px] font-bold text-primary hover:bg-primary/20">
              <Scale className="h-3.5 w-3.5" /> وزن
            </button>
          )}
          {suggestionsOpen && (
            <div id={suggestionListId} role="listbox" aria-label={copy.suggestionsAriaLabel} className="selection-list absolute z-30 mt-1.5 w-full max-h-80 overflow-y-auto">
              {suggestions.map((product, index) => (
                <button
                  key={product.id}
                  id={`${suggestionListId}-option-${index}`}
                  type="button"
                  role="option"
                  aria-selected={activeSuggestionIndex === index}
                  onMouseEnter={() => setActiveSuggestionIndex(index)}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => { onSelectSuggestion?.(product); setActiveSuggestionIndex(-1); }}
                  className={`selection-list__row w-full text-right px-4 py-2.5 text-xs flex items-center justify-between gap-3 last:border-0 ${activeSuggestionIndex === index ? 'bg-accent-soft' : ''}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate font-bold">{product.name}</span>
                    <span className="mt-1 block text-[10px] text-muted">
                      {product.sku || product.barcode || copy.noSkuLabel} · {Number(product.sellingPriceM2 || 0).toLocaleString('ar-EG')} {CeramicMath.getCurrencySymbol()}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-muted">{copy.availablePrefix} {formatProductQuantity(stockOf(product.id), product)}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {onOpenCameraScanner && (
          <button
            type="button"
            onClick={onOpenCameraScanner}
            title={copy.cameraTitle}
            aria-label={copy.cameraTitle}
            className="h-11 w-11 shrink-0 flex items-center justify-center rounded-2xl bg-surface-muted border border-line text-primary hover:border-primary hover:bg-accent-soft transition"
          >
            <Camera className="w-5 h-5" />
          </button>
        )}

        <label htmlFor="pos-warehouse-filter" className="sr-only">{copy.warehouseFilterAriaLabel}</label>
        <select
          id="pos-warehouse-filter"
          aria-label={copy.warehouseFilterAriaLabel}
          value={selectedWarehouseId}
          onChange={(e) => onWarehouseChange(e.target.value)}
          className={`${controlCls} min-w-0 w-[34%] flex-1 sm:flex-none sm:max-w-[180px]`}
        >
          {warehouses.map((w) => (
            <option key={w.id} value={w.id}>{copy.warehousePrefix} {w.name}</option>
          ))}
        </select>

        <label htmlFor="pos-sort-mode" className="sr-only">{copy.sortFilterAriaLabel}</label>
        <select
          id="pos-sort-mode"
          aria-label={copy.sortFilterAriaLabel}
          value={sortMode}
          onChange={(e) => onSortModeChange(e.target.value as SortMode)}
          className={`${controlCls} min-w-0 w-[29%] flex-1 sm:flex-none sm:max-w-[150px]`}
        >
          <option value="NAME">{copy.sortNameLabel}</option>
          <option value="PRICE_ASC">{copy.sortPriceAscLabel}</option>
          <option value="PRICE_DESC">{copy.sortPriceDescLabel}</option>
          <option value="STOCK_DESC">{copy.sortStockDescLabel}</option>
        </select>

        <button
          type="button"
          aria-pressed={filtersOpen}
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((v) => !v)}
          title={copy.filtersAdvancedTitle}
          className={`h-10 flex items-center gap-1.5 px-3 rounded-xl text-xs font-bold border transition ${
            filtersOpen || advancedActiveCount > 0
              ? 'bg-primary text-white border-primary'
              : 'bg-surface-muted border-line text-ink hover:border-line-strong'
          }`}
        >
          <ListFilter className="w-4 h-4" />
          <span className="hidden sm:inline">{copy.filtersButtonLabel}</span>
          {advancedActiveCount > 0 && (
            <span className={`min-w-5 h-5 px-1 rounded-full text-[10px] font-black flex items-center justify-center ${filtersOpen ? 'bg-surface text-primary' : 'bg-primary text-white'}`}>
              {advancedActiveCount}
            </span>
          )}
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {/* ═══ صف الفلاتر المتقدمة (قابل للطي) ═══ */}
      {filtersOpen && (
        <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-line">
          <button
            type="button"
            aria-pressed={inStockOnly}
            onClick={onToggleInStockOnly}
            className={`flex items-center gap-1.5 h-9 px-3 rounded-xl text-xs font-bold border transition ${
              inStockOnly
                ? 'bg-success text-white border-success'
                : 'bg-surface-muted border-line hover:border-line-strong text-ink'
            }`}
          >
            <Package className="w-4 h-4" /> {copy.inStockOnlyLabel}
          </button>

          <label htmlFor="pos-brand-filter" className="sr-only">{copy.brandFilterLabel}</label>
          <select id="pos-brand-filter" aria-label={copy.brandFilterLabel} value={selectedBrand} onChange={(e) => onBrandChange(e.target.value)} className={`${controlCls} h-9`}>
            <option value="ALL">{copy.brandAllLabel}</option>{visibleBrands.map(([id, name]) => <option key={id} value={id}>{name || copy.noBrandLabel}</option>)}
          </select>

          {hasCeramicCatalog && (
            <ActivityGate element="grade-filter" atPath="/pos">
              <label htmlFor="pos-grade-filter" className="sr-only">{copy.gradeFilterAriaLabel}</label>
              <select id="pos-grade-filter" aria-label={copy.gradeFilterAriaLabel} value={selectedGrade} onChange={(e) => onGradeChange(e.target.value)} className={`${controlCls} h-9`}>
                <option value="ALL">{copy.gradeAllLabel}</option>{gradeOptions.map((grade) => <option key={grade.value} value={grade.value}>{grade.label}</option>)}
              </select>
              <ActivityGate element="size-filter" atPath="/pos">
              {visibleSizes.length > 0 && (
                <>
                  <label htmlFor="pos-size-filter" className="sr-only">{copy.sizeFilterAriaLabel}</label>
                  <select id="pos-size-filter" aria-label={copy.sizeFilterAriaLabel} value={selectedSize} onChange={(e) => onSizeChange(e.target.value)} className={`${controlCls} h-9`}>
                    <option value="ALL">{copy.sizeAllLabel}</option>{visibleSizes.map((size) => <option key={size} value={size}>{size}</option>)}
                  </select>
                </>
              )}
              </ActivityGate>
            </ActivityGate>
          )}
          {visibleColors.length > 0 && (
            <ActivityGate element="color-filter" atPath="/pos">
              <label htmlFor="pos-color-filter" className="sr-only">{copy.colorFilterAriaLabel}</label>
              <select id="pos-color-filter" aria-label={copy.colorFilterAriaLabel} value={selectedColor} onChange={(e) => onColorChange(e.target.value)} className={`${controlCls} h-9`}>
                <option value="ALL">{copy.colorAllLabel}</option>{visibleColors.map((color) => <option key={color} value={color}>{color}</option>)}
              </select>
            </ActivityGate>
          )}

          {suppliers.length > 0 && onSupplierChange && (
            <ActivityGate element="supplier-filter" atPath="/pos">
              <label htmlFor="pos-supplier-filter" className="sr-only">{copy.supplierFilterAriaLabel}</label>
              <select id="pos-supplier-filter" aria-label={copy.supplierFilterAriaLabel} value={selectedSupplier} onChange={(e) => onSupplierChange(e.target.value)} className={`${controlCls} h-9`}>
                <option value="ALL">{copy.supplierAllLabel}</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </ActivityGate>
          )}

          {(onMinPriceChange || onMaxPriceChange) && (
            <div className="flex items-center gap-1" dir="ltr">
              <label htmlFor="pos-min-price" className="sr-only">{copy.minPriceAriaLabel}</label>
              <input
                id="pos-min-price"
                type="number"
                min={0}
                inputMode="decimal"
                placeholder={priceBounds && priceBounds.max > 0 ? `${copy.minPricePlaceholder} ${priceBounds.min}` : copy.minPricePlaceholder}
                value={minPrice}
                onChange={(e) => onMinPriceChange?.(e.target.value)}
                className={`${controlCls} h-9 w-24`}
                title={copy.minPriceTitle}
              />
              <span className="text-[10px] text-muted font-bold">–</span>
              <label htmlFor="pos-max-price" className="sr-only">{copy.maxPriceAriaLabel}</label>
              <input
                id="pos-max-price"
                type="number"
                min={0}
                inputMode="decimal"
                placeholder={priceBounds && priceBounds.max > 0 ? `${copy.maxPricePlaceholder} ${priceBounds.max}` : copy.maxPricePlaceholder}
                value={maxPrice}
                onChange={(e) => onMaxPriceChange?.(e.target.value)}
                className={`${controlCls} h-9 w-24`}
                title={copy.maxPriceTitle}
              />
            </div>
          )}

          {(onMinStockChange || onMaxStockChange) && (
            <ActivityGate element="stock-range-filter" atPath="/pos">
            <div className="flex items-center gap-1" dir="ltr">
              <label htmlFor="pos-min-stock" className="sr-only">{copy.minStockAriaLabel}</label>
              <input
                id="pos-min-stock"
                type="number"
                min={0}
                inputMode="decimal"
                placeholder={copy.minStockPlaceholder}
                value={minStock}
                onChange={(e) => onMinStockChange?.(e.target.value)}
                className={`${controlCls} h-9 w-24`}
                title={copy.minStockTitle}
              />
              <span className="text-[10px] text-muted font-bold">–</span>
              <label htmlFor="pos-max-stock" className="sr-only">{copy.maxStockAriaLabel}</label>
              <input
                id="pos-max-stock"
                type="number"
                min={0}
                inputMode="decimal"
                placeholder={copy.maxStockPlaceholder}
                value={maxStock}
                onChange={(e) => onMaxStockChange?.(e.target.value)}
                className={`${controlCls} h-9 w-24`}
                title={copy.maxStockTitle}
              />
            </div>
            </ActivityGate>
          )}

          {hasCeramicCatalog && (
            <ActivityGate element="catalog-calculator" atPath="/pos">
            <button
              type="button"
              onClick={onOpenCalculator}
              className="flex items-center gap-1.5 h-9 px-3 bg-warning/10 hover:bg-warning/20 text-warning border border-warning/30 rounded-xl text-xs font-bold transition"
            >
              <Calculator className="w-4 h-4" /> {copy.calculatorLabel === 'مقايسة' ? 'حاسبة المقايسة' : copy.calculatorLabel}
            </button>
            </ActivityGate>
          )}
        </div>
      )}

      {/* ═══ صف التصنيفات + عدد النتائج ═══ */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 min-w-0">
          <button
            type="button"
            aria-pressed={selectedCategory === 'ALL'}
            onClick={() => onCategoryChange('ALL')}
            className={`shrink-0 h-8 px-3 rounded-lg text-[11px] font-bold border transition ${
              selectedCategory === 'ALL'
                ? 'bg-primary text-white border-primary shadow-sm'
                : 'bg-surface-muted border-line hover:border-line-strong'
            }`}
          >
            <Layers className="w-3.5 h-3.5 inline ml-1" />
            {posTpl(copy.categoryAllTemplate, { count: productsCount })}
          </button>
          {visibleCategories.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={selectedCategory === c.id}
              onClick={() => onCategoryChange(c.id)}
              className={`shrink-0 h-8 px-3 rounded-lg text-[11px] font-bold border transition ${
                selectedCategory === c.id
                  ? 'bg-primary text-white border-primary shadow-sm'
                  : 'bg-surface-muted border-line hover:border-line-strong'
              }`}
            >
              {c.name} ({c.productCount})
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 shrink-0 text-[11px] text-muted">
          <span className="hidden xs:inline">{posTpl(copy.resultsCountTemplate, { count: resultCount, noun: copy.itemNoun })}</span>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onClearFilters}
              className="font-bold text-primary hover:text-primary whitespace-nowrap"
            >
              {copy.clearFiltersLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
