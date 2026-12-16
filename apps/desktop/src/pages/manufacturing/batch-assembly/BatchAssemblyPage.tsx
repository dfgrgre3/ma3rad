import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, Loader2, Printer, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { ProductService } from '../../../services/domains/products/ProductService';
import { printBatchLabel } from '../../../utils/manufacturing/printProductionDocs';
import type { BatchRecord, ManufacturingRecipe, SerialAssembly } from '../../../services/domains/manufacturing/ManufacturingService/batchAssembly';
import type { ProductionOrder } from '../../../services/domains/manufacturing/ManufacturingService/types';

type RecipeItem = { componentProductId: string; quantity: string; tolerancePercent: string };

export const BatchAssemblyPage: React.FC = () => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'batches' | 'recipes' | 'serials'>('batches');
  const [batches, setBatches] = useState<BatchRecord[]>([]);
  const [serials, setSerials] = useState<SerialAssembly[]>([]);
  const [recipes, setRecipes] = useState<ManufacturingRecipe[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [productionOrders, setProductionOrders] = useState<ProductionOrder[]>([]);
  const [orderId, setOrderId] = useState('');
  const [batchForm, setBatchForm] = useState({ batchNumber: '', productionOrderId: '', productId: '', recipeId: '', expectedYield: '' });
  const [readingForm, setReadingForm] = useState({ batchId: '', phaseName: '', parameterName: '', numericValue: '', unit: '' });
  const [recipeForm, setRecipeForm] = useState({ id: '', code: '', name: '', productId: '', version: '1.0', notes: '' });
  const [recipeItems, setRecipeItems] = useState<RecipeItem[]>([{ componentProductId: '', quantity: '1', tolerancePercent: '0' }]);
  const [genealogyForm, setGenealogyForm] = useState({ batchId: '', componentProductId: '', componentBatchId: '', quantity: '1', sourceReference: '' });
  const [closeForm, setCloseForm] = useState({ batchId: '', status: 'PENDING_APPROVAL', actualYield: '', scrapQty: '0', labNotes: '' });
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
      });
      toast.success('تم تسجيل قراءة العملية.');
      setReadingForm({ batchId: '', phaseName: '', parameterName: '', numericValue: '', unit: '' });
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
      if (recipeForm.id) {
        await service.updateRecipe(recipeForm.id, { name: recipeForm.name, productId: recipeForm.productId, version: recipeForm.version, notes: recipeForm.notes, items });
        toast.success('تم تعديل الوصفة ومكوناتها.');
      } else {
        await service.createRecipe({ code: recipeForm.code, name: recipeForm.name, productId: recipeForm.productId, version: recipeForm.version, notes: recipeForm.notes, items });
        toast.success('تم إنشاء الوصفة ومكوناتها.');
      }
      setRecipeForm({ id: '', code: '', name: '', productId: '', version: '1.0', notes: '' });
      setRecipeItems([{ componentProductId: '', quantity: '1', tolerancePercent: '0' }]);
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
      });
      toast.success('تم إغلاق/تحديث التشغيلة بالمردود الفعلي.');
      setCloseForm({ batchId: '', status: 'PENDING_APPROVAL', actualYield: '', scrapQty: '0', labNotes: '' });
      await load();
    } catch (error: any) { toast.error(error?.message || 'تعذر إغلاق التشغيلة.'); }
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

  const selectClasses = 'rounded border border-line px-2 py-2';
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
            <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">تسجيل القراءة</button>
          </form>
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
              <option value="PENDING_LAB">بانتظار المختبر</option><option value="PENDING_APPROVAL">بانتظار الاعتماد</option><option value="RELEASED">إطلاق</option><option value="REJECTED">رفض</option>
            </select>
            <input required type="number" min="0" step="0.0001" placeholder="المردود الفعلي" value={closeForm.actualYield} onChange={(e) => setCloseForm({ ...closeForm, actualYield: e.target.value })} className={selectClasses} />
            <input type="number" min="0" step="0.0001" placeholder="الهالك" value={closeForm.scrapQty} onChange={(e) => setCloseForm({ ...closeForm, scrapQty: e.target.value })} className={selectClasses} />
            <input placeholder="ملاحظات المختبر" value={closeForm.labNotes} onChange={(e) => setCloseForm({ ...closeForm, labNotes: e.target.value })} className={selectClasses} />
            <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">إغلاق بالمردود الفعلي</button>
          </form>
          <DataTable ariaLabel="سجلات التشغيلة" rows={batches} rowKey={(row) => row.id} columns={[
            { key: 'number', header: 'رقم التشغيلة', render: (row) => <span className="font-mono font-bold">{row.batchNumber}</span> },
            { key: 'status', header: 'الحالة', render: (row) => row.status },
            { key: 'yield', header: 'المردود', render: (row) => `${row.actualYield}/${row.expectedYield}` },
            { key: 'readings', header: 'قراءات المراحل', render: (row) => row.readings.length },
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
              <button type="submit" className="mr-2 rounded bg-primary px-4 py-2 font-bold text-white">{recipeForm.id ? 'حفظ تعديل الوصفة' : 'إنشاء الوصفة'}</button>
              {recipeForm.id && <button type="button" className="mr-2 rounded border border-line px-3 py-2" onClick={() => { setRecipeForm({ id: '', code: '', name: '', productId: '', version: '1.0', notes: '' }); setRecipeItems([{ componentProductId: '', quantity: '1', tolerancePercent: '0' }]); }}>إلغاء التعديل</button>}
            </div>
          </form>
          <DataTable ariaLabel="وصفات التصنيع" rows={recipes} rowKey={(row) => row.id} columns={[
            { key: 'code', header: 'الرمز', render: (row) => row.code },
            { key: 'name', header: 'الوصفة', render: (row) => row.name },
            { key: 'version', header: 'الإصدار', render: (row) => row.version },
            { key: 'status', header: 'الحالة', render: (row) => row.status === 'ACTIVE' ? 'نشطة' : 'مسودة' },
            { key: 'items', header: 'المكونات', render: (row) => row.items.length },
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
