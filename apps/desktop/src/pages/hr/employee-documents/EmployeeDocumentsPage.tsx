import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoutedEmployeeDocumentService } from '../../../services/domains/hr/hrLanOps';
import { DataTable } from '../../../components/ui/DataTable';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { Archive, Download, Eye, FileText, History, Loader2, Pencil, Plus, RefreshCw, Upload, X } from 'lucide-react';
import { EmployeeDocumentService } from '../../../services/domains/hr/EmployeeDocumentService';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import type {
  EmployeeDocument,
  EmployeeDocumentAuditEntry,
  EmployeeDocumentVersion,
  EmployeeDocumentVersionInput,
  HrDocumentType,
} from '../../../types/hr/document';

const typeLabels: Record<HrDocumentType, string> = {
  IDENTITY: 'هوية',
  CONTRACT: 'عقد',
  CERTIFICATE: 'شهادة',
  MEDICAL: 'طبي',
  EDUCATION: 'تعليمي',
  OTHER: 'أخرى',
};

const statusLabels: Record<string, string> = {
  ACTIVE: 'نشط',
  EXPIRING: 'قارب الانتهاء',
  EXPIRED: 'منتهي',
  ARCHIVED: 'مؤرشف',
};

const statusStyles: Record<string, string> = {
  ACTIVE: 'bg-success-soft text-success border-success-border',
  EXPIRING: 'bg-warning-soft text-warning border-warning-border',
  EXPIRED: 'bg-danger-soft text-danger border-danger-border',
  ARCHIVED: 'bg-surface-sunken text-muted border-line',
};

const confidentialityLabels = {
  INTERNAL: 'داخلي',
  RESTRICTED: 'مقيّد',
  CONFIDENTIAL: 'سري',
};

const emptyForm = {
  employeeId: '',
  documentType: 'OTHER' as HrDocumentType,
  title: '',
  documentNumber: '',
  issuedAt: '',
  expiresAt: '',
  confidentiality: 'INTERNAL' as 'INTERNAL' | 'RESTRICTED' | 'CONFIDENTIAL',
  notes: '',
};

