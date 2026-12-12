import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Loader2, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { ProductService } from '../../../services/domains/products/ProductService';
import { SiteService, type OrgSite } from '../../../services/domains/organization/SiteService';

const STATUS_LABEL: Record<string, string> = {
  DRAFT: 'مسودة',
  IN_TRANSIT: 'قيد النقل',
  RECEIVED: 'مستلم',
  CANCELLED: 'ملغى',
};

export const InterplantPage: React.FC = () => {
  const service = useMemo(() => createRoutedManufacturingService(), []);
  const toast = useToast();
  const [loading, setLoading] = useState(true);
  const [sites, setSites] = useState<OrgSite[]>([]);
  const [products, setProducts] = useState<Array<{ id: string; name: string }>>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [form, setForm] = useState({ productId: '', fromSiteId: '', toSiteId: '', quantity: '1', transferDate: '' });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setSites(new SiteService().getSites({ siteType: 'PLANT', includeInactive: false }));
      setProducts(new ProductService().getAllProducts().map((product) => ({ id: product.id, name: product.name })));
      setTransfers(await service.getInterplantTransfers({ limit: 300 }));
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل تحويلات المصانع.');
    } finally {
      setLoading(false);
    }
  }, [service, toast]);

  useEffect(() => { load(); }, [load]);

  const createTransfer = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.createInterplantTransfer({
        productId: form.productId,
        fromSiteId: form.fromSiteId,
        toSiteId: form.toSiteId,
        quantity: Number(form.quantity),
        transferDate: form.transferDate || undefined,
      });
      toast.success('تم إنشاء أمر التحويل بين المصانع.');
      setForm({ productId: '', fromSiteId: '', toSiteId: '', quantity: '1', transferDate: '' });
      await load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إنشاء أمر التحويل.');
    }
  };

  const changeStatus = async (id: string, action: 'send' | 'receive' | 'cancel') => {
    try {
      if (action === 'send') await service.sendInterplantTransfer(id);
      if (action === 'receive') await service.receiveInterplantTransfer(id);
      if (action === 'cancel') await service.cancelInterplantTransfer(id);
      toast.success(action === 'cancel' ? 'تم إلغاء أمر التحويل.' : 'تم تحديث أمر التحويل.');
      await load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحديث أمر التحويل.');
    }
  };

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<ArrowRightLeft className="h-5 w-5" />}
        eyebrow="النقل الداخلي"
        title="التحويل بين المصانع"
        description="إنشاء ومتابعة تحويلات المنتجات بين مصانع الشركة وتسعير التحويل الداخلي."
        actions={
          <button type="button" className="rounded-lg border border-line bg-surface p-2 text-ink-secondary" onClick={load} title="تحديث">
            <RefreshCw className="h-4 w-4" />
          </button>
        }
      />
      {loading ? (
        <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
      ) : (
        <>
          <form onSubmit={createTransfer} className="grid gap-2 rounded-xl border border-line bg-surface p-3 text-xs md:grid-cols-5">
            <select required value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })} className="rounded-lg border border-line px-2 py-2">
              <option value="">المنتج</option>
              {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
            </select>
            <select required value={form.fromSiteId} onChange={(e) => setForm({ ...form, fromSiteId: e.target.value })} className="rounded-lg border border-line px-2 py-2">
              <option value="">مصنع المصدر</option>
              {sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
            </select>
            <select required value={form.toSiteId} onChange={(e) => setForm({ ...form, toSiteId: e.target.value })} className="rounded-lg border border-line px-2 py-2">
              <option value="">مصنع الهدف</option>
              {sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
            </select>
            <input required type="number" min="0.0001" step="0.0001" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="rounded-lg border border-line px-2 py-2" placeholder="الكمية" />
            <button type="submit" className="rounded-lg bg-primary px-3 py-2 font-bold text-white">إنشاء الأمر</button>
          </form>

          <DataTable
            ariaLabel="تحويلات المصانع"
            rows={transfers}
            rowKey={(row) => row.id}
            columns={[
              { key: 'number', header: 'الرقم', render: (row) => <span className="font-mono text-xs">{row.transferNumber}</span> },
              { key: 'product', header: 'المنتج', render: (row) => row.productName },
              { key: 'route', header: 'المسار', render: (row) => `${row.fromSiteName || row.fromSiteId} ← ${row.toSiteName || row.toSiteId}` },
              { key: 'qty', header: 'الكمية', render: (row) => row.quantityReceived ? `${row.quantityReceived}/${row.quantity}` : row.quantity },
              { key: 'status', header: 'الحالة', render: (row) => STATUS_LABEL[row.status] || row.status },
              {
                key: 'actions', header: 'الإجراءات',
                render: (row) => (
                  <div className="flex gap-1">
                    {row.status === 'DRAFT' && <button type="button" className="rounded bg-primary px-2 py-1 text-xs text-white" onClick={() => changeStatus(row.id, 'send')}>إرسال</button>}
                    {row.status === 'IN_TRANSIT' && <button type="button" className="rounded bg-success px-2 py-1 text-xs text-white" onClick={() => changeStatus(row.id, 'receive')}>استلام</button>}
                    {['DRAFT', 'IN_TRANSIT'].includes(row.status) && <button type="button" className="rounded bg-danger-soft px-2 py-1 text-xs text-danger" onClick={() => changeStatus(row.id, 'cancel')}>إلغاء</button>}
                  </div>
                ),
              },
            ]}
            emptyTitle="لا توجد تحويلات بين المصانع."
          />
        </>
      )}
    </div>
  );
};

export default InterplantPage;
