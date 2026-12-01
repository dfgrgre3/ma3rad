import React, { useMemo, useState } from 'react';
import {
  Barcode, Cpu, HardDrive, Plus, Printer, Scale, ScanBarcode,
  Trash2, Usb, Wallet, X,
} from 'lucide-react';
import {
  INTEGRATION_DEVICE_TYPES,
  IntegrationHubService,
  type IntegrationConnection,
  type IntegrationDevice,
  type IntegrationDeviceType,
} from '../../../services/shared/IntegrationHubService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { useBarcodeScanner } from '../../../hooks/useBarcodeScanner';

const TYPE_ICONS: Record<IntegrationDeviceType, React.ReactNode> = {
  BARCODE_SCANNER: <ScanBarcode className="h-4 w-4" />,
  RECEIPT_PRINTER: <Printer className="h-4 w-4" />,
  LABEL_PRINTER: <Barcode className="h-4 w-4" />,
  SCALE: <Scale className="h-4 w-4" />,
  FINGERPRINT_TERMINAL: <FingerprintIcon />,
  CASH_DRAWER: <Wallet className="h-4 w-4" />,
  OTHER: <Usb className="h-4 w-4" />,
};

function FingerprintIcon() {
  return <HardDrive className="h-4 w-4" />;
}

const TYPE_LABEL = Object.fromEntries(INTEGRATION_DEVICE_TYPES.map((t) => [t.value, t.label])) as Record<IntegrationDeviceType, string>;
const TYPE_HINT = Object.fromEntries(INTEGRATION_DEVICE_TYPES.map((t) => [t.value, t.hint])) as Record<IntegrationDeviceType, string>;
const CONNECTIONS: IntegrationConnection[] = ['USB', 'BLUETOOTH', 'NETWORK', 'SERIAL'];

const inputCls = 'w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs';
const labelCls = 'mb-1 block text-[10px] font-bold text-muted';

const EMPTY_FORM = { type: 'BARCODE_SCANNER' as IntegrationDeviceType, name: '', connection: 'USB' as IntegrationConnection, notes: '' };

/**
 * /settings/devices — peripheral registry for the IntegrationHub: barcode
 * scanners (keyboard-wedge, live test scan), printers, scales and the
 * fingerprint terminal placeholder until its Electron bridge lands.
 */
