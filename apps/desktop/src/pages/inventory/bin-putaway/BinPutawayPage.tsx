import React, { useEffect, useMemo, useState } from 'react';
import { warehouseOpsDomain } from '../../../services/domains/lan/routedDomains';
import { ArrowRightLeft, Layers, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { warehouseOpsService, type PutawayRule, type PutawayMatchKind } from '../../../services/domains/inventory/WarehouseOpsService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';

interface WarehouseLocationRow {
  id: string;
  warehouseId: string;
  zone: string;
  aisle: string;
  shelf: string;
  bin: string;
  barcode: string | null;
  maxCapacityM2: number;
  isActive: boolean;
}

interface BinStockRow {
  locationId: string;
  quantity: number;
}

interface BinMovementRow {
  id: string;
  productName: string;
  fromLabel: string;
  toLabel: string;
  quantity: number;
  reason: string | null;
  performedBy: string | null;
  createdAt: string;
}

const inputCls = 'w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs font-bold';
const labelCls = 'mb-1 block text-xs font-bold text-muted';

function locationLabel(loc: WarehouseLocationRow): string {
  return loc.barcode || [loc.zone, loc.aisle, loc.shelf, loc.bin].filter(Boolean).join('-') || loc.id;
}

export const BinPutawayPage: React.FC = () => {
  const toast = useToast();
  const currentUser = AuthService.getCurrentUser();
  const canView = PermissionService.can(currentUser, 'ui.inventory.hub.view') || PermissionService.can(currentUser, 'inventory.view');
  const canAdjust = PermissionService.can(currentUser, 'ui.inventory.hub.adjust') || PermissionService.can(currentUser, 'inventory.adjust');

  const inventoryService = useMemo(() => new InventoryService(), []);
  const productService = useMemo(() => new ProductService(), []);
  const [activeSection, setActiveSection] = useState<'transfer' | 'putaway'>('transfer');
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [locations, setLocations] = useState<WarehouseLocationRow[]>([]);
  const [binStock, setBinStock] = useState<BinStockRow[]>([]);
  const [movements, setMovements] = useState<BinMovementRow[]>([]);
  const [rules, setRules] = useState<PutawayRule[]>([]);
  const [suggestion, setSuggestion] = useState<{ targetZone: string; targetBin: string } | null>(null);

  // Bin-to-Bin transfer state
  const [warehouseId, setWarehouseId] = useState('');
  const [productId, setProductId] = useState('');
  const [fromLocationId, setFromLocationId] = useState('');
  const [toLocationId, setToLocationId] = useState('');
  const [quantity, setQuantity] = useState<number>(1);
  const [reason, setReason] = useState('');

  // Putaway rule form state
  const [ruleWarehouseId, setRuleWarehouseId] = useState('');
  const [matchKind, setMatchKind] = useState<PutawayMatchKind>('SKU');
  const [matchValue, setMatchValue] = useState('');
  const [targetZone, setTargetZone] = useState('');
  const [targetBin, setTargetBin] = useState('');
  const [priority, setPriority] = useState(1);
  const [maxCapacity, setMaxCapacity] = useState(100);
  const [ruleNotes, setRuleNotes] = useState('');

  const loadLocations = async (whId: string) => {
    try {
      const locs = await inventoryService.getWarehouseLocations(whId);
      setLocations((locs || []).filter((l: any) => l.isActive !== false && Number(l.isActive ?? 1) === 1));
    } catch {
      setLocations([]);
    }
  };

  const loadBinStock = (whId: string, prodId: string) => {
    if (!whId || !prodId) {
      setBinStock([]);
      return;
    }
    try {
      setBinStock(warehouseOpsService.getBinStockRows(whId, prodId));
    } catch {
      setBinStock([]);
    }
  };

  const loadMovements = () => {
    try {
      const rows = warehouseOpsService.getLocationMovements(50);
      setMovements(rows.map((r) => ({
        id: String(r.id),
        productName: String(r.productName || '—'),
        fromLabel: r.fromCode || '—',
        toLabel: r.toCode || '—',
        quantity: Number(r.quantity || 0),
        reason: r.reason ?? null,
        performedBy: r.performedBy ?? null,
        createdAt: String(r.createdAt || ''),
      })));
    } catch {
      setMovements([]);
    }
  };

  const loadRules = (whId?: string) => {
    try {
      setRules(warehouseOpsService.getPutawayRules(whId || undefined));
    } catch {
      setRules([]);
    }
  };

  const loadData = async () => {
    try {
      const [whs, prods] = await Promise.all([
        inventoryService.getAllWarehousesAsync(),
        productService.getAllProductsAsync(),
      ]);
      const warehouseRows = whs || [];
      setWarehouses(warehouseRows);
      setProducts(prods || []);
      const firstWh = warehouseRows[0]?.id ? String(warehouseRows[0].id) : '';
      if (firstWh && !warehouseId) {
        setWarehouseId(firstWh);
        setRuleWarehouseId(firstWh);
        void loadLocations(firstWh);
      }
      loadRules(firstWh || undefined);
      loadMovements();
    } catch (err) {
      console.error('Error loading bin/putaway data:', err);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (warehouseId) void loadLocations(warehouseId);
    loadBinStock(warehouseId, productId);
    setFromLocationId('');
    setToLocationId('');
    setSuggestion(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warehouseId, productId]);

  useEffect(() => {
    loadRules(ruleWarehouseId || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ruleWarehouseId]);

  const stockByLocation = useMemo(() => {
    const map = new Map<string, number>();
    binStock.forEach((row) => map.set(row.locationId, row.quantity));
    return map;
  }, [binStock]);

  const sourceLocations = useMemo(
    () => locations.filter((l) => (stockByLocation.get(l.id) || 0) > 0),
    [locations, stockByLocation]
  );

  const selectedSource = sourceLocations.find((l) => l.id === fromLocationId);
  const maxTransferable = selectedSource ? stockByLocation.get(selectedSource.id) || 0 : 0;

  const handleProductChange = (id: string) => {
    setProductId(id);
    setSuggestion(null);
    if (id && warehouseId) {
      try {
        const result = warehouseOpsService.suggestPutawayLocation(warehouseId, id);
        setSuggestion(result);
      } catch {
        setSuggestion(null);
      }
    }
  };

  const handleBinTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!warehouseId || !productId || !fromLocationId || !toLocationId) {
      toast.error('يرجى استكمال جميع بيانات التحويل بين المواقع');
      return;
    }
    if (fromLocationId === toLocationId) {
      toast.error('لا يمكن التحويل إلى نفس الموقع');
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      toast.error('الكمية يجب أن تكون أكبر من صفر');
      return;
    }
    try {
      await inventoryService.transferStockBetweenLocations({
        warehouseId,
        productId,
        fromLocationId,
        toLocationId,
        quantityM2: quantity,
        reason: reason.trim() || 'نقل بين رفّين (Bin-to-Bin)',
      });
      toast.success('تم تنفيذ التحويل الداخلي بين الرفوف بنجاح');
      setQuantity(1);
      setReason('');
      loadBinStock(warehouseId, productId);
      loadMovements();
    } catch (err: any) {
      toast.error('تعذر تنفيذ التحويل', err?.message || String(err));
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await warehouseOpsDomain.create().createPutawayRule({
        warehouseId: ruleWarehouseId,
        matchKind,
        matchValue,
        targetZone,
        targetBin,
        priority,
        maxCapacity,
        notes: ruleNotes,
      });
      toast.success('تمت إضافة قاعدة التسكين');
      setMatchValue('');
      setTargetZone('');
      setTargetBin('');
      setRuleNotes('');
      loadRules(ruleWarehouseId || undefined);
    } catch (err: any) {
      toast.error('تعذر إضافة القاعدة', err?.message || String(err));
    }
  };

  const handleDeleteRule = async (id: string) => {
    try {
      await warehouseOpsDomain.create().deletePutawayRule(id);
      toast.success('تم حذف القاعدة');
      loadRules(ruleWarehouseId || undefined);
    } catch (err: any) {
      toast.error('تعذر حذف القاعدة', err?.message || String(err));
    }
  };

  if (!canView) {
    return <div className="flex h-full items-center justify-center p-6 text-sm font-bold text-muted">لا تملك صلاحية عرض عمليات المستودع.</div>;
  }

  const ruleColumns = [
    { key: 'priority', header: 'الأولوية', render: (r: PutawayRule) => r.priority },
    { key: 'warehouseName', header: 'المستودع', render: (r: PutawayRule) => r.warehouseName },
    { key: 'matchKind', header: 'نوع المطابقة', render: (r: PutawayRule) => (r.matchKind === 'SKU' ? 'كود الصنف' : 'التصنيف') },
    { key: 'matchValue', header: 'قيمة المطابقة', render: (r: PutawayRule) => r.matchValue },
    { key: 'targetZone', header: 'المنطقة', render: (r: PutawayRule) => r.targetZone },
    { key: 'targetBin', header: 'الرف المستهدف', render: (r: PutawayRule) => r.targetBin },
    { key: 'maxCapacity', header: 'السعة القصوى', render: (r: PutawayRule) => r.maxCapacity },
    {
      key: 'actions',
      header: 'إجراء',
      render: (r: PutawayRule) => canAdjust ? (
        <button
          onClick={() => void handleDeleteRule(r.id)}
          className="inline-flex items-center gap-1 rounded-lg bg-danger-soft px-2 py-1 text-xs font-bold text-danger hover:bg-danger/10"
        >
          <Trash2 className="h-3.5 w-3.5" />
          حذف
        </button>
      ) : null,
    },
  ];

  return (
    <div className="space-y-6 p-6">
      <PageHeader
        title="التحويل الداخلي وقواعد التسكين (Bin-to-Bin & Putaway)"
        description="نقل الأصناف بين الرفوف داخل نفس المستودع وإدارة قواعد التسكين التلقائي وسعة المواقع."
        icon={<ArrowRightLeft className="h-5 w-5" />}
        actions={
          <button
            onClick={() => { void loadData(); loadMovements(); }}
            className="inline-flex items-center gap-2 rounded-xl border border-border bg-surface px-3 py-2 text-xs font-bold hover:bg-muted/50"
          >
            <RefreshCw className="h-4 w-4" />
            تحديث
          </button>
        }
      />

      <div className="flex gap-2 border-b border-border pb-3">
        <button
          onClick={() => setActiveSection('transfer')}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            activeSection === 'transfer' ? 'bg-primary text-primary-foreground' : 'bg-surface text-muted hover:text-foreground'
          }`}
        >
          التحويل بين الرفوف (Bin-to-Bin)
        </button>
        <button
          onClick={() => setActiveSection('putaway')}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            activeSection === 'putaway' ? 'bg-primary text-primary-foreground' : 'bg-surface text-muted hover:text-foreground'
          }`}
        >
          قواعد التسكين التلقائي (Putaway)
        </button>
      </div>

      {activeSection === 'transfer' ? (
        <div className="space-y-6">
          <form onSubmit={handleBinTransfer} className="grid grid-cols-1 gap-4 rounded-2xl border border-border bg-card p-5 md:grid-cols-3">
            <div>
              <label className={labelCls}>المستودع</label>
              <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className={inputCls}>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>{w.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>الصنف</label>
              <select value={productId} onChange={(e) => handleProductChange(e.target.value)} className={inputCls}>
                <option value="">اختر الصنف...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}{p.sku ? ` (${p.sku})` : ''}</option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>الكمية{maxTransferable > 0 ? ` (المتاح بالرف المصدر: ${maxTransferable})` : ''}</label>
              <input
                type="number"
                min={0.001}
                step="any"
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className={inputCls}
              />
            </div>

            <div>
              <label className={labelCls}>من موقع / رف (يعرض أرصدة الصنف)</label>
              <select value={fromLocationId} onChange={(e) => setFromLocationId(e.target.value)} className={inputCls}>
                <option value="">اختر الرف المصدر...</option>
                {sourceLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {locationLabel(l)} — {stockByLocation.get(l.id)}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className={labelCls}>إلى موقع / رف</label>
              <select value={toLocationId} onChange={(e) => setToLocationId(e.target.value)} className={inputCls}>
                <option value="">اختر الرف الوجهة...</option>
                {locations.filter((l) => l.id !== fromLocationId).map((l) => (
                  <option key={l.id} value={l.id}>{locationLabel(l)}</option>
                ))}
              </select>
              {suggestion && (
                <p className="mt-1 text-[11px] font-bold text-primary">
                  اقتراح قاعدة التسكين: منطقة {suggestion.targetZone} / رف {suggestion.targetBin}
                </p>
              )}
            </div>

            <div>
              <label className={labelCls}>سبب النقل (اختياري)</label>
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: إعادة ترتيب الرفوف" className={inputCls} />
            </div>

            <div className="md:col-span-3 flex justify-end">
              <button
                type="submit"
                disabled={!canAdjust}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-90 disabled:opacity-50"
              >
                <ArrowRightLeft className="h-4 w-4" />
                تنفيذ التحويل الداخلي
              </button>
            </div>
          </form>

          <div>
            <h3 className="mb-2 text-sm font-bold">آخر حركات الرفوف</h3>
            <DataTable<BinMovementRow>
              ariaLabel="آخر حركات الرفوف"
              rows={movements}
              rowKey={(r) => r.id}
              columns={[
                { key: 'productName', header: 'الصنف', render: (r) => r.productName },
                { key: 'fromLabel', header: 'من رف', render: (r) => r.fromLabel },
                { key: 'toLabel', header: 'إلى رف', render: (r) => r.toLabel },
                { key: 'quantity', header: 'الكمية', render: (r) => r.quantity },
                { key: 'reason', header: 'السبب', render: (r) => r.reason || '—' },
                {
                  key: 'createdAt',
                  header: 'التاريخ',
                  render: (r) => r.createdAt ? new Date(r.createdAt.replace(' ', 'T')).toLocaleString('ar-EG') : '—',
                },
              ]}
            />
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {canAdjust && (
            <form onSubmit={handleAddRule} className="grid grid-cols-1 gap-4 rounded-2xl border border-border bg-card p-5 md:grid-cols-3">
              <div>
                <label className={labelCls}>المستودع</label>
                <select value={ruleWarehouseId} onChange={(e) => setRuleWarehouseId(e.target.value)} className={inputCls}>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className={labelCls}>نوع المطابقة</label>
                <select value={matchKind} onChange={(e) => setMatchKind(e.target.value as PutawayMatchKind)} className={inputCls}>
                  <option value="SKU">كود الصنف (SKU)</option>
                  <option value="CATEGORY">التصنيف</option>
                </select>
              </div>

              <div>
                <label className={labelCls}>{matchKind === 'SKU' ? 'كود الصنف' : 'اسم التصنيف'}</label>
                <input
                  value={matchValue}
                  onChange={(e) => setMatchValue(e.target.value)}
                  placeholder={matchKind === 'SKU' ? 'مثال: SKU-101' : 'مثال: سيراميك أرضيات'}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>المنطقة المستهدفة (Zone)</label>
                <input value={targetZone} onChange={(e) => setTargetZone(e.target.value)} placeholder="مثال: Zone-A" className={inputCls} />
              </div>

              <div>
                <label className={labelCls}>الرف الافتراضي (Bin)</label>
                <input value={targetBin} onChange={(e) => setTargetBin(e.target.value)} placeholder="مثال: A-01-01" className={inputCls} />
              </div>

              <div>
                <label className={labelCls}>ملاحظات (اختياري)</label>
                <input value={ruleNotes} onChange={(e) => setRuleNotes(e.target.value)} className={inputCls} />
              </div>

              <div>
                <label className={labelCls}>الأولوية (1 = الأعلى)</label>
                <input type="number" min={1} value={priority} onChange={(e) => setPriority(Number(e.target.value))} className={inputCls} />
              </div>

              <div>
                <label className={labelCls}>السعة القصوى للرف</label>
                <input type="number" min={0} step="any" value={maxCapacity} onChange={(e) => setMaxCapacity(Number(e.target.value))} className={inputCls} />
              </div>

              <div className="md:col-span-3 flex justify-end">
                <button
                  type="submit"
                  className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-90"
                >
                  <Plus className="h-4 w-4" />
                  إضافة قاعدة تسكين
                </button>
              </div>
            </form>
          )}

          <DataTable<PutawayRule>
            ariaLabel="قواعد التسكين"
            rows={rules.filter((r) => !ruleWarehouseId || r.warehouseId === ruleWarehouseId)}
            rowKey={(r) => r.id}
            columns={ruleColumns}
          />
        </div>
      )}
    </div>
  );
};

export default BinPutawayPage;
