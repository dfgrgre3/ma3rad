import { RecordVersion } from '../../../../services/shared/optimisticLock';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { ProductPicker } from '../../../../components/products/ProductPicker';
import { Modal } from '../../../../components/ui/Modal';
import { ArrowDown, ArrowUp, Calculator, CheckCircle2, Copy, Link2, Pencil, Plus, Printer, Send, Trash2, XCircle } from 'lucide-react';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { nextSubmitKey, resetSubmitKey } from '../../../../utils/manufacturing/submitKey';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import type {
  BillOfMaterials, BomItem, BomOperation, BomLeafRequirement, BomApproval, BomCostAnalysis,
  BomCycle, BomSimulation, BomStockShortage, BomTreeNode, BomWhereUsedRow,
} from '../../../../services/domains/manufacturing/ManufacturingService/types';

type AnalysisSection = 'tree' | 'where' | 'cost' | 'simulation' | 'stock' | 'approvals' | 'cycles';

interface BomItemDraft {
  componentProductId: string; quantity: string; unit: string; wastePercent: string;
  substituteProductId: string; isPhantom: boolean;
  itemType: 'COMPONENT' | 'BYPRODUCT' | 'COPRODUCT' | 'SHARED'; isShared: boolean;
}
interface BomOpDraft {
  workCenterId: string;
  minutesPerUnit: string;
  operationName: string;
  setupMinutes: string;
  laborCount: string;
  skillRequired: string;
  tools: string;
  safetyInstructions: string;
  qcPoints: string;
  instructions: string;
  machineId: string;
  open?: boolean;
}

const emptyOp = (): BomOpDraft => ({
  workCenterId: '', minutesPerUnit: '', operationName: '', setupMinutes: '', laborCount: '',
  skillRequired: '', tools: '', safetyInstructions: '', qcPoints: '', instructions: '', machineId: '',
});

const opToPayload = (op: BomOpDraft) => ({
  workCenterId: op.workCenterId,
  minutesPerUnit: Number(op.minutesPerUnit) || 0,
  operationName: op.operationName || undefined,
  setupMinutes: op.setupMinutes !== '' ? Number(op.setupMinutes) : undefined,
  laborCount: op.laborCount !== '' ? Number(op.laborCount) : undefined,
  skillRequired: op.skillRequired || undefined,
  tools: op.tools || undefined,
  safetyInstructions: op.safetyInstructions || undefined,
  qcPoints: op.qcPoints || undefined,
  instructions: op.instructions || undefined,
  machineId: op.machineId || undefined,
});

const opFromRecord = (op: BomOperation): BomOpDraft => ({
  workCenterId: op.workCenterId,
  minutesPerUnit: String(op.minutesPerUnit ?? ''),
  operationName: op.operationName ?? '',
  setupMinutes: op.setupMinutes != null ? String(op.setupMinutes) : '',
  laborCount: op.laborCount != null ? String(op.laborCount) : '',
  skillRequired: op.skillRequired ?? '',
  tools: op.tools ?? '',
  safetyInstructions: op.safetyInstructions ?? '',
  qcPoints: op.qcPoints ?? '',
  instructions: op.instructions ?? '',
  machineId: op.machineId ?? '',
});

const inputCls = 'rounded-lg border border-line px-2 py-1.5';

const itemDraft = (item?: BomItem): BomItemDraft => ({
  componentProductId: item?.componentProductId || '',
  quantity: item ? String(item.quantity ?? '') : '',
  unit: item?.unit || '',
  wastePercent: item?.wastePercent != null ? String(item.wastePercent) : '',
  substituteProductId: item?.substituteProductId || '',
  isPhantom: item?.isPhantom == null ? true : Number(item.isPhantom) !== 0,
  itemType: (item?.itemType ?? 'COMPONENT') as BomItemDraft['itemType'],
  isShared: !!item?.isShared,
});

