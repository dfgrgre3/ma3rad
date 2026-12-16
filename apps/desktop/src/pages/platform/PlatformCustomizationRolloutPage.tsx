import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, History, Layers, Plus, Rocket, RotateCcw } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { Button } from '../../components/ui/Button';
import { useToast } from '../../components/ui/Toast';
import { centralPlatformClient } from '../../services/domains/platform/CentralPlatformClient';
import { formatDateTime, inputClass } from './components/PlatformUI';

interface Rollout {
  id: string;
  scope_kind: string;
  scope_id: string;
  version: number;
  payload_json?: string;
  payload?: Record<string, unknown>;
  change_note?: string;
  changeNote?: string;
  is_active?: number | boolean;
  isActive?: boolean;
  created_at?: string;
  createdAt?: string;
}

const activeFlag = (row: Rollout): boolean =>
  row.isActive === true || row.is_active === 1 || row.is_active === true;

/** Platform console: distribute ready-made pages / terminology to tenants. */
export const PlatformCustomizationRolloutPage: React.FC = () => {
  const toast = useToast();
  const [rows, setRows] = useState<Rollout[]>([]);
  const [tenants, setTenants] = useState<Array<{ id: string; name: string }>>([]);
  const [scopeKind, setScopeKind] = useState<'GLOBAL' | 'plan' | 'tenant'>('GLOBAL');
  const [scopeId, setScopeId] = useState('');
  const [termKey, setTermKey] = useState('entities.customers.plural');
  const [termValue, setTermValue] = useState('');
  const [pagePath, setPagePath] = useState('');
  const [pageTitle, setPageTitle] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, tenantList] = await Promise.all([
        centralPlatformClient.request<Rollout[]>({ path: '/api/v1/admin/customization/rollouts', method: 'GET' }),
        centralPlatformClient.request<Array<{ id: string; name: string }>>({ path: '/api/v1/admin/tenants', method: 'GET' }),
      ]);
      setRows(list || []);
      setTenants(tenantList || []);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر تحميل التوزيعات.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    const pages = pagePath.trim() && pageTitle.trim()
      ? [{ path: pagePath.trim(), label: pageTitle.trim(), description: 'صفحة موزعة من المنصة', blocks: [] }]
      : [];
    const terminology = termKey.trim() && termValue.trim()
      ? [{ key: termKey.trim(), value: termValue.trim() }]
      : [];
    if (!pages.length && !terminology.length) {
      toast.warning('أضف صفحة أو مصطلحًا واحدًا على الأقل.');
      return;
    }
    try {
      await centralPlatformClient.request({
        path: '/api/v1/admin/customization/rollouts',
        method: 'POST',
        body: {
          scopeKind,
          scopeId: scopeKind === 'GLOBAL' ? 'GLOBAL' : scopeId,
          payload: { pages, terminology },
          changeNote: note || 'توزيع تخصيص',
        },
      });
      toast.success('تم إنشاء الإصدار وتوزيعه على الأجهزة.');
      setNote('');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر إنشاء التوزيع.');
    }
  };

  const activate = async (id: string) => {
    try {
      await centralPlatformClient.request({ path: `/api/v1/admin/customization/rollouts/${id}/activate`, method: 'POST' });
      toast.success('تم تفعيل الإصدار والتراجع إلى الإصدار السابق.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر تفعيل الإصدار.');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<Rocket className="h-5 w-5" />}
        title="توزيع التخصيصات"
        description="وزّع صفحات جاهزة ومصطلحات على جميع المستأجرين أو مستأجر محدد. تصل التعديلات للأجهزة موقّعة ضمن إعدادات المنصة، ويمكن التراجع لأي إصدار."
        disableActivityCopy
      />

      <section className="grid gap-4 rounded-2xl border border-line bg-surface p-5 lg:grid-cols-2">
        <div className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-ink"><Plus className="h-4 w-4" /> إصدار جديد</h3>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-ink-secondary">النطاق</label>
            <select className={inputClass} value={scopeKind} onChange={(event) => setScopeKind(event.target.value as typeof scopeKind)}>
              <option value="GLOBAL">جميع المستأجرين</option>
              <option value="tenant">مستأجر محدد</option>
              <option value="plan">خطة محددة</option>
            </select>
          </div>
          {scopeKind !== 'GLOBAL' && (
            <div>
              <label className="mb-1 block text-[11px] font-bold text-ink-secondary">معرّف النطاق</label>
              {scopeKind === 'tenant' ? (
                <select className={inputClass} value={scopeId} onChange={(event) => setScopeId(event.target.value)}>
                  <option value="">اختر مستأجرًا</option>
                  {tenants.map((tenant) => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}
                </select>
              ) : (
                <input className={inputClass} value={scopeId} onChange={(event) => setScopeId(event.target.value)} placeholder="معرف الخطة" />
              )}
            </div>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-ink-secondary">مفتاح المصطلح</label>
              <input className={inputClass} value={termKey} onChange={(event) => setTermKey(event.target.value)} dir="ltr" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-ink-secondary">القيمة الجديدة</label>
              <input className={inputClass} value={termValue} onChange={(event) => setTermValue(event.target.value)} />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-ink-secondary">مسار الصفحة</label>
              <input className={inputClass} value={pagePath} onChange={(event) => setPagePath(event.target.value)} dir="ltr" placeholder="/custom/exhibition-report" />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-ink-secondary">عنوان الصفحة</label>
              <input className={inputClass} value={pageTitle} onChange={(event) => setPageTitle(event.target.value)} />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold text-ink-secondary">ملاحظة الإصدار</label>
            <input className={inputClass} value={note} onChange={(event) => setNote(event.target.value)} />
          </div>
          <Button onClick={create} disabled={loading || (scopeKind !== 'GLOBAL' && !scopeId)}>
            <Rocket className="h-4 w-4" /> إنشاء وتوزيع
          </Button>
        </div>

        <div className="space-y-3">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-ink"><History className="h-4 w-4" /> الإصدارات</h3>
          {rows.length === 0 && <p className="py-10 text-center text-xs text-muted">لا توجد إصدارات بعد.</p>}
          <div className="max-h-[420px] space-y-2 overflow-y-auto">
            {rows.map((row) => (
              <div key={row.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-surface-muted p-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-ink">{row.change_note || row.changeNote || `إصدار ${row.version}`}</span>
                    {activeFlag(row) && <CheckCircle2 className="h-3.5 w-3.5 text-success" />}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-muted" dir="ltr">
                    {row.scope_kind} / {row.scope_id} / v{row.version}
                  </div>
                  <div className="text-[10px] text-muted">{formatDateTime(row.created_at || row.createdAt || '')}</div>
                </div>
                {!activeFlag(row) && (
                  <button onClick={() => void activate(row.id)} className="flex items-center gap-1 rounded-lg border border-line px-2 py-1 text-[10px] font-bold text-ink" title="تفعيل والتراجع">
                    <RotateCcw className="h-3 w-3" /> تفعيل
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="flex items-center gap-2 rounded-xl border border-line bg-surface-muted p-4 text-[11px] leading-relaxed text-muted">
        <Layers className="h-4 w-4 shrink-0" />
        التوزيعات تُدمج بالأولوية: عام ← خطة ← مستأجر. الصفحات الموزعة تظهر للجهاز ضمن القائمة تلقائيًا، ولا يمكن تعديلها محليًا (تظل مملوكة للمنصة).
      </div>
    </div>
  );
};

export default PlatformCustomizationRolloutPage;
