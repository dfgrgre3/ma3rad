import React, { useEffect, useState, useCallback, useMemo, useRef } from 'react';
import { validateProductNumbers } from '../../../utils/products/productFormValidation';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { useParams, useNavigate } from 'react-router-dom';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { ProductService } from '../../../services/domains/products/ProductService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { Product, ItemClass, InventoryValuationMethod } from '../../../types';
import { getProductUnitLabel } from '../../../utils/products/productUnits';
import { Tab } from './constants';
import {
  StockSummary, SalesRow, PurchaseRow, ActivityRow, ProductEditForm,
} from '../../../types/products/productDetailPage';
import { ProductDetailHeader } from './ProductDetailHeader';
import { ProductEditModal } from './ProductEditModal';
import { OverviewTab } from './OverviewTab';
import { InventoryTab } from './InventoryTab';
import { SalesTab } from './SalesTab';
import { PurchasesTab } from './PurchasesTab';
import { BatchesTab } from './BatchesTab';
import { VariantsTab } from './VariantsTab';
import { ImagesTab } from './ImagesTab';
import { DocumentsTab } from './DocumentsTab';
import { ActivityTab } from './ActivityTab';
import { PriceListsForProduct } from './PriceListsForProduct';
import { InventoryHistory } from './InventoryHistory';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { setConfiguredGradeLabels } from '../../../components/products/productFormModel';
import { OperationalFieldsForm } from '../../../components/products/OperationalFieldsForm';
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';

