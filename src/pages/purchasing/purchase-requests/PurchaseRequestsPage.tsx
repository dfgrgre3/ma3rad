import { runWithSodOverride } from '../../../utils/sod/runWithSodOverride';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  ClipboardList, Plus, Search, FileText, Loader2, X, Trash2,
  XCircle, Truck, FileSpreadsheet, Sparkles, CheckCircle2, Printer, Pencil
} from 'lucide-react';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { PurchaseRequestService, PurchaseRequest, PurchaseRequestStatus, RequestPriority } from '../../../services/domains/purchases/PurchaseRequestService';
import { ProcurementService, ReorderSuggestion } from '../../../services/domains/procurement/ProcurementService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { ProductPicker } from '../../../components/products/ProductPicker';
import { OperationsService } from '../../../services/domains/operations/OperationsService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { usePageAccess } from '../../../hooks/domains/licensing/usePageAccess';
import { useNavigate } from 'react-router-dom';
import { Product } from '../../../types';
import { getProductUnitLabel } from '../../../utils/products/productUnits';

import { useToast } from '../../../components/ui/Toast';
import { ConvertToOrderModal } from './ConvertToOrderModal';
import { printPurchaseRequest } from '../../../utils/purchases/printPurchaseRequest';
import { DataTable } from '../../../components/ui/DataTable';
import { SavedFiltersMenu } from '../../../components/ui/SavedFiltersMenu';
import { usePurchasingActivityCopy, purchasingTpl } from '../../../config/purchasingActivityCopy';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
const STATUS_LABELS: Record<PurchaseRequestStatus, { label: string; color: string }> = {
  PENDING: { label: 'بانتظار الاعتماد', color: 'bg-surface-sunken text-ink-secondary border-line' },
  APPROVED: { label: 'تمت الموافقة', color: 'bg-accent-soft text-primary border-accent-border' },
  REJECTED: { label: 'مرفوض', color: 'bg-danger-soft text-danger border-danger-border' },
  ORDERED: { label: 'تم عمل أمر الشراء', color: 'bg-success-soft text-success border-success-border' },
  CANCELLED: { label: 'ملغي', color: 'bg-surface-sunken text-muted border-line' },
};

const PRIORITY_LABELS: Record<RequestPriority, { label: string; color: string }> = {
  LOW: { label: 'منخفضة', color: 'text-muted' },
  NORMAL: { label: 'عادية', color: 'text-primary' },
  HIGH: { label: 'عالية', color: 'text-warning' },
  URGENT: { label: 'عاجلة', color: 'text-danger' },
};

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n) + ' ج.م';

type Line = { productId: string; quantityM2: number; estimatedUnitCost: number; notes: string };