export const DevicesSettingsPage: React.FC = () => {
  const toast = useToast();
  const hub = useMemo(() => new IntegrationHubService(), []);
  const user = AuthService.getCurrentUser();
  const canView = PermissionService.can(user, 'settings.view') || PermissionService.can(user, 'settings.printers.manage');
  const canManage = PermissionService.can(user, 'settings.printers.manage');

  const [devices, setDevices] = useState<IntegrationDevice[]>(() => hub.getDevices());
  const [scannerCfg, setScannerCfg] = useState(() => hub.getScannerConfig());
  const [form, setForm] = useState(EMPTY_FORM);
  const [formOpen, setFormOpen] = useState(false);
  const [lastScan, setLastScan] = useState<{ code: string; hit: string | null } | null>(null);

  const reload = () => setDevices(hub.getDevices());

  const onScan = (code: string) => {
    try {
      const hit = hub.resolveScannedCode(code);
      setLastScan({ code, hit: hit ? hit.label : null });
      if (hit) toast.success(`مسح: ${hit.label}`);
      else toast.warning(`باركود غير معروف: ${code}`);
    } catch {
      setLastScan({ code, hit: null });
    }
  };
  useBarcodeScanner(onScan, canView);

  const saveDevice = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      hub.saveDevice({ ...form, notes: form.notes || undefined });
      setForm(EMPTY_FORM);
      setFormOpen(false);
      reload();
      toast.success('تم حفظ الجهاز.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حفظ الجهاز.');
    }
  };

  const toggle = (d: IntegrationDevice) => {
    try { hub.saveDevice({ id: d.id, type: d.type, name: d.name, connection: d.connection, enabled: !d.enabled, notes: d.notes || '' }); reload(); }
    catch (err: any) { toast.error(err?.message || 'تعذر تحديث الجهاز.'); }
  };

  const remove = (d: IntegrationDevice) => {
    if (!window.confirm(`حذف الجهاز «${d.name}» من السجل؟`)) return;
    hub.deleteDevice(d.id);
    reload();
  };

  const saveScanner = () => {
    try {
      setScannerCfg(hub.saveScannerConfig(scannerCfg));
      toast.success('تم حفظ إعدادات الماسح.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حفظ الإعدادات.');
    }
  };

  if (!canView) {
    return (
      <div className="h-full flex items-center justify-center bg-surface-muted text-sm text-muted">
        ليس لديك صلاحية عرض إعدادات الأجهزة.
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-surface-muted text-ink">
      <div className="max-w-4xl mx-auto px-6 py-5 space-y-5">
        <PageHeader
          icon={<Usb className="h-5 w-5" />}
          title="الأجهزة والطرفيات"
          description="سجل أجهزة نقطة البيع — الماسح الضوئي والطابعات والأجهزة المساعدة (IntegrationHub)"
          actions={canManage && (
            <button onClick={() => setFormOpen((v) => !v)} className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-xl text-sm font-semibold hover:opacity-90">
              {formOpen ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />} {formOpen ? 'إغلاق' : 'إضافة جهاز'}
            </button>
          )}
        />

        {/* Scanner behaviour */}
        <section className="bg-surface border border-line rounded-2xl p-4 space-y-3">
          <h3 className="text-sm font-black flex items-center gap-2"><ScanBarcode className="h-4 w-4 text-primary" /> سلوك الماسح الضوئي</h3>
          <p className="text-[11px] text-muted leading-relaxed">
            مسح أي باركود (ملصق تحميل، باركود صنف، أو رقم مستند) ينقلك مباشرة إلى مستنده —
            امسح الآن في أي مكان لاختبار ذلك.
          </p>
          {canManage ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls}>أدنى طول للباركود</label>
                <input type="number" min={1} max={64} className={inputCls} value={scannerCfg.minLength}
                  onChange={(e) => setScannerCfg((c) => ({ ...c, minLength: Number(e.target.value) }))} />
              </div>
              <div>
                <label className={labelCls}>أقصى فاصل بين الضغطات (مللي ثانية)</label>
                <input type="number" min={20} max={2000} step={10} className={inputCls} value={scannerCfg.maxIntervalMs}
                  onChange={(e) => setScannerCfg((c) => ({ ...c, maxIntervalMs: Number(e.target.value) }))} />
              </div>
              <div className="col-span-2">
                <button onClick={saveScanner} className="px-4 py-1.5 rounded-lg bg-primary text-white text-xs font-bold hover:opacity-90">حفظ الإعدادات</button>
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-muted font-mono">أدنى طول: {scannerCfg.minLength} • فاصل: {scannerCfg.maxIntervalMs}ms</div>
          )}
          <div className="rounded-xl border border-dashed border-line bg-surface-muted px-3 py-2 text-[11px]">
            {lastScan
              ? <>آخر مسح: <b className="font-mono">{lastScan.code}</b> {lastScan.hit ? `→ ${lastScan.hit}` : '→ غير معروف'}</>
              : 'امسح باركوداً لتجربة التعرف — ستظهر النتيجة هنا.'}
          </div>
        </section>

        {/* Add form */}
        {formOpen && canManage && (
          <form onSubmit={saveDevice} className="bg-surface border border-line rounded-2xl p-4 grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>نوع الجهاز *</label>
              <select className={inputCls} value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as IntegrationDeviceType }))}>
                {INTEGRATION_DEVICE_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
              <p className="mt-1 text-[10px] text-muted">{TYPE_HINT[form.type]}</p>
            </div>
            <div>
              <label className={labelCls}>اسم الجهاز *</label>
              <input required className={inputCls} placeholder="مثال: ماسح الكاشير الرئيسي" value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div>
              <label className={labelCls}>التوصيل</label>
              <select className={inputCls} value={form.connection} onChange={(e) => setForm((f) => ({ ...f, connection: e.target.value as IntegrationConnection }))}>
                {CONNECTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className={labelCls}>ملاحظات</label>
              <input className={inputCls} placeholder="اختياري" value={form.notes}
                onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} />
            </div>
            <div className="col-span-2">
              <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-white text-xs font-bold hover:opacity-90">حفظ الجهاز</button>
            </div>
          </form>
        )}

        {/* Device list */}
        <section className="space-y-2">
          {devices.length === 0 && (
            <div className="bg-surface border border-line rounded-2xl p-8 text-center text-xs text-muted">
              لا توجد أجهزة مسجلة بعد — أضف ماسح الباركود أولاً لتفعيل المسح الضوئي.
            </div>
          )}
          {devices.map((d) => (
            <div key={d.id} className={`bg-surface border rounded-2xl p-3 flex items-center gap-3 ${d.enabled ? 'border-line' : 'border-line opacity-60'}`}>
              <div className="h-9 w-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                {TYPE_ICONS[d.type]}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-xs font-black text-ink flex items-center gap-2">
                  {d.name}
                  <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{TYPE_LABEL[d.type]}</span>
                  <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full font-mono">{d.connection}</span>
                </div>
                {d.notes && <div className="text-[10px] text-muted mt-0.5">{d.notes}</div>}
                {d.type === 'FINGERPRINT_TERMINAL' && (
                  <div className="text-[10px] text-warning mt-0.5">يتطلب جسر Electron — المحوّل قيد التطوير.</div>
                )}
              </div>
              {canManage && (
                <div className="flex items-center gap-2 shrink-0">
                  <button onClick={() => toggle(d)} className={`px-2.5 py-1 rounded-lg text-[10px] font-bold ${d.enabled ? 'bg-success-soft text-success' : 'bg-surface-sunken text-muted'}`}>
                    {d.enabled ? 'مفعّل' : 'معطّل'}
                  </button>
                  <button onClick={() => remove(d)} className="p-1.5 text-danger hover:bg-danger-soft rounded-lg"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              )}
            </div>
          ))}
        </section>

        {/* Adapter roadmap */}
        <section className="bg-surface border border-line rounded-2xl p-4">
          <h3 className="text-sm font-black flex items-center gap-2 mb-2"><Cpu className="h-4 w-4 text-primary" /> حالة محوّلات الأجهزة</h3>
          <ul className="text-[11px] text-muted space-y-1.5 leading-relaxed">
            <li>• <b className="text-ink">ماسح الباركود:</b> يعمل الآن — وضع Keyboard Wedge  أي برنامج إضافي.</li>
            <li>• <b className="text-ink">طابعات الإيصالات/الملصقات:</b> ESC/POS و Code128/GS1-128 مُولَّدان محلياً — الربط عبر الطباعة النظامية.</li>
            <li>• <b className="text-ink">الميزان:</b> جاهز للتسجيل؛ قراءة الوزن التلقائية تحتاج جسر (Serial/USB HID).</li>
            <li>• <b className="text-ink">جهاز البصمة:</b> الربط المباشر يعمل — ADMS/TCP/HTTP/SERIAL (COM أو شبكة). أعد الجهاز في «أجهزة الحضور» ثم اربطه من تبويب «الربط المباشر».</li>
            <li>• <b className="text-ink">درج النقدية:</b> يُفتح بأمر ESC/POS عبر طابعة الإيصالات.</li>
          </ul>
        </section>
      </div>
    </div>
  );
};

export default DevicesSettingsPage;
