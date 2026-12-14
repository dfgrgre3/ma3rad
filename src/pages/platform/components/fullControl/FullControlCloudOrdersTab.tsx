import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '../../../../components/ui/Button';
import type { PlatformTenant } from '../../../../services/domains/platform/platformTypes';
import {
  PlatformControlOverridesService,
  type CloudOrderLink,
  type CloudOrderSummary,
} from '../../../../services/domains/platform/PlatformControlOverridesService';

const inputCls = 'w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink';
const labelCls = 'mb-1 block text-[11px] font-bold text-muted';

const STATUS_LABELS: Record<string, string> = {
  RECEIVED: 'وصل للخادم',
  SENT_TO_BRANCH: 'وصل لجهاز الفرع',
  AWAITING_ACCEPTANCE: 'بانتظار قبول المطعم',
  ACCEPTED: 'قبله المطعم',
  REJECTED: 'رفضه المطعم',
  PREPARING: 'قيد التحضير',
  READY: 'جاهز',
  COMPLETED: 'مكتمل',
  CANCELLED: 'ملغي',
};

interface Props {
  tenants: PlatformTenant[];
  toast: { success: (msg: string) => void; error: (msg: string) => void };
}

/**
 * Cloud-order relay links: binds a public slug to one tenant device. The
 * branch app then pushes its menu and pulls guest orders outbound — no
 * inbound port is ever opened on the restaurant network.
 */
export const FullControlCloudOrdersTab: React.FC<Props> = ({ tenants, toast }) => {
  const [tenantId, setTenantId] = useState<string>('');
  const [deviceId, setDeviceId] = useState('');
  const [slug, setSlug] = useState('');
  const [links, setLinks] = useState<CloudOrderLink[]>([]);
  const [orders, setOrders] = useState<CloudOrderSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [linkRows, orderRows] = await Promise.all([
        PlatformControlOverridesService.fetchCloudOrderLinks(tenantId || undefined),
        PlatformControlOverridesService.fetchCloudOrders(tenantId || undefined),
      ]);
      setLinks(linkRows);
      setOrders(orderRows);
    } finally {
      setLoading(false);
    }
  }, [tenantId]);

  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    if (!tenantId) { toast.error('اختر العميل أولاً.'); return; }
    if (!deviceId.trim()) { toast.error('أدخل معرّف الجهاز (من صفحة الأجهزة).'); return; }
    if (!/^[a-z0-9][a-z0-9-]{2,63}$/.test(slug.trim().toLowerCase())) {
      toast.error('الرابط يجب أن يكون 3-64 خانة من a-z و0-9 و- فقط.');
      return;
    }
    setCreating(true);
    try {
      const res = await PlatformControlOverridesService.createCloudOrderLink({
        tenantId,
        deviceId: deviceId.trim(),
        slug: slug.trim().toLowerCase(),
      });
      if (!res.ok) {
        toast.error(res.error || 'تعذر إنشاء الرابط.');
        return;
      }
      toast.success(`تم إنشاء رابط الطلب: /public/cloud-orders/${slug.trim().toLowerCase()}`);
      setSlug('');
      await load();
    } finally {
      setCreating(false);
    }
  };

  const remove = async (link: CloudOrderLink) => {
    if (await PlatformControlOverridesService.deleteCloudOrderLink(link.id)) {
      toast.success('تم حذف الرابط.');
      await load();
    } else {
      toast.error('تعذر حذف الرابط.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <h3 className="mb-1 text-sm font-black text-ink">رابط طلب سحابي لفرع عميل</h3>
        <p className="mb-4 text-[11px] text-muted">
          يربط رابطاً عاماً بجهاز فرع واحد. التطبيق في الفرع يرفع المنيو ويستقبل طلبات الإنترنت عبر اتصال صادر
          مؤمّن بهوية الجهاز — دون فتح أي منفذ في شبكة العميل. بعد الإنشاء ضع نفس الـ slug في إعدادات مطعم الفرع
          (حقل «رابط الطلب السحابي»).
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className={labelCls}>العميل</label>
            <select value={tenantId} onChange={(e) => setTenantId(e.target.value)} className={inputCls}>
              <option value="">كل العملاء (عرض فقط)</option>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelCls}>معرّف جهاز الفرع (UUID)</label>
            <input dir="ltr" value={deviceId} onChange={(e) => setDeviceId(e.target.value)} className={inputCls} placeholder="xxxxxxxx-xxxx-…" />
          </div>
          <div>
            <label className={labelCls}>الرابط العام (slug)</label>
            <input dir="ltr" value={slug} onChange={(e) => setSlug(e.target.value)} className={inputCls} placeholder="my-restaurant" />
          </div>
          <div className="flex items-end gap-2">
            <Button variant="primary" size="sm" disabled={creating} onClick={() => void create()}>
              {creating ? 'جارٍ الإنشاء…' : 'إنشاء الرابط'}
            </Button>
            <Button variant="secondary" size="sm" disabled={loading} onClick={() => void load()}>
              تحديث
            </Button>
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-black text-ink">الروابط المنشأة</h3>
        {loading ? (
          <p className="text-xs text-muted">جارٍ التحميل…</p>
        ) : links.length === 0 ? (
          <p className="text-xs text-muted">لا توجد روابط بعد.</p>
        ) : (
          <div className="divide-y divide-line">
            {links.map((link) => (
              <div key={link.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                <span>
                  <b dir="ltr">/public/cloud-orders/{link.slug}</b>{' '}
                  <span className="text-muted">
                    — العميل: {link.tenantId} · الجهاز: <span dir="ltr">{link.deviceId.slice(0, 8)}…</span> ·{' '}
                    {link.hasMenu ? `منيو مرفوع (${link.menuUpdatedAt ? new Date(link.menuUpdatedAt).toLocaleString('ar-EG') : ''})` : 'لا منيو مرفوع بعد'}
                  </span>
                </span>
                <Button variant="secondary" size="sm" onClick={() => void remove(link)}>حذف</Button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-black text-ink">أحدث الطلبات عبر البوابة</h3>
        {orders.length === 0 ? (
          <p className="text-xs text-muted">لا طلبات بعد.</p>
        ) : (
          <div className="divide-y divide-line">
            {orders.slice(0, 20).map((order) => (
              <div key={order.ref} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                <span dir="ltr">{order.ref}</span>
                <span>{STATUS_LABELS[order.status] || order.status}</span>
                <span className="text-muted">
                  {order.result?.branchRef ? `رقم الفرع: ${order.result.branchRef}` : ''}
                  {order.result?.error ? ` — ${order.result.error}` : ''}
                </span>
                <span className="text-muted">{new Date(order.createdAt).toLocaleString('ar-EG')}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
