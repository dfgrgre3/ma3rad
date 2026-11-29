import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Search,
  X,
  ArrowLeft,
  Zap,
  LayoutDashboard,
  Building2,
  KeyRound,
  ReceiptText,
  ShieldCheck,
  AlertOctagon,
  Bell,
  Globe,
  SlidersHorizontal,
} from 'lucide-react';

export interface CommandPaletteItem {
  id: string;
  label: string;
  group: string;
  to: string;
  keywords?: string;
  icon?: React.ComponentType<{ className?: string }>;
  isAction?: boolean;
}

interface PlatformCommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: CommandPaletteItem[];
}

const QUICK_ACTIONS: CommandPaletteItem[] = [
  {
    id: 'action-super-admin',
    label: 'فتح لوحة المالك الشاملة (Super Admin)',
    group: 'إجراءات سريعة',
    to: '/platform/super-admin',
    keywords: 'super admin مالك قيادة تحكم',
    icon: LayoutDashboard,
    isAction: true,
  },
  {
    id: 'action-tenants',
    label: 'إدارة العملاء والمشتركين',
    group: 'إجراءات سريعة',
    to: '/platform/tenants',
    keywords: 'tenants عملاء مشتركين اضافة',
    icon: Building2,
    isAction: true,
  },
  {
    id: 'action-licenses',
    label: 'إصدار أو إدارة التراخيص',
    group: 'إجراءات سريعة',
    to: '/platform/licenses',
    keywords: 'licenses تراخيص تفعيل كود',
    icon: KeyRound,
    isAction: true,
  },
  {
    id: 'action-billing',
    label: 'مراجعة الفواتير والمبيعات',
    group: 'إجراءات سريعة',
    to: '/platform/billing',
    keywords: 'billing فواتير مبيعات دفع',
    icon: ReceiptText,
    isAction: true,
  },
  {
    id: 'action-emergency',
    label: 'مركز الطوارئ ووضع الصيانة',
    group: 'إجراءات سريعة',
    to: '/platform/emergency',
    keywords: 'emergency طوارئ صيانة ايقاف',
    icon: AlertOctagon,
    isAction: true,
  },
  {
    id: 'action-notifications',
    label: 'إرسال إشعار عام للمشتركين',
    group: 'إجراءات سريعة',
    to: '/platform/notifications',
    keywords: 'notifications اشعارات تنبيه بث',
    icon: Bell,
    isAction: true,
  },
  {
    id: 'action-security',
    label: 'مركز الأمان والجلسات',
    group: 'إجراءات سريعة',
    to: '/platform/security-center',
    keywords: 'security أمان جلسات حماية',
    icon: ShieldCheck,
    isAction: true,
  },
  {
    id: 'action-app-config',
    label: 'محرك التكوين الديناميكي والميزات',
    group: 'إجراءات سريعة',
    to: '/platform/app-configuration',
    keywords: 'config ميزات اعدادات تحكم',
    icon: SlidersHorizontal,
    isAction: true,
  },
  {
    id: 'action-user-site',
    label: 'الانتقال إلى موقع المستخدمين',
    group: 'إجراءات سريعة',
    to: '/dashboard',
    keywords: 'dashboard موقع المستخدمين التطبيق',
    icon: Globe,
    isAction: true,
  },
];

export const PlatformCommandPalette: React.FC<PlatformCommandPaletteProps> = ({
  open,
  onClose,
  items,
}) => {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const allItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const combined = [...QUICK_ACTIONS, ...items];
    if (!q) return combined.slice(0, 14);
    return combined.filter((item) => {
      const haystack = `${item.label} ${item.group} ${item.keywords ?? ''} ${item.to}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [items, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleSelect = (item: CommandPaletteItem) => {
    onClose();
    navigate(item.to);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (allItems.length ? (prev + 1) % allItems.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (allItems.length ? (prev - 1 + allItems.length) % allItems.length : 0));
      return;
    }
    if (e.key === 'Enter' && allItems[activeIndex]) {
      e.preventDefault();
      handleSelect(allItems[activeIndex]);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 p-4 pt-[10vh] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث عن صفحة، إجراء سريع، عميل، تراخيص، أمان..."
            className="w-full bg-transparent text-sm font-medium text-ink placeholder:text-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted hover:bg-surface-sunken hover:text-ink"
            aria-label="إغلاق"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2">
          {allItems.length === 0 ? (
            <div className="py-10 text-center text-xs font-medium text-muted">
              لا توجد نتائج مطابقة لـ "{query}"
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {allItems.map((item, idx) => {
                const Icon = item.icon ?? Zap;
                const isSelected = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelect(item)}
                    onMouseEnter={() => setActiveIndex(idx)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-right transition ${
                      isSelected
                        ? 'bg-primary text-white'
                        : 'text-ink hover:bg-surface-sunken'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          isSelected
                            ? 'bg-white/15 text-white'
                            : item.isAction
                              ? 'bg-success/15 text-success'
                              : 'bg-surface-sunken text-ink-secondary'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{item.label}</p>
                        <p className={`truncate text-[10.5px] ${isSelected ? 'text-white/75' : 'text-muted'}`}>
                          {item.group}
                        </p>
                      </div>
                    </div>
                    <ArrowLeft className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-white' : 'text-muted'}`} />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line bg-surface-sunken px-4 py-2 text-[10.5px] text-muted">
          <span>استخدم الأسهم ↑ ↓ للتنقل و Enter للفتح</span>
          <span className="font-mono">Ctrl + K</span>
        </div>
      </div>
    </div>
  );
};
