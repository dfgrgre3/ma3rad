import React, { useEffect, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { KeyRound, Save } from 'lucide-react';
import { useToast } from '../../../components/ui/Toast';
import {
  getEtaSettingsForForm, etaSettingsWriter, type EtaSettingsForm,
} from '../../../services/domains/sales/EtaIntegration';
import type { EtaIssuerConfig } from '../../../services/domains/sales/EtaDocumentBuilder';

const field = 'mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink';

type SignerStatus = { ok?: boolean; pkcs11Available?: boolean; libPath?: string; slotIndex?: number; pinSet?: boolean };

/** USB-token signer (desktop only). The PIN goes to the main process and is never stored on disk. */
const SignerSection: React.FC<{ onChanged?: () => void }> = ({ onChanged }) => {
  const toast = useToast();
  const bridge = typeof window !== 'undefined' ? (window as any).ceramisys?.eta : undefined;
  const [status, setStatus] = useState<SignerStatus | null>(null);
  const [libPath, setLibPath] = useState('');
  const [pin, setPin] = useState('');

  const refresh = async () => {
    const s = await bridge?.signerStatus?.();
    setStatus(s || null);
    if (s?.libPath) setLibPath(s.libPath);
  };
  useEffect(() => { void refresh(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!bridge) {
    return <p className="text-xs text-muted">التوقيع بالتوكن متاح في تطبيق سطح المكتب فقط.</p>;
  }
  const run = async (fn: () => Promise<{ ok?: boolean; error?: string }>, okMsg: string) => {
    const res = await fn();
    if (res?.ok) { toast.success(okMsg); setPin(''); await refresh(); onChanged?.(); }
    else toast.error(res?.error || 'فشلت العملية.');
  };
  return (
    <div className="space-y-3 border-t border-line pt-4">
      <h3 className="text-xs font-black text-ink">توكن التوقيع (USB)</h3>
      {status && !status.pkcs11Available && (
        <p className="text-xs text-danger">وحدة pkcs11js غير مثبتة في هذا الإصدار؛ لن يعمل التوقيع حتى تُثبَّت.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="block text-xs font-bold text-ink">
          مسار مكتبة PKCS#11 للتوكن (.dll)
          <input className={field} dir="ltr" value={libPath} onChange={(e) => setLibPath(e.target.value)} placeholder="C:\Windows\System32\eps2003csp11.dll" />
        </label>
        <button type="button" className="self-end rounded-lg border border-line px-3 py-2 text-xs font-bold"
          onClick={() => void run(() => bridge.configureSigner({ libPath }), 'تم حفظ مسار المكتبة.')}>حفظ المسار</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="block text-xs font-bold text-ink">
          رمز PIN (يُحفظ في الذاكرة 30 دقيقة فقط)
          <input className={field} dir="ltr" type="password" autoComplete="off" value={pin} onChange={(e) => setPin(e.target.value)} />
        </label>
        <button type="button" disabled={!pin} className="self-end rounded-lg border border-line px-3 py-2 text-xs font-bold disabled:opacity-50"
          onClick={() => void run(() => bridge.setPin(pin), 'تم التحقق من التوكن والشهادة.')}>تحقق وفتح التوقيع</button>
      </div>
      <p className="text-xs text-muted">الحالة: {status?.pinSet ? 'مفتوح للتوقيع' : 'مغلق — أدخل PIN'}</p>
    </div>
  );
};

export const EtaSettingsPanel: React.FC<{ onSaved?: () => void }> = ({ onSaved }) => {
  const toast = useToast();
  const [initial] = useState(() => getEtaSettingsForForm());
  const [form, setForm] = useState<EtaSettingsForm>({
    environment: initial.environment, clientId: initial.clientId, clientSecret: '', issuer: initial.issuer,
  });
  const [saving, setSaving] = useState(false);

  const issuer = <K extends keyof EtaIssuerConfig>(key: K, value: EtaIssuerConfig[K]) =>
    setForm((f) => ({ ...f, issuer: { ...f.issuer, [key]: value } }));

  const text = (label: string, key: keyof EtaIssuerConfig, opts: { dir?: 'ltr'; hint?: string } = {}) => (
    <label className="block text-xs font-bold text-ink">
      {label}
      <input
        className={field} dir={opts.dir} value={String(form.issuer[key] ?? '')}
        onChange={(e) => issuer(key, e.target.value as never)}
      />
      {opts.hint && <span className="mt-0.5 block text-[11px] font-normal text-muted">{opts.hint}</span>}
    </label>
  );

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await routeCall('eta.saveEtaSettings', etaSettingsWriter, 'save', [form]);
      setForm((f) => ({ ...f, clientSecret: '' }));
      toast.success('تم حفظ إعدادات ETA. المفتاح السري مشفّر ولا يُعرض مرة أخرى.');
      onSaved?.();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر حفظ الإعدادات.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="rounded-2xl border border-line bg-surface p-5 space-y-5">
      <h2 className="flex items-center gap-2 text-sm font-black text-ink"><KeyRound className="h-4 w-4" /> إعدادات الاتصال بـ ETA</h2>

      <div className="grid gap-4 sm:grid-cols-3">
        <label className="block text-xs font-bold text-ink">
          البيئة
          <select className={field} value={form.environment}
            onChange={(e) => setForm({ ...form, environment: e.target.value as 'preprod' | 'prod' })}>
            <option value="preprod">تجريبية (Preprod)</option>
            <option value="prod">إنتاج</option>
          </select>
        </label>
        <label className="block text-xs font-bold text-ink">
          Client ID
          <input className={field} dir="ltr" value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} />
        </label>
        <label className="block text-xs font-bold text-ink">
          Client Secret
          <input className={field} dir="ltr" type="password" autoComplete="new-password" value={form.clientSecret}
            placeholder={initial.hasSecret ? '•••••••• (محفوظ — اتركه فارغًا للإبقاء عليه)' : ''}
            onChange={(e) => setForm({ ...form, clientSecret: e.target.value })} />
        </label>
      </div>
      {form.environment === 'prod' && (
        <p className="rounded-lg bg-warning-soft p-2 text-xs text-warning">بيئة الإنتاج ترسل فواتير قانونية حقيقية. اختبر على البيئة التجريبية أولًا.</p>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        {text('اسم المُصدر', 'name')}
        {text('الرقم الضريبي (9 أرقام)', 'taxpayerId', { dir: 'ltr' })}
        {text('كود الفرع', 'branchId', { dir: 'ltr' })}
        {text('كود النشاط (ISIC4)', 'activityCode', { dir: 'ltr', hint: 'مثال: 4663' })}
        {text('المحافظة', 'governate')}
        {text('المدينة / المنطقة', 'regionCity')}
        {text('الشارع', 'street')}
        {text('رقم المبنى', 'buildingNumber')}
        {text('كود الوحدة', 'unitType', { dir: 'ltr', hint: 'MTK = متر مربع' })}
        {text('بادئة كود الصنف', 'itemCodePrefix', { dir: 'ltr', hint: 'تُضاف قبل SKU لتطابق الكود المسجل لدى ETA' })}
        {text('نوع الضريبة الفرعي', 'vatSubType', { dir: 'ltr', hint: 'V009 = صنف عام' })}
        <label className="block text-xs font-bold text-ink">
          نسبة الضريبة %
          <input className={field} type="number" min={0} max={100} step="0.01" value={form.issuer.vatRate}
            onChange={(e) => issuer('vatRate', Number(e.target.value))} />
        </label>
        <label className="block text-xs font-bold text-ink">
          نوع كود الصنف
          <select className={field} value={form.issuer.itemType} onChange={(e) => issuer('itemType', e.target.value as 'EGS' | 'GS1')}>
            <option value="EGS">EGS</option>
            <option value="GS1">GS1</option>
          </select>
        </label>
      </div>

      <SignerSection onChanged={onSaved} />

      <button type="submit" disabled={saving}
        className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
        <Save className="h-4 w-4" /> {saving ? 'جارٍ الحفظ…' : 'حفظ الإعدادات'}
      </button>
    </form>
  );
};