export const EmployeeDocumentsPage: React.FC = () => {
  const service = useMemo(() => createRoutedEmployeeDocumentService(), []);
  const toast = useToast();
  const can = usePermission();
  const canManage = can('hr.documents.manage');
  const canDownload = can('hr.documents.download') || can('ui.hr.documents.documents.download') || canManage;

  const [rows, setRows] = useState<EmployeeDocument[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<HrDocumentType | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'EXPIRED' | 'ARCHIVED'>('ALL');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [editingDocument, setEditingDocument] = useState<EmployeeDocument | null>(null);
  const [historyDocument, setHistoryDocument] = useState<EmployeeDocument | null>(null);
  const [versions, setVersions] = useState<EmployeeDocumentVersion[]>([]);
  const [auditHistory, setAuditHistory] = useState<EmployeeDocumentAuditEntry[]>([]);
  const [preview, setPreview] = useState<{ document: EmployeeDocument; version: EmployeeDocumentVersion; url: string } | null>(null);
  const [summary, setSummary] = useState({ active: 0, expiring: 0, expired: 0, archived: 0 });
  const canViewRestricted = can('hr.documents.restricted.view') || canManage;
  const canViewConfidential = can('hr.documents.confidential.view') || canManage;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(service.getDocuments({
        employeeId: employeeFilter || undefined,
        documentType: typeFilter,
        status: statusFilter,
      }));
      setSummary(service.getSummary(employeeFilter || undefined));
      if (canManage && can('employees.view')) {
        setEmployees((await EmployeeService.getAllAsync()).map((employee) => ({ id: employee.id, name: employee.name })));
      }
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل مستندات الموظفين.');
    } finally {
      setLoading(false);
    }
  }, [can, canManage, employeeFilter, service, statusFilter, toast, typeFilter]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => () => {
    if (preview?.url) URL.revokeObjectURL(preview.url);
  }, [preview?.url]);

  const importEmployeeFile = async (): Promise<EmployeeDocumentVersionInput | null> => {
    const bridge = window.ceramisys?.documents;
    if (!bridge?.importFile) throw new Error('رفع الملفات غير متاح في هذه البيئة.');
    const result = await bridge.importFile({ purpose: 'employee' });
    if (!result.ok) {
      if (result.canceled) return null;
      throw new Error(result.error || 'تعذر رفع الملف.');
    }
    if (!result.storageName || !result.fileName || !result.mimeType || !result.fileSize || !result.checksum) {
      throw new Error('لم تكتمل بيانات الملف المرفوع.');
    }
    return {
      storageName: result.storageName,
      fileName: result.fileName,
      mimeType: result.mimeType,
      fileSize: result.fileSize,
      checksum: result.checksum,
      notes: null,
    };
  };

  const finalizeImportedFile = async (storageName: string, commit: boolean) => {
    const bridge = window.ceramisys?.documents;
    const result = commit
      ? await bridge?.commitEmployeeImport?.(storageName)
      : await bridge?.discardEmployeeImport?.(storageName);
    if (!result?.ok) throw new Error(result?.error || 'تعذرت معالجة الملف المرفوع.');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.employeeId || !form.title.trim()) {
      toast.error('اختر الموظف وأدخل عنوان المستند.');
      return;
    }
    setSaving(true);
    let imported: EmployeeDocumentVersionInput | null = null;
    try {
      if (!editingDocument) {
        imported = await importEmployeeFile();
        if (!imported) return;
      }
      const values = {
        documentType: form.documentType,
        title: form.title,
        documentNumber: form.documentNumber || null,
        issuedAt: form.issuedAt || null,
        expiresAt: form.expiresAt || null,
        confidentiality: form.confidentiality,
        notes: form.notes,
      };
      if (editingDocument) {
        await service.updateDocument(editingDocument.id, values);
        toast.success('تم تحديث بيانات المستند.');
      } else {
        const attachment = imported;
        if (!attachment) throw new Error('يجب اختيار ملف قبل إنشاء سجل المستند.');
        const note = window.prompt('ملاحظة على النسخة الأولى (اختياري):') ?? '';
        await service.createDocument({
          employeeId: form.employeeId,
          ...values,
          attachment,
          attachmentNotes: note,
        });
        await finalizeImportedFile(attachment.storageName, true);
        toast.success('تم حفظ المستند ورفع نسخته الأولى مشفرة.');
      }
      setForm(emptyForm);
      setEditingDocument(null);
      setShowForm(false);
      load();
    } catch (error: any) {
      if (imported) {
        try {
          if (!service.isVersionStorageAttached(imported.storageName)) {
            await finalizeImportedFile(imported.storageName, false);
          }
        } catch (cleanupError: any) {
          toast.error(cleanupError?.message || 'تعذر حذف الملف المرفوع غير المرتبط.');
        }
      }
      toast.error(error?.message || 'تعذر حفظ المستند.');
    } finally {
      setSaving(false);
    }
  };

  const edit = (row: EmployeeDocument) => {
    setEditingDocument(row);
    setForm({
      employeeId: row.employeeId,
      documentType: row.documentType,
      title: row.title,
      documentNumber: row.documentNumber || '',
      issuedAt: row.issuedAt || '',
      expiresAt: row.expiresAt || '',
      confidentiality: row.confidentiality,
      notes: row.notes || '',
    });
    setShowForm(true);
  };

  const addVersion = async (row: EmployeeDocument) => {
    let imported: EmployeeDocumentVersionInput | null = null;
    try {
      imported = await importEmployeeFile();
      if (!imported) return;
      const note = window.prompt(`ملاحظة على النسخة الجديدة من "${row.title}" (اختياري):`) ?? '';
      await service.addVersion(row.id, imported, note);
      await finalizeImportedFile(imported.storageName, true);
      toast.success('تمت إضافة نسخة جديدة مع حفظ النسخ السابقة.');
      load();
    } catch (error: any) {
      if (imported) {
        try {
          if (!service.isVersionStorageAttached(imported.storageName)) {
            await finalizeImportedFile(imported.storageName, false);
          }
        } catch (cleanupError: any) {
          toast.error(cleanupError?.message || 'تعذر حذف الملف المرفوع غير المرتبط.');
        }
      }
      toast.error(error?.message || 'تعذرت إضافة النسخة.');
    }
  };

  const showVersions = (row: EmployeeDocument) => {
    try {
      setVersions(service.getVersions(row.id));
      setAuditHistory(service.getAuditHistory(row.id));
      setHistoryDocument(row);
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تحميل سجل النسخ.');
    }
  };

  const openVersion = async (row: EmployeeDocument, version: EmployeeDocumentVersion) => {
    try {
      const authorizedVersion = service.getVersionForAccess(row.id, version.id, 'OPEN');
      const bridge = window.ceramisys?.documents;
      if (!bridge?.readFile) throw new Error('فتح الملفات غير متاح في هذه البيئة.');
      const result = await bridge.readFile(authorizedVersion.storageName);
      if (!result.ok || !result.bytes) throw new Error(result.error || 'تعذر قراءة ملف المستند.');
      const bytes = new Uint8Array(result.bytes);
      const blob = new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)], {
        type: authorizedVersion.mimeType,
      });
      setPreview({ document: row, version, url: URL.createObjectURL(blob) });
      setHistoryDocument(null);
    } catch (error: any) {
      toast.error(error?.message || 'تعذر فتح المستند.');
    }
  };

  const downloadVersion = async (row: EmployeeDocument, version: EmployeeDocumentVersion) => {
    try {
      const authorizedVersion = service.getVersionForAccess(row.id, version.id, 'DOWNLOAD');
      const bridge = window.ceramisys?.documents;
      if (!bridge?.downloadFile) throw new Error('تنزيل الملفات غير متاح في هذه البيئة.');
      const result = await bridge.downloadFile(authorizedVersion.storageName, authorizedVersion.fileName);
      if (result.canceled) return;
      if (!result.ok) throw new Error(result.error || 'تعذر تنزيل المستند.');
      toast.success('تم تنزيل نسخة المستند.');
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنزيل المستند.');
    }
  };

  const archive = async (row: EmployeeDocument) => {
    const note = window.prompt(`أرشفة مستند "${row.title}" — ملاحظة (اختياري):`) ?? '';
    try {
      await service.archiveDocument(row.id, note);
      toast.success('تمت أرشفة المستند.');
      load();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر أرشفة المستند.');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        icon={<FileText className="h-5 w-5" />}
        title="مستندات الموظفين"
        description="هويات، شهادات، تقارير طبية ومستندات أخرى مع تتبع الانتهاء."
        actions={<>
          <select
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
            value={employeeFilter}
            onChange={(event) => setEmployeeFilter(event.target.value)}
          >
            <option value="">كل الموظفين</option>
            {employees.map((employee) => (
              <option key={employee.id} value={employee.id}>{employee.name}</option>
            ))}
          </select>
          <select
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value as HrDocumentType | 'ALL')}
          >
            <option value="ALL">كل الأنواع</option>
            {Object.entries(typeLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
          <select
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as 'ALL' | 'ACTIVE' | 'EXPIRED' | 'ARCHIVED')}
          >
            <option value="ALL">كل الحالات</option>
            <option value="ACTIVE">نشط</option>
            <option value="EXPIRED">منتهي</option>
            <option value="ARCHIVED">مؤرشف</option>
          </select>
          <button className="rounded-lg border border-line bg-surface p-2 text-ink-secondary" onClick={load} title="تحديث">
            <RefreshCw className="h-4 w-4" />
          </button>
          {canManage && (
            <ActivityGate element="upload"><button
              className="flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white"
              onClick={() => {
                setEditingDocument(null);
                setForm(emptyForm);
                setShowForm((value) => !value);
              }}
            >
              <Plus className="h-4 w-4" /> مستند جديد
            </button></ActivityGate>
          )}
        </>}
      />

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          { label: 'نشطة', value: summary.active, tone: 'border-success-border bg-success-soft text-success' },
          { label: 'قاربت الانتهاء (30 يوم)', value: summary.expiring, tone: 'border-warning-border bg-warning-soft text-warning' },
          { label: 'منتهية', value: summary.expired, tone: 'border-danger-border bg-danger-soft text-danger' },
          { label: 'مؤرشفة', value: summary.archived, tone: 'border-line bg-surface-muted text-ink' },
        ].map((card) => (
          <div key={card.label} className={`rounded-xl border p-3 ${card.tone}`}>
            <p className="text-xs font-bold opacity-80">{card.label}</p>
            <p className="text-2xl font-black">{card.value}</p>
          </div>
        ))}
      </div>

      {summary.expiring > 0 && (
        <div role="alert" className="rounded-xl border border-warning bg-warning-soft px-4 py-3 text-sm text-warning">
          تنبيه: يوجد {summary.expiring} مستند موظف تنتهي صلاحيته خلال 30 يوماً. راجع تاريخ الانتهاء وجدّد المستندات المطلوبة.
        </div>
      )}

      {showForm && canManage && (
        <form onSubmit={submit} className="rounded-xl border border-line bg-surface p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-ink">{editingDocument ? 'تعديل بيانات المستند' : 'تسجيل مستند ورفع ملفه'}</h2>
            <button type="button" className="rounded p-1 text-muted hover:bg-surface-sunken"
              onClick={() => { setShowForm(false); setEditingDocument(null); setForm(emptyForm); }}
              aria-label="إغلاق النموذج"><X className="h-4 w-4" /></button>
          </div>
          <div className="grid gap-3 md:grid-cols-4">
            <label className="text-xs text-ink-secondary">
              الموظف
              <select
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                value={form.employeeId}
                onChange={(event) => setForm({ ...form, employeeId: event.target.value })}
              >
                <option value="">اختر الموظف</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>{employee.name}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-ink-secondary">
              نوع المستند
              <select
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                value={form.documentType}
                onChange={(event) => setForm({ ...form, documentType: event.target.value as HrDocumentType })}
              >
                {Object.entries(typeLabels).map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-ink-secondary">
              عنوان المستند
              <input
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                value={form.title}
                onChange={(event) => setForm({ ...form, title: event.target.value })}
              />
            </label>
            <label className="text-xs text-ink-secondary">
              رقم المستند
              <input
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                value={form.documentNumber}
                onChange={(event) => setForm({ ...form, documentNumber: event.target.value })}
              />
            </label>
            <label className="text-xs text-ink-secondary">
              تاريخ الإصدار
              <input
                type="date"
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                value={form.issuedAt}
                onChange={(event) => setForm({ ...form, issuedAt: event.target.value })}
              />
            </label>
            <label className="text-xs text-ink-secondary">
              تاريخ الانتهاء
              <input
                type="date"
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                value={form.expiresAt}
                onChange={(event) => setForm({ ...form, expiresAt: event.target.value })}
              />
            </label>
            <label className="text-xs text-ink-secondary">
              مستوى السرية
              <select
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                value={form.confidentiality}
                onChange={(event) => setForm({ ...form, confidentiality: event.target.value as any })}
              >
                {Object.entries(confidentialityLabels)
                  .filter(([value]) => value === 'INTERNAL'
                    || (value === 'RESTRICTED' && canViewRestricted)
                    || (value === 'CONFIDENTIAL' && canViewConfidential))
                  .map(([value, label]) => (
                  <option key={value} value={value}>{label}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-ink-secondary">
              ملاحظات
              <input
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                value={form.notes}
                onChange={(event) => setForm({ ...form, notes: event.target.value })}
              />
            </label>
          </div>
          {!editingDocument && (
            <p className="mt-3 flex items-center gap-2 rounded-lg bg-accent-soft px-3 py-2 text-xs text-primary">
              <Upload className="h-4 w-4 shrink-0" />
              سيُطلب اختيار ملف PDF أو صورة عند الحفظ. يُشفّر الملف قبل تخزينه على الجهاز (حد أقصى 25 ميجابايت).
            </p>
          )}
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="rounded-lg border border-line px-3 py-2 text-sm"
              onClick={() => { setShowForm(false); setEditingDocument(null); setForm(emptyForm); }}>
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm text-white disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : editingDocument ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {editingDocument ? 'حفظ التعديلات' : 'اختيار الملف وحفظ المستند'}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-xl border border-line bg-surface">
        <DataTable
          ariaLabel="مستندات الموظفين"
          rows={rows}
          rowKey={(row: any) => String(row.id)}
          loading={loading}
          tableClassName="text-sm"
          rowClassName={() => 'border-t border-line'}
          columns={[
            { key: 'emp', header: 'الموظف', render: (row: any) => <span className="font-medium text-ink">{row.employeeName}</span> },
            { key: 'type', header: 'النوع', render: (row: any) => <span>{typeLabels[row.documentType as keyof typeof typeLabels]}</span> },
            { key: 'title', header: 'العنوان', render: (row: any) => <span>{row.title}</span> },
            { key: 'num', header: 'الرقم', render: (row: any) => <span className="font-mono text-xs text-ink-secondary">{row.documentNumber || '—'}</span> },
            { key: 'expiry', header: 'الانتهاء', render: (row: any) => <span className="text-ink-secondary">{row.expiresAt || '—'}</span> },
            { key: 'conf', header: 'السرية', render: (row: any) => <span className="text-ink-secondary">{confidentialityLabels[row.confidentiality as keyof typeof confidentialityLabels]}</span> },
            {
              key: 'file', header: 'الملف والنسخ',
              render: (row: any) => row.latestVersionId ? (
                <span className="block text-xs">
                  <span className="block max-w-40 truncate font-medium text-ink" title={row.latestFileName || ''}>{row.latestFileName} — v{row.latestVersionNumber}</span>
                  <span className="mt-1 block text-muted">{row.versionCount} نسخة · رفعها {row.latestUploaderName || '—'}</span>
                  <span className="mt-1 block text-muted">آخر تعديل: {row.updatedByName || row.createdByName || '—'} · {new Date(row.updatedAt).toLocaleDateString('ar')}</span>
                </span>
              ) : <span className="text-xs text-warning">لا يوجد ملف مرفق</span>,
            },
            {
              key: 'status', header: 'الحالة',
              render: (row: any) => (
                <span className={`rounded-full border px-2 py-1 text-xs ${statusStyles[row.effectiveStatus]}`}>{statusLabels[row.effectiveStatus]}</span>
              ),
            },
            {
              key: 'actions', header: 'الإجراء',
              render: (row: any) => (
                <span className="flex flex-wrap gap-1">
                  {row.latestVersionId && (
                    <>
                      <button className="flex items-center gap-1 rounded bg-accent-soft px-2 py-1 text-xs text-primary"
                        onClick={() => {
                          try {
                            const version = service.getVersions(row.id)[0];
                            if (version) void openVersion(row, version);
                          } catch (error: any) { toast.error(error?.message || 'تعذر فتح المستند.'); }
                        }} title="فتح داخل النظام">
                        <Eye className="h-3.5 w-3.5" /> فتح
                      </button>
                      {canDownload && <button className="flex items-center gap-1 rounded bg-surface-sunken px-2 py-1 text-xs text-ink"
                        onClick={() => {
                          try {
                            const version = service.getVersions(row.id)[0];
                            if (version) void downloadVersion(row, version);
                          } catch (error: any) { toast.error(error?.message || 'تعذر تنزيل المستند.'); }
                        }} title="تنزيل">
                        <Download className="h-3.5 w-3.5" /> تنزيل
                      </button>}
                    </>
                  )}
                  <button className="flex items-center gap-1 rounded bg-surface-sunken px-2 py-1 text-xs text-ink-secondary"
                    onClick={() => showVersions(row)} title="سجل النسخ">
                    <History className="h-3.5 w-3.5" /> النسخ
                  </button>
                  {canManage && row.status !== 'ARCHIVED' && (
                    <>
                      <button className="flex items-center gap-1 rounded bg-surface-sunken px-2 py-1 text-xs text-ink-secondary"
                        onClick={() => edit(row)} title="تعديل بيانات المستند">
                        <Pencil className="h-3.5 w-3.5" /> تعديل
                      </button>
                      <button className="flex items-center gap-1 rounded bg-accent-soft px-2 py-1 text-xs text-primary"
                        onClick={() => void addVersion(row)} title="إضافة نسخة جديدة">
                        <Upload className="h-3.5 w-3.5" /> رفع نسخة
                      </button>
                      <button className="flex items-center gap-1 rounded bg-danger-soft px-2 py-1 text-xs text-danger"
                        onClick={() => archive(row)} title="أرشفة">
                        <Archive className="h-3.5 w-3.5" /> أرشفة
                      </button>
                    </>
                  )}
                </span>
              ),
            },
          ]}
          emptyTitle="لا توجد مستندات مسجلة."
        />
      </div>

      {historyDocument && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-primary/50 p-4">
          <section role="dialog" aria-modal="true" aria-labelledby="employee-document-history-title"
            className="max-h-[85vh] w-full max-w-3xl overflow-hidden rounded-xl bg-surface shadow-2xl">
            <header className="flex items-center justify-between border-b p-4">
              <div>
                <h2 id="employee-document-history-title" className="font-bold text-ink">سجل نسخ المستند</h2>
                <p className="mt-1 text-xs text-muted">{historyDocument.title}</p>
              </div>
              <button onClick={() => setHistoryDocument(null)} className="rounded-lg p-2 hover:bg-surface-sunken" aria-label="إغلاق">
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="max-h-[68vh] overflow-auto p-4">
              {versions.length ? (
                <>
                <ol className="space-y-3">
                  {versions.map((version) => (
                    <li key={version.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-ink">v{version.versionNumber} · {version.fileName}</p>
                        <p className="mt-1 text-xs text-muted">
                          {version.createdByName || 'مستخدم غير معروف'} · {new Date(version.createdAt).toLocaleString('ar')}
                          · {(version.fileSize / 1024 / 1024).toFixed(2)} ميجابايت
                        </p>
                        {version.notes && <p className="mt-1 text-xs text-ink-secondary">{version.notes}</p>}
                      </div>
                      <div className="flex gap-2">
                        <button className="rounded bg-accent-soft px-3 py-2 text-xs text-primary"
                          onClick={() => void openVersion(historyDocument, version)}><Eye className="inline h-3.5 w-3.5" /> فتح</button>
                        {canDownload && <button className="rounded bg-surface-sunken px-3 py-2 text-xs text-ink"
                          onClick={() => void downloadVersion(historyDocument, version)}><Download className="inline h-3.5 w-3.5" /> تنزيل</button>}
                      </div>
                    </li>
                  ))}
                </ol>
                </>
              ) : <p className="py-8 text-center text-sm text-muted">لا توجد ملفات مرفقة لهذا المستند.</p>}
              <section className="mt-6 border-t pt-4">
                <h3 className="mb-3 text-sm font-bold text-ink">سجل التعديلات والعمليات</h3>
                {auditHistory.length ? (
                  <ol className="space-y-2">
                    {auditHistory.map((entry) => (
                      <li key={entry.id} className="rounded-lg bg-surface-muted p-3 text-xs">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-bold text-ink">{entry.action} — {entry.userName}</span>
                          <time className="text-muted">{new Date(entry.createdAt).toLocaleString('ar')}</time>
                        </div>
                        {entry.newValues && (
                          <pre className="mt-2 whitespace-pre-wrap break-words text-[10px] text-muted">{entry.newValues}</pre>
                        )}
                      </li>
                    ))}
                  </ol>
                ) : <p className="text-xs text-muted">لا يوجد سجل تغييرات.</p>}
              </section>
            </div>
          </section>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-primary/70 p-3 sm:p-6">
          <section role="dialog" aria-modal="true" aria-labelledby="employee-document-preview-title"
            className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-surface shadow-2xl">
            <header className="flex items-center justify-between gap-3 border-b bg-surface-muted p-3">
              <div className="min-w-0">
                <h2 id="employee-document-preview-title" className="truncate text-sm font-bold text-ink">{preview.document.title}</h2>
                <p className="truncate text-xs text-muted">{preview.version.fileName} · v{preview.version.versionNumber}</p>
              </div>
              <button onClick={() => setPreview(null)} className="rounded-lg p-2 hover:bg-surface-sunken" aria-label="إغلاق المعاينة">
                <X className="h-4 w-4" />
              </button>
            </header>
            <div className="flex-1 overflow-auto bg-surface-sunken p-3">
              {preview.version.mimeType === 'application/pdf' ? (
                <iframe title={preview.version.fileName} src={preview.url} className="h-full min-h-[70vh] w-full rounded bg-surface" />
              ) : (
                <div className="flex min-h-full items-center justify-center">
                  <img src={preview.url} alt={preview.document.title} className="max-h-full max-w-full object-contain" />
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
