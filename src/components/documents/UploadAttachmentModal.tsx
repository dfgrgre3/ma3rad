import React, { useEffect, useMemo, useState } from 'react';
import { documentsDomain } from '../../services/domains/lan/routedDomains';
import { FileUp, Loader2, Paperclip, X } from 'lucide-react';
import { AuthService } from '../../services/domains/auth/AuthService';
import { PermissionService } from '../../services/domains/auth/PermissionService';
import { DocumentService } from '../../services/domains/documents/DocumentService';
import type { DocumentCompanyOption, DocumentLinkType } from '../../types/documents';
import { DOCUMENT_CATEGORIES, DOCUMENT_LINK_TYPE_LABEL } from '../../pages/documents/documents/documentsShared_part01';
import { useToast } from '../ui/Toast';

interface PickedFile {
  fileName: string;
  mimeType: string | null;
  fileSize: number | null;
  checksum: string | null;
  storageName: string;
}

async function pickFile(): Promise<PickedFile | null> {
  const bridge = window.ceramisys?.documents;
  if (!bridge?.importFile) return null;
  const result = await bridge.importFile();
  if (!result?.ok) {
    if (result?.error) throw new Error(result.error);
    return null;
  }
  if (!result.storageName) return null;
  return {
    fileName: result.fileName || 'ملف',
    mimeType: result.mimeType || null,
    fileSize: result.fileSize ?? null,
    checksum: result.checksum || null,
    storageName: result.storageName,
  };
}

/**
 * «رفع مرفق جديد» from a document detail page: creates an enterprise document
 * (with the picked file as version 1) and links it to the current record —
 * so users no longer need to visit /documents to attach a file.
 */
export const UploadAttachmentModal: React.FC<{
  open: boolean;
  onClose: () => void;
  linkType: DocumentLinkType;
  linkedId: string;
  linkedLabel?: string;
  onDone: () => void;
}> = ({ open, onClose, linkType, linkedId, linkedLabel, onDone }) => {
  const toast = useToast();
  const service = useMemo(() => documentsDomain.create(), []);
  const user = AuthService.getCurrentUser();
  const canCreate = PermissionService.can(user, 'ui.documents.documents.create');
  const canLink = PermissionService.can(user, 'ui.documents.documents.update');

  const [companies, setCompanies] = useState<DocumentCompanyOption[]>([]);
  const [companyId, setCompanyId] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('GENERAL');
  const [file, setFile] = useState<PickedFile | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setError('');
    setTitle(`${DOCUMENT_LINK_TYPE_LABEL[linkType] || 'مستند'} — ${linkedLabel || 'مرفق'}`);
    setCategory('GENERAL');
    try {
      const opts = service.getCompanyOptions();
      setCompanies(opts);
      setCompanyId((prev) => (prev && opts.some((c) => c.id === prev) ? prev : opts[0]?.id || ''));
    } catch {
      setCompanies([]);
      setCompanyId('');
    }
  }, [open, linkType, linkedLabel, service]);

  if (!open) return null;

  const chooseFile = async () => {
    setPicking(true);
    setError('');
    try {
      const picked = await pickFile();
      if (!picked) {
        toast.info('لم يتم اختيار ملف', 'المرفقات متاحة داخل تطبيق سطح المكتب.');
        return;
      }
      setFile(picked);
    } catch (err: any) {
      setError(err?.message || 'تعذر اختيار الملف.');
    } finally {
      setPicking(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !companyId || !file) return;
    setSaving(true);
    setError('');
    try {
      const created = await service.createDocument({
        companyId,
        title: title.trim(),
        category,
        confidentiality: 'INTERNAL',
        initialVersion: {
          fileName: file.fileName,
          mimeType: file.mimeType,
          fileSize: file.fileSize,
          checksum: file.checksum,
          storageName: file.storageName,
        },
      });
      if (canLink) {
        await service.linkDocument(created.id, linkType, linkedId);
      }
      toast.success('تم رفع المرفق وربطه.', created.documentNumber);
      onDone();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'تعذر رفع المرفق.');
    } finally {
      setSaving(false);
    }
  };

  const fmtSize = (n: number | null) =>
    n == null ? '' : n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md bg-surface border border-line rounded-2xl shadow-xl p-5 space-y-4"
        onClick={(e) => e.stopPropagation()}
        dir="rtl"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black text-ink flex items-center gap-2">
            <Paperclip className="w-4 h-4 text-primary" /> رفع مرفق جديد
          </h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted hover:bg-surface-muted"><X className="w-4 h-4" /></button>
        </div>

        {!canCreate && (
          <div className="px-3 py-2 rounded-xl bg-warning-soft border border-warning-border text-warning text-[11px] font-bold">
            ليس لديك صلاحية إنشاء مستندات — اطلب من مدير النظام تفعيلها.
          </div>
        )}

        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold text-ink-secondary mb-1">عنوان المستند *</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] font-bold text-ink-secondary mb-1">التصنيف</label>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs">
                {DOCUMENT_CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-ink-secondary mb-1">الشركة *</label>
              <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs">
                {companies.length === 0 && <option value="">—</option>}
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-ink-secondary mb-1">الملف *</label>
            <button
              type="button"
              onClick={chooseFile}
              disabled={picking}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 border-2 border-dashed border-line rounded-xl text-xs font-bold text-ink-secondary hover:border-primary hover:text-primary transition"
            >
              {picking ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileUp className="w-4 h-4" />}
              {file ? file.fileName : 'اختيار ملف من الجهاز'}
            </button>
            {file && <div className="text-[10px] text-muted mt-1">{fmtSize(file.fileSize)}{file.mimeType ? ` • ${file.mimeType}` : ''}</div>}
          </div>

          {error && <div className="px-3 py-2 rounded-xl bg-danger-soft border border-danger-border text-danger text-[11px] font-bold">{error}</div>}

          <div className="flex gap-2 pt-1">
            <button
              type="submit"
              disabled={saving || !title.trim() || !companyId || !file || !canCreate}
              className="flex-1 py-2.5 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              رفع وربط
            </button>
            <button type="button" onClick={onClose} className="px-4 py-2.5 bg-surface-sunken text-ink rounded-xl text-xs font-bold">إلغاء</button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default UploadAttachmentModal;