export const PurchaseRequestsPage: React.FC = () => {
  const newRequestLabel = useBusinessTerm('actions.newPurchaseRequest');
  const p = usePurchasingActivityCopy();
  const c = useSalesActivityCopy().common;
  const statusLabel = (s: PurchaseRequestStatus) =>
    s === 'PENDING' ? p.reqStatusPending : s === 'APPROVED' ? p.reqStatusApproved : s === 'REJECTED' ? p.reqStatusRejected
    : s === 'ORDERED' ? purchasingTpl(p.reqStatusOrderedTemplate, { order: p.purchaseOrderNoun }) : p.reqStatusCancelled;
  const priorityLabel = (pr: RequestPriority) =>
    pr === 'LOW' ? p.reqPriLow : pr === 'HIGH' ? p.reqPriHigh : pr === 'URGENT' ? p.reqPriUrgent : p.reqPriNormal;
  const toast = useToast();
  const service = useMemo(() => new PurchaseRequestService(), []);
  const procurementService = new ProcurementService();
  const navigate = useNavigate();

  const currentUser = AuthService.getCurrentUser();
  const canCreate = PermissionService.can(currentUser, 'ui.purchases.requests.create');
  // قيود أقسام طلبات الشراء من المنصة المركزية — قائمة/أصناف/موافقات.
  const pageAccess = usePageAccess('/purchases/requests');
  const canViewList = pageAccess.allows('ui.purchases.requests.section.list.view');
  const canManageItems = pageAccess.allows('ui.purchases.requests.section.items.manage');
  const canViewApprovals = pageAccess.allows('ui.purchases.requests.section.approvals.view');
  const canApprove = canViewApprovals && PermissionService.can(currentUser, 'ui.purchases.requests.approve');
  const canReject = canViewApprovals && PermissionService.can(currentUser, 'ui.purchases.requests.reject');
  const canCancelRequest = PermissionService.can(currentUser, 'ui.purchases.requests.cancel_request');

  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PurchaseRequestStatus>('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // New Request Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [convertTarget, setConvertTarget] = useState<PurchaseRequest | null>(null);
  const [warehouseId, setWarehouseId] = useState('');
  const [neededBy, setNeededBy] = useState('');
  const [priority, setPriority] = useState<RequestPriority>('NORMAL');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([{ productId: '', quantityM2: 0, estimatedUnitCost: 0, notes: '' }]);

  // Reorder Suggestions Modal
  const [suggestionsModal, setSuggestionsModal] = useState(false);
  const [suggestions, setSuggestions] = useState<ReorderSuggestion[]>([]);

  const load = useCallback(() => {
    setLoading(true);
    (async () => {
      try {
        setRequests(await service.getRequestsAsync(search, statusFilter));
        setError(null);
      } catch (e: any) {
        setError(e?.message || p.reqToastLoadError);
      } finally {
        setLoading(false);
      }
    })();
  }, [service, setLoading, setRequests, setError, search, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const openModal = (editRow?: PurchaseRequest) => {
    (async () => {
      try {
        setProducts(await new ProductService().getAllProductsAsync());
        setWarehouses(new OperationsService().getWarehouses().map((w) => ({ id: w.id, name: w.name })));
        setEditingId(editRow ? editRow.id : null);
        setWarehouseId(editRow?.warehouseId || '');
        setNeededBy(editRow?.neededBy || '');
        setPriority(editRow?.priority || 'NORMAL');
        setNotes(editRow?.notes || '');
        setLines(editRow
          ? service.getItems(editRow.id).map((i: any) => ({ productId: i.product_id, quantityM2: Number(i.quantity_m2), estimatedUnitCost: Number(i.estimated_unit_cost) || 0, notes: i.notes || '' }))
          : [{ productId: '', quantityM2: 0, estimatedUnitCost: 0, notes: '' }]);
        setModalOpen(true);
      } catch (e: any) {
        toast.warning(e?.message);
      }
    })();
  };

  const openReorderSuggestions = () => {
    try {
      const list = procurementService.getReorderSuggestions();
      setSuggestions(list);
      setSuggestionsModal(true);
    } catch (e: any) {
      toast.warning(e?.message);
    }
  };

  const importReorderSuggestions = (selectedItems: ReorderSuggestion[]) => {
    try {
      setProducts(new ProductService().getAllProducts());
      setWarehouses(new OperationsService().getWarehouses().map((w) => ({ id: w.id, name: w.name })));
      setEditingId(null);
      setWarehouseId('');
      setNeededBy('');
      setPriority('HIGH');
      setNotes(p.suggAutoNotes);
      setLines(
        selectedItems.map((s) => ({
          productId: s.productId,
          quantityM2: s.suggestedQuantity,
          estimatedUnitCost: s.unitCost,
          notes: purchasingTpl(p.suggStockNoteTemplate, { stock: s.currentStock, min: s.minStockLevel, unit: s.unit }),
        }))
      );
      setSuggestionsModal(false);
      setModalOpen(true);
    } catch (e: any) {
      toast.warning(e?.message);
    }
  };

  const setLine = (idx: number, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const pickProduct = (idx: number, productId: string) => {
    const p = products.find((x) => x.id === productId);
    setLine(idx, { productId, estimatedUnitCost: p ? p.costPrice : 0 });
  };

  const estimated = lines.reduce((s, l) => s + l.quantityM2 * l.estimatedUnitCost, 0);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = lines.filter((l) => l.productId && l.quantityM2 > 0);
    if (payload.length === 0) return toast.warning(p.reqAddItemWarn);
    setSaving(true);
    try {
      const input = {
        warehouseId: warehouseId || undefined,
        neededBy: neededBy || undefined,
        priority,
        notes: notes || undefined,
        items: payload,
      };
      if (editingId) await routeCall('purchaseRequests.updateRequest', service, 'updateRequest', [editingId, input]);
      else await routeCall('purchaseRequests.createRequest', service, 'createRequest', [input]);
      setModalOpen(false);
      load();
    } catch (err: any) {
      toast.error(err?.message || p.reqSubmitError);
    } finally {
      setSaving(false);
    }
  };

  const printRequest = (r: PurchaseRequest) => {
    try { printPurchaseRequest(r, service.getItems(r.id)); }
    catch (e: any) { toast.error(e?.message || p.reqPrintError); }
  };

  const convertToOrder = async (input: { supplierId: string; warehouseId?: string }) => {
    if (!convertTarget) return;
    try {
      const order = await routeCall('purchaseRequests.convertToOrder', service, 'convertToOrder', [convertTarget.id, input]);
      toast.success(purchasingTpl(p.reqConvertedTemplate, { order: p.purchaseOrderNoun, number: order.orderNumber }));
      setConvertTarget(null);
      load();
      navigate(`/purchases/orders/${order.id}`);
    } catch (e: any) { toast.error(e?.message); }
  };

  const decide = async (r: PurchaseRequest, status: 'APPROVED' | 'REJECTED' | 'ORDERED' | 'CANCELLED') => {
    const isLevel2 = (r.estimatedTotal || 0) >= 25000;
    const text =
      status === 'REJECTED'
        ? p.reqDecideReject
        : status === 'ORDERED'
          ? p.reqDecideConvert
          : status === 'CANCELLED'
            ? p.reqDecideCancel
            : isLevel2
              ? p.reqDecideApproveL2
              : p.reqDecideApproveL1;

    if (!confirm(purchasingTpl(p.reqConfirmTemplate, { action: text, number: r.requestNumber, amount: fmt(r.estimatedTotal || 0) }))) return;
    try {
      await runWithSodOverride((sodOverrideReason) => routeCall('purchaseRequests.decide', service, 'decide', [r.id, status, { sodOverrideReason }]));
      load();
    } catch (e: any) {
      toast.warning(e?.message);
    }
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Header */}
      <div className="bg-surface px-6 pt-4">
        <PageHeader
          icon={<ClipboardList className="w-5 h-5" />}
          title={p.reqTitle}
          description={p.reqDescription}
          actions={<>
            {canCreate && canManageItems && (
              <button
                onClick={openReorderSuggestions}
                className="flex items-center gap-2 px-3.5 py-2 bg-warning-soft hover:bg-warning-soft text-warning border border-warning-border rounded-xl text-xs font-bold transition"
              >
                <Sparkles className="w-4 h-4 text-warning" /> {p.reqSuggestionsBtn}
              </button>
            )}
            {canCreate && canManageItems && (
              <ActivityGate element="new-request"><button
                onClick={() => openModal()}
                className="flex items-center gap-2 px-4 py-2 bg-warning hover:bg-warning text-white rounded-xl text-sm font-semibold transition shrink-0"
              >
                <Plus className="w-4 h-4" /> {newRequestLabel}
              </button></ActivityGate>
            )}
          </>}
        />
      </div>

      {/* Filter bar */}
      {canViewList && (
      <div className="p-4 bg-surface border-b border-line flex flex-col sm:flex-row gap-3">
        <form onSubmit={(e) => { e.preventDefault(); load(); }} className="relative flex-1">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={p.reqSearchPlaceholder}
            className="w-full pl-4 pr-10 py-2.5 bg-surface border border-line rounded-xl text-sm focus:outline-none focus:border-warning"
          />
        </form>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          className="px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold"
        >
          <option value="ALL">{p.allStatuses}</option>
          {Object.keys(STATUS_LABELS).map((k) => (
            <option key={k} value={k}>{statusLabel(k as PurchaseRequestStatus)}</option>
          ))}
        </select>
        <SavedFiltersMenu
          scope="/purchases/requests"
          getFilters={() => ({ search, status: statusFilter })}
          onApply={(f) => {
            setSearch(f.search ?? '');
            setStatusFilter((f.status as typeof statusFilter) ?? 'ALL');
          }}
        />
      </div>
      )}

      {/* Requests Table */}
      {canViewList && (
      <div className="flex-1 overflow-auto p-6">
        {error && <div className="mb-3 px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold">{error}</div>}
        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-warning" /></div>
        ) : (
          <div className="bg-surface border border-line rounded-xl overflow-hidden shadow-sm">
            <>
                        <DataTable
                          ariaLabel={`طلبات ${p.purchaseRequestNoun}`}
                          rows={requests}
                          rowKey={(req) => req.id}
                          minWidth={900}
                          columns={[
                            { key: 'code', header: p.reqColCode, render: (req) => <span className="font-mono text-warning font-bold">{req.requestNumber}</span> },
                            { key: 'date', header: p.reqColDate, render: (req) => <span className="text-muted">{req.date}</span> },
                            { key: 'requester', header: p.reqColRequester, render: (req) => <span className="text-ink font-medium">{req.requesterName || '—'}</span> },
                            { key: 'warehouse', header: p.colWarehouse, render: (req) => <span className="text-ink-secondary">{req.warehouseName || '—'}</span> },
                            { key: 'items', header: p.colItems, render: (req) => <span className="text-ink font-bold">{purchasingTpl(p.reqColItemsTemplate, { n: req.itemsCount || 0 })}</span> },
                            { key: 'total', header: p.reqColEstimated, render: (req) => <span className="font-mono font-bold text-ink">{fmt(Number(req.estimatedTotal || 0))}</span> },
                            {
                              key: 'level', header: p.reqColLevel,
                              render: (req) => {
                                const isLevel2 = (req.estimatedTotal || 0) >= 25000;
                                return (
                                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-black border ${isLevel2 ? 'bg-accent-soft text-primary border-accent-border' : 'bg-surface-muted text-ink border-line'}`}>
                                    {isLevel2 ? p.reqLevel2 : p.reqLevel1}
                                  </span>
                                );
                              },
                            },
                            {
                              key: 'priority', header: p.reqColPriority,
                              render: (req) => {
                                const pr = PRIORITY_LABELS[req.priority] || { label: req.priority, color: 'text-muted' };
                                return <span className={`font-bold ${pr.color}`}>{priorityLabel(req.priority)}</span>;
                              },
                            },
                            {
                              key: 'status', header: p.colStatus,
                              render: (req) => {
                                const st = STATUS_LABELS[req.status] || { label: req.status, color: 'bg-surface-muted' };
                                return <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${st.color}`}>{statusLabel(req.status)}</span>;
                              },
                            },
                            {
                              key: 'actions', header: p.reqColOptions,
                              render: (req) => {
                                const st = STATUS_LABELS[req.status] || { label: req.status, color: 'bg-surface-muted' };
                                void st;
                                return (
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <button onClick={() => navigate(`/purchases/requests/${req.id}`)} className="flex items-center gap-1 text-xs text-primary hover:text-primary font-bold">
                                      <FileText className="w-3.5 h-3.5" /> {p.actionDetails}
                                    </button>
                                    <button onClick={() => printRequest(req)} className="p-1 rounded-lg bg-surface-muted text-ink-secondary border border-line" title={p.reqPrintTitle}><Printer className="w-3.5 h-3.5" /></button>
                                    {req.status === 'PENDING' && canCreate && <button onClick={() => openModal(req)} className="p-1 rounded-lg bg-surface-muted text-ink-secondary border border-line" title={p.reqEditTitle}><Pencil className="w-3.5 h-3.5" /></button>}
                                    {req.status === 'PENDING' && (canApprove || canReject || canCancelRequest) && (
                                      <div className="flex gap-1">
                                        {canApprove && <button onClick={() => decide(req, 'APPROVED')} className="p-1 rounded-lg bg-success-soft text-success border border-success-border hover:bg-success-soft" title={p.reqApproveTitle}><CheckCircle2 className="w-3.5 h-3.5" /></button>}
                                        {canReject && <button onClick={() => decide(req, 'REJECTED')} className="p-1 rounded-lg bg-danger-soft text-danger border border-danger-border hover:bg-danger-soft" title={p.reqRejectTitle}><XCircle className="w-3.5 h-3.5" /></button>}
                                        {canCancelRequest && <button onClick={() => decide(req, 'CANCELLED')} className="p-1 rounded-lg bg-surface-sunken text-muted border border-line hover:bg-surface-sunken" title={p.reqCancelTitle}><X className="w-3.5 h-3.5" /></button>}
                                      </div>
                                    )}
                                    {req.status === 'APPROVED' && (
                                      <div className="flex gap-1">
                                        <button onClick={() => navigate('/purchases/quotations')} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-warning-soft text-warning border border-warning-border text-[10px] font-bold hover:bg-warning-soft" title={p.reqRfqTitle}>
                                          <FileSpreadsheet className="w-3 h-3" /> RFQ
                                        </button>
                                        {canApprove && (
                                          <button onClick={() => setConvertTarget(req)} className="flex items-center gap-1 px-2 py-1 rounded-lg bg-success-soft text-success border border-success-border text-[10px] font-bold hover:bg-success-soft" title={purchasingTpl(p.reqConvertTitleTemplate, { order: p.purchaseOrderNoun })}>
                                            <Truck className="w-3 h-3" /> أمر شراء
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              },
                            },
                          ]}
                          emptyTitle={p.reqEmpty}
                        />
                      </>
          </div>
        )}
      </div>
      )}

      {/* Reorder Suggestions Modal */}
      {suggestionsModal && (
        <div className="fixed inset-0 bg-primary/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-surface rounded-2xl border border-line shadow-2xl max-w-3xl w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-line">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-warning" />
                <h3 className="text-base font-black text-ink">{p.suggTitle}</h3>
              </div>
              <button onClick={() => setSuggestionsModal(false)} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-muted mt-2">
              {p.suggDescription}
            </p>

            <div className="mt-4 border border-line rounded-xl overflow-hidden max-h-80 overflow-y-auto">
              <DataTable
                              ariaLabel={p.suggTitle}
                              rows={suggestions}
                              rowKey={(sg) => sg.productId}
                              dense
                              columns={[
                                {
                                  key: 'product', header: p.colProduct,
                                  render: (sg) => (
                                    <span className="font-bold text-ink">
                                      {sg.productName}
                                      <small className="block text-muted font-normal">{sg.sku} · {sg.brandName || ''}</small>
                                    </span>
                                  ),
                                },
                                { key: 'stock', header: p.suggColStock, render: (sg) => <span className="font-mono text-danger font-bold">{sg.currentStock} {sg.unit}</span> },
                                { key: 'min', header: p.suggColMin, render: (sg) => <span className="font-mono text-muted">{sg.minStockLevel} {sg.unit}</span> },
                                { key: 'suggested', header: p.suggColSuggested, className: 'text-warning font-black', render: (sg) => <span className="font-mono text-warning font-black">{sg.suggestedQuantity} {sg.unit}</span> },
                                { key: 'cost', header: p.suggColCost, render: (sg) => <span className="font-mono font-bold text-ink">{fmt(sg.estimatedCost)}</span> },
                              ]}
                              emptyTitle={p.suggEmpty}
                            />

            </div>

            {suggestions.length > 0 && (
              <div className="mt-4 flex items-center justify-between p-3 bg-warning-soft rounded-xl border border-warning-border text-xs">
                <span className="font-bold text-warning">
                  {purchasingTpl(p.suggSummaryTemplate, { count: suggestions.length, amount: fmt(suggestions.reduce((a, b) => a + b.estimatedCost, 0)) })}
                </span>
                <button
                  onClick={() => importReorderSuggestions(suggestions)}
                  className="px-4 py-2 bg-warning hover:bg-warning text-white rounded-lg font-black shadow-sm transition"
                >
                  {p.suggImportBtn}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: New Purchase Request */}
      {convertTarget && <ConvertToOrderModal request={convertTarget} onClose={() => setConvertTarget(null)} onConfirm={convertToOrder} />}

      {modalOpen && (
        <div className="fixed inset-0 bg-primary/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-surface rounded-2xl border border-line shadow-2xl max-w-2xl w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-extrabold text-ink">{editingId ? p.reqModalEdit : p.reqModalNew}</h3>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={submit} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="font-bold text-ink block mb-1">{p.reqFieldWarehouse}</label>
                  <select
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                    className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold"
                  >
                    <option value="">{p.reqSelectWarehouse}</option>
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">{p.reqFieldNeededBy}</label>
                  <input
                    type="date"
                    value={neededBy}
                    onChange={(e) => setNeededBy(e.target.value)}
                    className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line"
                  />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">{p.reqFieldPriority}</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as RequestPriority)}
                    className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold"
                  >
                    {(['LOW', 'NORMAL', 'HIGH', 'URGENT'] as RequestPriority[]).map((k) => (
                      <option key={k} value={k}>{priorityLabel(k)}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Items Table */}
              <div className="border border-line rounded-xl overflow-hidden">
                <DataTable
                                  ariaLabel={p.reqItemsAria}
                                  rows={lines.map((l, i) => ({ ...l, _i: i }))}
                                  rowKey={(l) => String(l._i)}
                                  dense
                                  columns={[
                                    {
                                      key: 'product', header: p.colProduct,
                                      render: (l) => (
                                        <ProductPicker
                                          value={l.productId}
                                          selectedLabel={products.find((product) => product.id === l.productId)?.name}
                                          ariaLabel={`استعراض ${p.itemsNoun} ${p.purchaseRequestNoun} للسطر ${l._i + 1}`}
                                          onChange={(productId) => pickProduct(l._i, productId)}
                                        />
                                      ),
                                    },
                                    {
                                      key: 'qty', header: p.reqColQtyUnit,
                                      render: (l) => (
                                        <input
                                          type="number"
                                          min={0}
                                          step="0.01"
                                          value={l.quantityM2 || ''}
                                          onChange={(e) => setLine(l._i, { quantityM2: Number(e.target.value) || 0 })}
                                          placeholder={products.find((product) => product.id === l.productId) ? getProductUnitLabel(products.find((product) => product.id === l.productId)!) : 'الوحدة'}
                                          className="w-full px-2 py-1.5 bg-surface-muted border border-line rounded-lg font-mono text-center"
                                        />
                                      ),
                                    },
                                    {
                                      key: 'cost', header: p.reqColUnitCost,
                                      render: (l) => (
                                        <input
                                          type="number"
                                          min={0}
                                          step="0.01"
                                          value={l.estimatedUnitCost || ''}
                                          onChange={(e) => setLine(l._i, { estimatedUnitCost: Number(e.target.value) || 0 })}
                                          className="w-full px-2 py-1.5 bg-surface-muted border border-line rounded-lg font-mono text-center"
                                        />
                                      ),
                                    },
                                    { key: 'total', header: p.colTotal, render: (l) => <span className="font-bold text-ink">{fmt(l.quantityM2 * l.estimatedUnitCost)}</span> },
                                    {
                                      key: 'actions', header: '',
                                      render: (l) => (
                                        <button
                                          type="button"
                                          onClick={() => setLines((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== l._i) : prev))}
                                          className="p-1 text-muted hover:text-danger"
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      ),
                                    },
                                  ]}
                                />

                <div className="p-2 border-t border-line">
                  <button
                    type="button"
                    onClick={() => setLines((prev) => [...prev, { productId: '', quantityM2: 0, estimatedUnitCost: 0, notes: '' }])}
                    className="text-[11px] font-bold text-warning hover:text-warning flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" /> {p.reqAddItem}
                  </button>
                </div>
              </div>

              <div>
                <label className="font-bold text-ink block mb-1">ملاحظات</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line"
                />
              </div>

              <div className="flex items-center justify-between bg-warning-soft border border-warning-border rounded-xl px-4 py-3">
                <div>
                  <span className="text-xs font-bold text-warning">{p.reqEstimatedLabel} </span>
                  <span className="text-lg font-black text-warning">{fmt(estimated)}</span>
                </div>
                <div className="text-xs font-bold text-ink-secondary">
                  {p.reqApprovalRequired} <strong className="text-primary">{estimated >= 25000 ? p.reqLevel2 : p.reqLevel1}</strong>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-line">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">
                  {c.cancelLabel}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-warning hover:bg-warning text-white font-bold rounded-xl flex items-center gap-2"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {p.reqSubmitLabel}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
