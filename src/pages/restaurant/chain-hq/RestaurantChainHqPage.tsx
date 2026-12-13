import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Network, RefreshCw, Send, UploadCloud, AlertTriangle, CheckCircle2, ExternalLink } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  RestaurantChainHqService,
  type ChainEntityStatus,
  type RestaurantChainStatus,
} from '../../../services/domains/restaurant/RestaurantChainHqService';

/** Central-server base URL (same resolution as the platform clients), portal appended. */
export function getChainPortalUrl(): string {
  let base = '';
  try {
    base = localStorage.getItem('central_server_url') || localStorage.getItem('VITE_CENTRAL_SERVER_URL') || '';
  } catch { /* ignore */ }
  if (!base) {
    const env = (import.meta as unknown as { env?: Record<string, string> })?.env;
    base = env?.VITE_CENTRAL_SERVER_URL || env?.CENTRAL_API_URL || '';
  }
  return `${(base || 'http://127.0.0.1:3001').replace(/\/$/, '')}/portal/`;
}

export const RestaurantChainHqPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const service = useMemo(() => new RestaurantChainHqService(), []);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<RestaurantChainStatus | null>(null);
  const canManage = can('restaurant.chain.manage');

  const load = useCallback(() => {
    setLoading(true);
    try {
      setStatus(service.getStatus());
    } catch (e) {
      toast.error('تعذر تحميل حالة سلسلة المطاعم', e instanceof Error ? e.message : undefined);
    } finally {
      setLoading(false);
    }
  }, [service, toast]);

  useEffect(() => { load(); }, [load]);

  const publish = () => {
    if (!window.confirm('سيتم نشر المنيو والوصفات والإضافات وقوائم الأسعار الحالية إلى جميع فروع السلسلة عبر الخادم المركزي. متابعة؟')) return;
    setBusy(true);
    try {
      const result = service.publishMenu();
      const started = service.runSyncNow();
      toast.success(`تم نشر ${result.total} سجلًا إلى الفروع${result.products ? ` (منها ${result.products} منتجًا)` : ''}${started ? ' — بدأت المزامنة الآن' : ''}`);
      load();
    } catch (e) {
      toast.error('تعذر نشر بيانات السلسلة', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const syncNow = () => {
    try {
      const started = service.runSyncNow();
      if (started) toast.success('بدأت مزامنة الفروع الآن');
      else toast.error('المزامنة التلقائية غير متاحة في هذه الجلسة');
    } catch (e) {
      toast.error('تعذر بدء المزامنة', e instanceof Error ? e.message : undefined);
    }
  };

  const toggleEntity = (row: ChainEntityStatus) => {
    setBusy(true);
    try {
      service.setEntityPolicy(row.entityType, { enabled: !row.enabled });
      toast.success(`تم ${!row.enabled ? 'تفعيل' : 'تعطيل'} مزامنة: ${row.label}`);
      load();
    } catch (e) {
      toast.error('تعذر تحديث سياسة المزامنة', e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const columns: DataTableColumn<ChainEntityStatus>[] = [
    { key: 'label', header: 'نوع البيانات', render: (r) => <span className="font-medium">{r.label}</span> },
    {
      key: 'enabled', header: 'الحالة', render: (r) => r.enabled
        ? <span className="inline-flex items-center gap-1 text-success"><CheckCircle2 size={14} /> مفعّلة</span>
        : <span className="inline-flex items-center gap-1 text-muted"><AlertTriangle size={14} /> معطلة</span>,
    },
    { key: 'localCount', header: 'سجلات محلية', render: (r) => String(r.localCount) },
    { key: 'publishedVersions', header: 'إصدارات منشورة', render: (r) => String(r.publishedVersions) },
    {
      key: 'actions', header: 'إجراء', render: (r) => (
        <Button
          size="sm"
          variant={r.enabled ? 'secondary' : 'primary'}
          disabled={!canManage || !status?.isHeadOffice || busy}
          title={!status?.isHeadOffice ? 'تغيير السياسات متاح من الجهاز المقرّ فقط' : undefined}
          onClick={() => toggleEntity(r)}
        >
          {r.enabled ? 'تعطيل' : 'تفعيل'}
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="إدارة سلسلة المطاعم المركزية"
        description="نشر المنيو والفئات والإضافات ووصفات المكونات ومحطات المطبخ وقوائم الأسعار من جهاز المقرّ إلى جميع الفروع عبر الخادم المركزي، مع متابعة حالة كل نوع بيانات."
      />

      {status && !status.configured && (
        <Card className="border-warning/40 bg-warning/5 p-4">
          <div className="flex items-start gap-2 text-sm">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" />
            <div>
              <div className="font-bold">مزامنة الفروع غير مهيأة على هذا الجهاز</div>
              <div className="text-muted">
                اربط هذا الجهاز بالخادم المركزي من «مركز مزامنة الفروع والحسابات» حتى تصبح بيانات المطعم قابلة للنشر والاستلام بين الفروع.
                البيانات المحلية تعمل كالمعتاد دون مزامنة.
              </div>
            </div>
          </div>
        </Card>
      )}
      {status?.configured && !status.isHeadOffice && (
        <Card className="border-warning/40 bg-warning/5 p-4">
          <div className="flex items-start gap-2 text-sm">
            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warning" />
            <div>
              <div className="font-bold">هذا الجهاز فرع مستقبِل — النشر من المقرّ الرئيسي</div>
              <div className="text-muted">
                يستقبل هذا الجهاز تحديثات المنيو والوصفات والأسعار منشورةً من الجهاز المقرّ تلقائيًا. النشر وتغيير سياسات المزامنة متاحان من جهاز المقرّ فقط.
              </div>
            </div>
          </div>
        </Card>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="حالة الربط بالمركزي" value={loading ? '—' : status?.configured ? 'متصل' : 'غير مهيأ'} tone={status?.configured ? 'success' : 'warning'} />
        <StatCard label="دور هذا الجهاز" value={loading ? '—' : !status?.configured ? '—' : status.isHeadOffice ? 'المقرّ الرئيسي' : 'فرع'} tone="default" />
        <StatCard label="سجلات بيانات المطعم محليًا" value={loading ? '—' : String(status?.totals.localRows ?? 0)} tone="default" />
        <StatCard label="أحداث مزامنة معلقة / فاشلة" value={loading ? '—' : `${status?.totals.pending ?? 0} / ${status?.totals.failed ?? 0}`} tone={(status?.totals.failed ?? 0) > 0 ? 'danger' : 'default'} />
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" leadingIcon={<UploadCloud size={14} />} onClick={publish} disabled={busy || !canManage || !status?.configured || !status?.isHeadOffice}>
            نشر بيانات المنيو إلى الفروع
          </Button>
          <Button variant="secondary" leadingIcon={<RefreshCw size={14} />} onClick={syncNow} disabled={busy || !status?.configured}>
            مزامنة الآن
          </Button>
          <Button variant="ghost" leadingIcon={<Send size={14} />} onClick={load} disabled={loading}>
            تحديث الحالة
          </Button>
          <Button
            variant="secondary"
            leadingIcon={<ExternalLink size={14} />}
            onClick={() => window.open(getChainPortalUrl(), '_blank')}
            title={getChainPortalUrl()}
          >
            فتح بوابة السلسلة في المتصفح
          </Button>
          {status && (
            <div className="mr-auto text-xs text-muted">
              آخر تحديث: {new Date(status.generatedAt).toLocaleTimeString('ar-EG')}
            </div>
          )}
        </div>
        <div className="mt-3 flex items-start gap-2 text-xs text-muted">
          <Network size={14} className="mt-0.5 shrink-0" />
          <span>
            النشر يرسل الصورة الحالية الكاملة (فئات، أصناف، إضافات ووصفاتها، محطات، أحجام، قنوات بيع، أسعار فروع،
            ظهور بالفروع، قوائم أسعار) والمنتجات المرتبطة بها. تعديلات الفرع المحلية على بيانات المقرّ تصلها
            التحديثات المنشورة تلقائيًا عند اكتمال المزامنة. بوابة السلسلة (زر الفتح أعلاه) للعرض عن بُعد:
            ادخل إليها بمفتاح API الخاص بالمنشأة (pk_…) المُنشأ من ملف العميل ← تبويب «API العميل» في لوحة المنصة.
          </span>
        </div>
      </Card>

      <Card className="p-4">
        <div className="mb-3 font-bold">أنواع بيانات السلسلة وحالة مزامنتها</div>
        {loading ? <LoadingState /> : (
          <DataTable
            ariaLabel="أنواع بيانات سلسلة المطاعم"
            columns={columns}
            rows={status?.entities ?? []}
            rowKey={(r) => r.entityType}
            emptyTitle="لا توجد أنواع بيانات"
            emptyDescription="لم يتم العثور على أنواع بيانات مزامنة للمطعم."
          />
        )}
      </Card>

      <div className="grid gap-3 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 font-bold">فروع السلسلة المتاحة لهذا المستخدم</div>
          {loading ? <LoadingState /> : (
            <div className="flex flex-wrap gap-1.5">
              {(status?.branches ?? []).map((b) => (
                <span key={b.id} className="rounded-full border bg-surface-muted/40 px-3 py-1 text-xs font-medium">{b.name}</span>
              ))}
              {(status?.branches.length ?? 0) === 0 && <span className="text-sm text-muted">لا توجد فروع متاحة.</span>}
            </div>
          )}
        </Card>
        <Card className="p-4">
          <div className="mb-3 font-bold">آخر عمليات النشر</div>
          {loading ? <LoadingState /> : (status?.recentPublishes.length ?? 0) === 0 ? (
            <div className="text-sm text-muted">لا توجد عمليات نشر بعد من هذا الجهاز.</div>
          ) : (
            <ul className="space-y-1.5 text-sm">
              {(status?.recentPublishes ?? []).map((p, i) => (
                <li key={i} className="flex items-center justify-between rounded border bg-surface-muted/40 px-3 py-1.5">
                  <span>{p.at ? new Date(p.at).toLocaleString('ar-EG') : '—'}</span>
                  <span className="text-muted">{p.total} سجلًا{p.products ? ` · ${p.products} منتجًا` : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
};
