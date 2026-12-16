import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { 
  Tags, Plus, Search, Edit, Trash2, 
  Globe, X, CheckCircle, AlertCircle, Package, Loader2
} from 'lucide-react';
import { BrandService, BrandWithCount } from '../../../services/domains/products/BrandService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';
import { prodTpl } from '../../../config/productsActivityCopy';

// Singleton instance to prevent re-creation on every render
const brandService = new BrandService();

export const BrandsPage: React.FC = () => {
  const pc = useProductsActivityCopy();
  const tpl = (t: string, vars: Record<string, string | number>) => prodTpl(t, vars);
  const can = usePermission();
  const canCreate = can('brands.create');
  const canUpdate = can('brands.update');
  const canDelete = can('brands.delete');
  const [brands, setBrands] = useState<BrandWithCount[]>([]);
  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<BrandWithCount | null>(null);
  const [formData, setFormData] = useState({ name: '', country: '' });
  const [isLoading, setIsLoading] = useState(true);
  const [notification, setNotification] = useState<{type: 'success' | 'error', message: string} | null>(null);

  // --- Helpers ---
  const showNotification = useCallback((type: 'success' | 'error', message: string) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), 3000);
  }, []);

  const loadBrands = useCallback(async () => {
    try {
      setIsLoading(true);
      const brs = brandService.getAllBrands();
      setBrands(brs);
    } catch (e: any) {
      console.error(e);
      showNotification('error', tpl(pc.brandLoadErrorTemplate, { error: e.message }));
    } finally {
      setIsLoading(false);
    }
  }, [showNotification]);

  useEffect(() => {
    loadBrands();
  }, [loadBrands]);

  // Smart filtering: Case insensitive + Arabic support
  const filteredBrands = useMemo(() => {
    if (!search.trim()) return brands;
    const term = search.toLowerCase().trim();
    return brands.filter(b => 
      b.name.toLowerCase().includes(term) || 
      (b.country && b.country.toLowerCase().includes(term))
    );
  }, [brands, search]);

  // --- Handlers ---
  const handleOpenAddModal = () => {
    setEditingBrand(null);
    setFormData({ name: '', country: '' });
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (brand: BrandWithCount) => {
    setEditingBrand(brand);
    setFormData({ name: brand.name, country: brand.country || '' });
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingBrand) {
        brandService.updateBrand(editingBrand.id, {
          name: formData.name.trim(),
          country: formData.country.trim() || undefined
        });
        showNotification('success', pc.brandUpdatedToast);
      } else {
        brandService.createBrand(formData.name.trim(), formData.country.trim() || undefined);
        showNotification('success', pc.brandAddedToast);
      }
      setIsModalOpen(false);
      await loadBrands();
    } catch (err: any) {
      showNotification('error', tpl(pc.brandToastErrorTemplate, { error: err.message || err }));
    }
  };

  const handleDelete = async (brand: BrandWithCount) => {
    // Safety check: Prevent deletion if linked to products
    if (brand.productCount > 0) {
      showNotification('error', tpl(pc.brandDeleteBlockedTemplate, { name: brand.name, count: brand.productCount }));
      return;
    }

    if (!window.confirm(tpl(pc.brandConfirmDeleteTemplate, { name: brand.name }))) return;

    try {
      brandService.deleteBrand(brand.id);
      showNotification('success', pc.brandDeletedToast);
      await loadBrands();
    } catch (err: any) {
      showNotification('error', tpl(pc.brandToastErrorTemplate, { error: err.message || err }));
    }
  };

  return (
    <div className="erp-page relative">
      {/* Toast Notification */}
      {notification && (
        <div className={`fixed top-6 left-6 z-[60] px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 animate-in slide-in-from-top-2 fade-in duration-300 ${
          notification.type === 'success' ? 'bg-success text-white' : 'bg-danger text-white'
        }`}>
          {notification.type === 'success' ? <CheckCircle className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
          <span className="font-bold text-sm">{notification.message}</span>
          <button onClick={() => setNotification(null)} className="opacity-70 hover:opacity-100"><X className="w-4 h-4" /></button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-extrabold text-ink flex items-center gap-2">
            <Tags className="w-6 h-6 text-primary" />
            {pc.brandTitle}
          </h2>
          <p className="text-xs text-muted mt-1">{pc.brandDesc}</p>
        </div>
        {canCreate && (
          <button
            onClick={handleOpenAddModal}
            className="px-4 py-2.5 bg-primary hover:bg-primary text-white font-bold rounded-xl flex items-center gap-2 shadow-lg shadow-primary/20 transition-all active:scale-95 text-sm self-start md:self-auto"
          >
            <Plus className="w-4 h-4" />
            <span>{pc.brandNewLabel}</span>
          </button>
        )}
      </div>

      {/* Search Bar */}
      <div className="bg-surface p-2 rounded-2xl border border-line shadow-sm">
        <div className="relative">
          <Search className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            placeholder={pc.brandSearchPlaceholderActual}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-4 pr-10 py-2.5 bg-surface-muted rounded-xl border border-transparent focus:border-primary focus:bg-surface text-sm font-medium outline-none transition-all"
          />
          {search && (
            <button 
              onClick={() => setSearch('')}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted hover:text-ink-secondary"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Brands Grid */}
      {isLoading ? (
        <div className="flex items-center justify-center py-20 text-muted">
          <Loader2 className="w-8 h-8 animate-spin ml-2" />
          {pc.brandLoading}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredBrands.length === 0 ? (
            <div className="col-span-full py-20 text-center flex flex-col items-center justify-center text-muted">
              <div className="w-16 h-16 bg-surface-sunken rounded-full flex items-center justify-center mb-3">
                <Search className="w-8 h-8 opacity-50" />
              </div>
              <p className="text-sm font-bold">{pc.brandEmptyTitle}</p>
              <p className="text-xs mt-1">{pc.brandEmptyHint}</p>
            </div>
          ) : (
            filteredBrands.map(brand => (
              <div
                key={brand.id}
                className="group bg-surface p-5 rounded-2xl border border-line shadow-sm hover:shadow-md hover:border-primary/30 transition-all duration-200"
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-primary to-primary flex items-center justify-center text-white font-black text-lg shadow-lg shadow-primary/20 group-hover:scale-105 transition-transform">
                      {brand.name.charAt(0)}
                    </div>
                    <div>
                      <div className="font-bold text-sm text-ink line-clamp-1" title={brand.name}>
                        {brand.name}
                      </div>
                      {brand.country ? (
                        <div className="flex items-center gap-1 text-[11px] text-muted mt-0.5">
                          <Globe className="w-3 h-3" />
                          <span className="line-clamp-1">{brand.country}</span>
                        </div>
                      ) : (
                        <div className="text-[11px] text-muted italic mt-0.5">{pc.brandNoCountry}</div>
                      )}
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity focus-within:opacity-100">
                    {canUpdate && <button
                      onClick={() => handleOpenEditModal(brand)}
                      className="p-1.5 rounded-lg text-muted hover:text-primary hover:bg-accent-soft transition-colors"
                      title={pc.actionEdit}
                    >
                      <Edit className="w-4 h-4" />
                    </button>}
                    {canDelete && <button
                      onClick={() => handleDelete(brand)}
                      disabled={brand.productCount > 0}
                      className={`p-1.5 rounded-lg transition-colors ${
                        brand.productCount > 0 
                          ? 'text-ink cursor-not-allowed' 
                          : 'text-muted hover:text-danger hover:bg-danger-soft'
                      }`}
                      title={brand.productCount > 0 ? pc.brandDeleteBlockedTitle : pc.actionDelete}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>}
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-line flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs text-muted">
                    <Package className="w-3.5 h-3.5" />
                    <span>{pc.brandLinkedLabel}</span>
                  </div>
                  <span className={`text-xs font-black px-2 py-0.5 rounded-md ${
                    brand.productCount > 0 
                      ? 'bg-accent-soft text-primary' 
                      : 'bg-surface-sunken text-muted'
                  }`}>
                    {brand.productCount}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Add/Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-surface/70 backdrop-blur-sm flex items-center justify-center z-50 p-4 animate-in fade-in duration-200">
          <div className="bg-surface rounded-3xl border border-line shadow-2xl max-w-md w-full p-6 space-y-5 animate-in zoom-in-95 duration-200">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-accent-soft text-primary flex items-center justify-center">
                  <Tags className="w-5 h-5" />
                </div>
                <h3 className="text-lg font-extrabold text-ink">
                  {editingBrand ? pc.brandModalEditTitle : pc.brandModalAddTitle}
                </h3>
              </div>
              <button 
                onClick={() => setIsModalOpen(false)} 
                className="p-2 rounded-xl hover:bg-surface-sunken text-muted transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label htmlFor="brand-name" className="font-bold text-xs text-ink block mb-1.5">{pc.brandNameLabel}</label>
                <input
                  id="brand-name"
                  type="text"
                  required
                  placeholder={pc.brandNamePlaceholderModal}
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full px-4 py-3 bg-surface-muted rounded-xl border border-line font-bold text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                />
              </div>

              <div>
                <label htmlFor="brand-country" className="font-bold text-xs text-ink block mb-1.5">{pc.brandCountryLabel}</label>
                <div className="relative">
                  <Globe className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
                  <input
                    id="brand-country"
                    type="text"
                    placeholder={pc.brandCountryPlaceholder}
                    value={formData.country}
                    onChange={(e) => setFormData({ ...formData, country: e.target.value })}
                    className="w-full px-4 pr-10 py-3 bg-surface-muted rounded-xl border border-line font-bold text-sm focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none transition-all"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-line">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 px-4 py-3 bg-surface-sunken text-ink font-bold rounded-xl hover:bg-surface-sunken transition-colors"
                >
                  {pc.cancelLabel}
                </button>
                <button
                  type="submit"
                  className="flex-[2] px-6 py-3 bg-primary hover:bg-primary text-white font-black rounded-xl shadow-lg shadow-primary/20 transition-all active:scale-[0.98]"
                >
                  {editingBrand ? pc.brandSaveEditLabel : pc.brandSaveAddLabel}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default BrandsPage;
