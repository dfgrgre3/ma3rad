import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { useToast } from '../../../../components/ui/Toast';
import { listTenantPages } from '../../../../config/tenantPageCatalog';
import type { PageControlConfig } from '../../../../services/domains/platform/PlatformControlOverridesService';
import type { ControlType } from './controlTypes';

interface Props {
  pages: PageControlConfig[];
  activeRoute: string | undefined;
  onSelectRoute: (route: string) => void;
  /** Replaces the page list and marks the current scope dirty. */
  onPagesChange: (next: PageControlConfig[]) => void;
}

export const PagesListPanel: React.FC<Props> = ({ pages, activeRoute, onSelectRoute, onPagesChange }) => {
  const toast = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [filterByType, setFilterByType] = useState<ControlType | 'all'>('all');
  const [selectedPages, setSelectedPages] = useState<Set<string>>(new Set());
  const [newPageRoute, setNewPageRoute] = useState('');
  const [newPageTitle, setNewPageTitle] = useState('');

  const handleAddPage = () => {
    const route = newPageRoute.trim();
    const title = newPageTitle.trim();
    if (!route || !title) {
      toast.error('يرجى إدخال مسار الصفحة واسمها');
      return;
    }
    if (pages.some((p) => p.route === route)) {
      toast.error('مسار الصفحة موجود بالفعل');
      return;
    }
    const created: PageControlConfig = {
      route,
      title,
      enabled: true,
      readOnly: false,
      buttons: [],
      texts: [],
      inputs: [],
      dropdowns: [],
      tables: [],
      styles: [],
      updatedAt: new Date().toISOString(),
    };
    onPagesChange([...pages, created]);
    onSelectRoute(route);
    setNewPageRoute('');
    setNewPageTitle('');
  };

  return (
            <div className="space-y-3 rounded-xl border border-line bg-surface p-4 shadow-sm lg:col-span-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-muted">
                  صفحات النظام ({pages.length})
                </h3>
                <span className="text-[10px] text-muted">{selectedPages.size} محدد</span>
              </div>

              {/* Search and Filter */}
              <div className="space-y-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث في الصفحات..."
                  className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                />
                <select
                  value={filterByType}
                  onChange={(e) => setFilterByType(e.target.value as ControlType | 'all')}
                  className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                >
                  <option value="all">جميع الأنواع</option>
                  <option value="buttons">الأزرار</option>
                  <option value="texts">النصوص</option>
                  <option value="inputs">الحقول</option>
                  <option value="dropdowns">القوائم</option>
                  <option value="tables">الجداول</option>
                  <option value="styles">التنسيق</option>
                  <option value="links">الروابط</option>
                  <option value="images">الصور</option>
                  <option value="videos">الفيديو</option>
                  <option value="containers">الحاويات</option>
                  <option value="sections">الأقسام</option>
                  <option value="banners">الإشعارات</option>
                </select>
              </div>

              {/* Bulk Actions */}
              {selectedPages.size > 0 && (
                <div className="flex gap-2 rounded-lg border border-line bg-surface-sunken p-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      // Bulk enable
                      onPagesChange(pages.map(p =>
                        selectedPages.has(p.route) ? { ...p, enabled: true } : p
                      ));
                      toast.success(`تم تفعيل ${selectedPages.size} صفحة`);
                    }}
                  >
                    تفعيل الكل
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      // Bulk disable
                      onPagesChange(pages.map(p =>
                        selectedPages.has(p.route) ? { ...p, enabled: false } : p
                      ));
                      toast.success(`تم تعطيل ${selectedPages.size} صفحة`);
                    }}
                  >
                    تعطيل الكل
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      // Bulk delete
                      onPagesChange(pages.filter(p => !selectedPages.has(p.route)));
                      setSelectedPages(new Set());
                      toast.success(`تم حذف ${selectedPages.size} صفحة`);
                    }}
                  >
                    حذف الكل
                  </Button>
                </div>
              )}

              <div className="flex flex-col gap-1.5 max-h-96 overflow-y-auto">
                {pages
                  .filter(p => {
                    if (searchQuery && !p.title.toLowerCase().includes(searchQuery.toLowerCase()) && !p.route.toLowerCase().includes(searchQuery.toLowerCase())) {
                      return false;
                    }
                    if (filterByType !== 'all') {
                      const hasType = Boolean(p[filterByType]?.length);
                      if (!hasType) return false;
                    }
                    return true;
                  })
                  .map((p) => (
                    <div
                      key={p.route}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="checkbox"
                        checked={selectedPages.has(p.route)}
                        onChange={(e) => {
                          const newSet = new Set(selectedPages);
                          if (e.target.checked) {
                            newSet.add(p.route);
                          } else {
                            newSet.delete(p.route);
                          }
                          setSelectedPages(newSet);
                        }}
                        className="rounded border-line"
                      />
                      <button
                        type="button"
                        onClick={() => onSelectRoute(p.route)}
                        className={`flex-1 flex items-center justify-between rounded-lg border px-3 py-2 text-right text-xs font-bold transition ${
                          activeRoute === p.route
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-line bg-surface-sunken text-ink hover:border-line-strong'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate">{p.title}</p>
                          <p className="truncate font-mono text-[10px] opacity-70">{p.route}</p>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] ${
                            p.enabled ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
                          }`}
                        >
                          {p.enabled ? 'مفعلة' : 'مخفية'}
                        </span>
                      </button>
                    </div>
                  ))}
              </div>

              <div className="border-t border-line pt-3 space-y-2">
                <p className="text-[11px] font-bold text-muted">إضافة صفحة للتحكم:</p>
                <select
                  value={newPageRoute}
                  onChange={(e) => {
                    const route = e.target.value;
                    setNewPageRoute(route);
                    const known = listTenantPages().find((page) => page.path === route);
                    if (known) setNewPageTitle(known.label);
                  }}
                  className="w-full rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5 text-xs text-ink"
                >
                  <option value="">اختر صفحة من قائمة صفحات النظام...</option>
                  {listTenantPages()
                    .filter((page) => !pages.some((p) => p.route === page.path))
                    .map((page) => (
                      <option key={page.path} value={page.path}>
                        {page.label} ({page.path})
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  value={newPageTitle}
                  onChange={(e) => setNewPageTitle(e.target.value)}
                  placeholder="اسم الصفحة"
                  className="w-full rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5 text-xs text-ink"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  leadingIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={handleAddPage}
                >
                  إضافة صفحة
                </Button>
              </div>
            </div>
  );
};