import { useToast } from '../../../components/ui/Toast';
export const ProductDetailPage: React.FC = () => {
  const toast = useToast();
  const pc = useProductsActivityCopy();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const db = useMemo(() => DatabaseManager.getInstance(), []);
  const productService = useMemo(() => new ProductService(), []);
  const currentUser = AuthService.getCurrentUser();
  const branchAccess = useMemo(() => new BranchAccessService(), []);
  const can = usePermission(currentUser);
  const canEdit = PermissionService.can(currentUser, 'ui.products.detail.update');
  const canViewCosts = can('finance.view');
  const canViewPricing = can('pricing.view');
  const canUpdatePricing = can('pricing.update');

  const [tab, setTab] = useState<Tab>('overview');
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [stock, setStock] = useState<StockSummary>({ totalM2: 0, totalBoxes: 0, totalPieces: 0, rows: [] });
  const [sales, setSales] = useState<SalesRow[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRow[]>([]);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<ProductEditForm | null>(null);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const [bomUsage, setBomUsage] = useState<Array<{ id: string; bomName: string; version: string; status: string; productName: string; role: 'FINISHED' | 'COMPONENT'; quantity: number | null; unit: string | null }>>([]);
  const operationalFieldService = useMemo(() => new OperationalFieldService(), []);

  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    if (!id) return;
    const seq = ++loadSeq.current;
    setLoading(true);
    try {
      const p = await productService.getProductByIdAsync(id);
      if (seq !== loadSeq.current) return;
      setConfiguredGradeLabels(operationalFieldService.getProductGradeOptions(true));
      setProduct(p);
      if (p) {
        setOperationalFields(operationalFieldService.getDefinitions('products'));
        setOperationalFieldValues(operationalFieldService.getRecordValues('products', p.id));
        const actor = AuthService.requireAuth();
        const salesScope = branchAccess.sqlScope('si.branch_id', undefined, actor);
        const purchaseScope = branchAccess.sqlScope('pi.branch_id', undefined, actor);
        if (can('inventory.view')) {
          const s = await productService.getProductStockSummaryAsync(id);
          if (seq !== loadSeq.current) return;
          setStock({ totalM2: s.totalM2, totalBoxes: s.totalBoxes, totalPieces: s.totalPieces, rows: s.byWarehouse });
        } else {
          setStock({ totalM2: 0, totalBoxes: 0, totalPieces: 0, rows: [] });
        }

        const [sales, purchases, activity] = await Promise.all([
          can('sales.view') ? db.queryAsync(
            `SELECT si.date AS date, COALESCE(cu.name, 'عميل نقدي') AS customer,
                    sii.quantity_m2 AS qty, sii.total_price AS price
             FROM sales_invoice_items sii
             JOIN sales_invoices si ON si.id = sii.invoice_id
             LEFT JOIN customers cu ON cu.id = si.customer_id
             WHERE sii.product_id = ? AND si.invoice_status != 'VOID' AND ${salesScope.clause}
             ORDER BY si.date DESC, si.created_at DESC LIMIT 15`, [id, ...salesScope.params]
          ) : Promise.resolve([]),
          can('purchases.view') ? db.queryAsync(
            `SELECT pi.date AS date, COALESCE(s.name, '—') AS supplier,
                    pii.quantity_m2 AS qty, pii.total_cost / 100.0 AS cost
             FROM purchase_invoice_items pii
             JOIN purchase_invoices pi ON pi.id = pii.purchase_id
             LEFT JOIN suppliers s ON s.id = pi.supplier_id
             WHERE pii.product_id = ? AND ${purchaseScope.clause}
             ORDER BY pi.date DESC, pi.created_at DESC LIMIT 15`, [id, ...purchaseScope.params]
          ) : Promise.resolve([]),
          can('audit.view') ? db.queryAsync(
            `SELECT id, action, user_name AS user, created_at AS at,
                    old_values AS oldDetails, COALESCE(new_values, '') AS details
             FROM audit_logs
             WHERE module = 'PRODUCTS'
               AND (record_id = ? OR new_values LIKE ? OR old_values LIKE ?)
             ORDER BY created_at DESC LIMIT 200`, [id, `%${id}%`, `%${id}%`]
          ) : Promise.resolve([]),
        ]);
        if (seq !== loadSeq.current) return;
        setSales(sales as SalesRow[]);
        setPurchases(purchases as PurchaseRow[]);
        setActivity(activity as ActivityRow[]);

        if (can('manufacturing.bom.view') || can('manufacturing.view')) {
          const usage = await db.queryAsync(
            `SELECT b.id, b.name AS bomName, b.version, b.status, bp.name AS productName,
                    'COMPONENT' AS role, i.quantity, i.unit
             FROM bom_items i
             JOIN bills_of_materials b ON b.id = i.bom_id
             JOIN products bp ON bp.id = b.product_id
             WHERE i.component_product_id = ?
             UNION ALL
             SELECT b.id, b.name AS bomName, b.version, b.status, bp.name AS productName,
                    'FINISHED' AS role, NULL AS quantity, NULL AS unit
             FROM bills_of_materials b
             JOIN products bp ON bp.id = b.product_id
             WHERE b.product_id = ?
             ORDER BY productName, bomName`,
            [id, id]
          );
          if (seq !== loadSeq.current) return;
          setBomUsage(usage as typeof bomUsage);
        } else {
          setBomUsage([]);
        }
      }
    } catch (e) { console.error(e); }
    finally { if (seq === loadSeq.current) setLoading(false); }
  }, [id, can, productService, operationalFieldService, branchAccess, db]);

  useEffect(() => { load(); }, [load]);

  const openEdit = () => {
    if (!product) return;
    setForm({
      name: product.name, size: product.size, color: product.color || '', finish: product.finish || '',
      thickness: String(product.thickness || 0),
      costPrice: String(product.costPrice), sellingPriceM2: String(product.sellingPriceM2),
      sellingPriceBox: String(product.sellingPriceBox), wholesalePriceM2: String(product.wholesalePriceM2),
      minSellingPriceM2: String(product.minSellingPriceM2), minStockLevel: String(product.minStockLevel),
      maxStockLevel: String(product.maxStockLevel || 0),
      piecesPerBox: String(product.piecesPerBox), metersPerBox: String(product.metersPerBox),
      isActive: product.isActive,
      trackSerials: !!product.trackSerials,
      nameEn: product.nameEn || '',
      itemClass: (product.itemClass || 'FINISHED') as ItemClass,
      reorderPoint: String(product.reorderPoint ?? product.minStockLevel ?? 0),
      leadTimeDays: String(product.leadTimeDays ?? 0),
      valuationMethod: (product.valuationMethod || 'WEIGHTED_AVG') as InventoryValuationMethod,
      trackLot: !!product.trackLot,
      expiryDate: product.expiryDate || '',
      storageDurationDays: String(product.storageDurationDays ?? 0),
    });
    setEditOpen(true);
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!product || !form) return;
    if (!form.name.trim()) return toast.warning(pc.nameRequired);
    const numbersError = validateProductNumbers({ ...form, checkPrices: canUpdatePricing });
    if (numbersError) return toast.warning(numbersError);
    setSaving(true);
    try {
      await routeCall('products.updateProduct', productService, 'updateProduct', [product.id, {
        name: form.name.trim(), size: form.size, color: form.color || undefined,
        finish: form.finish || undefined, thickness: Number(form.thickness) || 0,
        piecesPerBox: Number(form.piecesPerBox) || 1,
        metersPerBox: Number(form.metersPerBox) || 0,
        ...(canUpdatePricing ? {
          costPrice: Number(form.costPrice) || 0,
          sellingPriceM2: Number(form.sellingPriceM2) || 0,
          sellingPriceBox: Number(form.sellingPriceBox) || 0,
          wholesalePriceM2: Number(form.wholesalePriceM2) || 0,
          minSellingPriceM2: Number(form.minSellingPriceM2) || 0,
        } : {}),
        minStockLevel: Number(form.minStockLevel) || 0,
        maxStockLevel: Number(form.maxStockLevel) || 0,
        isActive: form.isActive,
        trackSerials: form.trackSerials,
        nameEn: form.nameEn.trim(),
        itemClass: form.itemClass || undefined,
        reorderPoint: Number(form.reorderPoint) || 0,
        leadTimeDays: Number(form.leadTimeDays) || 0,
        valuationMethod: form.valuationMethod,
        trackLot: form.trackLot,
        expiryDate: form.expiryDate || null,
        storageDurationDays: Number(form.storageDurationDays) || null,
      }]);
      setEditOpen(false);
      load();
    } catch (err: any) { toast.error(err?.message || pc.toastSaveError); }
    finally { setSaving(false); }
  };

  if (loading) return (
    <div className="flex items-center justify-center h-full bg-surface-muted"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>
  );

  if (!product) return (
    <div className="flex flex-col items-center justify-center h-full bg-surface-muted gap-4">
      <AlertTriangle className="w-12 h-12 text-warning" />
      <p className="text-ink">{pc.detailNotFound}</p>
      <button onClick={() => navigate('/products')} className="px-4 py-2 bg-primary text-white rounded-lg text-sm">{pc.detailBackLabel}</button>
    </div>
  );

  const margin = product.costPrice > 0 ? ((product.sellingPriceM2 - product.costPrice) / product.costPrice) * 100 : null;

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <ProductDetailHeader
        product={product}
        stock={stock}
        canEdit={canEdit}
        tab={tab}
        onTabChange={setTab}
        onBack={() => navigate('/products')}
        onEdit={openEdit}
      />

      <div className="flex-1 overflow-y-auto p-6">
        {tab === 'overview' && <>
          <OverviewTab product={product} margin={margin} canViewCosts={canViewCosts} canViewPricing={canViewPricing} />
          <div className="mt-4">
            <OperationalFieldsForm
              fields={operationalFields}
              values={operationalFieldValues}
              onChange={() => undefined}
              title={pc.operationalFieldsTitle}
              readOnly
            />
          </div>
          {(can('manufacturing.bom.view') || can('manufacturing.view')) && (
            <div className="mt-4 bg-surface rounded-xl border border-line p-5">
              <h3 className="text-sm font-bold text-ink mb-3">{pc.bomTitle}</h3>
              {bomUsage.length === 0 ? (
                <p className="text-xs text-muted">{pc.bomEmpty}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="border-b border-line text-[10px] text-muted">
                      <tr>
                        <th className="py-1.5 font-bold">{pc.bomColFinished}</th>
                        <th className="py-1.5 font-bold">{pc.bomColBom}</th>
                        <th className="py-1.5 font-bold">{pc.bomColVersion}</th>
                        <th className="py-1.5 font-bold">{pc.bomColRole}</th>
                        <th className="py-1.5 font-bold">{pc.bomColQty}</th>
                        <th className="py-1.5 font-bold">{pc.bomColStatus}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {bomUsage.map((row) => (
                        <tr key={`${row.id}-${row.role}-${row.quantity ?? ''}`}>
                          <td className="py-1.5 font-semibold">{row.productName}</td>
                          <td className="py-1.5">{row.bomName}</td>
                          <td className="py-1.5 text-muted">{row.version}</td>
                          <td className="py-1.5">
                            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${row.role === 'FINISHED' ? 'bg-primary-soft text-primary' : 'bg-warning-soft text-warning'}`}>
                              {row.role === 'FINISHED' ? pc.bomFinished : pc.bomComponent}
                            </span>
                          </td>
                          <td className="py-1.5 font-bold">{row.quantity != null ? `${row.quantity} ${row.unit || ''}` : '—'}</td>
                          <td className="py-1.5 text-muted">{row.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </>}

        {tab === 'inventory' && can('inventory.view') && <InventoryTab product={product} stock={stock} />}

        {tab === 'sales' && can('sales.view') && <SalesTab product={product} sales={sales} />}

        {tab === 'purchases' && can('purchases.view') && <PurchasesTab product={product} purchases={purchases} />}

        {tab === 'pricing' && canViewPricing && (
          <div className="bg-surface rounded-xl border border-line p-5">
            <h3 className="text-sm font-bold text-ink mb-4">{pc.priceListsTitle}</h3>
            <PriceListsForProduct productId={product.id} unitLabel={getProductUnitLabel(product)} />
          </div>
        )}

        {tab === 'batches' && can('inventory.view') && <BatchesTab
          productId={product.id}
          canEdit={can('inventory.adjust')}
          canViewCosts={canViewCosts}
          canUpdatePricing={canUpdatePricing}
        />}

        {tab === 'variants' && <VariantsTab
          productId={product.id}
          canEdit={canEdit}
          canViewCosts={canViewCosts}
          canViewPricing={canViewPricing}
          canUpdatePricing={canUpdatePricing}
        />}

        {tab === 'images' && <ImagesTab productId={product.id} canEdit={canEdit} />}

        {tab === 'documents' && can('documents.view') && <DocumentsTab
          productId={product.id}
          canCreate={can('documents.create')}
          canArchive={can('documents.archive')}
        />}

        {tab === 'history' && can('inventory.view') && (
          <div className="bg-surface rounded-xl border border-line p-5">
            <h3 className="text-sm font-bold text-ink mb-4">{pc.inventoryHistoryTitle}</h3>
            <InventoryHistory productId={product.id} unitLabel={getProductUnitLabel(product)} />
          </div>
        )}

        {tab === 'activity' && can('audit.view') && (
          <ActivityTab activity={activity} canViewCosts={canViewCosts} canViewPricing={canViewPricing} />
        )}
      </div>

      {editOpen && form && (
        <ProductEditModal
          product={product}
          form={form}
          saving={saving}
          canUpdatePricing={canUpdatePricing}
          onChange={setForm}
          onSubmit={saveEdit}
          onClose={() => setEditOpen(false)}
        />
      )}
    </div>
  );
};
