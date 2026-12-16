import React from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { Wrench, FileText, AlertTriangle } from 'lucide-react';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { ProductPicker } from '../../../components/products/ProductPicker';
import { prodTpl, type ProductsActivityCopy } from '../../../config/productsActivityCopy';

interface Adjustment {
  id: string;
  code: string;
  warehouseId: string;
  warehouse: string;
  reason: string;
  date: string;
  adjustedBy: string;
  createdBy?: string;
  approvedByName?: string | null;
  postedByName?: string | null;
  approvalStatus?: string | null;
  type: 'ADD' | 'SUBTRACT' | 'DAMAGE' | 'OPENING_BALANCE';
  status: string;
  totalQuantityM2: number;
  totalValue: number;
  productType: 'CERAMIC' | 'GENERAL';
  baseUnit?: 'M2' | 'LINEAR_METER' | 'BOX' | 'PIECE' | 'KG' | 'TON' | 'SET' | 'CUSTOM';
  customUnit?: string;
}

interface AdjustmentItem {
  id: string;
  productId: string;
  productName: string;
  productType: 'CERAMIC' | 'GENERAL';
  baseUnit?: 'M2' | 'LINEAR_METER' | 'BOX' | 'PIECE' | 'KG' | 'TON' | 'SET' | 'CUSTOM';
  customUnit?: string;
  quantityM2: number;
  boxesCount: number;
  unitCost: number;
  totalValue: number;
  notes: string;
}

interface AdjustmentModalsProps {
  pc: ProductsActivityCopy;
  showDetailModal: boolean;
  setShowDetailModal: (open: boolean) => void;
  selectedAdjustment: Adjustment | null;
  selectedItems: AdjustmentItem[];
  fmt: (n: number) => string;
  showCreateModal: boolean;
  setShowCreateModal: (open: boolean) => void;
  errorMsg: string;
  warehouses: { id: string; name: string }[];
  selectedWarehouseId: string;
  setSelectedWarehouseId: (id: string) => void;
  adjType: 'ADD' | 'SUBTRACT' | 'DAMAGE';
  setAdjType: (t: 'ADD' | 'SUBTRACT' | 'DAMAGE') => void;
  products: { id: string; name: string; sku: string; costPrice: number; metersPerBox: number; productType: 'CERAMIC' | 'GENERAL'; baseUnit?: 'M2' | 'LINEAR_METER' | 'BOX' | 'PIECE' | 'KG' | 'TON' | 'SET' | 'CUSTOM'; customUnit?: string }[];
  selectedProductId: string;
  setSelectedProductId: (id: string) => void;
  selectedProduct: { id: string; name: string; sku: string; costPrice: number; metersPerBox: number; productType: 'CERAMIC' | 'GENERAL'; baseUnit?: 'M2' | 'LINEAR_METER' | 'BOX' | 'PIECE' | 'KG' | 'TON' | 'SET' | 'CUSTOM'; customUnit?: string } | undefined;
  selectedUnit: string;
  qtyM2: number;
  setQtyM2: (n: number) => void;
  reason: string;
  setReason: (v: string) => void;
  notes: string;
  setNotes: (v: string) => void;
  handleCreateAdjustment: (e: React.FormEvent) => void;
}