export const BomsTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, siteId, sites = [], loadState }) => {
  const can = usePermission();
  const canBom = canManage || can('manufacturing.bom.manage');
  const createKeyRef = React.useRef('');
  const [form, setForm] = useState({ productId: '', name: '', version: '1.0', notes: '', validFrom: '', validTo: '', requiresFinalQc: false, siteId: siteId || '' });
  const [items, setItems] = useState<BomItemDraft[]>([itemDraft()]);
  const [operations, setOperations] = useState<BomOpDraft[]>([]);
  const [routingBom, setRoutingBom] = useState<BillOfMaterials | null>(null);
  const [routingOps, setRoutingOps] = useState<BomOpDraft[]>([]);
  const [editingBom, setEditingBom] = useState<BillOfMaterials | null>(null);
  /** ETag of the BOM when the edit dialog was opened (BR-027). */
  const [editingVersion, setEditingVersion] = useState<number | undefined>(undefined);
  const [editForm, setEditForm] = useState({ name: '', version: '1.0', notes: '', validFrom: '', validTo: '', requiresFinalQc: false, siteId: '' });
  const [editItems, setEditItems] = useState<BomItemDraft[]>([]);
  const [editBusy, setEditBusy] = useState(false);
  const [needsBom, setNeedsBom] = useState<BillOfMaterials | null>(null);
  const [needsQty, setNeedsQty] = useState('1');
  const [needsResult, setNeedsResult] = useState<BomLeafRequirement[] | null>(null);
  const [compareBom, setCompareBom] = useState<BillOfMaterials | null>(null);
  const [compareWith, setCompareWith] = useState('');
  const [rejectTarget, setRejectTarget] = useState<BillOfMaterials | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectBusy, setRejectBusy] = useState(false);
  const [analysis, setAnalysis] = useState<{ bom: BillOfMaterials; section: AnalysisSection } | null>(null);

  const setItem = (index: number, patch: Partial<BomItemDraft>) => {
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };
  const setEditItem = (index: number, patch: Partial<BomItemDraft>) => {
    setEditItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };
  const setOp = (index: number, patch: Partial<BomOpDraft>, list: BomOpDraft[], setter: (v: BomOpDraft[]) => void) => {
    setter(list.map((op, i) => (i === index ? { ...op, ...patch } : op)));
  };
  const moveOp = (index: number, dir: -1 | 1, list: BomOpDraft[], setter: (v: BomOpDraft[]) => void) => {
    const target = index + dir;
    if (target < 0 || target >= list.length) return;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    setter(next);
  };

  const toItemPayload = (draft: BomItemDraft[]) =>
    draft
      .filter((item) => item.componentProductId && Number(item.quantity) > 0)
      .map((item) => ({
        componentProductId: item.componentProductId,
        quantity: Number(item.quantity),
        unit: item.unit || undefined,
        wastePercent: item.wastePercent !== '' ? Number(item.wastePercent) : undefined,
        substituteProductId: item.substituteProductId || undefined,
        isPhantom: item.isPhantom,
        itemType: item.itemType,
        isShared: item.isShared,
      }));

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.createBom({
        idempotencyKey: nextSubmitKey(createKeyRef),
        productId: form.productId,
        name: form.name,
        version: form.version,
        notes: form.notes || undefined,
        validFrom: form.validFrom || undefined,
        validTo: form.validTo || undefined,
        requiresFinalQc: form.requiresFinalQc,
        siteId: form.siteId || undefined,
        items: toItemPayload(items),
        operations: operations
          .filter((op) => op.workCenterId && Number(op.minutesPerUnit) >= 0)
          .map(opToPayload),
      });
      setForm({ productId: '', name: '', version: '1.0', notes: '', validFrom: '', validTo: '', requiresFinalQc: false, siteId: siteId || '' });
      setItems([itemDraft()]);
      setOperations([]);
      resetSubmitKey(createKeyRef);
      toast.success('تم إنشاء BOM.');
      reload();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر إنشاء BOM.');
    }
  };

  const openRouting = (bom: BillOfMaterials) => {
    try {
      const ops = service.getBomOperations(bom.id) || [];
      setRoutingBom(bom);
      setRoutingOps(ops.map(opFromRecord));
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تحميل التوجيه.');
    }
  };

  const saveRouting = () => {
    if (!routingBom) return;
    run(async () => {
      await service.setBomOperations(routingBom.id, routingOps
        .filter((op) => op.workCenterId)
        .map(opToPayload));
      setRoutingBom(null);
    }, 'تم حفظ التوجيه.');
  };

  const approveRouting = () => {
    if (!routingBom) return;
    run(async () => {
      await service.setBomOperations(routingBom.id, routingOps
        .filter((op) => op.workCenterId)
        .map(opToPayload));
      await service.approveBomRouting(routingBom.id);
      setRoutingBom(null);
    }, 'تم اعتماد مسار التصنيع.');
  };

  const openEdit = (bom: BillOfMaterials) => {
    setEditingBom(bom);
    setEditingVersion(RecordVersion.get('bills_of_materials', bom.id));
    setEditForm({
      name: bom.name || '',
      version: bom.version || '1.0',
      notes: bom.notes || '',
      validFrom: bom.validFrom || '',
      validTo: bom.validTo || '',
      requiresFinalQc: !!bom.requiresFinalQc,
      siteId: bom.siteId || '',
    });
    setEditItems((bom.items || []).map(itemDraft));
  };

  const saveEdit = async () => {
    if (!editingBom || editBusy) return;
    setEditBusy(true);
    try {
      await service.updateBom(editingBom.id, {
        expectedVersion: editingVersion,
        name: editForm.name,
        version: editForm.version,
        notes: editForm.notes,
        validFrom: editForm.validFrom || null,
        validTo: editForm.validTo || null,
        requiresFinalQc: editForm.requiresFinalQc,
        siteId: editForm.siteId || null,
        items: toItemPayload(editItems),
      });
      toast.success('تم تحديث BOM.');
      setEditingBom(null);
      reload();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تحديث BOM.');
    } finally {
      setEditBusy(false);
    }
  };

  const submitForApproval = (bom: BillOfMaterials) => run(() => service.submitBomForApproval(bom.id), 'تم إرسال BOM للاعتماد.');
  const approve = (bom: BillOfMaterials) => run(() => service.approveBom(bom.id), 'تم اعتماد وتفعيل الإصدار.');
  const reject = (bom: BillOfMaterials) => {
    setRejectTarget(bom);
    setRejectReason('');
  };

  const confirmReject = async () => {
    if (!rejectTarget || rejectBusy) return;
    setRejectBusy(true);
    try {
      await service.rejectBom(rejectTarget.id, rejectReason.trim() || undefined);
      toast.success('تم رفض BOM وإعادته للمسودة.');
      setRejectTarget(null);
      reload();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر رفض BOM.');
    } finally {
      setRejectBusy(false);
    }
  };

  /** نسخ BOM بالكامل (مكوّنات + توجيه) كمسودة جديدة لنفس المنتج. */
  const duplicateBom = async (bom: BillOfMaterials) => {
    try {
      const full = service.getBom(bom.id);
      const ops = service.getBomOperations(bom.id) || [];
      const copy = await service.createBom({
        productId: full.productId,
        name: `${full.name} (نسخة)`,
        version: full.version,
        notes: full.notes || undefined,
        validFrom: full.validFrom || undefined,
        validTo: full.validTo || undefined,
        requiresFinalQc: !!full.requiresFinalQc,
        items: toItemPayload((full.items || []).map(itemDraft)),
      });
      if (ops.length) {
        await service.setBomOperations(copy.id, ops.map(opFromRecord).filter((op) => op.workCenterId).map(opToPayload));
      }
      toast.success('تم نسخ BOM كمسودة جديدة.');
      reload();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر نسخ BOM.');
    }
  };

  const openNeeds = (bom: BillOfMaterials) => {
    setNeedsBom(bom);
    setNeedsQty('1');
    setNeedsResult(null);
  };

  const calcNeeds = () => {
    if (!needsBom) return;
    try {
      const qty = Number(needsQty);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error('أدخل كمية صحيحة أكبر من صفر.');
      setNeedsResult(service.getBomLeafRequirements(needsBom.id, qty));
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر حساب الاحتياجات.');
    }
  };

  const openCompare = (bom: BillOfMaterials) => {
    setCompareBom(bom);
    const siblings = data.boms.filter((candidate) => candidate.productId === bom.productId && candidate.id !== bom.id);
    setCompareWith(siblings[0]?.id || '');
  };

  const compareRows = useMemo(() => {
    if (!compareBom || !compareWith) return null;
    const other = data.boms.find((candidate) => candidate.id === compareWith);
    if (!other) return null;
    const mapA = new Map(compareBom.items.map((item) => [item.componentProductId, item]));
    const mapB = new Map(other.items.map((item) => [item.componentProductId, item]));
    const ids = new Set<string>([...mapA.keys(), ...mapB.keys()]);
    return [...ids].map((id) => {
      const a = mapA.get(id);
      const b = mapB.get(id);
      const name = a?.componentName || b?.componentName || id;
      const qtyA = Number(a?.quantity ?? 0);
      const qtyB = Number(b?.quantity ?? 0);
      return { id, name, qtyA, qtyB, wasteA: Number(a?.wastePercent ?? 0), wasteB: Number(b?.wastePercent ?? 0), changed: qtyA !== qtyB || (a == null) !== (b == null) };
    });
  }, [compareBom, compareWith, data.boms]);

  const printBom = (bom: BillOfMaterials) => {
    try {
      const full = service.getBom(bom.id);
      const ops = service.getBomOperations(bom.id) || [];
      const wcName = (id: string) => data.workCenters.find((center) => center.id === id)?.name || id;
      const rows = full.items.map((i) =>
        `<tr><td>${i.componentName || i.componentProductId}</td><td>${i.quantity} ${i.unit || ''}</td><td>${i.wastePercent ?? 0}%</td><td>${i.substituteName || '—'}</td></tr>`
      ).join('');
      const opRows = ops.map((o, idx) =>
        `<tr><td>${idx + 1}</td><td>${o.operationName || ''}</td><td>${wcName(o.workCenterId)}</td><td>${o.setupMinutes ?? 0}</td><td>${o.minutesPerUnit ?? 0}</td><td>${o.laborCount ?? 0}</td></tr>`
      ).join('');
      const win = window.open('', '_blank', 'width=800,height=600');
      if (!win) { toast.error('تعذر فتح نافذة الطباعة.'); return; }
      win.document.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>وصفة ${full.name}</title>
        <style>body{font-family:Tahoma,sans-serif;padding:24px}table{width:100%;border-collapse:collapse;margin-top:12px}td,th{border:1px solid #ccc;padding:6px 10px;font-size:13px}h1{font-size:18px}h2{font-size:15px;margin-top:20px}.meta{color:#555;font-size:12px}</style></head><body>
        <h1>قائمة الخامات / الوصفة — ${full.productName || ''}</h1>
        <p class="meta">الاسم: ${full.name} | الإصدار: ${full.version} | الحالة: ${full.status} | يتطلب فحصاً نهائياً: ${full.requiresFinalQc ? 'نعم' : 'لا'}</p>
        <p class="meta">الصلاحية: ${full.validFrom || 'غير محدد'} → ${full.validTo || 'غير محدد'} | الاعتماد: ${full.approvalStatus || 'NONE'}</p>
        ${full.notes ? `<p class="meta">ملاحظات: ${full.notes}</p>` : ''}
        <h2>المكوّنات</h2>
        <table><thead><tr><th>الخامة</th><th>الكمية</th><th>نسبة الهالك</th><th>البديل</th></tr></thead><tbody>${rows || '<tr><td colspan="4">لا توجد مكوّنات</td></tr>'}</tbody></table>
        <h2>خطوات التصنيع (التوجيه)</h2>
        <table><thead><tr><th>#</th><th>العملية</th><th>مركز العمل</th><th>زمن التجهيز (د)</th><th>زمن التشغيل/وحدة (د)</th><th>عدد العمال</th></tr></thead><tbody>${opRows || '<tr><td colspan="6">لا توجد عمليات</td></tr>'}</tbody></table>
        <script>window.onload=()=>{window.print()}</script></body></html>`);
      win.document.close();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر طباعة الوصفة.');
    }
  };

  const run = async (action: () => unknown, success: string) => {
    try { await action(); toast.success(success); reload(); }
    catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر تنفيذ الإجراء.'); }
  };

  const itemRow = (item: BomItemDraft, index: number, setter: (list: BomItemDraft[]) => void, list: BomItemDraft[], onSet: (i: number, p: Partial<BomItemDraft>) => void) => (
    <div key={index} className="space-y-1 rounded-lg border border-line p-1.5">
      <div className="grid gap-2 sm:grid-cols-[1fr_80px_80px_70px_64px_32px]">
        <ProductPicker
          required
          value={item.componentProductId}
          selectedLabel={data.products.find((product) => product.id === item.componentProductId)?.name}
          placeholder="مكوّن"
          ariaLabel={`استعراض مكون ${index + 1}`}
          onChange={(productId) => {
            const product = data.products.find((row) => row.id === productId);
            onSet(index, { componentProductId: productId, unit: product?.baseUnit || '' });
          }}
        />
        <input required type="number" min="0.001" step="0.001" placeholder="الكمية" value={item.quantity} onChange={(e) => onSet(index, { quantity: e.target.value })} className={inputCls} />
        <input placeholder="الوحدة" value={item.unit} readOnly title="الوحدة الأساسية للمكوّن" className={`${inputCls} bg-surface-muted text-muted`} />
        <input type="number" min="0" max="100" step="0.1" placeholder="هالك %" title="نسبة الهالك %" value={item.wastePercent} onChange={(e) => onSet(index, { wastePercent: e.target.value })} className={inputCls} />
        <label className="flex items-center gap-1 text-[10px] text-muted" title="تجميعة وهمية: تُفكَّك داخل أمر الأب. أزل التحديد ليُولَّد لها أمر إنتاج فرعي في MRP">
          <input type="checkbox" checked={item.isPhantom} onChange={(e) => onSet(index, { isPhantom: e.target.checked })} />
          وهمي
        </label>
        <button type="button" className="rounded-lg border border-line text-danger" onClick={() => setter(list.filter((_, i) => i !== index))}>×</button>
      </div>
      <div className="flex items-center gap-2">
        <span className="w-16 shrink-0 text-[10px] font-bold text-muted">بديل:</span>
        <ProductPicker
          value={item.substituteProductId}
          selectedLabel={data.products.find((product) => product.id === item.substituteProductId)?.name}
          placeholder="خامة بديلة (اختياري)"
          ariaLabel={`استعراض الخامة البديلة ${index + 1}`}
          onChange={(productId) => onSet(index, { substituteProductId: productId })}
        />
        {item.substituteProductId && (
          <button type="button" className="text-[10px] text-danger" onClick={() => onSet(index, { substituteProductId: '' })}>إزالة البديل</button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[10px] font-bold text-muted">نوع البند:</span>
        <select value={item.itemType} onChange={(e) => onSet(index, { itemType: e.target.value as BomItemDraft['itemType'] })} className="rounded border border-line px-1.5 py-0.5 text-[11px]">
          <option value="COMPONENT">مكوّن/خامة</option>
          <option value="BYPRODUCT">منتج ثانوي By-product</option>
          <option value="COPRODUCT">منتج مشترك Co-product</option>
          <option value="SHARED">مادة مشتركة</option>
        </select>
        <label className="flex items-center gap-1 text-[10px] text-muted">
          <input type="checkbox" checked={item.isShared} onChange={(e) => onSet(index, { isShared: e.target.checked })} />
          مادة مشتركة بين عدة BOM
        </label>
      </div>
    </div>
  );

  const opDetailField = (label: string, key: keyof BomOpDraft, placeholder: string, op: BomOpDraft, index: number, list: BomOpDraft[], setter: (v: BomOpDraft[]) => void) => (
    <label key={key} className="block">
      <span className="mb-0.5 block text-[10px] font-bold text-muted">{label}</span>
      <input
        value={String(op[key] ?? '')}
        placeholder={placeholder}
        onChange={(e) => setOp(index, { [key]: e.target.value } as Partial<BomOpDraft>, list, setter)}
        className="w-full rounded-lg border border-line px-2 py-1"
      />
    </label>
  );

  const opRow = (op: BomOpDraft, index: number, list: BomOpDraft[], setter: (v: BomOpDraft[]) => void) => (
    <div key={index} className="space-y-1.5 rounded-lg border border-line p-2">
      <div className="grid gap-2 sm:grid-cols-[1fr_1fr_90px_100px_70px_32px]">
        <input
          value={op.operationName}
          placeholder="اسم العملية (مثال: تشغيل الماكينة الأولى)"
          onChange={(e) => setOp(index, { operationName: e.target.value }, list, setter)}
          className={inputCls}
        />
        <select required value={op.workCenterId} onChange={(e) => setOp(index, { workCenterId: e.target.value }, list, setter)} className={inputCls}>
          <option value="">مركز العمل</option>
          {data.workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}
        </select>
        <input type="number" min="0" step="0.1" placeholder="تجهيز (د)" title="زمن التجهيز Setup Time بالدقائق" value={op.setupMinutes} onChange={(e) => setOp(index, { setupMinutes: e.target.value }, list, setter)} className={inputCls} />
        <input required type="number" min="0" step="0.1" placeholder="تشغيل/وحدة (د)" title="زمن التشغيل Run Time بالدقائق لكل وحدة" value={op.minutesPerUnit} onChange={(e) => setOp(index, { minutesPerUnit: e.target.value }, list, setter)} className={inputCls} />
        <input type="number" min="0" step="1" placeholder="عمال" title="عدد العمال المطلوب" value={op.laborCount} onChange={(e) => setOp(index, { laborCount: e.target.value }, list, setter)} className={inputCls} />
        <button type="button" title="حذف عملية" onClick={() => setter(list.filter((_, i) => i !== index))} className="rounded-lg border border-line p-1 text-danger"><Trash2 className="h-3 w-3" /></button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => setter(list.map((o, i) => (i === index ? { ...o, open: !o.open } : o)))}
          className="rounded-lg border border-line px-2 py-0.5 text-[10px] font-bold text-ink-secondary hover:text-primary"
        >
          {op.open ? '▾ إخفاء التفاصيل' : '▸ إضافة تعليمات (مهارة/أدوات/سلامة/فحص)'}
        </button>
        <button type="button" title="تغيير الترتيب: أعلى" onClick={() => moveOp(index, -1, list, setter)} className="flex items-center gap-0.5 rounded-lg border border-line px-1.5 py-0.5 text-[10px] text-ink-secondary hover:text-primary"><ArrowUp className="h-3 w-3" /> أعلى</button>
        <button type="button" title="تغيير الترتيب: أسفل" onClick={() => moveOp(index, 1, list, setter)} className="flex items-center gap-0.5 rounded-lg border border-line px-1.5 py-0.5 text-[10px] text-ink-secondary hover:text-primary"><ArrowDown className="h-3 w-3" /> أسفل</button>
        <button
          type="button"
          title="ربط ماكينة"
          onClick={() => setter(list.map((o, i) => (i === index ? { ...o, open: true } : o)))}
          className="flex items-center gap-0.5 rounded-lg border border-line px-1.5 py-0.5 text-[10px] text-ink-secondary hover:text-primary"
        >
          <Link2 className="h-3 w-3" /> ربط ماكينة
        </button>
      </div>
      {op.open && (
        <div className="grid gap-2 rounded-lg bg-surface-muted/60 p-2 sm:grid-cols-2">
          <label className="block">
            <span className="mb-0.5 block text-[10px] font-bold text-muted">الماكينة / مجموعة المعدات</span>
            <select value={op.machineId} onChange={(e) => setOp(index, { machineId: e.target.value }, list, setter)} className="w-full rounded-lg border border-line bg-surface px-2 py-1">
              <option value="">— بدون ربط —</option>
              {data.workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}
            </select>
          </label>
          {opDetailField('المهارة المطلوبة', 'skillRequired', 'مثال: لحام', op, index, list, setter)}
          {opDetailField('الأدوات', 'tools', 'مثال: قالب، خلاط', op, index, list, setter)}
          {opDetailField('تعليمات السلامة', 'safetyInstructions', 'مثال: قفازات ووقاية', op, index, list, setter)}
          {opDetailField('نقاط الفحص الإلزامية', 'qcPoints', 'مثال: فحص الأبعاد، الوزن', op, index, list, setter)}
          <label className="block sm:col-span-2">
            <span className="mb-0.5 block text-[10px] font-bold text-muted">تعليمات التشغيل</span>
            <input value={op.instructions} placeholder="خطوات تنفيذ العملية" onChange={(e) => setOp(index, { instructions: e.target.value }, list, setter)} className="w-full rounded-lg border border-line bg-surface px-2 py-1" />
          </label>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-3">
      <SourceGate loadState={loadState} sources={['bomStockAlerts']} compact>
      {(data.bomStockAlerts || []).length > 0 && (
        <div className="rounded-xl border border-danger-border bg-danger-soft p-3">
          <h3 className="mb-2 text-sm font-black text-danger">
            مكوّنات حرجة في قوائم نشطة ({data.bomStockAlerts.length})
          </h3>
          <div className="flex flex-wrap gap-2">
            {data.bomStockAlerts.map((alert) => (
              <span
                key={alert.componentProductId}
                className={`rounded-full px-3 py-1 text-xs font-bold ${alert.severity === 'OUT' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}
                title={alert.usedBy.map((entry) => `${entry.bomName} → ${entry.productName}`).join('، ')}
              >
                {alert.componentName}: متاح {alert.availableQty}{alert.reorderPoint > 0 ? ` / حد ${alert.reorderPoint}` : ''}
              </span>
            ))}
          </div>
        </div>
      )}
      </SourceGate>
      <div className="grid gap-3 lg:grid-cols-3">
      <SourceGate loadState={loadState} sources={['boms']} compact>
      <DataTable
        ariaLabel="قوائم المواد"
        rows={data.boms}
        rowKey={(bom) => bom.id}
        columns={[
          { key: 'product', header: 'المنتج', render: (bom) => bom.productName },
          { key: 'name', header: 'الاسم', render: (bom) => bom.name },
          { key: 'version', header: 'الإصدار', render: (bom) => bom.version },
          {
            key: 'validity', header: 'الصلاحية',
            render: (bom) => (bom.validFrom || bom.validTo)
              ? <span className="text-[10px] text-muted">{bom.validFrom || '∞'} → {bom.validTo || '∞'}</span>
              : <span className="text-muted">—</span>,
          },
          {
            key: 'status', header: 'الحالة',
            render: (bom) => bom.approvalStatus === 'PENDING'
              ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">بانتظار الاعتماد</span>
              : bom.status,
          },
          {
            key: 'qc', header: 'فحص نهائي',
            render: (bom) => bom.requiresFinalQc
              ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">مطلوب</span>
              : <span className="text-muted">—</span>,
          },
          { key: 'cost', header: 'التكلفة التقديرية', render: (bom) => bom.estimatedCost != null ? <b>{bom.estimatedCost.toLocaleString()}</b> : '—' },
          {
            key: 'items', header: 'المكوّنات',
            render: (bom) => <span className="text-xs text-muted">{bom.items.map((item) => `${item.componentName || item.componentProductId} × ${item.quantity}${item.substituteName ? ` (بديل: ${item.substituteName})` : ''}`).join('، ')}</span>,
          },
          {
            key: 'actions', header: 'إجراءات',
            render: (bom) => (
              <div className="flex flex-wrap gap-1">
                <button className="rounded bg-surface-sunken px-2 py-1 text-xs text-ink-secondary" title="طباعة الوصفة" onClick={() => printBom(bom)}>
                  <Printer className="h-3 w-3" />
                </button>
                <button className="rounded bg-surface-sunken px-2 py-1 text-xs text-ink-secondary" title="حساب الاحتياجات" onClick={() => openNeeds(bom)}>
                  <Calculator className="h-3 w-3" />
                </button>
                <button className="rounded bg-surface-sunken px-2 py-1 text-xs text-ink-secondary" title="مقارنة الإصدارات" onClick={() => openCompare(bom)}>
                  ⇄
                </button>
                <button className="rounded bg-accent-soft px-2 py-1 text-xs font-bold text-primary" title="تحليل BOM: الشجرة، Where-used، التكلفة، المحاكاة، المخزون، الاعتمادات" onClick={() => setAnalysis({ bom, section: 'tree' })}>
                  تحليل
                </button>
                {canBom && bom.status === 'DRAFT' && bom.approvalStatus !== 'PENDING' && (
                  <>
                    <button className="flex items-center gap-1 rounded bg-accent-soft px-2 py-1 text-xs text-primary" onClick={() => openEdit(bom)}>
                      <Pencil className="h-3 w-3" /> تعديل
                    </button>
                    <button className="rounded bg-accent-soft px-2 py-1 text-xs text-primary" onClick={() => openRouting(bom)}>توجيه</button>
                    <button className="flex items-center gap-1 rounded bg-success-soft px-2 py-1 text-xs text-success" title="إرسال للاعتماد" onClick={() => submitForApproval(bom)}>
                      <Send className="h-3 w-3" /> إرسال للاعتماد
                    </button>
                    <button className="flex items-center gap-1 rounded bg-surface-sunken px-2 py-1 text-xs text-ink-secondary" title="نسخ BOM" onClick={() => duplicateBom(bom)}>
                      <Copy className="h-3 w-3" /> نسخ
                    </button>
                  </>
                )}
                {canBom && bom.status === 'DRAFT' && bom.approvalStatus === 'PENDING' && (
                  <>
                    <button className="flex items-center gap-1 rounded bg-success-soft px-2 py-1 text-xs text-success" title="اعتماد الإصدار" onClick={() => approve(bom)}>
                      <CheckCircle2 className="h-3 w-3" /> اعتماد
                    </button>
                    <button className="flex items-center gap-1 rounded bg-danger-soft px-2 py-1 text-xs text-danger" title="رفض" onClick={() => reject(bom)}>
                      <XCircle className="h-3 w-3" /> رفض
                    </button>
                  </>
                )}
                {canBom && bom.status !== 'DRAFT' && (
                  <button className="flex items-center gap-1 rounded bg-surface-sunken px-2 py-1 text-xs text-ink-secondary" title="نسخ BOM" onClick={() => duplicateBom(bom)}>
                    <Copy className="h-3 w-3" /> نسخ
                  </button>
                )}
                {canBom && bom.status !== 'ARCHIVED' && (
                  <button className="rounded bg-surface-sunken px-2 py-1 text-xs text-ink-secondary" onClick={() => run(() => service.archiveBom(bom.id), 'تمت أرشفة BOM.')}>أرشفة</button>
                )}
              </div>
            ),
          },
        ]}
        emptyTitle="لا توجد BOM."
      />
      </SourceGate>

      {canBom && (
        <form onSubmit={create} className="space-y-2 rounded-xl border border-line bg-surface p-3 text-xs lg:col-span-2">
          <h3 className="font-black text-ink">إنشاء BOM</h3>
          <div className="grid gap-2 sm:grid-cols-3">
            <ProductPicker
              required
              value={form.productId}
              selectedLabel={data.products.find((product) => product.id === form.productId)?.name}
              placeholder="المنتج المصنّع"
              ariaLabel="استعراض المنتجات المصنّعة"
              onChange={(productId) => setForm({ ...form, productId })}
            />
            <input required placeholder="اسم BOM" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputCls} />
            <input placeholder="الإصدار" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} className={inputCls} />
            <select value={form.siteId} onChange={(e) => setForm({ ...form, siteId: e.target.value })} className={inputCls}>
              <option value="">وصفة مشتركة لكل المواقع</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <input placeholder="ملاحظات" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5" />
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-0.5 block text-[10px] font-bold text-muted">صلاحية من</span>
              <input type="date" value={form.validFrom} onChange={(e) => setForm({ ...form, validFrom: e.target.value })} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-0.5 block text-[10px] font-bold text-muted">صلاحية إلى</span>
              <input type="date" value={form.validTo} onChange={(e) => setForm({ ...form, validTo: e.target.value })} className={inputCls} />
            </label>
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 font-bold text-warning">
            <input
              type="checkbox"
              checked={form.requiresFinalQc}
              onChange={(e) => setForm({ ...form, requiresFinalQc: e.target.checked })}
            />
            يتطلب فحصاً نهائياً — الإنتاج يُحجز في الجودة قبل إدخاله المخزون
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-ink-secondary">المكوّنات <span className="font-normal text-muted">(الكمية بوحدة المخزون الأساسية + نسبة الهالك %)</span></span>
              <button type="button" className="text-primary" onClick={() => setItems([...items, itemDraft()])}>+ إضافة مكوّن</button>
            </div>
            {items.map((item, index) => itemRow(item, index, setItems, items, setItem))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-ink-secondary">التوجيه <span className="font-normal text-muted">(دقائق لكل وحدة منتج — تُنسخ لعمليات أمر الإنتاج تلقائياً)</span></span>
              <button type="button" className="text-primary" onClick={() => setOperations([...operations, emptyOp()])}>+ إضافة عملية</button>
            </div>
            {operations.map((op, index) => opRow(op, index, operations, setOperations))}
          </div>

          <button type="submit" className="flex w-full items-center justify-center gap-1 rounded-lg bg-primary py-1.5 font-bold text-white">
            <Plus className="h-3.5 w-3.5" /> إنشاء
          </button>
        </form>
      )}

      <Modal
        open={!!editingBom}
        onClose={() => !editBusy && setEditingBom(null)}
        busy={editBusy}
        size="lg"
        title={`تعديل BOM — ${editingBom?.productName || ''}`}
        footer={
          <div className="flex gap-2">
            <button type="button" className="flex-1 rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setEditingBom(null)} disabled={editBusy}>إلغاء</button>
            <button type="button" className="flex-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50" onClick={saveEdit} disabled={editBusy}>
              {editBusy ? 'جارٍ…' : 'حفظ التعديلات'}
            </button>
          </div>
        }
      >
        <div className="space-y-3 text-xs">
          <div className="grid gap-2 sm:grid-cols-3">
            <input required placeholder="اسم BOM" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} className={inputCls} />
            <input placeholder="الإصدار" value={editForm.version} onChange={(e) => setEditForm({ ...editForm, version: e.target.value })} className={inputCls} />
            <input placeholder="ملاحظات" value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} className={inputCls} />
            <select value={editForm.siteId} onChange={(e) => setEditForm({ ...editForm, siteId: e.target.value })} className={inputCls}>
              <option value="">وصفة مشتركة لكل المواقع</option>
              {sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="mb-0.5 block text-[10px] font-bold text-muted">صلاحية من</span>
              <input type="date" value={editForm.validFrom} onChange={(e) => setEditForm({ ...editForm, validFrom: e.target.value })} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-0.5 block text-[10px] font-bold text-muted">صلاحية إلى</span>
              <input type="date" value={editForm.validTo} onChange={(e) => setEditForm({ ...editForm, validTo: e.target.value })} className={inputCls} />
            </label>
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 font-bold text-warning">
            <input type="checkbox" checked={editForm.requiresFinalQc} onChange={(e) => setEditForm({ ...editForm, requiresFinalQc: e.target.checked })} />
            يتطلب فحصاً نهائياً — الإنتاج يُحجز في الجودة قبل إدخاله المخزون
          </label>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-bold text-ink-secondary">المكوّنات</span>
              <button type="button" className="text-primary" onClick={() => setEditItems([...editItems, itemDraft()])}>+ إضافة مكوّن</button>
            </div>
            {editItems.map((item, index) => itemRow(item, index, setEditItems, editItems, setEditItem))}
            {editItems.length === 0 && <p className="text-muted">لا توجد مكوّنات — أضف مكوّناً واحداً على الأقل.</p>}
          </div>
        </div>
      </Modal>

      {/* حساب الاحتياجات */}
      <Modal
        open={!!needsBom}
        onClose={() => setNeedsBom(null)}
        size="lg"
        title={`حساب الاحتياجات — ${needsBom?.name || ''}`}
        footer={<button type="button" className="w-full rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setNeedsBom(null)}>إغلاق</button>}
      >
        <div className="space-y-3 text-xs">
          <p className="text-muted">تفجير متغير المستويات: يُفكّك المنتج إلى خاماته النهائية (المنتجات نصف المصنّعة تُستبدل بقوائمها النشطة).</p>
          <div className="flex items-end gap-2">
            <label className="block flex-1">
              <span className="mb-1 block font-bold text-ink">كمية المنتج النهائي</span>
              <input type="number" min="0.001" step="any" value={needsQty} onChange={(e) => setNeedsQty(e.target.value)} className="w-full rounded-lg border border-line px-2 py-1.5" />
            </label>
            <button type="button" className="rounded-lg bg-primary px-4 py-1.5 font-bold text-white" onClick={calcNeeds}>احسب</button>
          </div>
          {needsResult && (
            <div className="overflow-hidden rounded-lg border border-line">
              <table className="w-full text-right">
                <thead className="bg-surface-muted text-[10px] text-ink-secondary">
                  <tr><th className="px-2 py-1.5">الخامة</th><th className="px-2 py-1.5">الكمية المطلوبة</th><th className="px-2 py-1.5">الوحدة</th></tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {needsResult.map((r) => (
                    <tr key={r.componentProductId}>
                      <td className="px-2 py-1.5">{r.componentName || r.componentProductId}</td>
                      <td className="px-2 py-1.5 font-bold">{r.quantity}</td>
                      <td className="px-2 py-1.5 text-muted">{r.unit}</td>
                    </tr>
                  ))}
                  {needsResult.length === 0 && <tr><td colSpan={3} className="px-2 py-3 text-center text-muted">لا توجد متطلبات.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      {/* مقارنة الإصدارات */}
      <Modal
        open={!!compareBom}
        onClose={() => setCompareBom(null)}
        size="lg"
        title={`مقارنة الإصدارات — ${compareBom?.productName || ''}`}
        footer={<button type="button" className="w-full rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setCompareBom(null)}>إغلاق</button>}
      >
        <div className="space-y-3 text-xs">
          <label className="block">
            <span className="mb-1 block font-bold text-ink">قارن مع إصدار</span>
            <select value={compareWith} onChange={(e) => setCompareWith(e.target.value)} className="w-full rounded-lg border border-line px-2 py-1.5">
              <option value="">اختر BOM آخر لنفس المنتج</option>
              {(data.boms || [])
                .filter((b) => b.productId === compareBom?.productId && b.id !== compareBom?.id)
                .map((b) => (
                  <option key={b.id} value={b.id}>{b.name} — إصدار {b.version} ({b.status})</option>
                ))}
            </select>
          </label>
          {compareRows && (
            <div className="overflow-hidden rounded-lg border border-line">
              <table className="w-full text-right">
                <thead className="bg-surface-muted text-[10px] text-ink-secondary">
                  <tr>
                    <th className="px-2 py-1.5">المكوّن</th>
                    <th className="px-2 py-1.5">{compareBom?.name} ({compareBom?.version})</th>
                    <th className="px-2 py-1.5">{data.boms.find((b) => b.id === compareWith)?.name} ({data.boms.find((b) => b.id === compareWith)?.version})</th>
                    <th className="px-2 py-1.5">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {compareRows.map((r) => (
                    <tr key={r.id} className={r.changed ? 'bg-warning-soft/40' : ''}>
                      <td className="px-2 py-1.5">{r.name}</td>
                      <td className="px-2 py-1.5">{r.qtyA} {r.wasteA ? `(هالك ${r.wasteA}%)` : ''}</td>
                      <td className="px-2 py-1.5">{r.qtyB} {r.wasteB ? `(هالك ${r.wasteB}%)` : ''}</td>
                      <td className="px-2 py-1.5">{r.changed ? <span className="font-bold text-warning">مختلف</span> : <span className="text-success">مطابق</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      <Modal
        open={!!rejectTarget}
        onClose={() => { if (!rejectBusy) setRejectTarget(null); }}
        title="رفض قائمة المواد"
        description={`إرجاع «${rejectTarget?.name || ''}» إلى المسودة`}
        busy={rejectBusy}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setRejectTarget(null)} disabled={rejectBusy}>إلغاء</button>
            <button type="button" className="rounded-lg bg-danger px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50" onClick={confirmReject} disabled={rejectBusy}>تأكيد الرفض</button>
          </div>
        }
      >
        <label className="block text-xs">
          <span className="mb-1 block font-bold text-ink">سبب الرفض (اختياري)</span>
          <textarea value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} rows={3} className="w-full rounded-lg border border-line px-2 py-1.5" />
        </label>
      </Modal>

      {analysis && (
        <BomAnalysisModal
          bom={analysis.bom}
          initialSection={analysis.section}
          service={service}
          data={data}
          canManage={canBom}
          toast={toast}
          onClose={() => setAnalysis(null)}
          onChanged={reload}
        />
      )}

      {routingBom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg space-y-3 overflow-y-auto rounded-2xl bg-surface p-4 text-xs shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-ink">توجيه: {routingBom.name}</h3>
              <button className="text-muted" onClick={() => setRoutingBom(null)}>×</button>
            </div>
            <p className="text-muted">العمليات تُنسخ إلى أوامر الإنتاج الجديدة بالترتيب — الدقائق لكل وحدة منتج. استخدم الأسهم لتغيير الترتيب.</p>
            <div className="space-y-2">
              {routingOps.map((op, index) => opRow(op, index, routingOps, setRoutingOps))}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="rounded-lg border border-line px-3 py-1.5" onClick={() => setRoutingOps([...routingOps, emptyOp()])}>+ إضافة عملية</button>
              <button
                type="button"
                title="تحديد زمن التجهيز والتشغيل لكل العمليات"
                onClick={() => setRoutingOps(routingOps.map((op) => ({ ...op, open: true })))}
                className="rounded-lg border border-line px-3 py-1.5"
              >
                تحديد الزمن
              </button>
              <button type="button" className="flex-1 rounded-lg bg-primary py-1.5 font-bold text-white" onClick={saveRouting}>حفظ</button>
              <button type="button" className="rounded-lg bg-success px-3 py-1.5 font-bold text-white" onClick={approveRouting}>اعتماد المسار</button>
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};

// ── BOM analysis modal: tree, where-used, cost, simulation, stock, approvals, cycles ──

const BomAnalysisModal: React.FC<{
  bom: BillOfMaterials;
  initialSection: AnalysisSection;
  service: TabProps['service'];
  data: TabProps['data'];
  canManage: boolean;
  toast: TabProps['toast'];
  onClose: () => void;
  onChanged: () => void;
}> = ({ bom, initialSection, service, data, canManage, toast, onClose, onChanged }) => {
  const [section, setSection] = useState<AnalysisSection>(initialSection);
  const [busy, setBusy] = useState(false);
  const [tree, setTree] = useState<BomTreeNode | null>(null);
  const [whereProduct, setWhereProduct] = useState('');
  const [whereRows, setWhereRows] = useState<BomWhereUsedRow[] | null>(null);
  const [cost, setCost] = useState<BomCostAnalysis | null>(null);
  const [stock, setStock] = useState<BomStockShortage[] | null>(null);
  const [cycles, setCycles] = useState<BomCycle[] | null>(null);
  const [approvals, setApprovals] = useState<BomApproval[]>([]);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [simQty, setSimQty] = useState('1');
  const [simRows, setSimRows] = useState(bom.items.map((i) => ({
    componentProductId: i.componentProductId, componentName: i.componentName || i.componentProductId,
    quantity: String(i.quantity), wastePercent: String(i.wastePercent ?? 0), remove: false,
  })));
  const [simulation, setSimulation] = useState<BomSimulation | null>(null);
  const [newSim, setNewSim] = useState({ productId: '', quantity: '1', wastePercent: '0' });

  const load = useCallback((target: AnalysisSection) => {
    try {
      if (target === 'tree') setTree(service.getBomTree(bom.id));
      else if (target === 'where') setWhereRows(whereProduct ? service.getWhereUsed(whereProduct) : null);
      else if (target === 'cost') setCost(service.getBomCostAnalysis(bom.id));
      else if (target === 'stock') setStock(service.validateBomStock(bom.id));
      else if (target === 'cycles') setCycles(service.detectBomCycles());
      else if (target === 'approvals') setApprovals(service.getBomApprovals(bom.id));
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تحميل التحليل.');
    }
  }, [bom.id, service, toast, whereProduct]);

  useEffect(() => { load(section); }, [section, load]);

  const decide = async (role: BomApproval['approverRole'], decision: 'APPROVED' | 'REJECTED') => {
    setBusy(true);
    try {
      await service.decideBomApproval(bom.id, role, decision, comments[role]);
      toast.success('تم تسجيل قرار الاعتماد.');
      load('approvals');
      onChanged();
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تسجيل الاعتماد.');
    } finally { setBusy(false); }
  };

  const runSimulation = () => {
    try {
      const changes = simRows.map((r) => ({
        componentProductId: r.componentProductId,
        quantity: Number(r.quantity),
        wastePercent: Number(r.wastePercent) || 0,
        remove: r.remove,
      }));
      setSimulation(service.simulateBomChange(bom.id, changes, Number(simQty) || 1));
    } catch (error: unknown) {
      toast.error(error instanceof Error ? error.message : 'تعذر تشغيل المحاكاة.');
    }
  };

  const nav: Array<[AnalysisSection, string]> = [
    ['tree', 'الشجرة الهرمية'], ['where', 'Where-used'], ['cost', 'تحليل التكلفة'],
    ['simulation', 'محاكاة التغيير'], ['stock', 'تحقق المخزون'], ['approvals', 'الاعتمادات'], ['cycles', 'كشف الدورات'],
  ];

  const renderTree = (node: BomTreeNode, depth = 0): React.ReactNode => (
    <div key={`${node.productId}-${depth}-${node.bomId || ''}`} className="border-r border-line pr-2" style={{ marginRight: depth ? 10 : 0 }}>
      <div className="flex flex-wrap items-center gap-2 py-0.5">
        <span className="font-mono text-[10px] text-muted">{node.productId}</span>
        <span className="font-bold">{node.productName}</span>
        <span className="rounded bg-surface-muted px-1.5 text-[10px]">{node.quantity} {node.unit}</span>
        {node.isPhantom && <span className="rounded bg-info-soft px-1.5 text-[10px] text-info">Phantom</span>}
        {node.itemType !== 'COMPONENT' && <span className="rounded bg-warning-soft px-1.5 text-[10px] text-warning">{node.itemType}</span>}
        {node.bomId && <span className="text-[10px] text-muted">BOM {node.bomId}</span>}
      </div>
      {node.children.map((child) => renderTree(child, depth + 1))}
    </div>
  );

  return (
    <Modal open onClose={onClose} title={`تحليل BOM — ${bom.name} (${bom.version})`} size="xl" busy={busy}
      description={`${bom.productName || bom.productId}${bom.siteId ? ` · مصنع ${bom.siteId}` : ' · وصفة مشتركة'}`}>
      <div className="space-y-3 text-xs">
        <div className="flex flex-wrap gap-1.5">
          {nav.map(([key, label]) => (
            <button key={key} onClick={() => setSection(key)}
              className={`rounded px-2.5 py-1.5 font-bold ${section === key ? 'bg-primary text-white' : 'border border-line text-ink-secondary hover:bg-surface-muted'}`}>{label}</button>
          ))}
        </div>

        {section === 'tree' && (tree ? renderTree(tree) : <p className="text-muted">جارٍ التحميل…</p>)}

        {section === 'where' && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <ProductPicker value={whereProduct} selectedLabel={data.products.find((p) => p.id === whereProduct)?.name}
                placeholder="اختر مكونًا/خامة لمعرفة كل BOM تستخدمه" ariaLabel="اختيار مكوّن Where-used"
                onChange={(productId) => setWhereProduct(productId)} />
              <button onClick={() => load('where')} disabled={!whereProduct} className="rounded bg-primary px-3 py-1.5 font-bold text-white">بحث</button>
            </div>
            {whereRows == null ? <p className="text-muted">اختر منتجًا ثم ابحث.</p> : whereRows.length === 0 ? <p className="text-muted">لا توجد BOM تستخدم هذا المكوّن.</p> : (
              <div className="overflow-x-auto rounded border border-line">
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-surface-muted text-muted"><tr><th className="px-2 py-1.5">BOM</th><th>المنتج النهائي</th><th>النسخة</th><th>الحالة</th><th>المصنع</th><th>الكمية</th><th>هالك</th><th>النوع</th></tr></thead>
                  <tbody>{whereRows.map((r) => (
                    <tr key={r.itemId} className="border-t border-line">
                      <td className="px-2 py-1">{r.bomName}</td><td>{r.productName}</td><td>{r.bomVersion}</td>
                      <td>{r.bomStatus}</td><td>{r.siteId || 'مشترك'}</td><td className="font-bold">{r.quantity}</td><td>{r.wastePercent}%</td><td>{r.itemType}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {section === 'cost' && (cost ? (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              <Metric label="المواد" value={cost.materialCost} />
              <Metric label="العمالة" value={cost.laborCost} />
              <Metric label="الأوفرهيد" value={cost.overheadCost} />
              <Metric label="رصيد المنتجات الثانوية" value={-cost.byProductCredit} />
              <Metric label="الإجمالي" value={cost.totalCost} strong />
            </div>
            <table className="w-full text-right text-[11px]">
              <thead className="bg-surface-muted text-muted"><tr><th className="px-2 py-1">المكوّن</th><th>النوع</th><th>الكمية</th><th>سعر الوحدة</th><th>التكلفة</th></tr></thead>
              <tbody>{cost.items.map((i, idx) => (
                <tr key={`${i.componentProductId}-${idx}`} className="border-t border-line">
                  <td className="px-2 py-1">{i.componentName}</td><td>{i.itemType}</td><td>{i.quantity}</td>
                  <td>{i.unitCost}</td><td className={i.lineCost < 0 ? 'font-bold text-success' : 'font-bold'}>{i.lineCost}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="text-muted">جارٍ التحميل…</p>)}

        {section === 'simulation' && (
          <div className="space-y-2">
            <p className="rounded bg-info-soft px-2 py-1 text-info">محاكاة فقط — لا تُحفظ أي تغييرات على BOM أو أوامر الشراء أو أوامر الإنتاج.</p>
            <div className="flex items-center gap-2"><span className="font-bold">كمية المنتج النهائي:</span><input type="number" min="0.001" step="any" value={simQty} onChange={(e) => setSimQty(e.target.value)} className={`${inputCls} w-28`} /></div>
            <div className="space-y-1">
              {simRows.map((r, index) => (
                <div key={r.componentProductId} className="flex flex-wrap items-center gap-1 rounded border border-line px-2 py-1">
                  <span className="flex-1 font-bold">{r.componentName}</span>
                  <input type="number" min="0" step="any" value={r.quantity} onChange={(e) => setSimRows((rows) => rows.map((x, i) => i === index ? { ...x, quantity: e.target.value } : x))} className={`${inputCls} w-24`} placeholder="الكمية" />
                  <input type="number" min="0" max="100" value={r.wastePercent} onChange={(e) => setSimRows((rows) => rows.map((x, i) => i === index ? { ...x, wastePercent: e.target.value } : x))} className={`${inputCls} w-20`} placeholder="هالك %" />
                  <label className="flex items-center gap-1 text-[10px]"><input type="checkbox" checked={r.remove} onChange={(e) => setSimRows((rows) => rows.map((x, i) => i === index ? { ...x, remove: e.target.checked } : x))} />حذف</label>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1 rounded border border-dashed border-line px-2 py-1">
              <ProductPicker value={newSim.productId} selectedLabel={data.products.find((p) => p.id === newSim.productId)?.name}
                placeholder="إضافة خامة للمحاكاة" ariaLabel="إضافة خامة للمحاكاة"
                onChange={(productId) => setNewSim({ ...newSim, productId })} />
              <input type="number" min="0" step="any" value={newSim.quantity} onChange={(e) => setNewSim({ ...newSim, quantity: e.target.value })} className={`${inputCls} w-24`} placeholder="الكمية" />
              <input type="number" min="0" max="100" value={newSim.wastePercent} onChange={(e) => setNewSim({ ...newSim, wastePercent: e.target.value })} className={`${inputCls} w-20`} placeholder="هالك %" />
              <button onClick={() => {
                if (!newSim.productId) return;
                setSimRows((rows) => [...rows, {
                  componentProductId: newSim.productId,
                  componentName: data.products.find((p) => p.id === newSim.productId)?.name || newSim.productId,
                  quantity: newSim.quantity, wastePercent: newSim.wastePercent, remove: false,
                }]);
                setNewSim({ productId: '', quantity: '1', wastePercent: '0' });
              }} className="rounded border border-line px-2 py-1 text-[10px] font-bold">إضافة</button>
            </div>
            <button onClick={runSimulation} className="rounded bg-primary px-3 py-1.5 font-bold text-white">تشغيل المحاكاة</button>
            {simulation && (
              <div className="space-y-2 rounded border border-line p-2">
                <div className="flex flex-wrap gap-3 font-bold">
                  <span>التكلفة الحالية: {simulation.baseCost}</span>
                  <span>بعد التغيير: {simulation.simulatedCost}</span>
                  <span className={simulation.costDelta >= 0 ? 'text-danger' : 'text-success'}>الفرق: {simulation.costDelta}</span>
                  <span>أثر الأوامر المفتوحة: {simulation.totalOpenOrdersCostDelta}</span>
                </div>
                <h4 className="font-bold">تأثير احتياجات الشراء</h4>
                {simulation.purchaseNeedsDelta.length === 0 ? <p className="text-muted">لا تغيير في احتياجات الشراء.</p> : simulation.purchaseNeedsDelta.map((p) => (
                  <div key={p.componentProductId} className="flex flex-wrap gap-2 border-t border-line py-0.5">
                    <span className="flex-1">{p.componentName}</span><span className={p.deltaQty >= 0 ? 'text-danger' : 'text-success'}>Δ {p.deltaQty} {p.unit}</span>
                    <span>مقترح شراء: {p.suggestedPurchaseQty}</span>
                  </div>
                ))}
                <h4 className="font-bold">الأوامر المفتوحة المتأثرة</h4>
                {simulation.openOrdersAffected.length === 0 ? <p className="text-muted">لا أوامر مفتوحة متأثرة.</p> : simulation.openOrdersAffected.map((o) => (
                  <div key={o.orderId} className="flex flex-wrap gap-2 border-t border-line py-0.5">
                    <span className="flex-1">{o.orderNumber}</span><span>متبقي {o.remainingQty}</span>
                    <span className={o.costDelta >= 0 ? 'text-danger' : 'text-success'}>أثر التكلفة {o.costDelta}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {section === 'stock' && (stock ? (
          <div className="space-y-1">
            {stock.length === 0 ? <p className="text-muted">لا توجد مكوّنات.</p> : stock.map((s) => (
              <div key={s.componentProductId} className={`flex flex-wrap items-center gap-2 rounded border px-2 py-1 ${s.shortage > 0 ? 'border-danger/40 bg-danger-soft/20' : 'border-line'}`}>
                <span className="flex-1 font-bold">{s.componentName}</span>
                <span>مطلوب {s.required} {s.unit}</span><span>متاح {s.available}</span>
                <span className={s.shortage > 0 ? 'font-bold text-danger' : 'text-success'}>{s.shortage > 0 ? `نقص ${s.shortage}` : 'كافٍ'}</span>
                {s.available <= s.reorderPoint && <span className="font-bold text-warning">عند حد الطلب ({s.reorderPoint})</span>}
              </div>
            ))}
          </div>
        ) : <p className="text-muted">جارٍ التحميل…</p>)}

        {section === 'approvals' && (
          <div className="space-y-2">
            <p className="text-muted">اعتماد ثلاثي: الهندسة، الجودة، الإنتاج. يمنع أن يعتمد الشخص أكثر من دور.</p>
            {approvals.length === 0 ? <p className="text-muted">لم يُرسل BOM للاعتماد بعد (استخدم «إرسال للاعتماد»).</p> : approvals.map((a) => (
              <div key={a.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1.5">
                <span className="w-24 font-bold">{a.approverRole === 'ENGINEERING' ? 'الهندسة' : a.approverRole === 'QUALITY' ? 'الجودة' : 'الإنتاج'}</span>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${a.status === 'APPROVED' ? 'bg-success-soft text-success' : a.status === 'REJECTED' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{a.status === 'APPROVED' ? 'معتمد' : a.status === 'REJECTED' ? 'مرفوض' : 'بانتظار'}</span>
                {a.approverName && <span className="text-muted">{a.approverName}</span>}
                {a.comment && <span className="text-muted">«{a.comment}»</span>}
                {a.status === 'PENDING' && canManage && (
                  <>
                    <input value={comments[a.approverRole] ?? ''} onChange={(e) => setComments((c) => ({ ...c, [a.approverRole]: e.target.value }))} placeholder="ملاحظة" className={`${inputCls} mr-auto w-40`} />
                    <button onClick={() => decide(a.approverRole, 'APPROVED')} disabled={busy} className="rounded bg-success px-2 py-1 text-[10px] font-bold text-white">اعتماد</button>
                    <button onClick={() => decide(a.approverRole, 'REJECTED')} disabled={busy} className="rounded border border-danger px-2 py-1 text-[10px] font-bold text-danger">رفض</button>
                  </>
                )}
              </div>
            ))}
            {approvals.length > 0 && approvals.every((a) => a.status === 'APPROVED') && <p className="font-bold text-success">مكتمل الاعتماد الثلاثي — يمكن تفعيل BOM.</p>}
          </div>
        )}

        {section === 'cycles' && (cycles ? (
          cycles.length === 0 ? <p className="font-bold text-success">لا توجد دورات غير صحيحة في شجرة BOM.</p> : cycles.map((c, index) => (
            <div key={index} className="rounded border border-danger/40 bg-danger-soft/20 px-2 py-1">
              <span className="font-bold text-danger">دورة عند {c.productName}</span>
              <span className="mr-2 text-muted">{c.path.join(' → ')}</span>
              <div className="text-[10px] text-muted">BOM: {c.bomIds.join(', ')}</div>
            </div>
          ))
        ) : <p className="text-muted">جارٍ الفحص…</p>)}
      </div>
    </Modal>
  );
};

const Metric: React.FC<{ label: string; value: number | string; strong?: boolean }> = ({ label, value, strong }) => (
  <div className="rounded bg-surface-muted/60 px-2 py-1">
    <span className="block text-[10px] text-muted">{label}</span>
    <span className={strong ? 'font-black text-primary' : 'font-bold'}>{typeof value === 'number' ? value.toLocaleString() : value}</span>
  </div>
);
