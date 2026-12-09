import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { supplierExtrasDomain } from '../../../services/domains/lan/routedDomains';
import { DataTable } from '../../../components/ui/DataTable';
import { FileText, Trash2, Upload } from 'lucide-react';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import type { SupplierDocumentRow, SupplierDocumentType } from '../../../types/purchasing/supplierDetailPage';
import { useToast } from '../../../components/ui/Toast';

const DOC_TYPE_LABELS: Record<SupplierDocumentType, string> = {
  COMMERCIAL_REGISTER: 'سجل تجاري',
  TAX_CARD: 'بطاقة ضريبية',
  QUALITY_CERTIFICATE: 'شهادة جودة',
  ISO: 'شهادة ISO',
  CONTRACT: 'عقد',
  OTHER: 'أخرى',
};

export interface SupplierDocumentsTabProps {
  supplierId: string;
  canUpdate: boolean;
}

export const SupplierDocumentsTab: React.FC<SupplierDocumentsTabProps> = ({ supplierId, canUpdate }) => {
  const toast = useToast();
  const service = useMemo(() => supplierExtrasDomain.create(), []);
  const [rows, setRows] = useState<SupplierDocumentRow[]>([]);
  const [form, setForm] = useState({ filePath: '', fileName: '', documentType: 'OTHER' as SupplierDocumentType, notes: '' });

  const load = useCallback(() => {
    try { setRows(service.getSupplierDocuments(supplierId)); }
    catch (e) { console.error(e); }
  }, [service, supplierId]);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.filePath.trim()) return;
    try {
      await service.addSupplierDocument({
        supplierId,
        filePath: form.filePath.trim(),
        fileName: form.fileName.trim() || form.filePath.split(/[\\/]/).pop() || 'ملف',
        documentType: form.documentType,
        notes: form.notes || undefined,
      });
      setForm({ filePath: '', fileName: '', documentType: 'OTHER', notes: '' });
      load();
      toast.success('تمت إضافة المستند بنجاح');
    } catch (err: any) { toast.error(err?.message || 'تعذر إضافة المستند'); }
  };

  const remove = async (id: string) => {
    if (!confirm('حذف هذا المستند؟')) return;
    try { await service.deleteSupplierDocument(id); load(); toast.success('تم حذف المستند'); }
    catch (err: any) { toast.error(err?.message || 'تعذر حذف المستند'); }
  };

  return (
    <div className="space-y-4">
      {canUpdate && (
        <form onSubmit={add} className="bg-surface rounded-xl border border-line p-4 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[220px]">
            <label className="block text-xs font-bold text-ink mb-1">مسار المستند أو رابطه</label>
            <input value={form.filePath} onChange={(e) => setForm({ ...form, filePath: e.target.value })} placeholder="C:\\docs\\certificate.pdf" className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs font-mono" />
          </div>
          <div className="min-w-[160px]">
            <label className="block text-xs font-bold text-ink mb-1">اسم المستند</label>
            <input value={form.fileName} onChange={(e) => setForm({ ...form, fileName: e.target.value })} placeholder="شهادة الجودة" className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
          </div>
          <div className="min-w-[150px]">
            <label className="block text-xs font-bold text-ink mb-1">النوع</label>
            <select value={form.documentType} onChange={(e) => setForm({ ...form, documentType: e.target.value as SupplierDocumentType })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs font-bold">
              {Object.entries(DOC_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="min-w-[160px]">
            <label className="block text-xs font-bold text-ink mb-1">ملاحظات</label>
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
          </div>
          <label className="flex items-center gap-2 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs font-bold text-ink-secondary cursor-pointer">
            <Upload className="w-4 h-4" /> اختيار ملف
            <input type="file" className="hidden" onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) setForm((prev) => ({ ...prev, filePath: (f as any).path || f.name, fileName: prev.fileName || f.name }));
            }} />
          </label>
          <button type="submit" className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold">إضافة مستند</button>
        </form>
      )}
      <div className="bg-surface rounded-xl border border-line overflow-hidden">
        {rows.length === 0 ? (
          <div className="text-center text-muted py-12 text-sm">لا توجد مستندات أو شهادات مسجلة لهذا المورد</div>
        ) : (
          <DataTable
            ariaLabel="مستندات وشهادات المورد"
            rows={rows}
            rowKey={(d) => String(d.id)}
            tableClassName="text-sm"
            columns={[
              { key: 'doc', header: 'المستند', render: (d) => <span className="flex items-center gap-2 font-bold text-ink"><FileText className="h-4 w-4 text-primary" /> {d.file_name}</span> },
              { key: 'type', header: 'النوع', render: (d) => <span className="text-ink-secondary">{DOC_TYPE_LABELS[d.document_type] || d.document_type}</span> },
              { key: 'path', header: 'المسار', render: (d) => <span className="block max-w-[260px] truncate font-mono text-xs text-muted">{d.file_path}</span> },
              { key: 'notes', header: 'ملاحظات', render: (d) => <span className="text-xs text-muted">{d.notes || '—'}</span> },
              { key: 'date', header: 'التاريخ', render: (d) => <span className="text-xs text-muted">{d.created_at ? new Date(d.created_at).toLocaleDateString('ar-EG') : '—'}</span> },
              ...(canUpdate ? [{ key: 'del', header: 'حذف', render: (d: any) => <button onClick={() => remove(d.id)} className="rounded-lg p-1.5 text-muted hover:bg-danger-soft hover:text-danger"><Trash2 className="h-4 w-4" /></button> }] : []),
            ]}
          />
        )}
      </div>
    </div>
  );
};
