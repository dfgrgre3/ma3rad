import React from 'react';
import { Package, Edit, ArrowRight } from 'lucide-react';
import { Product } from '../../../types';
import { getProductUnitLabel } from '../../../utils/products/productUnits';
import { TABS, Tab } from './constants';
import { gradeLabel } from '../../../components/products/productFormModel';
import { fmt } from './format';
import { StockSummary } from '../../../types/products/productDetailPage';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useBusinessProfileMeta, useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';
import { prodTpl } from '../../../config/productsActivityCopy';

interface ProductDetailHeaderProps {
  product: Product;
  stock: StockSummary;
  canEdit: boolean;
  tab: Tab;
  onTabChange: (tab: Tab) => void;
  onBack: () => void;
  onEdit: () => void;
}

export const ProductDetailHeader: React.FC<ProductDetailHeaderProps> = ({ product, stock, canEdit, tab, onTabChange, onBack, onEdit }) => {
  const can = usePermission();
  const canViewInventory = can('inventory.view');
  const productsLabel = useBusinessTerm('entities.products.plural');
  const { label: businessProfileLabel } = useBusinessProfileMeta();
  const pc = useProductsActivityCopy();
  const tabLabel = (id: Tab): string => ({
    overview: pc.tabOverview, batches: pc.tabBatches, inventory: pc.tabInventory,
    sales: pc.tabSales, purchases: pc.tabPurchases, pricing: pc.tabPricing,
    variants: pc.tabVariants, images: pc.tabImages, documents: pc.tabDocuments,
    history: pc.tabHistory, activity: pc.tabActivity,
  }[id]);

  return (
    <div className="bg-surface border-b border-line px-6 py-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <button onClick={onBack} className="rounded-xl border border-line p-2 text-muted hover:bg-surface-sunken" title="رجوع">
            <ArrowRight className="w-4 h-4" />
          </button>
          <div className="w-14 h-14 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center"><Package className="w-7 h-7 text-primary" /></div>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${product.isActive ? 'bg-success/10 text-success' : 'bg-surface-sunken text-muted'}`}>{product.isActive ? pc.activeBadge : pc.inactiveBadge}</span>
              {product.productType !== 'GENERAL' && <span className="text-[10px] px-2 py-0.5 rounded-full bg-primary/10 text-primary font-bold">{gradeLabel(product.grade)}</span>}
            </div>
            <h1 className="text-lg font-black text-ink">{product.name}</h1>
            <div className="mt-1 text-[11px] font-bold text-primary">{productsLabel} · {businessProfileLabel}</div>
            <div className="flex items-center gap-3 text-xs text-muted mt-0.5">
              <span>#{product.sku}</span>
              <span>{pc.barcodeLabel}: {product.barcode}</span>
              {product.categoryName && <span>{product.categoryName}</span>}
              {product.brandName && <span>{product.brandName}</span>}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          {canViewInventory && <div className="text-center px-3 py-2 bg-surface-sunken rounded-xl">
            <div className="text-base font-black text-primary">{fmt(stock.totalM2)}</div>
            <div className="text-[10px] text-muted">{product.productType === 'GENERAL' ? prodTpl(pc.availableTemplate, { unit: getProductUnitLabel(product) }) : prodTpl(pc.availableTemplate, { unit: 'م²' })}</div>
          </div>}
          {canViewInventory && product.productType !== 'GENERAL' && <div className="text-center px-3 py-2 bg-surface-sunken rounded-xl">
            <div className="text-base font-black text-ink">{fmt(stock.totalBoxes)}</div>
            <div className="text-[10px] text-muted">{pc.boxUnitLabel}</div>
          </div>}
          {canViewInventory && product.productType !== 'GENERAL' && <div className="text-center px-3 py-2 bg-surface-sunken rounded-xl">
            <div className="text-base font-black text-ink">{fmt(stock.totalPieces)}</div>
            <div className="text-[10px] text-muted">{pc.pieceUnitLabel}</div>
          </div>}
          {canEdit && (
            <button onClick={onEdit} className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-sm font-semibold transition">
              <Edit className="w-4 h-4" /> {pc.editLabel}
            </button>
          )}
        </div>
      </div>

      <div className="flex gap-1 mt-4 overflow-x-auto">
        {TABS.filter((t) => {
          if (t.id === 'batches' && product.productType === 'GENERAL') return false;
          if ((t.id === 'batches' || t.id === 'inventory' || t.id === 'history') && !canViewInventory) return false;
          if (t.id === 'sales' && !can('sales.view')) return false;
          if (t.id === 'purchases' && !can('purchases.view')) return false;
          if (t.id === 'pricing' && !can('pricing.view')) return false;
          if (t.id === 'documents' && !can('documents.view')) return false;
          if (t.id === 'activity' && !can('audit.view')) return false;
          return true;
        }).map((t) => {
          const Icon = t.icon;
          return (
            <button key={t.id} onClick={() => onTabChange(t.id)} className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${tab === t.id ? 'bg-primary text-white shadow-md shadow-primary/20' : 'text-muted hover:bg-surface-sunken hover:text-ink'}`}>
              <Icon className="w-3.5 h-3.5" /> {tabLabel(t.id)}
            </button>
          );
        })}
      </div>
    </div>
  );
};
