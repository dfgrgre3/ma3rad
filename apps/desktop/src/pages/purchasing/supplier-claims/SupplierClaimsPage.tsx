import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import {
  ShieldAlert, Plus, Search, ChevronDown, X, Layers,
} from 'lucide-react';
import {
  ProcurementService, SupplierClaimRow, SupplierClaimItem
} from '../../../services/domains/procurement/ProcurementService';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { useToast } from '../../../components/ui/Toast';
import { ProductPicker } from '../../../components/products/ProductPicker';
import type { Supplier, Product } from '../../../types';
import { usePurchasingActivityCopy, purchasingTpl } from '../../../config/purchasingActivityCopy';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ج.م';

const CLAIM_TYPE_COLORS: Record<string, string> = {
  DAMAGE_DEFECT: 'bg-danger-soft text-danger border-danger-border',
  SHORTAGE: 'bg-warning-soft text-warning border-warning-border',
  PRICE_DIFFERENCE: 'bg-accent-soft text-primary border-accent-border',
  LATE_DELIVERY: 'bg-accent-soft text-primary border-accent-border',
  OTHER: 'bg-surface-muted text-ink border-line',
};

const STATUS_COLORS: Record<string, string> = {
  OPEN: 'bg-warning-soft text-warning border-warning-border',
  UNDER_REVIEW: 'bg-accent-soft text-primary border-accent-border',
  APPROVED: 'bg-accent-soft text-primary border-accent-border',
  SETTLED: 'bg-success-soft text-success border-success-border',
  REJECTED: 'bg-danger-soft text-danger border-danger-border',
};

