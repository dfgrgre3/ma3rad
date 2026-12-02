import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { Command, Search, ArrowDown, ArrowUp, Clock3, CornerDownLeft, Star, X, Package, Users, Receipt, LayoutDashboard, Building2, ShoppingCart, FileText, Truck, PackageCheck, Factory } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { DatabaseManager } from '../../database/repositories/databaseManager';
import { useSharedNavigationGroups } from '../../hooks/domains/config/useNavigationGroups';
import { PermissionService } from '../../services/domains/auth/PermissionService';
import { useBusinessTerm } from '../../hooks/domains/config/useBusinessTerm';
import { getNavigationShortcuts, toggleNavigationFavorite, type NavigationShortcuts } from '../../router/navigationShortcuts';
import { isActivityPathHidden } from '../../config/activityPageVisibility';
import { getEffectiveBusinessType } from '../../services/domains/config/BusinessTypeService';
import type { User } from '../../types';

type SearchResult = { label: string; meta: string; path: string; kind: 'page' | 'product' | 'customer' | 'supplier' | 'invoice' | 'order' | 'quotation' | 'delivery' | 'receipt' | 'production' | 'loadUnit' };

const ICONS = {
  page: LayoutDashboard, product: Package, customer: Users, supplier: Building2, invoice: Receipt,
  order: ShoppingCart, quotation: FileText, delivery: Truck, receipt: PackageCheck,
  production: Factory, loadUnit: PackageCheck,
};

interface GlobalSearchProps {
  open: boolean;
  onClose: () => void;
  currentUser: User | null;
}

