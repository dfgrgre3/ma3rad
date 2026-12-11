import React from 'react';
import { X } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';

interface Props {
  ctx: FacilityContext;
}

export const FacilityFormModal: React.FC<Props> = ({ ctx }) => {
  const { activeTab, activeTabInfo, editForm, editingId, fields, form, modalOpen, saving, setEditForm, setEditingId, setForm, setModalOpen, submit, submitEdit } = ctx;
  return (
    <>
      {/* --- MODAL: ADD / EDIT --- */}
      {modalOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-3" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="facility-form-title" className="max-h-[92vh] w-full max-w-3xl overflow-y-auto border border-line bg-surface shadow-2xl"><div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-4"><div><p className="text-xs font-bold text-success">{activeTabInfo.label}</p><h2 id="facility-form-title" className="mt-1 text-lg font-black text-ink">{editingId ? 'تعديل سجل' : 'إضافة سجل جديد'}</h2></div><button onClick={() => setModalOpen(false)} aria-label="إغلاق" className="flex h-9 w-9 items-center justify-center border border-line text-muted hover:bg-surface-muted"><X size={18} /></button></div><form onSubmit={editingId ? submitEdit : submit} className="p-5"><div className="grid gap-4 sm:grid-cols-2">{fields[activeTab].map((field) => <label key={field.key} className={`block ${field.type === 'textarea' ? 'sm:col-span-2' : ''}`}><span className="mb-1.5 block text-sm font-bold text-ink">{field.label}{field.required && <span className="mr-1 text-danger">*</span>}</span>{field.type === 'select' ? <select required={field.required} value={editingId ? (editForm[field.key] || '') : (form[field.key] || '')} onChange={(event) => { if (editingId) setEditForm((current) => ({ ...current, [field.key]: event.target.value })); else setForm((current) => ({ ...current, [field.key]: event.target.value })); }} className="h-10 w-full border border-line-strong bg-surface px-3 text-sm outline-none focus:border-success"><option value="">اختر...</option>{field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : field.type === 'textarea' ? <textarea value={editingId ? (editForm[field.key] || '') : (form[field.key] || '')} onChange={(event) => { if (editingId) setEditForm((current) => ({ ...current, [field.key]: event.target.value })); else setForm((current) => ({ ...current, [field.key]: event.target.value })); }} rows={3} className="w-full border border-line-strong px-3 py-2 text-sm outline-none focus:border-success" /> : <input required={field.required} value={editingId ? (editForm[field.key] || '') : (form[field.key] || '')} onChange={(event) => { if (editingId) setEditForm((current) => ({ ...current, [field.key]: event.target.value })); else setForm((current) => ({ ...current, [field.key]: event.target.value })); }} className="h-10 w-full border border-line-strong bg-surface px-3 text-sm outline-none focus:border-success" />}</label>)}</div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={() => { setModalOpen(false); if (editingId) { setEditingId(null); setEditForm({}); } }} className="rounded border border-line px-4 py-2 text-sm text-ink-secondary hover:bg-surface-muted">إلغاء</button>
          <button type="submit" disabled={saving} className="rounded bg-success px-4 py-2 text-sm font-bold text-white hover:bg-success disabled:opacity-60">{editingId ? 'حفظ التعديل' : 'حفظ السجل'}</button>
        </div></form></section></div>}
    </>
  );
};
