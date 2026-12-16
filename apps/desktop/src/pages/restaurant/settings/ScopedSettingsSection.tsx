import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import {
  RestaurantScopedSettingsService, SETTINGS_REGISTRY, type SettingsScopeType,
} from '../../../services/domains/restaurant/RestaurantScopedSettingsService';
import { createRoutedRestaurantScopedSettingsService } from '../../../services/domains/restaurant/restaurantScopedSettingsLanOps';

const inputCls = 'rounded-lg border bg-surface px-3 py-2 text-sm';

/** Scoped settings (global/branch/device) with provenance, backup/restore, pre-publish test, audit, integrations and doc templates. */
export const ScopedSettingsSection: React.FC = () => {
  const toast = useToast();
  const canManage = usePermission()('restaurant.settings.manage');
  const direct = useMemo(() => new RestaurantScopedSettingsService(), []);
  const routed = useMemo(() => createRoutedRestaurantScopedSettingsService(), []);
  const [scopeType, setScopeType] = useState<SettingsScopeType>('BRANCH');
  const [branchId, setBranchId] = useState('');
  const [deviceId, setDeviceId] = useState('');
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [resolved, setResolved] = useState<ReturnType<RestaurantScopedSettingsService['resolveSettings']> | null>(null);
  const [scoped, setScoped] = useState<Record<string, unknown>>({});
  const [key, setKey] = useState('serviceChargePct');
  const [value, setValue] = useState('');
  const [testResult, setTestResult] = useState<{ ok: boolean; errors: string[]; warnings: string[] } | null>(null);
  const [audit, setAudit] = useState<ReturnType<RestaurantScopedSettingsService['getSettingsAudit']>>([]);
  const [backups, setBackups] = useState<ReturnType<RestaurantScopedSettingsService['listBackups']>>([]);
  const [integrations, setIntegrations] = useState<ReturnType<RestaurantScopedSettingsService['getIntegrations']>>([]);
  const [intForm, setIntForm] = useState({
    kind: 'WEBHOOK',
    name: '',
    merchantId: '',
    secret: '',
    url: '',
    baseUrl: '',
    apiKey: '',
    provider: '',
  });
  const [templates, setTemplates] = useState<ReturnType<RestaurantScopedSettingsService['getDocumentTemplates']>>([]);
  const [tplForm, setTplForm] = useState({ kind: 'RECEIPT', name: '', body: '' });

  const scopeId = scopeType === 'GLOBAL' ? '' : scopeType === 'BRANCH' ? branchId : deviceId;
  const load = useCallback(() => {
    try { setBranches(new BranchAccessService().getSelectableBranches()); } catch { setBranches([]); }
    try { setResolved(direct.resolveSettings(branchId || undefined, deviceId || undefined)); } catch { setResolved(null); }
    try { setScoped(direct.getScopedSettings(scopeType, scopeId)); } catch { setScoped({}); }
    try { setAudit(direct.getSettingsAudit(30)); } catch { setAudit([]); }
    try { setBackups(direct.listBackups()); } catch { setBackups([]); }
    try { setIntegrations(direct.getIntegrations()); } catch { setIntegrations([]); }
    try { setTemplates(direct.getDocumentTemplates()); } catch { setTemplates([]); }
  }, [direct, scopeType, scopeId, branchId, deviceId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!branchId && branches[0]) setBranchId(branches[0].id); }, [branches, branchId]);
  const act = async (fn: () => Promise<unknown> | unknown, ok: string) => {
    try { await fn(); toast.success(ok); load(); } catch (e) { toast.error('تعذرت العملية', e instanceof Error ? e.message : undefined); }
  };
  const def = SETTINGS_REGISTRY.find((d) => d.key === key);
  const parseVal = () => (def?.type === 'number' ? Number(value) : def?.type === 'boolean' ? value === 'true' : value);

  return (
    <Card className="space-y-4 p-4">
      <div className="font-bold">إعدادات حسب النطاق (عام ← فرع ← جهاز) — لا يُفسد تغيير فرع تشغيل فرع آخر</div>
      <div className="flex flex-wrap items-end gap-2">
        <FormField label="النطاق"><select className={inputCls} value={scopeType} onChange={(e) => setScopeType(e.target.value as SettingsScopeType)}><option value="GLOBAL">عام (الشركة)</option><option value="BRANCH">فرع</option><option value="DEVICE">جهاز POS</option></select></FormField>
        {scopeType === 'BRANCH' && <FormField label="الفرع"><select className={inputCls} value={branchId} onChange={(e) => setBranchId(e.target.value)}>{branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></FormField>}
        {scopeType === 'DEVICE' && <FormField label="رمز الجهاز"><input className={inputCls} value={deviceId} onChange={(e) => setDeviceId(e.target.value)} placeholder="POS-01" /></FormField>}
        <FormField label="الإعداد"><select className={inputCls} value={key} onChange={(e) => setKey(e.target.value)}>{SETTINGS_REGISTRY.map((d) => <option key={d.key} value={d.key}>{d.label}</option>)}</select></FormField>
        <FormField label="القيمة"><input className={inputCls} value={value} onChange={(e) => setValue(e.target.value)} placeholder={def?.type === 'boolean' ? 'true/false' : ''} /></FormField>
        {canManage && <Button size="sm" variant="secondary" disabled={!value && def?.type !== 'string'} onClick={() => act(() => routed.setScopedSetting(scopeType, scopeId, key, parseVal()), 'حُفظ الإعداد وسُجل التعديل')}>حفظ بهذا النطاق</Button>}
        {canManage && <Button size="sm" variant="secondary" onClick={() => act(() => routed.deleteScopedSetting(scopeType, scopeId, key), 'حُذف — عاد لقيمة النطاق الأعلى')}>إلغاء التخصيص</Button>}
        <Button size="sm" variant="secondary" onClick={() => { try { setTestResult(direct.testSettings(scopeType, scopeId, { [key]: parseVal() })); } catch (e) { toast.error('تعذر الاختبار', e instanceof Error ? e.message : undefined); } }}>اختبار قبل النشر</Button>
      </div>
      {testResult && <p className={`text-xs ${testResult.ok ? 'text-success' : 'font-bold text-danger'}`}>{testResult.ok ? 'الاختبار ناجح — يمكن النشر.' : `أخطاء: ${testResult.errors.join(' • ')}`}{testResult.warnings.length ? ` تحذيرات: ${testResult.warnings.join(' • ')}` : ''}</p>}

      {resolved && (
        <div className="overflow-x-auto"><table className="w-full text-xs">
          <thead><tr className="text-right text-muted"><th className="p-1.5">الإعداد</th><th>القيمة الفعالة</th><th>المصدر</th><th>قيمة هذا النطاق</th></tr></thead>
          <tbody>{SETTINGS_REGISTRY.map((d) => (
            <tr key={d.key} className="border-t"><td className="p-1.5 font-semibold">{d.label}</td>
              <td>{String(resolved.values[d.key] ?? '—')}</td>
              <td>{resolved.provenance[d.key] === 'BASE' ? 'قاعدة عامة' : resolved.provenance[d.key] ? `${(resolved.provenance[d.key] as any).scopeType}: ${(resolved.provenance[d.key] as any).scopeId || '—'}` : '—'}</td>
              <td>{d.key in scoped ? String(scoped[d.key]) : '—'}</td></tr>))}
          </tbody></table></div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-bold">نسخ احتياطية لهذا النطاق</span>
        {canManage && <Button size="sm" variant="secondary" onClick={() => act(() => routed.backupSettings(scopeType, scopeId, `نسخة ${new Date().toISOString().slice(0, 16)}`), 'حُفظت النسخة الاحتياطية')}>نسخ احتياطي الآن</Button>}
        {backups.filter((b) => b.scopeType === scopeType && b.scopeId === scopeId).map((b) => (
          <span key={b.id} className="flex items-center gap-1 rounded-full border bg-surface-muted/40 px-2 py-1 text-xs">{b.name} ({b.keys} إعداد)
            {canManage && <Button size="sm" variant="secondary" onClick={() => act(() => routed.restoreBackup(b.id), 'استُعيدت النسخة')}>استعادة</Button>}</span>))}
      </div>

      <details className="text-sm"><summary className="cursor-pointer font-bold">سجل تعديلات الإعدادات (آخر 30)</summary>
        <ul className="mt-1 space-y-0.5 text-xs">{audit.map((a) => <li key={a.id}>{a.createdAt} — {a.scopeType}/{a.scopeId || '—'} · {a.key}: {JSON.stringify(a.oldValue)} ← {JSON.stringify(a.newValue)}</li>)}{!audit.length && <li className="text-muted">لا تعديلات مسجلة بعد.</li>}</ul></details>

      <div className="space-y-2 border-t pt-3">
        <div className="font-bold text-sm">تكاملات: Webhooks / API / إشعارات (الأسرار مقنّعة ولا تظهر كاملة)</div>
        <div className="flex flex-wrap items-end gap-2">
          <FormField label="النوع"><select className={inputCls} value={intForm.kind} onChange={(e) => setIntForm({ ...intForm, kind: e.target.value })}><option value="WEBHOOK">Webhook</option><option value="API">API</option><option value="NOTIFICATION">إشعارات</option></select></FormField>
          <FormField label="الاسم"><input className={inputCls} value={intForm.name} onChange={(e) => setIntForm({ ...intForm, name: e.target.value })} /></FormField>
          <FormField label="معرّف التاجر/المزود"><input className={inputCls} value={intForm.merchantId} onChange={(e) => setIntForm({ ...intForm, merchantId: e.target.value })} /></FormField>
          <FormField label="المفتاح السري"><input type="password" className={inputCls} value={intForm.secret} onChange={(e) => setIntForm({ ...intForm, secret: e.target.value })} /></FormField>
          {(intForm.kind === 'NOTIFICATION') && <FormField label="مزود الإشعارات"><input className={inputCls} value={intForm.provider} onChange={(e) => setIntForm({ ...intForm, provider: e.target.value })} /></FormField>}
          {(intForm.kind === 'API') && <FormField label="عنوان أساس API"><input className={inputCls} value={intForm.baseUrl} onChange={(e) => setIntForm({ ...intForm, baseUrl: e.target.value })} /></FormField>}
          {(intForm.kind === 'WEBHOOK') && <FormField label="رابط Webhook"><input className={inputCls} value={intForm.url} onChange={(e) => setIntForm({ ...intForm, url: e.target.value })} /></FormField>}
          <FormField label="مفتاح API"><input type="password" className={inputCls} value={intForm.apiKey} onChange={(e) => setIntForm({ ...intForm, apiKey: e.target.value })} /></FormField>
          {canManage && <Button size="sm" variant="primary" disabled={!intForm.name.trim()} onClick={() => act(() => routed.saveIntegration({ kind: intForm.kind as any, name: intForm.name, config: { merchantId: intForm.merchantId, secret: intForm.secret, url: intForm.url, baseUrl: intForm.baseUrl, apiKey: intForm.apiKey, provider: intForm.provider } }), 'حُفظ التكامل')}>حفظ التكامل</Button>}
        </div>
        <ul className="space-y-1 text-sm">{integrations.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-2 rounded border bg-surface-muted/40 px-3 py-1.5">
            <span><b>{i.name}</b> [{i.kind}] {i.isActive ? 'نشط' : 'موقوف'} — {Object.entries(i.config).filter(([, v]) => v).map(([k, v]) => `${k}: ${String(v)}`).join(' • ')}</span>
            <Button size="sm" variant="secondary" onClick={() => { try { const r = direct.testIntegration(i.id); toast[r.ok ? 'success' : 'error'](r.ok ? 'التكامل مهيأ بالكامل' : `نواقص: ${r.checks.filter((c) => !c.ok).map((c) => c.name).join('، ')}`); } catch (e) { toast.error('تعذر الاختبار', e instanceof Error ? e.message : undefined); } }}>اختبار الاتصال/الإعداد</Button>
          </li>))}{!integrations.length && <li className="text-muted">لا تكاملات بعد.</li>}</ul>
      </div>

      <div className="space-y-2 border-t pt-3">
        <div className="font-bold text-sm">قوالب الفاتورة والإيصال وتذاكر المطبخ</div>
        <div className="flex flex-wrap items-end gap-2">
          <FormField label="النوع"><select className={inputCls} value={tplForm.kind} onChange={(e) => setTplForm({ ...tplForm, kind: e.target.value })}><option value="INVOICE">فاتورة</option><option value="RECEIPT">إيصال</option><option value="KITCHEN_TICKET">تذكرة مطبخ</option></select></FormField>
          <FormField label="الاسم"><input className={inputCls} value={tplForm.name} onChange={(e) => setTplForm({ ...tplForm, name: e.target.value })} /></FormField>
          <FormField label="نص القالب"><input className={inputCls} value={tplForm.body} onChange={(e) => setTplForm({ ...tplForm, body: e.target.value })} placeholder="{branch} {total} {date}" /></FormField>
          {canManage && <Button size="sm" variant="primary" disabled={!tplForm.name.trim() || !tplForm.body.trim()} onClick={() => act(() => routed.saveDocumentTemplate({ kind: tplForm.kind as any, name: tplForm.name, bodyTemplate: tplForm.body, isDefault: true }), 'حُفظ القالب كافتراضي')}>حفظ كافتراضي</Button>}
        </div>
        <ul className="space-y-1 text-sm">{templates.map((t) => <li key={t.id} className="rounded border bg-surface-muted/40 px-3 py-1.5"><b>{t.name}</b> [{t.kind}]{t.isDefault ? ' (افتراضي)' : ''} — <span className="text-muted">{t.bodyTemplate}</span></li>)}{!templates.length && <li className="text-muted">لا قوالب مخصصة بعد (تُستخدم الافتراضية المدمجة).</li>}</ul>
      </div>
    </Card>
  );
};
