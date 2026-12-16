import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, Loader2, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { ProductService } from '../../../services/domains/products/ProductService';

export const BatchAssemblyPage: React.FC = () => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'batches' | 'recipes' | 'serials'>('batches');
  const [batches, setBatches] = useState<any[]>([]);
  const [serials, setSerials] = useState<any[]>([]);
  const [recipes, setRecipes] = useState<any[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [orderId, setOrderId] = useState('');
  const [batchForm, setBatchForm] = useState({ batchNumber: '', productionOrderId: '', productId: '', expectedYield: '' });
  const [readingForm, setReadingForm] = useState({ batchId: '', phaseName: '', parameterName: '', numericValue: '', unit: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setProducts(new ProductService().getAllProducts().map((p) => ({ id: p.id, name: p.name })));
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
        expectedYield: Number(batchForm.expectedYield) || 0,
      });
      toast.success('تم إنشاء سجل التشغيلة.');
      setBatchForm({ batchNumber: '', productionOrderId: '', productId: '', expectedYield: '' });
      await load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إنشاء التشغيلة.');
    }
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
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تسجيل القراءة.');
    }
  };

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Boxes className="h-5 w-5" />}
        eyebrow="دفعات وتجميع"
        title="سجلات التشغيلة والتجميع"
        description="وصفات التصنيع، قراءات المراحل، مردود الدفعات، Genealogy والأرقام التسلسلية."
        actions={<button type="button" className="rounded-lg border border-line bg-surface p-2" onClick={load}><RefreshCw className="h-4 w-4" /></button>}
      />
      <div className="flex gap-2">
        {([
          ['batches', 'سجلات التشغيلة'],
          ['recipes', 'الوصفات'],
          ['serials', 'الأرقام التسلسلية'],
        ] as const).map(([key, label]) => (
          <button key={key} type="button" onClick={() => setTab(key)} className={`rounded px-3 py-1.5 text-xs font-bold ${tab === key ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>{label}</button>
        ))}
      </div>
      {loading ? <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div> : (
        tab === 'batches' ? (
          <div className="space-y-3">
            <form onSubmit={createBatch} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-5">
              <input required placeholder="رقم التشغيلة" value={batchForm.batchNumber} onChange={(e) => setBatchForm({ ...batchForm, batchNumber: e.target.value })} className="rounded border border-line px-2 py-2" />
              <input required placeholder="معرّف أمر الإنتاج" value={batchForm.productionOrderId} onChange={(e) => setBatchForm({ ...batchForm, productionOrderId: e.target.value })} className="rounded border border-line px-2 py-2" />
              <select required value={batchForm.productId} onChange={(e) => setBatchForm({ ...batchForm, productId: e.target.value })} className="rounded border border-line px-2 py-2">
                <option value="">المنتج</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input type="number" min="0" step="0.0001" placeholder="المردود المتوقع" value={batchForm.expectedYield} onChange={(e) => setBatchForm({ ...batchForm, expectedYield: e.target.value })} className="rounded border border-line px-2 py-2" />
              <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">إنشاء التشغيلة</button>
            </form>
            <form onSubmit={recordReading} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-5">
              <select required value={readingForm.batchId} onChange={(e) => setReadingForm({ ...readingForm, batchId: e.target.value })} className="rounded border border-line px-2 py-2">
                <option value="">التشغيلة</option>
                {batches.map((b) => <option key={b.id} value={b.id}>{b.batchNumber}</option>)}
              </select>
              <input required placeholder="المرحلة" value={readingForm.phaseName} onChange={(e) => setReadingForm({ ...readingForm, phaseName: e.target.value })} className="rounded border border-line px-2 py-2" />
              <input required placeholder="المعلمة" value={readingForm.parameterName} onChange={(e) => setReadingForm({ ...readingForm, parameterName: e.target.value })} className="rounded border border-line px-2 py-2" />
              <input type="number" step="0.0001" placeholder="القيمة" value={readingForm.numericValue} onChange={(e) => setReadingForm({ ...readingForm, numericValue: e.target.value })} className="rounded border border-line px-2 py-2" />
              <button type="submit" className="rounded bg-primary px-3 py-2 font-bold text-white">تسجيل القراءة</button>
            </form>
            <DataTable
              ariaLabel="سجلات التشغيلة"
              rows={batches}
              rowKey={(row) => row.id}
              columns={[
                { key: 'number', header: 'رقم التشغيلة', render: (row) => <span className="font-mono font-bold">{row.batchNumber}</span> },
                { key: 'status', header: 'الحالة', render: (row) => row.status },
                { key: 'yield', header: 'المردود', render: (row) => `${row.actualYield}/${row.expectedYield}` },
                { key: 'readings', header: 'قراءات المراحل', render: (row) => row.readings.length },
                { key: 'genealogy', header: 'بنود التتبع', render: (row) => row.genealogy.length },
              ]}
              emptyTitle="لا توجد تشغيلات مسجلة."
            />
          </div>
        ) : tab === 'recipes' ? (
          <DataTable
            ariaLabel="وصفات التصنيع"
            rows={recipes}
            rowKey={(row) => row.id}
            columns={[
              { key: 'code', header: 'الرمز', render: (row) => row.code },
              { key: 'name', header: 'الوصفة', render: (row) => row.name },
              { key: 'version', header: 'الإصدار', render: (row) => row.version },
              { key: 'status', header: 'الحالة', render: (row) => row.status },
              { key: 'items', header: 'المكونات', render: (row) => row.items.length },
            ]}
            emptyTitle="لا توجد وصفات تصنيع."
          />
        ) : (
          <DataTable
            ariaLabel="الأرقام التسلسلية"
            rows={serials}
            rowKey={(row) => row.id}
            columns={[
              { key: 'serial', header: 'الرقم التسلسلي', render: (row) => <span className="font-mono font-bold">{row.serialNumber}</span> },
              { key: 'status', header: 'الحالة', render: (row) => row.status },
              { key: 'components', header: 'المكونات المسجلة', render: (row) => row.components.length },
              { key: 'produced', header: 'تاريخ الإنتاج', render: (row) => row.producedAt || '—' },
            ]}
            emptyTitle="لا توجد أرقام تسلسلية مسجلة."
          />
        )
      )}
    </div>
  );
};

export default BatchAssemblyPage;
