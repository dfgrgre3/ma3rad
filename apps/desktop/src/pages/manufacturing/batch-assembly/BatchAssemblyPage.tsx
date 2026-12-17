import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, Loader2, Printer, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { ProductService } from '../../../services/domains/products/ProductService';
import { printBatchLabel } from '../../../utils/manufacturing/printProductionDocs';
import type { BatchRecord, ManufacturingRecipe, SerialAssembly } from '../../../services/domains/manufacturing/ManufacturingService/batchAssembly';
import type { ProductionOrder } from '../../../services/domains/manufacturing/ManufacturingService/types';

type RecipeItem = { componentProductId: string; quantity: string; tolerancePercent: string };
type RecipeParameter = { phaseName: string; parameterName: string; minValue: string; maxValue: string; unit: string; required: boolean };

const emptyRecipeParameter = (): RecipeParameter => ({ phaseName: '', parameterName: '', minValue: '', maxValue: '', unit: '', required: true });

export const BatchAssemblyPage: React.FC = () => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const toast = useToast();
  const can = usePermission();
  const canRelease = can('manufacturing.batch.release');
  const canResolveDeviation = canRelease || can('manufacturing.quality.manage');
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'batches' | 'recipes' | 'serials'>('batches');
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [serials, setSerials] = useState<SerialAssembly[]>([]);
  const [recipes, setRecipes] = useState<ManufacturingRecipe[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [productionOrders, setProductionOrders] = useState<ProductionOrder[]>([]);
  const [orderId, setOrderId] = useState('');
  const [batchForm, setBatchForm] = useState({ batchNumber: '', productionOrderId: '', productId: '', recipeId: '', expectedYield: '' });
  const [readingForm, setReadingForm] = useState({ batchId: '', phaseName: '', parameterName: '', numericValue: '', unit: '', machineRef: '' });
  const [recipeForm, setRecipeForm] = useState({ id: '', code: '', name: '', productId: '', version: '1.0', notes: '' });
  const [recipeItems, setRecipeItems] = useState<RecipeItem[]>([{ componentProductId: '', quantity: '1', tolerancePercent: '0' }]);
  const [recipeParams, setRecipeParams] = useState<RecipeParameter[]>([]);
  const [genealogyForm, setGenealogyForm] = useState({ batchId: '', componentProductId: '', componentBatchId: '', quantity: '1', sourceReference: '' });
  const [closeForm, setCloseForm] = useState({ batchId: '', status: 'PENDING_APPROVAL', actualYield: '', scrapQty: '0', labNotes: '', reworkFlag: false, reworkNotes: '', signaturePassword: '' });
  const [deviationNote, setDeviationNote] = useState('');
  const [deviationPassword, setDeviationPassword] = useState('');
  const [serialForm, setSerialForm] = useState({ serialNumber: '', productId: '', productionOrderId: '' });
  const [componentForm, setComponentForm] = useState({ serialId: '', componentProductId: '', componentSerialNumber: '', componentBatchId: '', quantity: '1', stationName: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setProducts(new ProductService().getAllProducts().map((p) => ({ id: p.id, name: p.name })));
      setProductionOrders(await service.getProductionOrders());
      setBatches(await service.getBatchRecords(orderId || undefined));
      setSerials(await service.getSerialAssemblies(orderId || undefined));
      setRecipes(await service.getRecipes());
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل بيانات الدفعات والتجميع.');
    } finally {
      setLoading(false);
    }
  }, [service, toast, orderId]);

  useEffect(() => { load(); }, [load]);

  const createBatch = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.createBatchRecord({
        batchNumber: batchForm.batchNumber,
        productionOrderId: batchForm.productionOrderId,
        productId: batchForm.productId,
        recipeId: batchForm.recipeId || undefined,
        expectedYield: Number(batchForm.expectedYield) || 0,
      });
      toast.success('تم إنشاء سجل التشغيلة.');
      setBatchForm({ batchNumber: '', productionOrderId: '', productId: '', recipeId: '', expectedYield: '' });
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر إنشاء التشغيلة.'); }
  };

  const recordReading = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.recordBatchReading({
        batchId: readingForm.batchId,
        phaseName: readingForm.phaseName,
        parameterName: readingForm.parameterName,
        numericValue: readingForm.numericValue === '' ? undefined : Number(readingForm.numericValue),
        unit: readingForm.unit || undefined,
        machineRef: readingForm.machineRef.trim() || undefined,
      });
      toast.success('تم تسجيل قراءة العملية.');
      setReadingForm({ batchId: '', phaseName: '', parameterName: '', numericValue: '', unit: '', machineRef: '' });
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر تسجيل القراءة.'); }
  };

  const saveRecipe = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const items = recipeItems.filter((item) => item.componentProductId).map((item) => ({
        componentProductId: item.componentProductId,
        quantity: Number(item.quantity),
        tolerancePercent: Number(item.tolerancePercent) || 0,
      }));
      const parameters = recipeParams
        .filter((param) => param.phaseName.trim() && param.parameterName.trim())
        .map((param) => ({
          phaseName: param.phaseName.trim(),
          parameterName: param.parameterName.trim(),
          minValue: param.minValue === '' ? null : Number(param.minValue),
          maxValue: param.maxValue === '' ? null : Number(param.maxValue),
          unit: param.unit.trim() || null,
          required: param.required,
        }));
      if (recipeForm.id) {
        await service.updateRecipe(recipeForm.id, { name: recipeForm.name, productId: recipeForm.productId, version: recipeForm.version, notes: recipeForm.notes, items, parameters });
        toast.success('تم تعديل الوصفة ومكوناتها وحدود معلماتها.');
      } else {
        await service.createRecipe({ code: recipeForm.code, name: recipeForm.name, productId: recipeForm.productId, version: recipeForm.version, notes: recipeForm.notes, items, parameters });
        toast.success('تم إنشاء الوصفة ومكوناتها وحدود معلماتها.');
      }
      setRecipeForm({ id: '', code: '', name: '', productId: '', version: '1.0', notes: '' });
      setRecipeItems([{ componentProductId: '', quantity: '1', tolerancePercent: '0' }]);
      setRecipeParams([]);
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر حفظ الوصفة.'); }
  };

  const editRecipe = (recipe: ManufacturingRecipe) => {
    setRecipeForm({ id: recipe.id, code: recipe.code, name: recipe.name, productId: recipe.productId, version: recipe.version, notes: recipe.notes || '' });
    setRecipeItems(recipe.items.length ? recipe.items.map((item) => ({
      componentProductId: item.componentProductId,
      quantity: String(item.quantity),
      tolerancePercent: String(item.tolerancePercent || 0),
    })) : [{ componentProductId: '', quantity: '1', tolerancePercent: '0' }]);
    setRecipeParams(recipe.parameters.map((param) => ({
      phaseName: param.phaseName,
      parameterName: param.parameterName,
      minValue: param.minValue == null ? '' : String(param.minValue),
      maxValue: param.maxValue == null ? '' : String(param.maxValue),
      unit: param.unit || '',
      required: param.required,
    })));
  };

  const activateRecipe = async (id: string) => {
    try { await service.activateRecipe(id); toast.success('تم تفعيل الوصفة.'); await load(); }
    catch (error: any) { toast.error(error?.message || 'تعذر تفعيل الوصفة.'); }
  };

  const addGenealogy = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.addBatchGenealogy({
        batchId: genealogyForm.batchId,
        componentProductId: genealogyForm.componentProductId,
        componentBatchId: genealogyForm.componentBatchId || undefined,
        quantity: Number(genealogyForm.quantity),
        sourceReference: genealogyForm.sourceReference || undefined,
      });
      toast.success('تم ربط مكون التشغيلة.');
      setGenealogyForm({ batchId: '', componentProductId: '', componentBatchId: '', quantity: '1', sourceReference: '' });
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر ربط التتبع.'); }
  };

  const closeBatch = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.closeBatchRecord(closeForm.batchId, {
        status: closeForm.status as 'PENDING_LAB' | 'PENDING_APPROVAL' | 'RELEASED' | 'REJECTED',
        actualYield: Number(closeForm.actualYield),
        scrapQty: Number(closeForm.scrapQty) || 0,
        labNotes: closeForm.labNotes || undefined,
        reworkFlag: closeForm.reworkFlag,
        reworkNotes: closeForm.reworkNotes.trim() || undefined,
        signaturePassword: closeForm.signaturePassword.trim() || undefined,
      });
      toast.success('تم إغلاق/تحديث التشغيلة بالمردود الفعلي.');
      setCloseForm({ batchId: '', status: 'PENDING_APPROVAL', actualYield: '', scrapQty: '0', labNotes: '', reworkFlag: false, reworkNotes: '', signaturePassword: '' });
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر إغلاق التشغيلة.'); }
  };

  const resolveDeviation = async (id: string, status: 'ACCEPTED' | 'REJECTED') => {
    if (!deviationNote.trim()) { toast.error('اكتب مبرر القرار (التوقيع) أولاً.'); return; }
    try {
      await service.resolveBatchDeviation(id, { status, note: deviationNote, signaturePassword: deviationPassword.trim() || undefined });
      toast.success(status === 'ACCEPTED' ? 'تم اعتماد الانحراف.' : 'تم رفض الانحراف.');
      setDeviationNote('');
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر معالجة الانحراف.'); }
  };

  const createSerial = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.createSerialNumber({
        serialNumber: serialForm.serialNumber,
        productId: serialForm.productId,
        productionOrderId: serialForm.productionOrderId || undefined,
      });
      toast.success('تم تسجيل الرقم التسلسلي.');
      setSerialForm({ serialNumber: '', productId: '', productionOrderId: '' });
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر تسجيل الرقم التسلسلي.'); }
  };

  const registerComponent = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.registerAssemblyComponent({
        serialId: componentForm.serialId,
        componentProductId: componentForm.componentProductId,
        componentSerialNumber: componentForm.componentSerialNumber || undefined,
        componentBatchId: componentForm.componentBatchId || undefined,
        quantity: Number(componentForm.quantity) || 1,
        stationName: componentForm.stationName || undefined,
      });
      toast.success('تم ربط مكون التجميع بالرقم التسلسلي.');
      setComponentForm({ serialId: '', componentProductId: '', componentSerialNumber: '', componentBatchId: '', quantity: '1', stationName: '' });
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر ربط المكون.'); }
  };

  const reconciliation = useMemo(() => {
    if (!closeForm.batchId) return [] as Array<{ componentProductId: string; productName: string | null; requiredQty: number; consumedQty: number; varianceQty: number; variancePercent: number | null }>;
    try { return service.getBatchMaterialReconciliation(closeForm.batchId); } catch { return []; }
  }, [closeForm.batchId, batches, service]);

  const printCertificate = (batchId: string, batchNumber: string) => {
    try {
      const cert = service.getBatchCertificate(batchId);
      const esc = (v: unknown) => String(v ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
      const html = `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>${esc(cert.certificateNumber)}</title>
<style>body{font-family:Tahoma,Arial;padding:28px;color:#222}h1{font-size:20px;text-align:center}h2{font-size:13px;border-bottom:2px solid #333;padding-bottom:4px;margin-top:22px}table{width:100%;border-collapse:collapse;font-size:12px;margin-top:8px}td{border:1px solid #888;padding:6px}.sig{margin-top:36px;display:flex;justify-content:space-between;font-size:12px}.hash{font-family:monospace;font-size:9px;word-break:break-all;color:#555}</style></head><body>
<h1>شهادة تشغيل / إنتاج</h1>
<h2>بيانات الدفعة</h2><table>
<tr><td>رقم الشهادة</td><td>${esc(cert.certificateNumber)}</td></tr>
<tr><td>رقم التشغيلة</td><td>${esc(cert.batchNumber)}</td></tr>
<tr><td>المنتج</td><td>${esc(cert.productName ?? cert.productId)}</td></tr>
<tr><td>أمر الإنتاج</td><td>${esc(cert.productionOrderId)}</td></tr>
<tr><td>الوصفة</td><td>${esc(cert.recipeId ?? '—')}</td></tr>
<tr><td>المردود المتوقع / الفعلي</td><td>${esc(cert.expectedYield)} / ${esc(cert.actualYield)} (${esc(cert.yieldPercent ?? '—')}%)</td></tr>
<tr><td>الهالك</td><td>${esc(cert.scrapQty)}</td></tr>
<tr><td>الانحرافات (معتمدة / إجمالي)</td><td>${esc(cert.acceptedDeviations)} / ${esc(cert.deviations)}</td></tr>
<tr><td>أُفرج عنها بواسطة</td><td>${esc(cert.approvedByName ?? cert.approvedBy ?? '—')} — ${esc(cert.approvedAt ?? '')}</td></tr>
</table>
<h2>التحقق من السلامة</h2>
<p style="font-size:11px">سجل إلكتروني مرتبط بسلسلة تدقيق غير قابلة للعبث. آخر بصمة في السلسلة:</p>
<p class="hash">${esc(cert.auditHeadHash ?? 'غير متاحة')}</p>
<div class="sig"><span>مسؤول الإنتاج: ____________________</span><span>الجودة: ____________________</span><span>مدير المصنع: ____________________</span></div>
</body></html>`;
      const win = window.open('', '_blank');
      if (!win) throw new Error('المتصفح منع فتح نافذة الشهادة.');
      win.document.write(html); win.document.close(); win.focus(); win.print();
    } catch (error: any) {
      toast.error(error?.message || `تعذر إصدار شهادة التشغيلة ${batchNumber}.`);
    }
  };

  /** Electronic Batch Record: readings, genealogy, deviations, audit trail and release certificate. */
  const printEbr = (batchId: string, batchNumber: string) => {
    try {
      const batch = service.getBatchRecord(batchId);
      if (!batch) throw new Error('سجل التشغيلة غير موجود.');
      const audit = service.getBatchAuditTrail(batchId);
      const certificate = batch.status === 'RELEASED' ? service.getBatchCertificate(batchId) : null;
      const esc = (v: unknown) => String(v ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
      const table = (headers: string[], rows: string[][]) => `<table><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${
        rows.length ? rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}">لا بيانات</td></tr>`
      }</tbody></table>`;
      const html = `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>EBR ${esc(batchNumber)}</title>
<style>body{font-family:Tahoma;padding:24px;color:#222}h1{font-size:18px;text-align:center}h2{font-size:13px;margin-top:18px;border-bottom:2px solid #333;padding-bottom:3px}table{width:100%;border-collapse:collapse;font-size:10px;margin-top:6px}th,td{border:1px solid #888;padding:4px;text-align:right}th{background:#eee}.muted{color:#666;font-size:10px}.cert{border:2px solid #1a7f37;padding:8px;margin-top:12px;font-size:11px}</style></head><body>
<h1>السجل الإلكتروني للدفعة (Electronic Batch Record)</h1>
<p class="muted">التشغيلة: <b>${esc(batch.batchNumber)}</b> · أمر الإنتاج: ${esc(batch.productionOrderId)} · المنتج: ${esc(batch.productId)} · الحالة: ${esc(batch.status)} · طُبع: ${esc(new Date().toISOString().slice(0, 16).replace('T', ' '))}</p>
<p class="muted">المردود المتوقع/الفعلي: ${esc(batch.expectedYield)} / ${esc(batch.actualYield)} · الهالك: ${esc(batch.scrapQty)}</p>
<h2>قراءات المراحل (${batch.readings.length})</h2>
${table(['المرحلة', 'المعلمة', 'القيمة', 'الوحدة', 'التاريخ'], batch.readings.map((r) => [esc(r.phaseName), esc(r.parameterName), esc(r.numericValue ?? r.textValue), esc(r.unit), esc(r.measuredAt)]))}
<h2>تتبع المواد والمكونات (${batch.genealogy.length})</h2>
${table(['المنتج', 'الدفعة', 'الكمية', 'المصدر'], batch.genealogy.map((g) => [esc(g.componentProductId), esc(g.componentBatchId), esc(g.quantity), esc(g.sourceReference)]))}
<h2>الانحرافات (${batch.deviations.length})</h2>
${table(['المرحلة/المعلمة', 'القراءة', 'الحدود', 'الحالة', 'التوقيع'], batch.deviations.map((d) => [esc(`${d.phaseName} · ${d.parameterName}`), esc(d.actualValue ?? d.actualText), esc(`${d.expectedMin ?? '−∞'} … ${d.expectedMax ?? '+∞'}`), esc(d.status), esc(d.resolutionNote)]))}
<h2>سجل التدقيق (${audit.length})</h2>
${table(['الإجراء', 'المستخدم', 'التاريخ', 'التفاصيل'], audit.map((a) => [esc(a.action), esc(a.userName), esc(a.createdAt), esc(String(a.newValues ?? '').slice(0, 160))]))}
${certificate ? `<div class="cert"><b>شهادة التشغيل:</b> ${esc(certificate.certificateNumber)} · أُفرج عنها بواسطة ${esc(certificate.approvedByName ?? certificate.approvedBy ?? '')} في ${esc(certificate.approvedAt ?? '')} · المردود ${esc(certificate.yieldPercent ?? '')}% · بصمة التدقيق: <span style="font-family:monospace;font-size:9px">${esc(certificate.auditHeadHash ?? '')}</span></div>` : ''}
<p class="muted" style="margin-top:16px">توقيعات: مسؤول الإنتاج ____________ · الجودة ____________ · مدير المصنع ____________</p>
</body></html>`;
      const win = window.open('', '_blank');
      if (!win) throw new Error('المتصفح منع فتح نافذة EBR.');
      win.document.write(html); win.document.close(); win.focus(); win.print();
    } catch (error: any) {
      toast.error(error?.message || `تعذر تصدير EBR للتشغيلة ${batchNumber}.`);
    }
  };

  const selectClasses = 'rounded border border-line px-2 py-2';
  const selectedBatch = batches.find((batch) => batch.id === readingForm.batchId);
  const closeBatchRecord = batches.find((batch) => batch.id === closeForm.batchId);
  const selectedRecipeParams = selectedBatch?.recipeId
    ? (recipes.find((recipe) => recipe.id === selectedBatch.recipeId)?.parameters ?? [])
    : [];
  return (
    <div className="erp-page space-y-4">
      <PageHeader icon={<Boxes className="h-5 w-5" />} eyebrow="دفعات وتجميع" title="سجلات التشغيلة والتجميع"
        description="الوصفات، قراءات المراحل، مردود الدفعات، Genealogy والأرقام التسلسلية."
        actions={<button type="button" className="rounded-lg border border-line bg-surface p-2" onClick={load} title="تحديث"><RefreshCw className="h-4 w-4" /></button>} />
      <div className="flex gap-2">
        {([['batches', 'سجلات التشغيلة'], ['recipes', 'الوصفات'], ['serials', 'الأرقام التسلسلية']] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setTab(key)} className={`rounded px-3 py-1.5 text-xs font-bold ${tab === key ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>{label}</button>
        ))}
      </div>
      {loading ? <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div> : tab === 'batches' ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-lg border border-line bg-surface p-2 text-xs">
            <span className="font-bold">تصفية بأمر الإنتاج</span>
            <select value={orderId} onChange={(e) => setOrderId(e.target.value)} className={selectClasses}>
              <option value="">كل أوامر الإنتاج</option>
              {productionOrders.map((order) => <option key={order.id} value={order.id}>{order.orderNumber} — {order.productName || order.productId}</option>)}
            </select>
          </div>
          <form onSubmit={createBatch} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-6">
            <input required placeholder="رقم التشغيلة" value={batchForm.batchNumber} onChange={(e) => setBatchForm({ ...batchForm, batchNumber: e.target.value })} className={selectClasses} />
            <select required value={batchForm.productionOrderId} onChange={(e) => {
              const order = productionOrders.find((item) => item.id === e.target.value);
              setBatchForm({ ...batchForm, productionOrderId: e.target.value, productId: order?.productId || '' });
            }} className={selectClasses}>
              <option value="">أمر الإنتاج</option>
              {productionOrders.map((order) => <option key={order.id} value={order.id}>{order.orderNumber} — {order.productName || order.productId}</option>)}
            </select>
            <select required value={batchForm.productId} onChange={(e) => setBatchForm({ ...batchForm, productId: e.target.value })} className={selectClasses}>
              <option value="">المنتج</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={batchForm.recipeId} onChange={(e) => setBatchForm({ ...batchForm, recipeId: e.target.value })} className={selectClasses}>
              <option value="">الوصفة (اختياري)</option>{recipes.map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.code} — {recipe.name}</option>)}
            </select>
            <input type="number" min="0" step="0.0001" placeholder="المردود المتوقع" value={batchForm.expectedYield} onChange={(e) => setBatchForm({ ...batchForm, expectedYield: e.target.value })} className={selectClasses} />
            <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">إنشاء التشغيلة</button>
          </form>
          <form onSubmit={recordReading} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-6">
            <select required value={readingForm.batchId} onChange={(e) => setReadingForm({ ...readingForm, batchId: e.target.value })} className={selectClasses}>
              <option value="">التشغيلة</option>{batches.map((b) => <option key={b.id} value={b.id}>{b.batchNumber}</option>)}
            </select>
            <input required placeholder="المرحلة" value={readingForm.phaseName} onChange={(e) => setReadingForm({ ...readingForm, phaseName: e.target.value })} className={selectClasses} />
            <input required placeholder="المعلمة" value={readingForm.parameterName} onChange={(e) => setReadingForm({ ...readingForm, parameterName: e.target.value })} className={selectClasses} />
            <input type="number" step="0.0001" placeholder="القيمة" value={readingForm.numericValue} onChange={(e) => setReadingForm({ ...readingForm, numericValue: e.target.value })} className={selectClasses} />
            <input placeholder="الوحدة" value={readingForm.unit} onChange={(e) => setReadingForm({ ...readingForm, unit: e.target.value })} className={selectClasses} />
            <input placeholder="الماكينة/المعدة" value={readingForm.machineRef} onChange={(e) => setReadingForm({ ...readingForm, machineRef: e.target.value })} className={selectClasses} />
            <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">تسجيل القراءة</button>
          </form>
          {selectedRecipeParams.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-surface-sunken p-2 text-[11px]">
              <span className="font-bold text-ink">حدود وصفة التشغيلة المحددة:</span>
              {selectedRecipeParams.map((param) => (
                <span key={param.id || `${param.phaseName}-${param.parameterName}`} className="rounded bg-surface px-2 py-0.5">
                  {param.phaseName} · {param.parameterName}: {param.minValue ?? '−∞'} … {param.maxValue ?? '+∞'} {param.unit || ''}{param.required ? ' (إلزامية)' : ''}
                </span>
              ))}
            </div>
          )}
          {selectedBatch && selectedBatch.status === 'RELEASED' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-success-border bg-success-soft p-2 text-[11px]">
              <span className="font-bold text-success">الدفعة {selectedBatch.batchNumber} مُفرج عنها — الشهادة جاهزة للطباعة.</span>
              <button type="button" className="rounded bg-success px-2 py-1 font-bold text-white" onClick={() => printCertificate(selectedBatch.id, selectedBatch.batchNumber)}>طباعة شهادة التشغيل</button>
            </div>
          )}
          <form onSubmit={addGenealogy} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-6">
            <select required value={genealogyForm.batchId} onChange={(e) => setGenealogyForm({ ...genealogyForm, batchId: e.target.value })} className={selectClasses}><option value="">التشغيلة</option>{batches.map((b) => <option key={b.id} value={b.id}>{b.batchNumber}</option>)}</select>
            <select required value={genealogyForm.componentProductId} onChange={(e) => setGenealogyForm({ ...genealogyForm, componentProductId: e.target.value })} className={selectClasses}><option value="">مكون التتبع</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <input placeholder="دفعة/مرجع المكون" value={genealogyForm.componentBatchId} onChange={(e) => setGenealogyForm({ ...genealogyForm, componentBatchId: e.target.value })} className={selectClasses} />
            <input required type="number" min="0" step="0.0001" placeholder="الكمية" value={genealogyForm.quantity} onChange={(e) => setGenealogyForm({ ...genealogyForm, quantity: e.target.value })} className={selectClasses} />
            <input placeholder="مرجع المصدر" value={genealogyForm.sourceReference} onChange={(e) => setGenealogyForm({ ...genealogyForm, sourceReference: e.target.value })} className={selectClasses} />
            <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">ربط Genealogy</button>
          </form>
          <form onSubmit={closeBatch} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-6">
            <select required value={closeForm.batchId} onChange={(e) => setCloseForm({ ...closeForm, batchId: e.target.value })} className={selectClasses}><option value="">التشغيلة للإغلاق</option>{batches.map((b) => <option key={b.id} value={b.id}>{b.batchNumber}</option>)}</select>
            <select value={closeForm.status} onChange={(e) => setCloseForm({ ...closeForm, status: e.target.value })} className={selectClasses}>
              <option value="PENDING_LAB">بانتظار المختبر</option><option value="PENDING_APPROVAL">بانتظار الاعتماد</option><option value="RELEASED" disabled={!canRelease}>إطلاق{canRelease ? '' : ' (يتطلب صلاحية الإفراج)'}</option><option value="REJECTED">رفض</option>
            </select>
            <input required type="number" min="0" step="0.0001" placeholder="المردود الفعلي" value={closeForm.actualYield} onChange={(e) => setCloseForm({ ...closeForm, actualYield: e.target.value })} className={selectClasses} />
            <input type="number" min="0" step="0.0001" placeholder="الهالك" value={closeForm.scrapQty} onChange={(e) => setCloseForm({ ...closeForm, scrapQty: e.target.value })} className={selectClasses} />
            <input placeholder="ملاحظات المختبر" value={closeForm.labNotes} onChange={(e) => setCloseForm({ ...closeForm, labNotes: e.target.value })} className={selectClasses} />
            <label className="flex items-center gap-2 rounded border border-line px-2 py-1.5 text-[11px] font-bold">
              <input type="checkbox" checked={closeForm.reworkFlag} onChange={(e) => setCloseForm({ ...closeForm, reworkFlag: e.target.checked })} />
              إعادة تشغيل
            </label>
            <input placeholder="ملاحظات إعادة التشغيل" value={closeForm.reworkNotes} onChange={(e) => setCloseForm({ ...closeForm, reworkNotes: e.target.value })} className={selectClasses} />
            <input type="password" autoComplete="off" placeholder="كلمة المرور (توقيع الإفراج)" value={closeForm.signaturePassword} onChange={(e) => setCloseForm({ ...closeForm, signaturePassword: e.target.value })} className={selectClasses} />
            <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">إغلاق بالمردود الفعلي</button>
            <p className="text-[11px] text-muted md:col-span-6">اختيار «إطلاق» يتطلب صلاحية إفراج الدفعات ويُمنع عند مخالفة حدود معلمات الوصفة أو وجود انحراف غير معتمد.</p>
          </form>
          {reconciliation.length > 0 && (
            <div className="rounded-xl border border-line bg-surface p-3 text-xs">
              <h4 className="mb-1 font-black text-ink">تسوية المواد قبل الإغلاق — وصفة مقابل المسحوب فعليًا</h4>
              <DataTable
                ariaLabel="تسوية مواد التشغيلة"
                rows={reconciliation}
                rowKey={(row) => row.componentProductId}
                dense
                columns={[
                  { key: 'product', header: 'الخامة', render: (row: any) => row.productName ?? row.componentProductId },
                  { key: 'required', header: 'المطلوب (وصفة × المردود)', render: (row: any) => row.requiredQty },
                  { key: 'consumed', header: 'المستهلك (Genealogy)', render: (row: any) => row.consumedQty },
                  { key: 'variance', header: 'الفرق', render: (row: any) => <span className={Math.abs(row.varianceQty) > 0 ? 'font-bold text-warning' : 'text-success'}>{row.varianceQty}</span> },
                  { key: 'percent', header: 'الفرق %', render: (row: any) => row.variancePercent == null ? '—' : row.variancePercent + '%' },
                ]}
                emptyTitle="لا توجد مواد للمطابقة."
              />
            </div>
          )}
          {closeBatchRecord && closeBatchRecord.deviations.length > 0 && (
            <div className="space-y-2 rounded-xl border border-line bg-surface p-3 text-xs">
              <h4 className="font-black text-ink">
                انحرافات التشغيلة {closeBatchRecord.batchNumber}
                <span className="mr-2 font-normal text-muted">
                  ({closeBatchRecord.deviations.filter((d) => d.status === 'OPEN').length} مفتوح من {closeBatchRecord.deviations.length})
                </span>
              </h4>
              <input
                placeholder="مبرر القرار (التوقيع) — مطلوب للاعتماد أو الرفض"
                value={deviationNote}
                onChange={(e) => setDeviationNote(e.target.value)}
                className={`${selectClasses} w-full`}
              />
              <input
                type="password"
                autoComplete="off"
                placeholder="كلمة المرور للتوقيع الإلكتروني (اختياري ما لم تُفعَّل السياسة)"
                value={deviationPassword}
                onChange={(e) => setDeviationPassword(e.target.value)}
                className={`${selectClasses} w-full`}
              />
              <DataTable
                ariaLabel="انحرافات التشغيلة"
                rows={closeBatchRecord.deviations}
                rowKey={(row) => row.id}
                dense
                columns={[
                  { key: 'param', header: 'المرحلة/المعلمة', render: (row) => `${row.phaseName} · ${row.parameterName}` },
                  { key: 'actual', header: 'القراءة', render: (row) => `${row.actualValue ?? row.actualText ?? '—'} ${row.unit || ''}` },
                  { key: 'limits', header: 'الحدود', render: (row) => `${row.expectedMin ?? '−∞'} … ${row.expectedMax ?? '+∞'}` },
                  { key: 'status', header: 'الحالة', render: (row) => row.status === 'OPEN' ? <span className="font-bold text-warning">مفتوح</span> : row.status === 'ACCEPTED' ? <span className="font-bold text-success">معتمد</span> : <span className="font-bold text-danger">مرفوض</span> },
                  { key: 'note', header: 'التوقيع', render: (row) => row.resolutionNote || '—' },
                  { key: 'actions', header: 'إجراء', render: (row) => row.status !== 'OPEN' ? '—' : (
                    <div className="flex gap-1">
                      <button type="button" disabled={!canResolveDeviation} title={canResolveDeviation ? undefined : 'يتطلب صلاحية الإفراج أو إدارة الجودة'} className="rounded bg-success-soft px-2 py-1 text-success disabled:opacity-40" onClick={() => resolveDeviation(row.id, 'ACCEPTED')}>اعتماد</button>
                      <button type="button" disabled={!canResolveDeviation} className="rounded bg-danger-soft px-2 py-1 text-danger disabled:opacity-40" onClick={() => resolveDeviation(row.id, 'REJECTED')}>رفض</button>
                    </div>
                  ) },
                ]}
                emptyTitle="لا توجد انحرافات."
              />
            </div>
          )}
          <DataTable ariaLabel="سجلات التشغيلة" rows={batches} rowKey={(row) => row.id} columns={[
            { key: 'number', header: 'رقم التشغيلة', render: (row) => <span className="font-mono font-bold">{row.batchNumber}</span> },
            { key: 'status', header: 'الحالة', render: (row) => row.status },
            { key: 'yield', header: 'المردود', render: (row) => `${row.actualYield}/${row.expectedYield}` },
            { key: 'readings', header: 'قراءات المراحل', render: (row) => row.readings.length },
            { key: 'deviations', header: 'انحرافات', render: (row) => row.deviations.length === 0 ? '—' : (
              <span className={row.deviations.some((d) => d.status === 'OPEN') ? 'font-bold text-warning' : 'text-ink-secondary'}>
                {row.deviations.filter((d) => d.status === 'OPEN').length}/{row.deviations.length}
              </span>
            ) },
            {
              key: 'hold', header: 'الإيقاف',
              render: (row) => row.holdAt && !row.holdReleasedAt
                ? <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger" title={row.holdReason ?? ''}>موقوفة</span>
                : row.holdAt ? <span className="text-[10px] font-bold text-success">رُفع</span> : '—',
            },
            { key: 'rework', header: 'إعادة تشغيل', render: (row) => row.reworkFlag ? <span className="font-bold text-warning">نعم</span> : '—' },
            {
              key: 'ebr', header: 'EBR',
              render: (row) => (
                <button type="button" onClick={() => printEbr(row.id, row.batchNumber)} className="rounded bg-surface-sunken px-2 py-1 text-[10px] font-bold text-ink-secondary hover:bg-accent-soft hover:text-primary">
                  تصدير EBR
                </button>
              ),
            },
            { key: 'genealogy', header: 'بنود التتبع', render: (row) => row.genealogy.length },
            { key: 'label', header: 'الملصق', render: (row) => (
              <button
                type="button"
                className="flex items-center gap-1 rounded border border-line px-2 py-1 text-xs"
                title="طباعة ملصق تشغيلة مع QR"
                onClick={() => {
                  void printBatchLabel(row).catch((error: unknown) => {
                    toast.error(error instanceof Error ? error.message : 'تعذر إنشاء ملصق التشغيلة.');
                  });
                }}
              >
                <Printer className="h-3 w-3" /> طباعة
              </button>
            ) },
          ]} emptyTitle="لا توجد تشغيلات مسجلة." />
        </div>
      ) : tab === 'recipes' ? (
        <div className="space-y-3">
          <form onSubmit={saveRecipe} className="space-y-2 rounded-xl border border-line bg-surface p-3 text-xs">
            <div className="grid gap-2 md:grid-cols-5">
              <input required={!recipeForm.id} disabled={Boolean(recipeForm.id)} placeholder="رمز الوصفة" value={recipeForm.code} onChange={(e) => setRecipeForm({ ...recipeForm, code: e.target.value })} className={selectClasses} />
              <input required placeholder="اسم الوصفة" value={recipeForm.name} onChange={(e) => setRecipeForm({ ...recipeForm, name: e.target.value })} className={selectClasses} />
              <select required value={recipeForm.productId} onChange={(e) => setRecipeForm({ ...recipeForm, productId: e.target.value })} className={selectClasses}><option value="">المنتج النهائي</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <input required placeholder="الإصدار" value={recipeForm.version} onChange={(e) => setRecipeForm({ ...recipeForm, version: e.target.value })} className={selectClasses} />
              <input placeholder="ملاحظات" value={recipeForm.notes} onChange={(e) => setRecipeForm({ ...recipeForm, notes: e.target.value })} className={selectClasses} />
            </div>
            <div className="space-y-2">
              {recipeItems.map((item, index) => (
                <div key={index} className="grid gap-2 md:grid-cols-4">
                  <select required value={item.componentProductId} onChange={(e) => setRecipeItems(recipeItems.map((row, i) => i === index ? { ...row, componentProductId: e.target.value } : row))} className={selectClasses}><option value="">المكون</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                  <input required type="number" min="0" step="0.0001" placeholder="الكمية" value={item.quantity} onChange={(e) => setRecipeItems(recipeItems.map((row, i) => i === index ? { ...row, quantity: e.target.value } : row))} className={selectClasses} />
                  <input type="number" min="0" step="0.01" placeholder="نسبة التسامح %" value={item.tolerancePercent} onChange={(e) => setRecipeItems(recipeItems.map((row, i) => i === index ? { ...row, tolerancePercent: e.target.value } : row))} className={selectClasses} />
                  <button type="button" className="rounded border border-line px-2" onClick={() => setRecipeItems(recipeItems.filter((_, i) => i !== index))}>حذف المكون</button>
                </div>
              ))}
              <button type="button" className="rounded border border-line px-3 py-2" onClick={() => setRecipeItems([...recipeItems, { componentProductId: '', quantity: '1', tolerancePercent: '0' }])}>إضافة مكون</button>
            </div>
            <div className="space-y-2 rounded-lg border border-dashed border-line p-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink">حدود معلمات العملية — بوابة الإفراج</span>
                <button type="button" className="rounded border border-line px-3 py-1" onClick={() => setRecipeParams([...recipeParams, emptyRecipeParameter()])}>إضافة معلمة</button>
              </div>
              <p className="text-[11px] text-muted">
                عند تفعيل الإفراج (RELEASED) تُمنع التشغيلة إذا غابت قراءة مطلوبة أو خرجت قيمة عن الحدين الأدنى/الأقصى.
              </p>
              {recipeParams.length === 0 && <p className="text-[11px] text-muted">لا توجد حدود — الإفراج غير مقيّد بمعلمات لهذه الوصفة.</p>}
              {recipeParams.map((param, index) => (
                <div key={index} className="grid gap-2 md:grid-cols-7">
                  <input placeholder="المرحلة" value={param.phaseName} onChange={(e) => setRecipeParams(recipeParams.map((row, i) => i === index ? { ...row, phaseName: e.target.value } : row))} className={selectClasses} />
                  <input placeholder="المعلمة" value={param.parameterName} onChange={(e) => setRecipeParams(recipeParams.map((row, i) => i === index ? { ...row, parameterName: e.target.value } : row))} className={selectClasses} />
                  <input type="number" step="0.0001" placeholder="الحد الأدنى" value={param.minValue} onChange={(e) => setRecipeParams(recipeParams.map((row, i) => i === index ? { ...row, minValue: e.target.value } : row))} className={selectClasses} />
                  <input type="number" step="0.0001" placeholder="الحد الأقصى" value={param.maxValue} onChange={(e) => setRecipeParams(recipeParams.map((row, i) => i === index ? { ...row, maxValue: e.target.value } : row))} className={selectClasses} />
                  <input placeholder="الوحدة" value={param.unit} onChange={(e) => setRecipeParams(recipeParams.map((row, i) => i === index ? { ...row, unit: e.target.value } : row))} className={selectClasses} />
                  <label className="flex items-center gap-1 text-[11px]"><input type="checkbox" checked={param.required} onChange={(e) => setRecipeParams(recipeParams.map((row, i) => i === index ? { ...row, required: e.target.checked } : row))} /> إلزامية</label>
                  <button type="button" className="rounded border border-line px-2" onClick={() => setRecipeParams(recipeParams.filter((_, i) => i !== index))}>حذف المعلمة</button>
                </div>
              ))}
              <button type="submit" className="mr-2 rounded bg-primary px-4 py-2 font-bold text-white">{recipeForm.id ? 'حفظ تعديل الوصفة' : 'إنشاء الوصفة'}</button>
              {recipeForm.id && <button type="button" className="mr-2 rounded border border-line px-3 py-2" onClick={() => { setRecipeForm({ id: '', code: '', name: '', productId: '', version: '1.0', notes: '' }); setRecipeItems([{ componentProductId: '', quantity: '1', tolerancePercent: '0' }]); setRecipeParams([]); }}>إلغاء التعديل</button>}
            </div>
          </form>
          <DataTable ariaLabel="وصفات التصنيع" rows={recipes} rowKey={(row) => row.id} columns={[
            { key: 'code', header: 'الرمز', render: (row) => row.code },
            { key: 'name', header: 'الوصفة', render: (row) => row.name },
            { key: 'version', header: 'الإصدار', render: (row) => row.version },
            { key: 'status', header: 'الحالة', render: (row) => row.status === 'ACTIVE' ? 'نشطة' : 'مسودة' },
            { key: 'items', header: 'المكونات', render: (row) => row.items.length },
            { key: 'params', header: 'حدود المعلمات', render: (row) => row.parameters.length },
            { key: 'actions', header: 'الإجراءات', render: (row) => <div className="flex gap-1"><button type="button" className="rounded border border-line px-2 py-1" onClick={() => editRecipe(row)}>تعديل</button>{row.status === 'DRAFT' && <button type="button" className="rounded bg-primary px-2 py-1 text-white" onClick={() => activateRecipe(row.id)}>تفعيل</button>}</div> },
          ]} emptyTitle="لا توجد وصفات تصنيع." />
        </div>
      ) : (
        <div className="space-y-3">
          <form onSubmit={createSerial} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-4">
            <input required placeholder="الرقم التسلسلي" value={serialForm.serialNumber} onChange={(e) => setSerialForm({ ...serialForm, serialNumber: e.target.value })} className={selectClasses} />
            <select required value={serialForm.productId} onChange={(e) => setSerialForm({ ...serialForm, productId: e.target.value })} className={selectClasses}><option value="">المنتج</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <select value={serialForm.productionOrderId} onChange={(e) => setSerialForm({ ...serialForm, productionOrderId: e.target.value })} className={selectClasses}><option value="">أمر الإنتاج (اختياري)</option>{productionOrders.map((order) => <option key={order.id} value={order.id}>{order.orderNumber}</option>)}</select>
            <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">تسجيل الرقم التسلسلي</button>
          </form>
          <form onSubmit={registerComponent} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-7">
            <select required value={componentForm.serialId} onChange={(e) => setComponentForm({ ...componentForm, serialId: e.target.value })} className={selectClasses}><option value="">المنتج التسلسلي</option>{serials.map((serial) => <option key={serial.id} value={serial.id}>{serial.serialNumber}</option>)}</select>
            <select required value={componentForm.componentProductId} onChange={(e) => setComponentForm({ ...componentForm, componentProductId: e.target.value })} className={selectClasses}><option value="">المكون</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
            <input placeholder="رقم تسلسلي للمكون" value={componentForm.componentSerialNumber} onChange={(e) => setComponentForm({ ...componentForm, componentSerialNumber: e.target.value })} className={selectClasses} />
            <input placeholder="دفعة المكون" value={componentForm.componentBatchId} onChange={(e) => setComponentForm({ ...componentForm, componentBatchId: e.target.value })} className={selectClasses} />
            <input type="number" min="0" step="0.0001" placeholder="الكمية" value={componentForm.quantity} onChange={(e) => setComponentForm({ ...componentForm, quantity: e.target.value })} className={selectClasses} />
            <input placeholder="محطة التجميع" value={componentForm.stationName} onChange={(e) => setComponentForm({ ...componentForm, stationName: e.target.value })} className={selectClasses} />
            <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">ربط المكون</button>
          </form>
          <DataTable ariaLabel="الأرقام التسلسلية" rows={serials} rowKey={(row) => row.id} columns={[
            { key: 'serial', header: 'الرقم التسلسلي', render: (row) => <span className="font-mono font-bold">{row.serialNumber}</span> },
            { key: 'status', header: 'الحالة', render: (row) => row.status },
            { key: 'components', header: 'المكونات المسجلة', render: (row) => row.components.length },
            { key: 'produced', header: 'تاريخ الإنتاج', render: (row) => row.producedAt || '—' },
          ]} emptyTitle="لا توجد أرقام تسلسلية مسجلة." />
        </div>
      )}
    </div>
  );
};

export default BatchAssemblyPage;