export const AdjustmentModals: React.FC<AdjustmentModalsProps> = ({
  pc,
  showDetailModal,
  setShowDetailModal,
  selectedAdjustment,
  selectedItems,
  fmt,
  showCreateModal,
  setShowCreateModal,
  errorMsg,
  warehouses,
  selectedWarehouseId,
  setSelectedWarehouseId,
  adjType,
  setAdjType,
  products,
  selectedProductId,
  setSelectedProductId,
  selectedProduct,
  selectedUnit,
  qtyM2,
  setQtyM2,
  reason,
  setReason,
  notes,
  setNotes,
  handleCreateAdjustment,
}) => (
  <>
{/* Detail Modal */}
{showDetailModal && selectedAdjustment && (
  <Modal
    open
    onClose={() => setShowDetailModal(false)}
    title={prodTpl(pc.adjDetailTitleTemplate, { code: selectedAdjustment.code })}
    icon={<FileText className="h-4 w-4" />}
    size="xl"
    footer={
      <button
        type="button"
        onClick={() => setShowDetailModal(false)}
        className="px-4 py-2 bg-surface-muted hover:bg-surface-sunken text-ink-secondary rounded-xl text-xs font-bold transition border border-line"
      >
        {pc.adjCloseDetails}
      </button>
    }
  >
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-xs bg-surface p-4 rounded-xl border border-line/60">
          <div>
            <div className="text-muted mb-0.5">{pc.adjInfoWarehouse}</div>
            <div className="font-bold text-ink">{selectedAdjustment.warehouse}</div>
          </div>
          <div>
            <div className="text-muted mb-0.5">{pc.adjInfoType}</div>
            <div className="font-bold text-ink">
              {selectedAdjustment.type === 'ADD' ? pc.adjTypeAdd : selectedAdjustment.type === 'DAMAGE' ? pc.adjTypeDamage : pc.adjTypeSubtract}
            </div>
          </div>
          <div>
            <div className="text-muted mb-0.5">{pc.adjInfoReason}</div>
            <div className="font-bold text-ink">{selectedAdjustment.reason}</div>
          </div>
          <div>
            <div className="text-muted mb-0.5">{pc.adjInfoDate}</div>
            <div className="font-bold text-ink font-mono">{selectedAdjustment.date}</div>
          </div>
          <div>
            <div className="text-muted mb-0.5">{pc.adjInfoCreator}</div>
            <div className="font-bold text-ink">{selectedAdjustment.adjustedBy}</div>
          </div>
          <div>
            <div className="text-muted mb-0.5">{pc.adjInfoApprover}</div>
            <div className="font-bold text-ink">{selectedAdjustment.approvedByName || pc.adjNotApproved}</div>
          </div>
          <div>
            <div className="text-muted mb-0.5">{pc.adjInfoPoster}</div>
            <div className="font-bold text-ink">{selectedAdjustment.postedByName || pc.adjNotPosted}</div>
          </div>
        </div>

        <div className="border border-line rounded-xl overflow-hidden">
          <DataTable
            ariaLabel={pc.adjItemsTableAria}
            rows={selectedItems}
            rowKey={(item: any) => String(item.id)}
            dense
            tableClassName="text-xs"
            columns={[
              { key: 'name', header: pc.adjItemColName, render: (item: any) => <span className="font-medium text-ink">{item.productName}</span> },
              { key: 'qty', header: pc.adjItemColQty, render: (item: any) => <span className="font-mono font-bold text-primary">{formatProductQuantity(item.quantityM2, item)}</span> },
              { key: 'boxes', header: pc.adjItemColBoxes, render: (item: any) => <span className="font-mono text-ink">{prodTpl(pc.adjBoxesTemplate, { count: item.boxesCount })}</span> },
              { key: 'cost', header: pc.adjItemColCost, render: (item: any) => <span className="font-mono text-muted">{fmt(item.unitCost)}</span> },
              { key: 'total', header: pc.adjItemColTotal, render: (item: any) => <span className="font-mono font-bold text-success">{fmt(item.totalValue)}</span> },
            ]}
          />
        </div>
      </div>
  </Modal>
)}

{/* Create Modal Form */}
{showCreateModal && (
  <Modal
    open
    onClose={() => setShowCreateModal(false)}
    title={pc.adjCreateTitle}
    icon={<Wrench className="h-4 w-4" />}
    size="lg"
  >
    <form onSubmit={handleCreateAdjustment} className="space-y-4">
        {errorMsg && (
          <div className="flex items-center gap-2 p-3 bg-danger/10 border border-danger/20 text-danger text-xs font-semibold rounded-xl">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-xs text-muted font-bold block">{pc.adjWarehouseLabel}</label>
          <select
            value={selectedWarehouseId}
            onChange={(e) => setSelectedWarehouseId(e.target.value)}
            className="w-full"
          >
            {warehouses.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-muted font-bold block">{pc.adjTypeLabel}</label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => setAdjType('ADD')}
              className={`px-3 py-2 text-xs font-bold rounded-xl border transition ${adjType === 'ADD' ? 'bg-success/10 text-success border-success/50' : 'bg-surface-muted border-line hover:bg-surface text-muted'}`}
            >
              {pc.adjTypeAddBtn}
            </button>
            <button
              type="button"
              onClick={() => setAdjType('SUBTRACT')}
              className={`px-3 py-2 text-xs font-bold rounded-xl border transition ${adjType === 'SUBTRACT' ? 'bg-danger/10 text-danger border-danger/50' : 'bg-surface-muted border-line hover:bg-surface text-muted'}`}
            >
              {pc.adjTypeSubtractBtn}
            </button>
            <button
              type="button"
              onClick={() => setAdjType('DAMAGE')}
              className={`px-3 py-2 text-xs font-bold rounded-xl border transition ${adjType === 'DAMAGE' ? 'bg-warning/10 text-warning border-warning/50' : 'bg-surface-muted border-line hover:bg-surface text-muted'}`}
            >
              {pc.adjTypeDamageBtn}
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-muted font-bold block">{pc.adjProductLabel}</label>
          <ProductPicker
            value={selectedProductId}
            selectedLabel={selectedProduct?.name}
            ariaLabel={pc.adjProductPickerAria}
            onChange={setSelectedProductId}
            className="w-full px-3.5 py-2.5 bg-surface-muted border border-line rounded-xl text-xs text-ink focus:outline-none focus:border-warning"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs text-muted font-bold block">{prodTpl(pc.adjQtyLabelTemplate, { unit: selectedUnit })}</label>
            <input
              type="number"
              step={selectedProduct?.productType === 'GENERAL' && ['BOX', 'PIECE', 'SET'].includes(selectedProduct.baseUnit ?? '') ? 1 : 0.01}
              min="0.01"
              value={qtyM2 || ''}
              onChange={(e) => setQtyM2(Number.parseFloat(e.target.value) || 0)}
              placeholder={prodTpl(pc.adjQtyPlaceholderTemplate, { unit: selectedUnit })}
              className="w-full px-3.5 py-2.5 bg-surface-muted border border-line rounded-xl text-xs text-ink focus:outline-none focus:border-warning"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs text-muted font-bold block">{pc.adjReasonLabel}</label>
            <input
              type="text"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={pc.adjReasonPlaceholder}
              className="w-full px-3.5 py-2.5 bg-surface-muted border border-line rounded-xl text-xs text-ink focus:outline-none focus:border-warning"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs text-muted font-bold block">{pc.adjNotesLabel}</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={pc.adjNotesPlaceholder}
            rows={2}
            className="w-full px-3.5 py-2.5 bg-surface-muted border border-line rounded-xl text-xs text-ink focus:outline-none focus:border-warning resize-none"
          />
        </div>

      <div className="pt-3 border-t border-line flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setShowCreateModal(false)}
          className="px-4 py-2 bg-surface-muted hover:bg-surface-sunken text-ink-secondary rounded-xl text-xs font-bold transition border border-line"
        >
          {pc.adjCancel}
        </button>
        <button
          type="submit"
          className="px-4 py-2 bg-warning hover:bg-warning text-white rounded-xl text-xs font-bold transition"
        >
          {pc.adjSubmit}
        </button>
      </div>
    </form>
  </Modal>
)}

  </>
);

export default AdjustmentModals;
