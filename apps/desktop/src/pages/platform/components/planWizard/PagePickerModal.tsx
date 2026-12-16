import React from 'react';
import { MonitorSmartphone, Search } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { Modal } from '../../../../components/ui/Modal';
import { listTenantPageGroups, type TenantPageGroup } from '../../../../config/tenantPageCatalog';
import { EmptyState, inputClass } from '../PlatformUI';

interface PagePickerModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
}

export const PagePickerModal: React.FC<PagePickerModalProps> = ({ open, onClose, title, selected, onChange }) => {
  const [search, setSearch] = React.useState('');
  const groups = React.useMemo(() => listTenantPageGroups(), []);
  const term = search.trim().toLowerCase();

  const filteredGroups = React.useMemo(
    () =>
      groups
        .map((group) => ({
          ...group,
          pages: group.pages.filter(
            (page) => !term || page.label.toLowerCase().includes(term) || page.path.toLowerCase().includes(term)
          ),
        }))
        .filter((group) => group.pages.length > 0),
    [groups, term]
  );

  const toggle = (path: string) => {
    const next = new Set(selected);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    onChange(next);
  };

  const toggleGroup = (group: TenantPageGroup) => {
    const next = new Set(selected);
    const allSelected = group.pages.every((page) => next.has(page.path));
    for (const page of group.pages) {
      if (allSelected) next.delete(page.path);
      else next.add(page.path);
    }
    onChange(next);
  };

  return (
    <Modal open={open} onClose={onClose} title={title} description="اختر صفحات موقع المستخدمين التي تملكها هذه الميزة — تُخفى عن الباقات التي لا تشملها." size="xl">
      <div className="mb-3 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            className={`${inputClass} pr-9`}
            placeholder="ابحث عن صفحة بالاسم أو المسار..."
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <span className="shrink-0 rounded-full bg-success-soft px-2.5 py-1 text-[10.5px] font-bold text-success">
          {selected.size} صفحة مختارة
        </span>
      </div>
      <div className="max-h-[55vh] space-y-3 overflow-y-auto pl-1">
        {filteredGroups.length === 0 && (
          <EmptyState icon={<MonitorSmartphone className="h-5 w-5" />} title="لا توجد صفحات مطابقة" />
        )}
        {filteredGroups.map((group) => {
          const selectedInGroup = group.pages.filter((page) => selected.has(page.path)).length;
          return (
            <div key={group.id} className="rounded-xl border border-line">
              <button
                type="button"
                onClick={() => toggleGroup(group)}
                className="flex w-full items-center justify-between gap-2 border-b border-line bg-surface-muted px-3 py-2 text-right"
              >
                <span className="text-[12px] font-black text-ink">
                  {group.label}
                  <span className="mr-2 text-[10px] font-semibold text-muted">
                    {selectedInGroup}/{group.pages.length}
                  </span>
                </span>
                <span className="text-[10px] font-bold text-success">{selectedInGroup === group.pages.length ? 'إلغاء الكل' : 'تحديد الكل'}</span>
              </button>
              <div className="grid gap-1 p-2 sm:grid-cols-2">
                {group.pages.map((page) => (
                  <label
                    key={page.path}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 transition ${
                      selected.has(page.path) ? 'border-success-border bg-success-soft/50' : 'border-line hover:bg-surface-muted'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[11.5px] font-semibold text-ink">{page.label}</span>
                      <span className="block truncate font-mono text-[9.5px] text-muted" dir="ltr">{page.path}</span>
                    </span>
                    <input
                      type="checkbox"
                      checked={selected.has(page.path)}
                      onChange={() => toggle(page.path)}
                      className="h-3.5 w-3.5 shrink-0 accent-success"
                    />
                  </label>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex items-center justify-between rounded-xl border border-line px-3 py-2">
        <p className="text-[10.5px] text-muted">يمكنك إسناد نفس الصفحة لأكثر من ميزة — الإخفاء يجري إذا لم تكن أي ميزة مالكة مفعّلة.</p>
        <Button variant="primary" size="sm" onClick={onClose}>تم</Button>
      </div>
    </Modal>
  );
};