export const SupplierClaimsPage: React.FC = () => {
  const newClaimLabel = useBusinessTerm('actions.newSupplierClaim');
  const service = useMemo(() => new ProcurementService(), []);
  const toast = useToast();
  const currentUser = AuthService.getCurrentUser();
  const canCreate = PermissionService.can(currentUser, 'ui.purchases.claims.create');
  const canApprove = PermissionService.can(currentUser, 'ui.purchases.claims.approve');
  const p = usePurchasingActivityCopy();
  const claimTypeLabel = (t: string) =>
    t === 'DAMAGE_DEFECT' ? p.clmTypeDamage : t === 'SHORTAGE' ? p.clmTypeShortage : t === 'PRICE_DIFFERENCE' ? p.clmTypePrice : t === 'LATE_DELIVERY' ? p.clmTypeLate : p.clmTypeOther;
  const claimTypeLabelFull = (t: string) =>
    t === 'DAMAGE_DEFECT' ? p.clmTypeDamageOpt : t === 'SHORTAGE' ? p.clmTypeShortageOpt : t === 'PRICE_DIFFERENCE' ? p.clmTypePriceOpt : t === 'LATE_DELIVERY' ? p.clmTypeLateOpt : p.clmTypeOtherOpt;
  const claimStatusLabel = (s: string) =>
    s === 'OPEN' ? p.clmStatusOpenFull : s === 'UNDER_REVIEW' ? p.clmStatusReviewFull : s === 'APPROVED' ? p.clmStatusApprovedFull : s === 'SETTLED' ? p.clmStatusSettledFull : p.clmStatusRejectedFull;

  const [claims, setClaims] = useState<SupplierClaimRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [supplierFilter, setSupplierFilter] = useState('');
  const [loading, setLoading] = useState(true);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedDetails, setExpandedDetails] = useState<(SupplierClaimRow & { items: SupplierClaimItem[] }) | null>(null);

  // New Claim Modal
  const [createModal, setCreateModal] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [grns, setGrns] = useState<any[]>([]);

  const [claimSupplierId, setClaimSupplierId] = useState('');
  const [claimType, setClaimType] = useState<SupplierClaimRow['claimType']>('DAMAGE_DEFECT');
  const [claimSeverity, setClaimSeverity] = useState<SupplierClaimRow['severity']>('MEDIUM');
  const [claimGrnId, setClaimGrnId] = useState('');
  const [claimNotes, setClaimNotes] = useState('');
  const [claimLines, setClaimLines] = useState<Array<{
    productId: string;
    defectType: string;
    quantityM2: number;
    unitCost: number;
    notes: string;
  }>>([{ productId: '', defectType: p.clmDefectDefault, quantityM2: 10, unitCost: 120, notes: '' }]);

  // Settlement Modal
  const [settleModal, setSettleModal] = useState(false);
  const [settleClaimTarget, setSettleClaimTarget] = useState<SupplierClaimRow | null>(null);
  const [settleResolution, setSettleResolution] = useState<'DEBIT_NOTE' | 'REPLACEMENT' | 'REFUND'>('DEBIT_NOTE');
  const [settleAgreedAmount, setSettleAgreedAmount] = useState(0);
  const [settleNotes, setSettleNotes] = useState('');

  const loadData = useCallback(() => {
    setLoading(true);
    (async () => {
      try {
        const rows = await service.getAllClaimsAsync(search, statusFilter, supplierFilter);
        setClaims(rows);
      } catch (e: any) {
        toast.error(e?.message || p.clmToastLoadError);
      } finally {
        setLoading(false);
      }
    })();
  }, [service, setLoading, setClaims, toast, search, statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const toggleDetails = (id: string) => {
    if (expandedId === id) {
      setExpandedId(null);
      setExpandedDetails(null);
      return;
    }
    service.getClaimByIdAsync(id).then((det) => {
      setExpandedDetails(det);
      setExpandedId(id);
    });
  };

  const openCreateModal = () => {
    (async () => {
      try {
        const [sups, prods, receiptList] = await Promise.all([
          new SupplierService().getAllSuppliersAsync(),
          new ProductService().getAllProductsAsync(),
          service.getAllGoodsReceiptsAsync('', 'ALL'),
        ]);

      setSuppliers(sups);
      setProducts(prods);
      setGrns(receiptList);

      setClaimSupplierId(sups[0]?.id || '');
      setClaimType('DAMAGE_DEFECT');
      setClaimSeverity('MEDIUM');
      setClaimGrnId('');
      setClaimNotes('');
      setClaimLines([{
        productId: prods[0]?.id || '',
        defectType: p.clmDefectDefault,
        quantityM2: 10,
        unitCost: prods[0]?.costPrice || 120,
        notes: '',
      }]);
        setCreateModal(true);
      } catch (e: any) {
        toast.error(e?.message);
      }
    })();
  };

  const handleCreateClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!claimSupplierId) return toast.error(p.clmToastPickSupplier);
    const validLines = claimLines.filter((l) => l.productId && Number(l.quantityM2) > 0);
    const totalClaimed = validLines.reduce((s, l) => s + Number(l.quantityM2) * Number(l.unitCost), 0);
    if (totalClaimed <= 0) return toast.error(p.clmToastAmount);

    try {
      const created = await service.createClaim({
        supplierId: claimSupplierId,
        grnId: claimGrnId || undefined,
        claimType,
        severity: claimSeverity,
        claimedAmount: totalClaimed,
        notes: claimNotes || undefined,
        items: validLines.map((l) => ({
          productId: l.productId,
          defectType: l.defectType,
          quantityM2: Number(l.quantityM2),
          unitCost: Number(l.unitCost),
          notes: l.notes,
        })),
      });

      toast.success(purchasingTpl(p.clmToastCreatedTemplate, { number: created.claimNumber }));
      setCreateModal(false);
      loadData();
    } catch (err: any) {
      toast.error(err?.message || p.clmToastCreateError);
    }
  };

  const openSettleModal = (c: SupplierClaimRow) => {
    setSettleClaimTarget(c);
    setSettleAgreedAmount(c.claimedAmount);
    setSettleResolution('DEBIT_NOTE');
    setSettleNotes(purchasingTpl(p.clmSettleNotesDefaultTemplate, { number: c.claimNumber }));
    setSettleModal(true);
  };

  const handleSettleClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settleClaimTarget) return;

    try {
      await service.settleClaim(settleClaimTarget.id, settleResolution, settleAgreedAmount, settleNotes);
      toast.success(
        settleResolution === 'DEBIT_NOTE'
          ? purchasingTpl(p.clmToastSettledDebitTemplate, { amount: fmt(settleAgreedAmount) })
          : p.clmToastSettledOther
      );
      setSettleModal(false);
      loadData();
    } catch (err: any) {
      toast.error(err?.message || p.clmToastSettleError);
    }
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Header */}
      <div className="bg-surface px-6 pt-4">
        <PageHeader
          icon={<ShieldAlert className="w-5 h-5" />}
          title={p.clmPageTitle}
          description={p.clmPageDescription}
          actions={canCreate && (
            <ActivityGate element="new-claim"><button
              onClick={openCreateModal}
              className="flex items-center gap-2 px-4 py-2.5 bg-danger hover:bg-danger text-white rounded-xl text-sm font-bold shadow-md shadow-danger/20 transition shrink-0"
            >
              <Plus className="w-4 h-4" /> {newClaimLabel}
            </button></ActivityGate>
          )}
        />
      </div>

      {/* Filter bar */}
      <div className="p-4 bg-surface border-b border-line flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={p.clmSearchPlaceholder}
            className="w-full pl-4 pr-10 py-2.5 bg-surface border border-line rounded-xl text-sm focus:outline-none focus:border-danger"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2.5 bg-surface-muted border border-line rounded-xl text-xs font-bold"
        >
          <option value="ALL">{p.clmAllStatuses}</option>
          <option value="OPEN">{p.clmStatusOpen}</option>
          <option value="UNDER_REVIEW">{p.clmStatusReview}</option>
          <option value="APPROVED">{p.clmStatusApproved}</option>
          <option value="SETTLED">{p.clmStatusSettled}</option>
          <option value="REJECTED">{p.clmStatusRejected}</option>
        </select>
        <button onClick={loadData} className="px-4 py-2.5 border border-line rounded-xl text-xs font-bold bg-surface-muted hover:bg-surface-sunken">
          {p.clmRefreshLabel}
        </button>
      </div>

      {/* Claims List */}
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {claims.map((c) => {
          const typeCfg = CLAIM_TYPE_COLORS[c.claimType] || 'bg-surface-muted';
          const statusCfg = STATUS_COLORS[c.status] || 'bg-surface-muted';
          const isExpanded = expandedId === c.id;

          return (
            <article key={c.id} className="bg-surface border border-line rounded-2xl overflow-hidden shadow-sm hover:border-line-strong transition">
              <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-danger-soft border border-danger-border flex items-center justify-center font-black text-xs text-danger">
                    CLM
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-base text-ink">{c.claimNumber}</span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${typeCfg}`}>{claimTypeLabel(c.claimType)}</span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${statusCfg}`}>{claimStatusLabel(c.status)}</span>
                    </div>
                    <div className="text-xs text-muted mt-1 flex flex-wrap gap-x-4 gap-y-1">
                      <span>{p.clmSupplierLabel} <strong className="text-ink">{c.supplierName}</strong></span>
                      <span>{p.clmDateLabel} <strong>{c.date}</strong></span>
                      {c.grnNumber && <span>{p.clmGrnLabel} <strong className="text-warning">{c.grnNumber}</strong></span>}
                      {c.orderNumber && <span>{p.clmOrderLabel} <strong>{c.orderNumber}</strong></span>}
                    </div>
                  </div>
                </div>

                {/* Claim Amount & Action */}
                <div className="flex items-center gap-3">
                  <div className="text-left bg-surface-muted p-2.5 rounded-xl border border-line text-xs">
                    <div className="text-muted">{p.clmClaimedLabel} <strong className="text-danger font-black">{fmt(c.claimedAmount)}</strong></div>
                    {c.status === 'SETTLED' ? (
                      <div className="text-success font-bold">{p.clmSettledAmountLabel} <strong>{fmt(c.agreedAmount)}</strong> ({c.resolutionType === 'DEBIT_NOTE' ? p.clmDebitNoteLabel : c.resolutionType})</div>
                    ) : (
                      <div className="text-muted">{p.clmPendingSettle}</div>
                    )}
                  </div>

                  {c.status !== 'SETTLED' && c.status !== 'REJECTED' && canApprove && (
                    <button
                      onClick={() => openSettleModal(c)}
                      className="px-3.5 py-2 bg-success hover:bg-success text-white rounded-xl text-xs font-bold shadow-sm transition"
                    >
                      {p.clmSettleBtn}
                    </button>
                  )}

                  <button
                    onClick={() => toggleDetails(c.id)}
                    className="p-2 border border-line rounded-xl text-ink-secondary hover:bg-surface-muted transition"
                  >
                    <ChevronDown className={`w-4 h-4 transition ${isExpanded ? 'rotate-180' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Expanded details */}
              {isExpanded && expandedDetails && (
                <div className="border-t border-line bg-surface-muted/70 p-5">
                  <h4 className="text-xs font-black text-ink mb-3 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-danger" /> {p.clmItemsTitle}
                  </h4>
                  <div className="overflow-x-auto bg-surface border border-line rounded-xl">
                    <DataTable
                      ariaLabel={p.clmTableAria}
                      rows={expandedDetails.items}
                      rowKey={(it: any) => String(it.id)}
                      dense
                      tableClassName="text-xs"
                      rowClassName={() => 'transition hover:bg-surface-muted'}
                      columns={[
                        { key: 'product', header: p.clmColProduct, render: (it: any) => <span className="font-bold text-ink">{it.productName}</span> },
                        { key: 'defect', header: p.clmColDefect, render: (it: any) => <span className="font-semibold text-danger">{it.defectType || p.clmDefectFallback}</span> },
                        { key: 'qty', header: p.clmColQty, render: (it: any) => <span className="font-bold text-ink">{it.quantityM2} م²</span> },
                        { key: 'cost', header: p.clmColCost, render: (it: any) => <span>{fmt(it.unitCost)}</span> },
                        { key: 'total', header: p.clmColTotal, render: (it: any) => <span className="font-black text-danger">{fmt(it.totalAmount)}</span> },
                        { key: 'notes', header: p.clmColNotes, render: (it: any) => <span className="text-muted">{it.notes || '—'}</span> },
                      ]}
                    />
                  </div>

                  {expandedDetails.notes && (
                    <div className="mt-3 p-3 bg-surface border border-line rounded-xl text-xs text-ink-secondary">
                      <strong>{p.clmNotesTitle} </strong> {expandedDetails.notes}
                    </div>
                  )}
                </div>
              )}
            </article>
          );
        })}

        {!claims.length && !loading && (
          <div className="p-16 text-center text-muted border border-dashed border-line rounded-2xl">
            {p.clmEmpty}
          </div>
        )}
      </div>

      {/* Modal: Create Claim */}
      {createModal && (
        <div className="fixed inset-0 z-50 bg-primary/40 backdrop-blur-sm flex items-center justify-center p-4">
          <section className="bg-surface rounded-2xl shadow-2xl max-w-2xl w-full p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-line">
              <div>
                <h2 className="text-base font-black text-ink">{p.clmCreateTitle}</h2>
                <p className="text-xs text-muted">{p.clmCreateDesc}</p>
              </div>
              <button onClick={() => setCreateModal(false)} className="p-1.5 rounded-lg hover:bg-surface-sunken"><X className="w-5 h-5 text-muted" /></button>
            </div>

            <form onSubmit={handleCreateClaim} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">{p.clmSupplierLabel2}</label>
                  <select
                    value={claimSupplierId}
                    onChange={(e) => setClaimSupplierId(e.target.value)}
                    required
                    className="w-full px-3 py-2 border rounded-xl text-xs font-bold bg-surface"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">{p.clmGrnLabel2}</label>
                  <select
                    value={claimGrnId}
                    onChange={(e) => setClaimGrnId(e.target.value)}
                    className="w-full px-3 py-2 border rounded-xl text-xs font-bold bg-surface"
                  >
                    <option value="">{p.clmGrnNone}</option>
                    {grns.map((g) => (
                      <option key={g.id} value={g.id}>{g.grnNumber} ({g.supplierName} - {g.date})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">{p.clmTypeLabel}</label>
                  <select
                    value={claimType}
                    onChange={(e) => setClaimType(e.target.value as any)}
                    className="w-full px-3 py-2 border rounded-xl text-xs font-bold bg-surface"
                  >
                    <option value="DAMAGE_DEFECT">{p.clmTypeDamageOpt}</option>
                    <option value="SHORTAGE">{p.clmTypeShortageOpt}</option>
                    <option value="PRICE_DIFFERENCE">{p.clmTypePriceOpt}</option>
                    <option value="LATE_DELIVERY">{p.clmTypeLateOpt}</option>
                    <option value="OTHER">{p.clmTypeOtherOpt}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-ink mb-1">{p.clmSeverityLabel}</label>
                  <select
                    value={claimSeverity}
                    onChange={(e) => setClaimSeverity(e.target.value as any)}
                    className="w-full px-3 py-2 border rounded-xl text-xs font-bold bg-surface"
                  >
                    <option value="LOW">{p.clmSeverityLow}</option>
                    <option value="MEDIUM">{p.clmSeverityMedium}</option>
                    <option value="CRITICAL">{p.clmSeverityCritical}</option>
                  </select>
                </div>
              </div>

              {/* Items */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-black text-ink">{p.clmLinesTitle}</label>
                  <button
                    type="button"
                    onClick={() => setClaimLines([...claimLines, { productId: products[0]?.id || '', defectType: p.clmDefectDefault, quantityM2: 5, unitCost: products[0]?.costPrice || 100, notes: '' }])}
                    className="text-xs text-danger font-bold hover:underline"
                  >
                    {p.clmAddLine}
                  </button>
                </div>

                <div className="space-y-2">
                  {claimLines.map((line, idx) => (
                    <div key={idx} className="p-3 bg-surface-muted border border-line rounded-xl space-y-2 text-xs">
                      <div className="flex gap-2 items-center">
                        <ProductPicker
                          value={line.productId}
                          selectedLabel={products.find((product) => product.id === line.productId)?.name}
                          ariaLabel={purchasingTpl(p.clmItemAriaTemplate, { n: idx + 1 })}
                          onChange={(productId, selectedProduct) => {
                            const p = products.find((x) => x.id === productId) || selectedProduct;
                            const updated = [...claimLines];
                            updated[idx].productId = productId;
                            if (p) updated[idx].unitCost = p.costPrice;
                            setClaimLines(updated);
                          }}
                          className="flex-1"
                        />
                        <input
                          type="number"
                          step="0.01"
                          min="0.1"
                          placeholder={p.clmQtyPlaceholder}
                          value={line.quantityM2}
                          onChange={(e) => {
                            const updated = [...claimLines];
                            updated[idx].quantityM2 = Number(e.target.value);
                            setClaimLines(updated);
                          }}
                          className="w-24 bg-surface border rounded-lg px-2 py-1.5 text-center font-bold"
                        />
                        <input
                          type="number"
                          step="0.01"
                          placeholder={p.clmPricePlaceholder}
                          value={line.unitCost}
                          onChange={(e) => {
                            const updated = [...claimLines];
                            updated[idx].unitCost = Number(e.target.value);
                            setClaimLines(updated);
                          }}
                          className="w-24 bg-surface border rounded-lg px-2 py-1.5 text-center font-bold"
                        />
                        {claimLines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setClaimLines(claimLines.filter((_, i) => i !== idx))}
                            className="p-1.5 text-danger hover:bg-danger-soft rounded-lg"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        placeholder={p.clmDefectPlaceholder}
                        value={line.defectType}
                        onChange={(e) => {
                          const updated = [...claimLines];
                          updated[idx].defectType = e.target.value;
                          setClaimLines(updated);
                        }}
                        className="w-full bg-surface border rounded-lg px-2.5 py-1 text-xs"
                      />
                    </div>
                  ))}
                </div>

                <div className="mt-3 p-3 bg-danger-soft rounded-xl text-xs font-bold text-danger flex justify-between">
                  <span>{p.clmTotalClaimedLabel}</span>
                  <span className="font-black text-sm">{fmt(claimLines.reduce((s, l) => s + l.quantityM2 * l.unitCost, 0))}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">{p.clmNotesLabel}</label>
                <textarea
                  value={claimNotes}
                  onChange={(e) => setClaimNotes(e.target.value)}
                  placeholder={p.clmNotesPlaceholder}
                  className="w-full px-3 py-2 border rounded-xl text-xs"
                  rows={2}
                />
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-line">
                <button type="button" onClick={() => setCreateModal(false)} className="px-4 py-2 bg-surface-sunken rounded-xl text-xs font-bold text-ink">
                  {p.clmCancelLabel}
                </button>
                <button type="submit" className="px-5 py-2 bg-danger text-white rounded-xl text-xs font-black shadow-md shadow-danger/20">
                  {p.clmSubmitLabel}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {/* Modal: Settlement / Debit Note */}
      {settleModal && settleClaimTarget && (
        <div className="fixed inset-0 z-50 bg-primary/40 backdrop-blur-sm flex items-center justify-center p-4">
          <section className="bg-surface rounded-2xl shadow-2xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between pb-4 border-b border-line">
              <div>
                <h2 className="text-base font-black text-ink">{purchasingTpl(p.clmSettleTitleTemplate, { number: settleClaimTarget.claimNumber || '—' })}</h2>
                <p className="text-xs text-muted">{purchasingTpl(p.clmSettleSupplierLine, { name: String(settleClaimTarget.supplierName ?? '—') })}</p>
              </div>
              <button onClick={() => setSettleModal(false)} className="p-1.5 rounded-lg hover:bg-surface-sunken"><X className="w-5 h-5 text-muted" /></button>
            </div>

            <form onSubmit={handleSettleClaim} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold text-ink mb-1">{p.clmSettleMethodLabel}</label>
                <select
                  value={settleResolution}
                  onChange={(e) => setSettleResolution(e.target.value as any)}
                  className="w-full px-3 py-2 border rounded-xl text-xs font-bold bg-surface"
                >
                  <option value="DEBIT_NOTE">{p.clmSettleOptDebit}</option>
                  <option value="REFUND">{p.clmSettleOptRefund}</option>
                  <option value="REPLACEMENT">{p.clmSettleOptReplacement}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">{p.clmSettleAmountLabel}</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={settleAgreedAmount}
                  onChange={(e) => setSettleAgreedAmount(Number(e.target.value))}
                  required
                  className="w-full px-3 py-2 border rounded-xl text-sm font-black text-success"
                />
                <span className="text-[10px] text-muted mt-1 block">
                  {purchasingTpl(p.clmSettleOriginalTemplate, { amount: fmt(settleClaimTarget.claimedAmount) })}
                </span>
              </div>

              <div>
                <label className="block text-xs font-bold text-ink mb-1">{p.clmSettleNotesLabel}</label>
                <textarea
                  value={settleNotes}
                  onChange={(e) => setSettleNotes(e.target.value)}
                  className="w-full px-3 py-2 border rounded-xl text-xs"
                  rows={2}
                />
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-line">
                <button type="button" onClick={() => setSettleModal(false)} className="px-4 py-2 bg-surface-sunken rounded-xl text-xs font-bold text-ink">
                  {p.clmCancelLabel}
                </button>
                <button type="submit" className="px-5 py-2 bg-success text-white rounded-xl text-xs font-black shadow-md shadow-success/20">
                  {p.clmSettleConfirmLabel}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
};
