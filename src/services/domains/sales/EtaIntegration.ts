import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { AuditService } from '../security/AuditService';
import { decryptSecret, encryptSecret } from '../restaurant/secretBox';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { EtaElectronicInvoiceProvider, type ElectronicInvoiceProvider, type EtaInvoiceDocumentBuilder } from './ElectronicInvoiceService';
import { EtaInvoiceBuilder, type EtaIssuerConfig } from './EtaDocumentBuilder';

export const ETA_CONFIG_KEY = 'etaConfig';
export const ETA_PREPROD_URL = 'https://api.preprod.invoicing.eta.gov.eg';
export const ETA_PROD_URL = 'https://api.invoicing.eta.gov.eg';

/** Persisted ETA connection settings (system_settings.etaConfig, JSON). */
export interface EtaConfig {
  environment: 'preprod' | 'prod';
  clientId: string;
  clientSecret: string;
  issuer: EtaIssuerConfig;
}

export interface EtaIntegration {
  providerFactory?: () => ElectronicInvoiceProvider;
  documentBuilder?: EtaInvoiceDocumentBuilder;
  /** Human-readable reasons the integration is not ready; empty when ready. */
  missing: string[];
}

export type EtaSigner = (document: unknown) => Promise<unknown>;

export function loadEtaConfig(): Partial<EtaConfig> | null {
  try {
    const raw = DatabaseManager.getInstance().query<{ value: string }>(
      'SELECT value FROM system_settings WHERE key = ?', [ETA_CONFIG_KEY],
    )[0]?.value;
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

/** The signer lives in the desktop bridge (certificate/USB token never reaches the renderer). */
function bridgeSigner(): EtaSigner | undefined {
  const fn = typeof window !== 'undefined' ? (window as any).ceramisys?.eta?.sign : undefined;
  return typeof fn === 'function' ? (doc) => fn(doc) : undefined;
}

export function createEtaIntegration(
  config: Partial<EtaConfig> | null = loadEtaConfig(),
  signer: EtaSigner | undefined = bridgeSigner(),
  fetcher?: typeof fetch,
): EtaIntegration {
  const missing: string[] = [];
  const issuer = config?.issuer;
  if (!issuer?.taxpayerId) missing.push('بيانات المُصدر (الرقم الضريبي والعنوان وكود النشاط)');
  if (!config?.clientId || !config?.clientSecret) missing.push('بيانات اعتماد واجهة ETA (client id / secret)');
  if (!signer) missing.push('موقّع المستندات بالشهادة المعتمدة (غير متاح في هذه البيئة)');

  const documentBuilder = issuer?.taxpayerId ? new EtaInvoiceBuilder(issuer) : undefined;
  const canConnect = Boolean(config?.clientId && config?.clientSecret && signer && issuer?.taxpayerId);
  const providerFactory = canConnect
    ? () => new EtaElectronicInvoiceProvider(
      {
        baseUrl: config!.environment === 'prod' ? ETA_PROD_URL : ETA_PREPROD_URL,
        clientId: config!.clientId!, clientSecret: () => decryptSecret(config!.clientSecret!), taxpayerId: issuer!.taxpayerId,
      },
      signer!,
      fetcher,
    )
    : undefined;
  return { providerFactory, documentBuilder, missing };
}

/** Settings form values. `clientSecret` blank on save = keep the stored secret. */
export interface EtaSettingsForm {
  environment: 'preprod' | 'prod';
  clientId: string;
  clientSecret: string;
  issuer: EtaIssuerConfig;
}

export const DEFAULT_ETA_ISSUER: EtaIssuerConfig = {
  taxpayerId: '', name: '', type: 'B', branchId: '0', governate: '', regionCity: '', street: '',
  buildingNumber: '', activityCode: '', itemType: 'EGS', itemCodePrefix: '', unitType: 'MTK',
  vatRate: 14, vatSubType: 'V009',
};

/** Config for the form; the secret is never returned, only whether one is stored. */
export function getEtaSettingsForForm(): Omit<EtaSettingsForm, 'clientSecret'> & { hasSecret: boolean } {
  PermissionService.require(AuthService.requireAuth(), 'electronic_invoices.view');
  const c = loadEtaConfig();
  return {
    environment: c?.environment === 'prod' ? 'prod' : 'preprod',
    clientId: c?.clientId || '',
    hasSecret: Boolean(c?.clientSecret),
    issuer: { ...DEFAULT_ETA_ISSUER, ...(c?.issuer || {}) },
  };
}

export function validateEtaSettings(form: EtaSettingsForm, hasStoredSecret: boolean): string[] {
  const p: string[] = [];
  const i = form.issuer;
  if (!/^\d{9}$/.test(i.taxpayerId.trim())) p.push('الرقم الضريبي يجب أن يكون 9 أرقام');
  for (const [v, l] of [[i.name, 'اسم المُصدر'], [i.governate, 'المحافظة'], [i.regionCity, 'المدينة'], [i.street, 'الشارع'],
    [i.buildingNumber, 'رقم المبنى'], [i.branchId, 'كود الفرع'], [i.unitType, 'كود الوحدة'], [i.vatSubType, 'نوع الضريبة الفرعي']] as const) {
    if (!String(v).trim()) p.push(`${l} مطلوب`);
  }
  if (!/^\d{4}$/.test(i.activityCode.trim())) p.push('كود النشاط يجب أن يكون 4 أرقام (ISIC4)');
  if (!Number.isFinite(i.vatRate) || i.vatRate < 0 || i.vatRate > 100) p.push('نسبة الضريبة غير صالحة');
  if (!form.clientId.trim()) p.push('client id مطلوب');
  if (!form.clientSecret.trim() && !hasStoredSecret) p.push('client secret مطلوب');
  return p;
}

export async function saveEtaSettings(form: EtaSettingsForm): Promise<void> {
  const actor = AuthService.requireAuth();
  PermissionService.require(actor, 'ui.settings.hub.update');
  const existing = loadEtaConfig();
  const problems = validateEtaSettings(form, Boolean(existing?.clientSecret));
  if (problems.length) throw new Error(problems.join('؛ '));
  const secret = form.clientSecret.trim()
    ? await encryptSecret(form.clientSecret.trim())
    : existing!.clientSecret!;
  const config: EtaConfig = {
    environment: form.environment,
    clientId: form.clientId.trim(),
    clientSecret: secret,
    issuer: { ...form.issuer, taxpayerId: form.issuer.taxpayerId.trim(), activityCode: form.issuer.activityCode.trim() },
  };
  DatabaseManager.getInstance().run(
    'INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [ETA_CONFIG_KEY, JSON.stringify(config)],
  );
  new AuditService().log({
    userId: actor.id, userName: actor.fullName, action: 'تحديث إعدادات ETA', module: 'SYSTEM',
    newValues: JSON.stringify({ environment: config.environment, taxpayerId: config.issuer.taxpayerId, clientId: config.clientId, secretChanged: Boolean(form.clientSecret.trim()) }),
  });
}

/** Target object for the Host-side operation `eta.saveEtaSettings`. */
export const etaSettingsWriter = { save: saveEtaSettings };
