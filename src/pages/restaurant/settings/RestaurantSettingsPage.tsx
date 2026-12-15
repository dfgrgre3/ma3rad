import React, { useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { printStationTest } from '../../../services/domains/restaurant/kitchenTicketPrinter';
import { restaurantSettingsRouted } from '../../../services/domains/restaurant/restaurantSettingsRouted';
import { Settings, Plus, Pencil, Trash2, ChefHat, Clock3, Receipt, Coins, CalendarDays, Gift, ShieldAlert, ExternalLink, Printer } from 'lucide-react';
import { TaxRulesCard } from './TaxRulesCard';
import { ScopedSettingsSection } from './ScopedSettingsSection';
import { DiscountPolicyCard } from './DiscountPolicyCard';
import { ConfirmModal } from '../shared/ConfirmModal';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import {
  restaurantSettingsService,
  RESTAURANT_SETTINGS_DEFAULTS,
  RESTAURANT_PRINT_TAX_DEFAULTS,
  RESTAURANT_FINANCE_ACCOUNT_MAPPING_DEFAULTS,
  parseClosedDays,
  type RestaurantPrintTaxConfig,
  type RestaurantRoundingMode,
  type RestaurantSettingsValues,
  type RestaurantFinanceAccountMapping,
} from '../../../services/domains/restaurant/RestaurantSettingsService';
import type { RestaurantStation } from '../../../services/domains/restaurant/types';
import { RestaurantOperatingModelService } from '../../../services/domains/restaurant/RestaurantOperatingModelService';
import { RESTAURANT_LAYERS, type RestaurantOperatingModelId } from '../../../config/restaurantOperatingModels';
import { useNavigate } from 'react-router-dom';
import { RestaurantSettingsService } from '../../../services/domains/restaurant/RestaurantSettingsService';
import { channelEnabled, loadPrintRouting, type PrintRoutingOverrides } from '../../../services/domains/restaurant/orderTypePrinting';
import { ALL_SERVICE_MODES, ORDER_TYPE_PROFILES, SERVICE_MODE_LABELS } from '../../../services/domains/restaurant/restaurantConstants';
import { createRoutedRestaurantMenuService } from '../../../services/domains/restaurant/restaurantMenuLanOps';
import { createRoutedFinanceExtrasService } from '../../../services/domains/finance/financeLanOps';
import type { Account } from '../../../services/domains/finance/FinanceExtrasService';

interface StationForm { id?: string; name: string; printerTarget: string; sortOrder: number; isActive: boolean }
const emptyStation: StationForm = { name: '', printerTarget: '', sortOrder: 0, isActive: true };

export const RestaurantSettingsPage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const service = useMemo(() => createRoutedRestaurantMenuService(), []);
  const operatingModelService = useMemo(() => new RestaurantOperatingModelService(), []);
  const financeExtrasService = useMemo(() => createRoutedFinanceExtrasService(), []);
  const [operatingModelId, setOperatingModelId] = useState<RestaurantOperatingModelId>('FULL_SERVICE');
  const [loading, setLoading] = useState(true);
  const [stations, setStations] = useState<RestaurantStation[]>([]);
  const [stationForm, setStationForm] = useState<StationForm | null>(null);
  const [printTaxCfg, setPrintTaxCfg] = useState<RestaurantPrintTaxConfig>(() => {
    try {
      return restaurantSettingsService.getPrintTaxConfig();
    } catch {
      return RESTAURANT_PRINT_TAX_DEFAULTS;
    }
  });
  const savePrintTax = async (patch: Partial<RestaurantPrintTaxConfig>) => {
    const next = { ...printTaxCfg, ...patch };
    setPrintTaxCfg(next);
    try {
      await restaurantSettingsRouted.savePrintTaxConfig(next);
      window.dispatchEvent(new CustomEvent('restaurant:print-tax-updated', { detail: next }));
    } catch (e: any) {
      toast.error('تعذر حفظ إعدادات الطباعة والضريبة', e?.message);
    }
  };
  const [routing, setRouting] = useState<PrintRoutingOverrides>(() => loadPrintRouting());
  const saveRouting = async (mode: typeof ALL_SERVICE_MODES[number], channel: 'PACKING' | 'DELIVERY', on: boolean) => {
    const next: PrintRoutingOverrides = { ...routing, [mode]: { ...routing[mode], [channel]: on } };
    setRouting(next);
    try {
      await restaurantSettingsRouted.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.printRouting, next, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.settings);
    } catch (e: any) {
      toast.error('تعذر حفظ قواعد الطباعة', e?.message);
      setRouting(routing);
    }
  };
  const [settings, setSettings] = useState<RestaurantSettingsValues>(RESTAURANT_SETTINGS_DEFAULTS);
  const [financeAccounts, setFinanceAccounts] = useState<Account[]>([]);
  const [financeMapping, setFinanceMapping] = useState<RestaurantFinanceAccountMapping>(RESTAURANT_FINANCE_ACCOUNT_MAPPING_DEFAULTS);
  const [financeMappingBusy, setFinanceMappingBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<RestaurantStation | null>(null);
  const [applyDefaultsConfirm, setApplyDefaultsConfirm] = useState(false);

  const load = () => {
    setLoading(true);
    try {
      setStations(service.getStations());
      setSettings(restaurantSettingsService.getSettings());
      setOperatingModelId(operatingModelService.getSelectedModelId());
      void restaurantSettingsRouted.getFinanceAccountMapping().then((mapping) => setFinanceMapping(mapping));
      setFinanceAccounts(financeExtrasService.getAccounts().filter((account) => Number(account.isActive) === 1));
    } catch (e: any) {
      toast.error('تعذر تحميل الإعدادات', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);

  const saveStation = async () => {
    if (!stationForm) return;
    setBusy(true);
    try {
      await service.saveStation(stationForm);
      toast.success('تم حفظ المحطة');
      setStationForm(null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const [onlineLink, setOnlineLink] = useState('');
  const [standaloneLinks, setStandaloneLinks] = useState({ waiter: '', kiosk: '', payTable: '' });
  const [onlineBranches, setOnlineBranches] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    void import('../../../services/domains/restaurant/QrMenuBridge')
      .then((m) => setOnlineBranches(m.listBranchesForOnline()))
      .catch(() => { /* ignore */ });
  }, []);
  useEffect(() => {
    let alive = true;
    void import('../../../services/domains/restaurant/QrMenuBridge')
      .then((m) => m.getQrBaseUrl())
      .then((r) => {
        if (!alive) return;
        const base = settings.qrPublicUrl.trim()
          ? settings.qrPublicUrl.trim().replace(/\/+$/, '')
          : r.base;
        setOnlineLink(`${base}/o`);
        setStandaloneLinks({ waiter: `${base}/waiter`, kiosk: `${base}/kiosk`, payTable: `${base}/pay` });
      })
      .catch(() => { /* server info unavailable */ });
    return () => { alive = false; };
  }, [settings.qrPublicUrl, settings.qrPort, settings.onlineEnabled]);

  const saveSettings = async () => {
    setBusy(true);
    try {
      await restaurantSettingsRouted.saveSettings(settings);
      toast.success('تم حفظ الإعدادات');
      void import('../../../services/domains/restaurant/QrMenuBridge')
        .then((m) => m.pushQrMenuConfig())
        .catch(() => { /* QR bridge unavailable */ });
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const saveFinanceMapping = async () => {
    setFinanceMappingBusy(true);
    try {
      await restaurantSettingsRouted.saveFinanceAccountMapping(financeMapping);
      toast.success('تم حفظ ربط الحسابات المالية');
    } catch (e: any) {
      toast.error('تعذر حفظ ربط الحسابات', e?.message);
    } finally {
      setFinanceMappingBusy(false);
    }
  };

  const changeOperatingModel = async (id: string) => {
    try {
      const model = await restaurantSettingsRouted.saveSelectedOperatingModel(id);
      setOperatingModelId(model.id);
      toast.success(`تم تفعيل نموذج: ${model.name.ar}`);
    } catch (e: any) {
      toast.error('تعذر تغيير نموذج التشغيل', e?.message);
    }
  };

  const applySuggestedRoles = () => {
    try {
      const result = operatingModelService.applySuggestedRoles();
      toast.success(`تم تطبيق الأدوار المقترحة — ${result.rolesCreated} دور جديد و${result.permissionsAdded} صلاحية`);
    } catch (e: any) {
      toast.error('تعذر تطبيق الأدوار المقترحة', e?.message);
    }
  };

  const applyModelDefaults = () => {
    try {
      const result = operatingModelService.applySelectedModelDefaults();
      const parts = [`أنماط الخدمة: ${result.serviceModes.join('، ')}`];
      if (result.activatedModules.length) parts.push(`موديولات مفعلة: ${result.activatedModules.length}`);
      if (result.deactivatedModules.length) parts.push(`موديولات موقوفة: ${result.deactivatedModules.length}`);
      toast.success(`تم تطبيق إعدادات ${result.model.name.ar}`, parts.join(' · '));
      if (result.warnings.length) toast.info('تنبيه', result.warnings.join(' '));
      load();
    } catch (e: any) {
      toast.error('تعذر تطبيق إعدادات النموذج', e?.message);
    } finally {
      setApplyDefaultsConfirm(false);
    }
  };

  const selectedModel = operatingModelService.listModels().find((model) => model.id === operatingModelId);

  const stationColumns: DataTableColumn<RestaurantStation>[] = [
    { key: 'name', header: 'المحطة', render: (s) => <span className="font-medium flex items-center gap-2"><ChefHat size={14} />{s.name}</span> },
    { key: 'printer', header: 'وجهة الطباعة', render: (s) => s.printerTarget ?? 'الطابعة الحرارية الافتراضية' },
    { key: 'order', header: 'الترتيب', render: (s) => s.sortOrder },
    { key: 'status', header: 'الحالة', render: (s) => <span className={`rounded-full px-2 py-0.5 text-xs ${s.isActive ? 'bg-success-soft text-success' : 'bg-surface-muted'}`}>{s.isActive ? 'نشطة' : 'موقوفة'}</span> },
    {
      key: 'actions', header: '', render: (s) => (
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" iconOnly title="تجربة طباعة" leadingIcon={<Printer size={14} />}
            onClick={async () => {
              const err = await printStationTest(s.printerTarget ?? '', s.name);
              if (err) toast.error('فشلت تجربة الطباعة', err); else toast.success(`أُرسلت تذكرة تجريبية إلى ${s.printerTarget}`);
            }} />
          <Button size="sm" variant="ghost" iconOnly title="تعديل" leadingIcon={<Pencil size={14} />}
            onClick={() => setStationForm({ id: s.id, name: s.name, printerTarget: s.printerTarget ?? '', sortOrder: s.sortOrder, isActive: s.isActive })} />
          <Button size="sm" variant="ghost" iconOnly title="حذف" leadingIcon={<Trash2 size={14} className="text-danger" />}
            onClick={() => setDeleteTarget(s)} />
        </div>
      ),
    },
  ];

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    try { await service.deleteStation(deleteTarget.id); toast.success('تم حذف المحطة'); load(); }
    catch (e: any) { toast.error('تعذر الحذف', e?.message); }
    finally { setDeleteTarget(null); }
  };

  const set = <K extends keyof RestaurantSettingsValues>(key: K, value: RestaurantSettingsValues[K]) =>
    setSettings((prev) => ({ ...prev, [key]: value }));
  const inputCls = 'w-full rounded-lg border px-2 py-1.5';
  const closedDays = parseClosedDays(settings.closedDays);
  const toggleDay = (d: number) => {
    const next = closedDays.includes(d) ? closedDays.filter((x) => x !== d) : [...closedDays, d].sort();
    set('closedDays', next.join(','));
  };
  const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <RestaurantTabStrip group="settings" />
      <PageHeader title="إعدادات المطعم" description="محطات التحضير وأنماط الخدمة والقيم الافتراضية"
        actions={<Button variant="primary" loading={busy} onClick={saveSettings}>حفظ الإعدادات</Button>} />

      <ScopedSettingsSection />

      <Card className="p-4">
        <div className="mb-1 flex items-center justify-between gap-3">
          <h3 className="font-semibold flex items-center gap-2"><Settings size={16} /> نموذج التشغيل</h3>
          <div className="flex flex-wrap gap-1 text-[11px] text-[var(--cerami-muted)]">
            {RESTAURANT_LAYERS.map((layer) => <span key={layer.id} className="rounded-full bg-surface-muted px-2 py-0.5">{layer.label}</span>)}
          </div>
        </div>
        <p className="mb-3 text-xs text-[var(--cerami-muted)]">
          يحدد النموذج الشاشات الظاهرة افتراضياً في التشغيل والإدارة والتحليل. لا يحذف أي بيانات، ويمكن تغييره في أي وقت.
        </p>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          {operatingModelService.listModels().map((model) => (
            <button
              key={model.id}
              type="button"
              onClick={() => changeOperatingModel(model.id)}
              className={`rounded-xl border p-3 text-start transition ${operatingModelId === model.id
                ? 'border-[var(--cerami-primary)] bg-accent-soft'
                : 'bg-white hover:border-[var(--cerami-primary)]'}`}
            >
              <div className="text-sm font-bold">{model.name.ar}</div>
              <div className="mt-1 line-clamp-2 text-[11px] text-[var(--cerami-muted)]">{model.description}</div>
              <div className="mt-2 text-[10px] text-[var(--cerami-muted)]">{model.serviceModes.length} أنماط خدمة · {model.kpis.length} مؤشرات</div>
            </button>
          ))}
        </div>
        {selectedModel && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3 text-xs">
            <span className="text-[var(--cerami-muted)]">
              الأدوار المقترحة لهذا النموذج: {selectedModel.defaultRoles.length}
            </span>
            <Button size="sm" variant="primary" onClick={() => setApplyDefaultsConfirm(true)}>تطبيق إعدادات النموذج</Button>
            <Button size="sm" variant="secondary" onClick={applySuggestedRoles}>تطبيق الأدوار المقترحة</Button>
            <span className="text-[10px] text-[var(--cerami-muted)]">يضبط أنماط الخدمة ويفعّل موديولات النموذج، ويضيف الأدوار الناقصة فقط.</span>
          </div>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold flex items-center gap-2"><Settings size={16} /> الإعدادات العامة</h3>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="نسبة الخدمة %"><input type="number" min={0} max={100} step="0.1" className="w-full rounded-lg border px-2 py-1.5" value={settings.serviceChargePct} onChange={(e) => setSettings({ ...settings, serviceChargePct: Number(e.target.value) })} /></FormField>
            <FormField label="نسبة الضريبة %"><input type="number" min={0} max={100} step="0.1" className="w-full rounded-lg border px-2 py-1.5" value={settings.taxPct} onChange={(e) => setSettings({ ...settings, taxPct: Number(e.target.value) })} /></FormField>
            <FormField label="وقت التحضير الافتراضي (دقيقة)"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={settings.defaultPrepMinutes} onChange={(e) => setSettings({ ...settings, defaultPrepMinutes: Number(e.target.value) })} /></FormField>
            <FormField label="رسوم التوصيل الافتراضية"><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={settings.defaultDeliveryFee} onChange={(e) => setSettings({ ...settings, defaultDeliveryFee: Number(e.target.value) })} /></FormField>
          </div>
          <div className="mt-4">
            <h4 className="mb-2 text-sm font-semibold">الطلب الذاتي عبر QR</h4>
            <div className="space-y-3">
              <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                <input type="checkbox" checked={settings.qrEnabled} onChange={(e) => setSettings({ ...settings, qrEnabled: e.target.checked })} />
                تفعيل قائمة QR للطلب من موبايل الضيف (نفس شبكة الواي فاي)
              </label>
              <FormField label="منفذ السيرفر المحلي" hint="يُستخدم في رابط QR — الافتراضي 47823">
                <input type="number" min={1024} max={65535} className="w-full rounded-lg border px-2 py-1.5" value={settings.qrPort} onChange={(e) => setSettings({ ...settings, qrPort: Math.min(65535, Math.max(1024, Number(e.target.value) || 47823)) })} />
              </FormField>
              <FormField label="الرابط العام (اختياري)" hint="عنوان الإنترنت إن كان السيرفر مكشوفاً عبر Cloudflare Tunnel / Ngrok / Reverse Proxy — مثال https://order.example.com">
                <input dir="ltr" className="w-full rounded-lg border px-2 py-1.5" placeholder="https://" value={settings.qrPublicUrl} onChange={(e) => setSettings({ ...settings, qrPublicUrl: e.target.value.trim() })} />
              </FormField>
              <FormField label="سر البروكسي الموثوق (اختياري)" hint="16 حرفاً على الأقل. البروكسي/النفق يجب أن يرسله في ترويسة x-qr-proxy-secret وإلا بقي الوصول داخل شبكة المطعم فقط">
                <input type="password" dir="ltr" className="w-full rounded-lg border px-2 py-1.5" placeholder="••••••••••••••••" value={settings.qrProxySecret || ''} onChange={(e) => setSettings({ ...settings, qrProxySecret: e.target.value.trim() })} />
              </FormField>
              <FormField label="رابط الطلب السحابي (اختياري)" hint="معرّف الفرع على بوابة الطلب المركزية (يُنشأ الرابط من لوحة المنصة). عند تعيينه يرفع التطبيق المنيو ويستقبل الطلبات العامة عبر اتصال صادر — دون فتح أي منفذ وارد">
                <input dir="ltr" className="w-full rounded-lg border px-2 py-1.5" placeholder="my-restaurant" value={settings.cloudOrderSlug || ''} onChange={(e) => setSettings({ ...settings, cloudOrderSlug: e.target.value.trim().toLowerCase() })} />
              </FormField>
              <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                <input type="checkbox" checked={settings.onlineEnabled} onChange={(e) => setSettings({ ...settings, onlineEnabled: e.target.checked })} />
                تفعيل صفحة الطلب الأونلاين العامة (استلام / توصيل بدون طاولة)
              </label>
              {settings.onlineEnabled && (
                <FormField label="الفرع الذي يستقبل الطلبات الأونلاين" hint="تُطبَّق مواعيد العمل وأيام الإغلاق من قسم ساعات العمل أعلاه تلقائياً">
                  <select className="w-full rounded-lg border px-2 py-1.5" value={settings.onlineBranchId} onChange={(e) => setSettings({ ...settings, onlineBranchId: e.target.value })}>
                    <option value="">تلقائي (أول فرع بمنيو متاح)</option>
                    {onlineBranches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </FormField>
              )}
              {settings.onlineEnabled && (
                <div className="rounded-lg bg-[var(--cerami-surface-2)] p-3 text-xs">
                  <div className="mb-1 font-semibold">رابط صفحة الطلب:</div>
                  <div className="flex items-center gap-2">
                    <span className="break-all" dir="ltr">{onlineLink || '…'}</span>
                    <Button size="sm" variant="secondary" onClick={() => { void navigator.clipboard.writeText(onlineLink).then(() => toast.success('تم نسخ الرابط')); }}>نسخ</Button>
                  </div>
                  <p className="mt-2 text-[var(--cerami-muted)]">تصل طلبات قائمة QR المحلية إلى صفحة «طلبات QR الواردة» بانتظار قبولك — لا تدخل المطبخ تلقائياً. خارج ساعات العمل أو في أيام الإغلاق يُرفض الطلب. بدون «الرابط العام» تعمل الصفحة داخل شبكة المطعم فقط. الدفع نقداً عند الاستلام/التوصيل. أنشئ مناطق التوصيل من صفحة التوصيل.</p>
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-3">
                {[
                  ['waiter', 'تطبيق النادل المستقل', standaloneLinks.waiter],
                  ['kiosk', 'كشك الطلب الذاتي', standaloneLinks.kiosk],
                  ['payTable', 'الدفع الذاتي للطاولة', `${standaloneLinks.payTable}/<رمز-الطاولة>`],
                ].map(([key, label, link]) => (
                  <div key={key} className="rounded-lg border p-3 text-xs">
                    <div className="mb-1 font-semibold">{label}</div>
                    <div className="break-all font-mono" dir="ltr">{link || '…'}</div>
                    {link && !link.includes('<رمز') && (
                      <Button className="mt-2" size="sm" variant="secondary" onClick={() => { void navigator.clipboard.writeText(link).then(() => toast.success('تم نسخ الرابط')); }}>نسخ</Button>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-xs text-[var(--cerami-muted)]">بعد التفعيل، اطبع رمز QR لكل طاولة من صفحة «الطاولات والأقسام» — يظهر للضيف زر «طلب» في كل صنف ويصل الطلب للمطبخ مباشرة.</p>
            </div>
          </div>
          <div className="mt-4">
            <h4 className="mb-2 text-sm font-semibold">أنماط الخدمة المفعّلة</h4>
            <div className="grid grid-cols-2 gap-2">
              {([['enableDineIn', 'صالة'], ['enableTakeaway', 'سفري'], ['enableDelivery', 'توصيل'], ['enableCounter', 'كاونتر'], ['enablePickup', 'استلام'], ['enableDriveThru', 'درايف ثرو'], ['enableCurbside', 'تسليم للسيارة'], ['enableRoomService', 'خدمة الغرف'], ['enableCatering', 'مناسبات (Catering)'], ['enableQrOrder', 'طلب QR']] as const).map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm">
                  <input type="checkbox" checked={settings[k]} onChange={(e) => setSettings({ ...settings, [k]: e.target.checked })} />
                  {label}
                </label>
              ))}
            </div>
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-semibold flex items-center gap-2"><ChefHat size={16} /> محطات التحضير</h3>
            <Button size="sm" variant="primary" leadingIcon={<Plus size={13} />} onClick={() => setStationForm({ ...emptyStation, sortOrder: stations.length })}>محطة</Button>
          </div>
          <DataTable ariaLabel="محطات التحضير" columns={stationColumns} rows={stations} rowKey={(s) => s.id}
            emptyTitle="لا توجد محطات" emptyDescription="أضف محطات مثل: مطبخ ساخن، بار، حلويات" />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-3 flex items-center gap-2 font-semibold"><Clock3 size={16} /> ساعات العمل</h3>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="وقت الفتح"><input type="time" className={inputCls} value={settings.openTime} onChange={(e) => set('openTime', e.target.value)} /></FormField>
            <FormField label="وقت الإغلاق" hint="إن كان أقل من وقت الفتح فيُعتبر بعد منتصف الليل"><input type="time" className={inputCls} value={settings.closeTime} onChange={(e) => set('closeTime', e.target.value)} /></FormField>
          </div>
          <div className="mt-3">
            <div className="mb-1 text-sm font-semibold">أيام الإجازة الأسبوعية</div>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((label, d) => (
                <label key={d} className="flex items-center gap-1 rounded-lg border px-2 py-1 text-xs">
                  <input type="checkbox" checked={closedDays.includes(d)} onChange={() => toggleDay(d)} />{label}
                </label>
              ))}
            </div>
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="mb-3 flex items-center gap-2 font-semibold"><Receipt size={16} /> الإيصال</h3>
          <div className="space-y-3">
            <FormField label="طابعة تذاكر التغليف" hint="عنوان IP أو اسم طابعة النظام — الفارغ = طابعة الإيصالات (Pickup/Takeaway/Delivery/Catering…)"><input className={inputCls} value={settings.packingPrinter} onChange={(e) => set('packingPrinter', e.target.value)} /></FormField>
            <FormField label="طابعة قسيمة التوصيل" hint="تُطبع للتوصيل والمناسبات — الفارغ = طابعة الإيصالات"><input className={inputCls} value={settings.deliveryPrinter} onChange={(e) => set('deliveryPrinter', e.target.value)} /></FormField>
            <FormField label="رأس الإيصال" hint="سطر يظهر أعلى الإيصال (اختياري)"><input className={inputCls} value={settings.receiptHeader} onChange={(e) => set('receiptHeader', e.target.value)} /></FormField>
            <FormField label="تذييل الإيصال"><input className={inputCls} value={settings.receiptFooter} onChange={(e) => set('receiptFooter', e.target.value)} /></FormField>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><input type="checkbox" checked={settings.receiptShowTax} onChange={(e) => set('receiptShowTax', e.target.checked)} />إظهار الضريبة</label>
              <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><input type="checkbox" checked={settings.receiptShowServiceCharge} onChange={(e) => set('receiptShowServiceCharge', e.target.checked)} />إظهار رسوم الخدمة</label>
            </div>
          </div>
        </Card>

        <DiscountPolicyCard />

        <TaxRulesCard />

        <Card className="p-4">
          <h3 className="mb-1 flex items-center gap-2 font-semibold"><Coins size={16} /> ربط الحسابات المالية للمطعم</h3>
          <p className="mb-3 text-xs text-[var(--cerami-muted)]">
            اختر الأكواد من دليل الحسابات النشط. لا يجوز استخدام الحساب نفسه في تصنيفين مختلفين.
          </p>
          <datalist id="restaurant-finance-account-codes">
            {financeAccounts.map((account) => (
              <option key={account.id} value={account.code}>{account.code} - {account.name}</option>
            ))}
          </datalist>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="بادئة تكلفة البضاعة المباعة">
              <input className={inputCls} list="restaurant-finance-account-codes"
                value={financeMapping.cogsPrefix}
                onChange={(e) => setFinanceMapping((prev) => ({ ...prev, cogsPrefix: e.target.value }))} />
            </FormField>
            <FormField label="حساب العمالة">
              <input className={inputCls} list="restaurant-finance-account-codes"
                value={financeMapping.labor}
                onChange={(e) => setFinanceMapping((prev) => ({ ...prev, labor: e.target.value }))} />
            </FormField>
            <FormField label="حساب الإيجار">
              <input className={inputCls} list="restaurant-finance-account-codes"
                value={financeMapping.rent}
                onChange={(e) => setFinanceMapping((prev) => ({ ...prev, rent: e.target.value }))} />
            </FormField>
            <FormField label="حساب فرق النقدية">
              <input className={inputCls} list="restaurant-finance-account-codes"
                value={financeMapping.cashVariance}
                onChange={(e) => setFinanceMapping((prev) => ({ ...prev, cashVariance: e.target.value }))} />
            </FormField>
            <FormField label="حسابات المرافق (مفصولة بفاصلة)">
              <input className={inputCls}
                value={financeMapping.utilities.join(', ')}
                onChange={(e) => setFinanceMapping((prev) => ({ ...prev, utilities: e.target.value.split(',').map((code) => code.trim()).filter(Boolean) }))} />
            </FormField>
            <FormField label="حسابات الرسوم (مفصولة بفاصلة)">
              <input className={inputCls}
                value={financeMapping.fees.join(', ')}
                onChange={(e) => setFinanceMapping((prev) => ({ ...prev, fees: e.target.value.split(',').map((code) => code.trim()).filter(Boolean) }))} />
            </FormField>
            <FormField label="التسويق والصيانة والتوصيل (مفصولة بفاصلة)">
              <input className={inputCls}
                value={financeMapping.marketingDeliveryMaintenance.join(', ')}
                onChange={(e) => setFinanceMapping((prev) => ({ ...prev, marketingDeliveryMaintenance: e.target.value.split(',').map((code) => code.trim()).filter(Boolean) }))} />
            </FormField>
          </div>
          <div className="mt-3 flex justify-end">
            <Button variant="primary" loading={financeMappingBusy} onClick={saveFinanceMapping}>حفظ الربط المالي</Button>
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="mb-1 flex items-center gap-2 font-semibold"><Receipt size={16} /> قواعد توجيه الطباعة حسب نوع الطلب</h3>
          <p className="mb-3 text-xs text-[var(--cerami-muted)]">تذكرة المطبخ والإيصال تُطبعان دائماً. فعّل أو عطّل تذكرة التغليف وقسيمة التوصيل لكل نوع (تُحفظ فوراً). الطابعة: {settings.packingPrinter || 'طابعة الإيصالات'} للتغليف، و{settings.deliveryPrinter || 'طابعة الإيصالات'} للتوصيل.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-right text-xs text-[var(--cerami-muted)]"><th className="p-1.5">نوع الطلب</th><th>المطبخ</th><th>التغليف</th><th>التوصيل</th><th>الإيصال</th></tr></thead>
              <tbody>
                {ALL_SERVICE_MODES.map((mode) => (
                  <tr key={mode} className="border-t">
                    <td className="p-1.5 font-semibold">{SERVICE_MODE_LABELS[mode]}</td>
                    <td className="text-center">✓</td>
                    {(['PACKING', 'DELIVERY'] as const).map((ch) => (
                      <td key={ch} className="text-center">
                        <input type="checkbox" aria-label={`${SERVICE_MODE_LABELS[mode]} — ${ch === 'PACKING' ? 'التغليف' : 'التوصيل'}`}
                          checked={channelEnabled(mode, ch, routing)} onChange={(e) => saveRouting(mode, ch, e.target.checked)} />
                      </td>
                    ))}
                    <td className="text-center">{ORDER_TYPE_PROFILES[mode].printChannels.includes('RECEIPT') ? '✓' : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="mb-3 flex items-center gap-2 font-semibold"><Settings size={16} /> الطباعة الحرارية (ESC/POS) والفوترة الإلكترونية</h3>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <FormField label="عرض الورق">
                <select className={inputCls} value={printTaxCfg.paperWidth} onChange={(e) => savePrintTax({ paperWidth: e.target.value as '80mm' | '58mm' })}>
                  <option value="80mm">80mm (قياسي)</option>
                  <option value="58mm">58mm (مصغر)</option>
                </select>
              </FormField>
              <FormField label="النظام الضريبي / الدولة">
                <select className={inputCls} value={printTaxCfg.taxCountry} onChange={(e) => savePrintTax({ taxCountry: e.target.value as 'SA' | 'EG' | 'AE' | 'GENERIC' })}>
                  <option value="SA">السعودية (ZATCA)</option>
                  <option value="EG">مصر (ETA)</option>
                  <option value="AE">الإمارات (FTA)</option>
                  <option value="GENERIC">عام</option>
                </select>
              </FormField>
            </div>
            <FormField label="الرقم الضريبي (VAT Number)"><input className={inputCls} placeholder="300000000000003" value={printTaxCfg.vatNumber} onChange={(e) => savePrintTax({ vatNumber: e.target.value })} /></FormField>
            <FormField label="رابط / مسار الشعار (Logo)"><input className={inputCls} placeholder="/logo.png" value={printTaxCfg.logoUrl} onChange={(e) => savePrintTax({ logoUrl: e.target.value })} /></FormField>
            <div className="grid grid-cols-3 gap-2">
              <label className="flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs"><input type="checkbox" checked={printTaxCfg.autoCut} onChange={(e) => savePrintTax({ autoCut: e.target.checked })} />قطع الورق تلقائياً</label>
              <label className="flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs"><input type="checkbox" checked={printTaxCfg.openDrawer} onChange={(e) => savePrintTax({ openDrawer: e.target.checked })} />فتح الدرج تلقائياً</label>
              <label className="flex items-center gap-2 rounded-lg border px-2 py-1.5 text-xs"><input type="checkbox" checked={printTaxCfg.zatcaQr} onChange={(e) => savePrintTax({ zatcaQr: e.target.checked })} />رمز QR الضريبي</label>
            </div>
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="mb-3 flex items-center gap-2 font-semibold"><Coins size={16} /> الإكرامية والتقريب</h3>
          <div className="space-y-3">
            <label className="flex items-center gap-2 rounded-lg border px-3 py-2 text-sm"><input type="checkbox" checked={settings.tipsEnabled} onChange={(e) => set('tipsEnabled', e.target.checked)} />تفعيل الإكرامية عند الدفع</label>
            <FormField label="عمولة النادل (% من صافي الطلب — 0 = معطّلة)"><input type="number" min={0} max={100} step="0.1" className={inputCls} value={settings.waiterCommissionPct} onChange={(e) => set('waiterCommissionPct', Number(e.target.value))} /></FormField>
            <FormField label="نسب الإكرامية المقترحة %" hint="أرقام مفصولة بفاصلة، مثل: 5,10,15">
              <input className={inputCls} disabled={!settings.tipsEnabled} value={settings.tipPresets} onChange={(e) => set('tipPresets', e.target.value)} />
            </FormField>
            <FormField label="تقريب إجمالي الفاتورة">
              <select className={inputCls} value={settings.roundingMode} onChange={(e) => set('roundingMode', e.target.value as RestaurantRoundingMode)}>
                <option value="NONE">بدون تقريب</option>
                <option value="HALF">لأقرب 0.5</option>
                <option value="ONE">لأقرب 1</option>
              </select>
            </FormField>
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="mb-3 flex items-center gap-2 font-semibold"><CalendarDays size={16} /> سياسة الحجوزات</h3>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="مدة الاحتفاظ بالطاولة (دقيقة)" hint="بعدها يُعتبر الضيف لم يحضر"><input type="number" min={0} max={240} className={inputCls} value={settings.reservationHoldMinutes} onChange={(e) => set('reservationHoldMinutes', Number(e.target.value))} /></FormField>
            <FormField label="أقصى عدد أفراد للحجز"><input type="number" min={1} className={inputCls} value={settings.reservationMaxPartySize} onChange={(e) => set('reservationMaxPartySize', Number(e.target.value))} /></FormField>
            <FormField label="أقصى مدة حجز مسبق (يوم)"><input type="number" min={0} max={365} className={inputCls} value={settings.reservationAdvanceDays} onChange={(e) => set('reservationAdvanceDays', Number(e.target.value))} /></FormField>
          </div>
        </Card>

        <Card className="p-4 lg:col-span-2">
          <h3 className="mb-3 flex items-center gap-2 font-semibold"><Gift size={16} /> قواعد الولاء</h3>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <FormField label="نقاط لكل وحدة عملة"><input type="number" min={0} step="0.1" className={inputCls} value={settings.loyaltyPointsPerCurrency} onChange={(e) => set('loyaltyPointsPerCurrency', Number(e.target.value))} /></FormField>
            <FormField label="قيمة النقطة عند الاستبدال"><input type="number" min={0} step="0.01" className={inputCls} value={settings.loyaltyRedeemValue} onChange={(e) => set('loyaltyRedeemValue', Number(e.target.value))} /></FormField>
            <FormField label="صلاحية النقاط (يوم)" hint="0 = بلا انتهاء، تُحتسب من آخر نشاط"><input type="number" min={0} className={inputCls} value={settings.loyaltyExpiryDays} onChange={(e) => set('loyaltyExpiryDays', Number(e.target.value))} /></FormField>
            <FormField label="حد المستوى الفضي (نقطة)"><input type="number" min={0} className={inputCls} value={settings.loyaltySilverAt} onChange={(e) => set('loyaltySilverAt', Number(e.target.value))} /></FormField>
            <FormField label="حد المستوى الذهبي (نقطة)"><input type="number" min={0} className={inputCls} value={settings.loyaltyGoldAt} onChange={(e) => set('loyaltyGoldAt', Number(e.target.value))} /></FormField>
          </div>
        </Card>

        <Card className="p-4">
          <h3 className="mb-3 flex items-center gap-2 font-semibold"><ShieldAlert size={16} /> إعدادات متقدمة</h3>
          <div className="space-y-2">
            <Button
              variant="secondary"
              className="w-full justify-start"
              leadingIcon={<ExternalLink size={14} />}
              onClick={() => navigate('/restaurant/settings/stock-policy')}
            >
              سياسة نقص المخزون
            </Button>
            <p className="text-xs text-muted">
              تحديد كيفية تعامل النظام عند نقص مكونات الوصفات (تحذير، منع، أو تجاوز بموافقة المدير)
            </p>
          </div>
        </Card>
      </div>

      <ConfirmModal
        open={applyDefaultsConfirm}
        title="تطبيق إعدادات النموذج"
        message={`سيتم ضبط أنماط الخدمة على «${selectedModel?.name.ar ?? ''}» وتفعيل موديولاته المقترحة. الموديولات الأخرى لن تُعطَّل، ويمكنك تعديل أي إعداد لاحقاً.`}
        confirmLabel="تطبيق"
        onConfirm={applyModelDefaults}
        onClose={() => setApplyDefaultsConfirm(false)}
      />

      <ConfirmModal open={!!deleteTarget} title="حذف المحطة" message={`حذف المحطة «${deleteTarget?.name ?? ''}»؟ (الأصناف ستعود للافتراضي)`}
        confirmLabel="حذف" onConfirm={confirmDelete} onClose={() => setDeleteTarget(null)} />

      <Modal open={!!stationForm} onClose={() => setStationForm(null)} title={stationForm?.id ? 'تعديل محطة' : 'محطة جديدة'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setStationForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveStation}>حفظ</Button></>}>
        {stationForm && (
          <div className="space-y-3">
            <FormField label="اسم المحطة" required><input className="w-full rounded-lg border px-2 py-1.5" value={stationForm.name} onChange={(e) => setStationForm({ ...stationForm, name: e.target.value })} placeholder="مطبخ ساخن، بار، حلويات…" /></FormField>
            <FormField label="وجهة الطباعة" hint="اسم طابعة النظام أو عنوان IP مثل 192.168.1.50:9100. إن تُركت فارغة تُطبع تذاكر المحطة على الطابعة الحرارية الافتراضية."><input className="w-full rounded-lg border px-2 py-1.5" value={stationForm.printerTarget} onChange={(e) => setStationForm({ ...stationForm, printerTarget: e.target.value })} /></FormField>
            <FormField label="الترتيب"><input type="number" className="w-full rounded-lg border px-2 py-1.5" value={stationForm.sortOrder} onChange={(e) => setStationForm({ ...stationForm, sortOrder: Number(e.target.value) })} /></FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};