export function GlobalSearch({ open, onClose, currentUser }: GlobalSearchProps) {
  const navigate = useNavigate();
  const productsLabel = useBusinessTerm('entities.products.plural');
  const customersLabel = useBusinessTerm('entities.customers.plural');
  const suppliersLabel = useBusinessTerm('entities.suppliers.plural');
  const salesInvoicesLabel = useBusinessTerm('documents.salesInvoices');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [active, setActive] = useState(0);
  const accessibleGroups = useSharedNavigationGroups();
  const accessiblePaths = useMemo(
    () => accessibleGroups.flatMap((group) => group.items.map((item) => item.to)),
    [accessibleGroups]
  );
  const [shortcuts, setShortcuts] = useState<NavigationShortcuts>({ favorites: [], recent: [] });
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setShortcuts(currentUser?.id
      ? getNavigationShortcuts(currentUser.id, accessiblePaths)
      : { favorites: [], recent: [] });
  }, [accessiblePaths, currentUser?.id]);

  const pageResults = useMemo(
    () => accessibleGroups.flatMap((group) => group.items.map((item) => ({
      label: item.label,
      meta: group.label,
      path: item.to,
      kind: 'page' as const,
    }))),
    [accessibleGroups]
  );
  const matchingPages = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return q ? pageResults.filter((item) => `${item.label} ${item.meta}`.toLowerCase().includes(q)) : pageResults;
  }, [pageResults, deferredQuery]);

  // Database-backed results run in the Web Worker so typing never blocks the UI thread.
  const [dbResults, setDbResults] = useState<SearchResult[]>([]);
  const [searchError, setSearchError] = useState(false);

  useEffect(() => {
    const q = deferredQuery.trim();
    if (!q) {
      setDbResults([]);
      setSearchError(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const db = DatabaseManager.getInstance();
          const term = `%${q}%`;
          const jobs: Array<Promise<SearchResult[]>> = [];
          if (PermissionService.can(currentUser, 'ui.products.catalog.view')) {
            jobs.push(db.queryAsync<{ id: string; name: string; sku: string; barcode: string }>(
              'SELECT id, name, sku, barcode FROM products WHERE name LIKE ? OR sku LIKE ? OR barcode LIKE ? LIMIT 5',
              [term, term, term],
            ).then((rows) => rows.map((product) => ({
              label: product.name,
              meta: `${productsLabel} · ${product.sku || product.barcode || ''}`,
              path: `/products/${product.id}`,
              kind: 'product' as const,
            }))));
          }
          if (PermissionService.can(currentUser, 'ui.customers.list.view')) {
            jobs.push(db.queryAsync<{ id: string; name: string; phone: string; code: string }>(
              'SELECT id, name, phone, code FROM customers WHERE name LIKE ? OR phone LIKE ? OR code LIKE ? LIMIT 5',
              [term, term, term],
            ).then((rows) => rows.map((customer) => ({
              label: customer.name,
              meta: `${customersLabel} · ${customer.phone || customer.code || ''}`,
              path: `/customers/${customer.id}`,
              kind: 'customer' as const,
            }))));
          }
          if (PermissionService.can(currentUser, 'ui.suppliers.suppliers.view')) {
            jobs.push(db.queryAsync<{ id: string; name: string; phone: string; code: string }>(
              'SELECT id, name, phone, code FROM suppliers WHERE name LIKE ? OR company_name LIKE ? OR phone LIKE ? OR code LIKE ? LIMIT 5',
              [term, term, term, term],
            ).then((rows) => rows.map((supplier) => ({
              label: supplier.name,
              meta: `${suppliersLabel} · ${supplier.phone || supplier.code || ''}`,
              path: `/suppliers/${supplier.id}`,
              kind: 'supplier' as const,
            }))));
          }
          if (PermissionService.can(currentUser, 'ui.sales.invoices.view')) {
            jobs.push(db.queryAsync<{ id: string; invoice_number: string; total_amount: number; customer_name: string }>(
              `SELECT si.id, si.invoice_number, si.total_amount, c.name AS customer_name
               FROM sales_invoices si
               JOIN customers c ON c.id = si.customer_id
               WHERE si.invoice_number LIKE ? OR c.name LIKE ? LIMIT 5`,
              [term, term],
            ).then((rows) => rows.map((invoice) => ({
              label: invoice.invoice_number,
              meta: `${salesInvoicesLabel} · ${invoice.customer_name} · ${invoice.total_amount}`,
              path: `/sales/invoices/${invoice.id}`,
              kind: 'invoice' as const,
            }))));
          }
          if (PermissionService.can(currentUser, 'ui.purchases.invoices.view')) {
            jobs.push(db.queryAsync<{ id: string; invoice_number: string; supplier_invoice_number: string | null; supplier_name: string }>(
              `SELECT pi.id, pi.invoice_number, pi.supplier_invoice_number, s.name AS supplier_name
               FROM purchase_invoices pi
               JOIN suppliers s ON s.id = pi.supplier_id
               WHERE pi.invoice_number LIKE ? OR pi.supplier_invoice_number LIKE ? OR s.name LIKE ? LIMIT 5`,
              [term, term, term],
            ).then((rows) => rows.map((invoice) => ({
              label: invoice.invoice_number,
              meta: `فاتورة مشتريات · ${invoice.supplier_name}`,
              path: `/purchases/invoices/${invoice.id}`,
              kind: 'invoice' as const,
            }))));
          }
          // Unified document search — every numbered document links to its detail page.
          if (PermissionService.can(currentUser, 'orders.view')) {
            jobs.push(db.queryAsync<{ id: string; order_number: string; customer_name: string | null }>(
              `SELECT o.id, o.order_number, c.name AS customer_name
               FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
               WHERE o.order_number LIKE ? LIMIT 5`,
              [term],
            ).then((rows) => rows.map((o) => ({
              label: o.order_number,
              meta: `أمر بيع${o.customer_name ? ` · ${o.customer_name}` : ''}`,
              path: `/orders/${o.id}`,
              kind: 'order' as const,
            }))));
          }
          if (PermissionService.can(currentUser, 'quotations.view')) {
            jobs.push(db.queryAsync<{ id: string; quotation_number: string }>(
              `SELECT id, quotation_number FROM quotations WHERE quotation_number LIKE ? LIMIT 5`,
              [term],
            ).then((rows) => rows.map((q) => ({
              label: q.quotation_number,
              meta: 'عرض سعر',
              path: `/quotations/${q.id}`,
              kind: 'quotation' as const,
            }))));
          }
          if (PermissionService.can(currentUser, 'deliveries.view')) {
            jobs.push(db.queryAsync<{ id: string; delivery_number: string }>(
              `SELECT id, delivery_number FROM deliveries WHERE delivery_number LIKE ? LIMIT 5`,
              [term],
            ).then((rows) => rows.map((d) => ({
              label: d.delivery_number,
              meta: 'أمر تسليم',
              path: `/deliveries/${d.id}`,
              kind: 'delivery' as const,
            }))));
          }
          if (PermissionService.canAny(currentUser, ['purchases.orders.view', 'purchases.view'])) {
            jobs.push(db.queryAsync<{ id: string; order_number: string }>(
              `SELECT id, order_number FROM purchase_orders WHERE order_number LIKE ? LIMIT 5`,
              [term],
            ).then((rows) => rows.map((p) => ({
              label: p.order_number,
              meta: 'أمر شراء',
              path: `/purchases/orders/${p.id}`,
              kind: 'order' as const,
            }))));
          }
          if (PermissionService.canAny(currentUser, ['purchases.receipts.view', 'purchases.view'])) {
            jobs.push(db.queryAsync<{ id: string; grn_number: string }>(
              `SELECT id, grn_number FROM goods_receipt_notes WHERE grn_number LIKE ? LIMIT 5`,
              [term],
            ).then((rows) => rows.map((g) => ({
              label: g.grn_number,
              meta: 'إذن استلام',
              path: `/purchases/receipts/${g.id}`,
              kind: 'receipt' as const,
            }))));
          }
          if (PermissionService.can(currentUser, 'manufacturing.view')) {
            jobs.push(db.queryAsync<{ id: string; order_number: string }>(
              `SELECT id, order_number FROM production_orders WHERE order_number LIKE ? LIMIT 5`,
              [term],
            ).then((rows) => rows.map((m) => ({
              label: m.order_number,
              meta: 'أمر إنتاج',
              path: `/manufacturing/orders/${m.id}`,
              kind: 'production' as const,
            }))));
          }
          if (PermissionService.can(currentUser, 'inventory.view')) {
            jobs.push(db.queryAsync<{ code: string; sscc: string }>(
              `SELECT code, sscc FROM load_units WHERE code LIKE ? OR sscc LIKE ? LIMIT 5`,
              [term, term],
            ).then((rows) => rows.map((u) => ({
              label: u.code,
              meta: `وحدة تحميل · SSCC ${u.sscc}`,
              path: '/inventory/packaging',
              kind: 'loadUnit' as const,
            }))));
          }
          const settled = await Promise.all(jobs.map((job) => job.catch(() => [] as SearchResult[])));
          if (cancelled) return;
          setDbResults(settled.flat());
          setSearchError(false);
        } catch (cause) {
          console.error('Global search failed:', cause);
          if (!cancelled) {
            setDbResults([]);
            setSearchError(true);
          }
        }
      })();
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [deferredQuery, currentUser, customersLabel, productsLabel, salesInvoicesLabel, suppliersLabel]);

  const results = useMemo(() => {
    const businessType = getEffectiveBusinessType();
    return [...matchingPages, ...dbResults].filter((item) => !isActivityPathHidden(item.path, businessType));
  }, [matchingPages, dbResults]);
  const error = searchError;
  const shortcutMatches = (item: SearchResult) =>
    !deferredQuery.trim() || `${item.label} ${item.meta}`.toLowerCase().includes(deferredQuery.trim().toLowerCase());
  const favoriteResults = shortcuts.favorites.flatMap((path) => {
    const item = pageResults.find((page) => page.path === path);
    return item && shortcutMatches(item) ? [item] : [];
  });
  const recentResults = shortcuts.recent.flatMap((entry) => {
    const item = pageResults.find((page) => page.path === entry.path);
    return item && shortcutMatches(item) ? [item] : [];
  });

  const toggleFavorite = (path: string) => {
    if (!currentUser?.id) return;
    setShortcuts(toggleNavigationFavorite(currentUser.id, path, accessiblePaths));
  };

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActive(0);
    const timer = setTimeout(() => {
      inputRef.current?.focus();
      if (document.activeElement !== inputRef.current) {
        inputRef.current?.focus();
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => Math.min(i + 1, Math.max(results.length - 1, 0))); }
      if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
      if (event.key === 'Enter' && results[active]) { navigate(results[active].path); onClose(); }
      if (event.key === 'Tab') {
        const focusable = dialogRef.current?.querySelectorAll<HTMLElement>(
          'input:not([disabled]), button:not([disabled]), [href], select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        if (!focusable?.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const activeElement = document.activeElement;
        if (event.shiftKey && activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, navigate, onClose, open, results]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[110] flex items-start justify-center bg-primary/30 p-4 pt-[12vh] backdrop-blur-sm">
      <button
        type="button"
        aria-label="إغلاق البحث"
        tabIndex={-1}
        className="absolute inset-0 h-full w-full border-0 bg-transparent p-0"
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="بحث شامل"
        tabIndex={0}
        onFocus={(e) => {
          if (e.target === dialogRef.current && !e.currentTarget.contains(document.activeElement)) {
            inputRef.current?.focus();
          }
        }}
        className="relative z-10 w-full max-w-2xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl "
      >
        <div className="flex items-center gap-3 border-b border-line px-4 ">
          <Search className="h-5 w-5 text-primary" />
          <input
            ref={inputRef}
            role="combobox"
            aria-label="بحث الصفحات والسجلات"
            aria-autocomplete="list"
            aria-expanded={results.length > 0 || favoriteResults.length > 0 || recentResults.length > 0}
            aria-controls="global-search-results"
            aria-activedescendant={results[active] ? `global-search-result-${active}` : undefined}
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            placeholder={`ابحث في الصفحات و${productsLabel} و${customersLabel} و${suppliersLabel} والفواتير...`}
            className="h-14 flex-1 select-text bg-transparent text-sm outline-none text-ink "
          />
          <button onClick={onClose} className="rounded-lg p-2 text-muted hover:bg-surface-sunken" aria-label="إغلاق"><X className="h-4 w-4" /></button>
        </div>
        <div id="global-search-results" role="listbox" aria-label="نتائج البحث" className="max-h-[52vh] overflow-y-auto p-2">
          {error && <div role="alert" className="px-4 py-3 text-center text-sm text-danger">تعذر البحث في بيانات النظام. يمكنك متابعة التنقل بين الصفحات.</div>}
          {favoriteResults.length > 0 && (
            <section role="group" aria-label="الصفحات المفضلة" className="mb-2 border-b border-line pb-2 ">
              <h3 className="flex items-center gap-2 px-3 py-2 text-[11px] font-extrabold text-warning "><Star className="h-3.5 w-3.5" /> المفضلة</h3>
              {favoriteResults.map((item) => (
                <div key={`favorite-${item.path}`} className="flex items-center gap-2 rounded-lg px-2 hover:bg-surface-muted dark:hover:bg-primary">
                  <button type="button" role="option" aria-selected="false" onClick={() => { navigate(item.path); onClose(); }} className="min-w-0 flex-1 py-2 text-right">
                    <span className="block truncate text-sm font-bold text-ink ">{item.label}</span>
                    <span className="block truncate text-xs text-muted">{item.meta}</span>
                  </button>
                  <button type="button" aria-label={`إزالة ${item.label} من المفضلة`} aria-pressed="true" onClick={() => toggleFavorite(item.path)} className="rounded-lg p-2 text-warning hover:bg-warning-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-warning dark:hover:bg-warning">
                    <Star className="h-4 w-4 fill-current" />
                  </button>
                </div>
              ))}
            </section>
          )}
          {recentResults.length > 0 && (
            <section role="group" aria-label="الصفحات التي زرتها مؤخراً" className="mb-2 border-b border-line pb-2 ">
              <h3 className="flex items-center gap-2 px-3 py-2 text-[11px] font-extrabold text-muted"><Clock3 className="h-3.5 w-3.5" /> زُرت مؤخراً</h3>
              {recentResults.map((item) => (
                <button key={`recent-${item.path}`} type="button" role="option" aria-selected="false" onClick={() => { navigate(item.path); onClose(); }} className="block w-full rounded-lg px-3 py-2 text-right hover:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary dark:hover:bg-primary">
                  <span className="block truncate text-sm font-bold text-ink ">{item.label}</span>
                  <span className="block truncate text-xs text-muted">{item.meta}</span>
                </button>
              ))}
            </section>
          )}
          {results.length === 0 ? <div className="px-4 py-12 text-center text-sm text-muted">لا توجد نتائج مطابقة</div> : results.map((item, index) => {
            const Icon = ICONS[item.kind];
            return (
              <div key={`${item.kind}-${item.path}-${index}`} onMouseEnter={() => setActive(index)} className={`flex items-center rounded-xl transition ${index === active ? 'bg-accent-soft text-primary dark:bg-primary' : 'text-ink hover:bg-surface-muted dark:hover:bg-primary'}`}>
                <button
                  id={`global-search-result-${index}`}
                  type="button"
                  role="option"
                  aria-selected={index === active}
                  onClick={() => { navigate(item.path); onClose(); }}
                  className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-right"
                >
                  <span className="rounded-lg bg-surface-sunken p-2"><Icon className="h-4 w-4" aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{item.label}</span><span className="block truncate text-xs text-muted">{item.meta}</span></span>
                  {index === active && <CornerDownLeft className="h-4 w-4 text-primary" aria-hidden="true" />}
                </button>
                {item.kind === 'page' && (
                  <button
                    type="button"
                    aria-label={`${shortcuts.favorites.includes(item.path) ? 'إزالة' : 'إضافة'} ${item.label} ${shortcuts.favorites.includes(item.path) ? 'من' : 'إلى'} المفضلة`}
                    aria-pressed={shortcuts.favorites.includes(item.path)}
                    onClick={() => toggleFavorite(item.path)}
                    className="rounded-lg p-2 text-muted hover:text-warning focus-visible:outline focus-visible:outline-2 focus-visible:outline-warning"
                  >
                    <Star className={`h-4 w-4 ${shortcuts.favorites.includes(item.path) ? 'fill-warning text-warning' : ''}`} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-4 border-t border-line px-4 py-2 text-[11px] text-muted "><span><ArrowDown className="ml-1 inline h-3 w-3" /> للتنقل</span><span><ArrowUp className="ml-1 inline h-3 w-3" /> للتنقل</span><span><CornerDownLeft className="ml-1 inline h-3 w-3" /> للفتح</span><span><Command className="ml-1 inline h-3 w-3" /> K للبحث</span></div>
      </div>
    </div>
  );
}

export default GlobalSearch;
