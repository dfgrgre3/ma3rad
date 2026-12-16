import './integration.setup.ts';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { SettingsService } from '../src/services/domains/config/SettingsService.ts';
import { BusinessProfileService } from '../src/services/domains/config/BusinessProfileService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ConfigurationVersionService } from '../src/services/domains/config/ConfigurationVersionService.ts';
import {
  BUSINESS_MODULES,
  BUSINESS_PROFILES,
  BUSINESS_ACTIVITY_CATALOG,
  BUSINESS_ACTIVITY_FAMILY_OPTIONS,
  BUSINESS_TYPES,
  getActivityModuleIds,
  getBusinessModuleForPath,
  getBusinessProfile,
  getBusinessProfileCapabilities,
  getDefaultBusinessConfiguration,
  getManagedBusinessPaths,
  getProfileModuleIds,
  parseBusinessConfiguration,
  parseEnabledModules,
  serializeBusinessConfiguration,
} from '../src/config/businessProfiles.ts';
import { NAV_GROUPS } from '../src/config/navigation.tsx';
import {
  resolveBusinessTerm,
  validateBusinessTermOverrides,
} from '../src/config/businessTerminology.ts';
import { NavigationService } from '../src/services/domains/config/NavigationService.ts';
import { MANUFACTURING_TYPE_PROFILES, getManufacturingTypeProfile } from '../src/config/manufacturingTypes.ts';
import { TerminologyService } from '../src/services/domains/config/TerminologyService.ts';
import { validateModuleSelection } from '../src/config/moduleRegistry.ts';
import {
  shouldShowFirstRunSetup,
  BYPASS_FIRST_RUN_ACTIVATION,
  BYPASS_FIRST_RUN_SETUP,
  OPEN_ALL_PAGES,
} from '../src/config/setupLifecycle.ts';

test('manufacturing type profiles cover discrete, process, batch and engineer-to-order models', () => {
  assert.equal(MANUFACTURING_TYPE_PROFILES.length, 6);
  assert.equal(getManufacturingTypeProfile('ASSEMBLY')?.requiresSerialTraceability, true);
  assert.equal(getManufacturingTypeProfile('PROCESS')?.requiresRecipe, true);
  assert.equal(getManufacturingTypeProfile('ENGINEER_TO_ORDER')?.requiresSerialTraceability, true);
});

test('custom business profiles start with every ERP module enabled', () => {
  // The restaurant module is activity-specific and only ships with the restaurant activity.
  assert.deepEqual(
    getProfileModuleIds('custom'),
    BUSINESS_MODULES.map((module) => module.id).filter((id) => id !== 'restaurant'),
  );
});

test('first-run setup is limited to genuinely unconfigured databases', () => {
  assert.equal(shouldShowFirstRunSetup({
    completed: false,
    hasBusinessData: false,
    hasLegacyConfiguration: false,
  }), true);
  assert.equal(shouldShowFirstRunSetup({
    completed: true,
    hasBusinessData: false,
    hasLegacyConfiguration: false,
  }), false);
  assert.equal(shouldShowFirstRunSetup({
    completed: false,
    hasBusinessData: true,
    hasLegacyConfiguration: false,
  }), false);
  assert.equal(shouldShowFirstRunSetup({
    completed: false,
    hasBusinessData: false,
    hasLegacyConfiguration: true,
  }), false);
});

test('activation bypass is disabled unless a local build flavor is injected', () => {
  assert.equal(BYPASS_FIRST_RUN_ACTIVATION, false);
  assert.equal(BYPASS_FIRST_RUN_SETUP, false);
  assert.equal(OPEN_ALL_PAGES, false);
});

test('all catalog activities resolve to validated shared profile templates', () => {
  assert.equal(BUSINESS_PROFILES.length, 5);
  assert.equal(BUSINESS_ACTIVITY_CATALOG.length, 5);
  assert.equal(new Set(BUSINESS_ACTIVITY_CATALOG.map((activity) => activity.id)).size, BUSINESS_ACTIVITY_CATALOG.length);
  assert.equal(new Set(BUSINESS_TYPES.map((activity) => activity.id)).size, BUSINESS_TYPES.length);
  assert.equal(BUSINESS_ACTIVITY_FAMILY_OPTIONS.length, 4);
  assert.deepEqual(
    Object.fromEntries(BUSINESS_ACTIVITY_FAMILY_OPTIONS.map((family) => [
      family.id,
      BUSINESS_ACTIVITY_CATALOG.filter((activity) => activity.familyId === family.id).length,
    ])),
    {
      retail: 2,
      manufacturing: 1,
      professional_services: 1,
      food_service: 1,
    },
  );
  for (const activity of BUSINESS_ACTIVITY_CATALOG) {
    const profile = getBusinessProfile(activity.id);
    assert.equal(profile.id, activity.id);
    assert.equal(profile.familyId, activity.familyId);
    assert.ok(profile.name.ar.trim());
    assert.ok(profile.name.en.trim());
    assert.ok(profile.description.ar.trim());
    assert.ok(profile.description.en.trim());
    assert.equal(profile.configuration.units.length > 0, true);
    assert.equal(
      profile.modules.enabledByDefault.length + profile.modules.optional.length,
      BUSINESS_MODULES.length,
    );
    assert.equal(profile.support.profileDefaults, 'implemented');
    assert.deepEqual(
      validateModuleSelection(getProfileModuleIds(activity.id), {
        trackInventory: profile.configuration.trackInventory,
      }).errors,
      [],
    );
  }
  for (const profile of BUSINESS_PROFILES) {
    assert.equal(BUSINESS_TYPES.some((type) => type.id === profile.id), true);
    assert.ok(profile.name.ar.trim());
    assert.ok(profile.name.en.trim());
    assert.ok(profile.description.ar.trim());
    assert.ok(profile.description.en.trim());
    assert.equal(profile.configuration.units.length > 0, true);
    for (const values of [
      profile.configuration.units,
      profile.configuration.customUnits,
      profile.configuration.productAttributes,
    ]) {
      const normalized = values.map((value) => value.trim().toLocaleLowerCase());
      assert.equal(normalized.every(Boolean), true, `${profile.id} contains an empty configuration value`);
      assert.equal(new Set(normalized).size, normalized.length, `${profile.id} contains duplicate configuration values`);
    }
    assert.equal(
      profile.modules.enabledByDefault.length + profile.modules.optional.length,
      BUSINESS_MODULES.length,
    );
    assert.equal(profile.support.profileDefaults, 'implemented');
    assert.deepEqual(
      validateModuleSelection(getProfileModuleIds(profile.id), {
        trackInventory: profile.configuration.trackInventory,
      }).errors,
      [],
    );
  }
});

test('business activity capability summaries distinguish configured profiles from implemented workflows', () => {
  for (const profile of BUSINESS_PROFILES) {
    const capabilities = getBusinessProfileCapabilities(profile.id);
    assert.deepEqual(capabilities.map((item) => item.id), [
      'profileDefaults', 'industrySpecificWorkflows', 'industrySpecificReports',
      'industrySpecificDocumentTemplates', 'typedCustomFieldStorage',
    ]);
    assert.equal(capabilities[0].status, 'implemented');
    if (profile.id === 'ceramics') {
      assert.equal(capabilities[2].status, 'implemented', `${profile.id} reports`);
      assert.equal(capabilities[3].status, 'implemented', `${profile.id} templates`);
    } else {
      // Reports/templates ship per profile now; the summary must mirror what each profile declares.
      const expected = (raw: unknown) => (raw === true || raw === 'implemented' || String(raw).startsWith('implemented-')
        ? 'implemented' : String(raw).includes('partially-implemented') ? 'partial' : 'not-implemented');
      assert.equal(capabilities[2].status, expected(profile.support.industrySpecificReports), `${profile.id} reports`);
      assert.equal(capabilities[3].status, expected(profile.support.industrySpecificDocumentTemplates), `${profile.id} templates`);
    }
  }
  assert.equal(getBusinessProfileCapabilities('custom')[1].status, 'not-implemented');
  assert.equal(getBusinessProfileCapabilities('manufacturing')[1].status, 'partial');
});

test('industry profiles provide useful item attributes where their catalog needs them', () => {
  const profilesWithAttributes = [
    'ceramics',
    'showroom',
    'manufacturing',
    'restaurant',
  ];

  for (const profileId of profilesWithAttributes) {
    assert.ok(
      getDefaultBusinessConfiguration(profileId).productAttributes.length > 0,
      `${profileId} should provide useful default attributes`,
    );
  }
});

test('JSON module defaults preserve the prior profile module selections', () => {
  assert.deepEqual(getProfileModuleIds('restaurant'), [
    'restaurant', 'restaurant_reservations', 'restaurant_delivery', 'restaurant_delivery_dispatch',
    'restaurant_crm', 'restaurant_loyalty', 'restaurant_coupons',
    'restaurant_feedback', 'sales', 'inventory', 'customers', 'finance', 'operations', 'reports', 'manufacturing',
  ]);
  assert.deepEqual(getProfileModuleIds('manufacturing'), [
    'inventory', 'purchasing', 'finance', 'operations', 'reports', 'approvals', 'documents', 'hr', 'manufacturing',
  ]);
});

test('enabled module settings preserve an intentionally empty selection', () => {
  assert.deepEqual(parseEnabledModules('[]', 'custom'), []);
  assert.deepEqual(parseEnabledModules('["sales","not-a-module"]', 'custom'), ['sales']);
});

test('all business navigation entries are controlled by a configurable module', () => {
  const unassignedPaths = NAV_GROUPS
    .filter((group) => group.id !== 'dashboard' && group.id !== 'system')
    .flatMap((group) => group.items)
    .map((item) => item.to)
    .filter((path) => !getBusinessModuleForPath(path));

  assert.deepEqual(unassignedPaths, []);
});

test('business templates retain ceramic defaults and provide retail and service capabilities', () => {
  assert.deepEqual(getDefaultBusinessConfiguration('ceramics').units, ['M2', 'BOX', 'PIECE']);
  assert.equal(getDefaultBusinessConfiguration('showroom').trackInventory, true);
  assert.equal(getDefaultBusinessConfiguration('restaurant').businessModel, 'mixed');
  assert.equal(getDefaultBusinessConfiguration('custom').units.includes('SERVICE'), true);
  assert.equal('appointmentsEnabled' in getDefaultBusinessConfiguration('custom'), false);
});

test('additional industry profiles configure suitable defaults using available modules', () => {
  assert.equal(getDefaultBusinessConfiguration('manufacturing').trackInventory, true);
  assert.equal(getProfileModuleIds('manufacturing').includes('inventory'), true);
  assert.equal(getDefaultBusinessConfiguration('restaurant').trackInventory, true);
  assert.equal(getProfileModuleIds('restaurant').includes('restaurant'), true);
  assert.equal(getProfileModuleIds('restaurant').includes('customers'), true);
  assert.equal(getDefaultBusinessConfiguration('restaurant').units.includes('KG'), true);
});

test('secondary activities merge only their supported defaults and modules', () => {
  const combined = getDefaultBusinessConfiguration('ceramics', ['restaurant']);
  assert.equal(combined.businessModel, 'mixed');
  assert.equal(combined.trackInventory, true);
  assert.equal(combined.units.includes('KG'), true);
  assert.deepEqual(combined.additionalActivityIds, ['restaurant']);

  const modules = getActivityModuleIds('ceramics', ['restaurant']);
  assert.equal(modules.includes('inventory'), true);
  assert.equal(modules.includes('restaurant'), true);
  assert.deepEqual(
    parseBusinessConfiguration(JSON.stringify({
      ...getDefaultBusinessConfiguration('ceramics'),
      additionalActivityIds: ['restaurant', 'not-an-activity', 'ceramics'],
    }), 'ceramics').additionalActivityIds,
    ['restaurant'],
  );
});

test('business customizations restore from saved settings and ignore malformed values', () => {
  const restored = parseBusinessConfiguration(JSON.stringify({
    businessModel: 'mixed',
    trackInventory: false,
    units: ['KG', 'NOT_A_UNIT', 'KG'],
    customUnits: ['صندوق'],
    productAttributes: ['اللون'],
    variantsEnabled: true,
  }), 'custom');
  assert.equal(restored.trackInventory, false);
  assert.equal(restored.businessModel, 'mixed');
  assert.deepEqual(restored.units, ['KG']);
  assert.deepEqual(restored.customUnits, ['صندوق']);
  assert.equal('variantsEnabled' in restored, false);
  assert.equal(parseBusinessConfiguration('{', 'ceramics').trackInventory, true);
});

test('saved activity configurations are versioned and legacy flat settings remain readable', () => {
  const configuration = getDefaultBusinessConfiguration('showroom');
  const serialized = serializeBusinessConfiguration(configuration);
  assert.equal(JSON.parse(serialized).schemaVersion, 1);
  assert.deepEqual(parseBusinessConfiguration(serialized, 'showroom'), configuration);
  assert.deepEqual(
    parseBusinessConfiguration(JSON.stringify(configuration), 'showroom'),
    configuration,
  );
  assert.throws(
    () => parseBusinessConfiguration('{"schemaVersion":2}', 'showroom'),
    /إصدار إعدادات النشاط غير مدعوم/,
  );
  assert.throws(
    () => serializeBusinessConfiguration({ ...configuration, trackInventory: 'yes' } as never),
    /إعدادات النشاط غير صالحة/,
  );
});

test('nested paths resolve to their configured module for direct-route gating', () => {
  assert.equal(getBusinessModuleForPath('/products/123'), 'inventory');
  assert.equal(getBusinessModuleForPath('/sales/analytics'), 'sales');
  assert.equal(getBusinessModuleForPath('/admin'), undefined);
});

test('profile attribute names become real attributes exactly once', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  const names = ['اختبار اللون ١', 'اختبار المقاس ١'];

  const first = BusinessProfileService.ensureProfileAttributes(names);
  assert.deepEqual(first.created, names);
  assert.deepEqual(first.existing, []);

  // Re-applying the same profile must not duplicate fields.
  const second = BusinessProfileService.ensureProfileAttributes(names);
  assert.deepEqual(second.created, []);
  assert.deepEqual(second.existing, names);

  const rows = manager.query<{ id: string; code: string }>(
    `SELECT id, code FROM attributes WHERE name IN (?, ?)`,
    names
  );
  assert.equal(rows.length, 2);
  assert.equal(new Set(rows.map((row) => row.code)).size, 2);
  // Names created by another profile (or by the user) are untouched.
  manager.run(
    `INSERT OR REPLACE INTO attributes (id, code, name, data_type, is_filterable, sort_order)
     VALUES ('attr_keep_manual', 'attr_keep_manual', 'خاصية يدوية', 'TEXT', 1, 99)`
  );
  BusinessProfileService.ensureProfileAttributes(names);
  assert.equal(manager.query(`SELECT id FROM attributes WHERE id = 'attr_keep_manual'`).length, 1);
});

test('saved business profile attributes are materialized on demand', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
    'businessType',
    'restaurant',
  ]);
  manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
    'businessProfileConfig',
    JSON.stringify({
      ...getDefaultBusinessConfiguration('restaurant'),
      productAttributes: ['اختبار الخامة ١', 'اختبار الموديل ١'],
    }),
  ]);

  const result = BusinessProfileService.applyFromSettings();
  // The restaurant profile's own typed fields are created alongside the saved custom names.
  assert.deepEqual(
    result.created.filter((name) => name.startsWith('اختبار')),
    ['اختبار الخامة ١', 'اختبار الموديل ١'],
  );
  const stored = manager.query<{ name: string }>(
    `SELECT name FROM attributes WHERE name IN ('اختبار الخامة ١', 'اختبار الموديل ١') ORDER BY name`
  );
  assert.equal(stored.length, 2);
});

test('industry profiles materialize typed product fields and selection options', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  const profiles = [
    { type: 'restaurant', code: 'MEAL_TYPE', dataType: 'SELECT', optionCount: 6 },
    { type: 'ceramics', code: 'TILE_GRADE', dataType: 'SELECT', optionCount: 4 },
    { type: 'restaurant', code: 'PREP_TIME', dataType: 'NUMBER', unit: 'دقيقة' },
  ] as const;

  BusinessProfileService.ensureProfileAttributes(['مقاس الملابس']);
  for (const profile of profiles) {
    const configuration = getDefaultBusinessConfiguration(profile.type);
    manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
      'businessType',
      profile.type,
    ]);
    manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
      'businessProfileConfig',
      serializeBusinessConfiguration(configuration),
    ]);
    BusinessProfileService.applyFromSettings();

    const attribute = manager.query<{ id: string; dataType: string; unit: string | null }>(
      'SELECT id, data_type AS dataType, unit FROM attributes WHERE code = ?',
      [profile.code],
    )[0];
    assert.ok(attribute, `${profile.type} should create its declared profile field`);
    assert.equal(attribute.dataType, profile.dataType);
    if ('unit' in profile) assert.equal(attribute.unit, profile.unit);
    if ('optionCount' in profile) {
      assert.equal(
        manager.query('SELECT id FROM attribute_options WHERE attribute_id = ?', [attribute.id]).length,
        profile.optionCount,
      );
    }

    const repeated = BusinessProfileService.applyFromSettings();
    assert.equal(repeated.created.includes(
      getBusinessProfile(profile.type).configuration.productAttributeDefinitions?.[0]?.name || '',
    ), false);
  }
});

test('profile defaults do not rewrite manually configured product attributes', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  manager.run(
    `INSERT INTO attributes (id, code, name, data_type, is_filterable, sort_order)
     VALUES (?, ?, ?, 'TEXT', 1, 0)`,
    ['attr_manual_profile', 'MANUAL_PROFILE_FIELD', 'حقل النشاط المخصص'],
  );

  const result = BusinessProfileService.ensureProfileAttributeDefinitions([{
    code: 'MANAGED_PROFILE_FIELD',
    name: 'حقل النشاط المخصص',
    dataType: 'SELECT',
    options: ['اختيار'],
  }]);

  assert.deepEqual(result, { created: [], existing: ['حقل النشاط المخصص'] });
  const stored = manager.query<{ code: string; dataType: string }>(
    'SELECT code, data_type AS dataType FROM attributes WHERE id = ?',
    ['attr_manual_profile'],
  )[0];
  assert.deepEqual(stored, { code: 'MANUAL_PROFILE_FIELD', dataType: 'TEXT' });
  assert.equal(
    manager.query('SELECT id FROM attribute_options WHERE attribute_id = ?', ['attr_manual_profile']).length,
    0,
  );
});

test('business configuration is restored from SQLite settings', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  const config = getDefaultBusinessConfiguration('restaurant');
  manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
    'businessProfileConfig',
    JSON.stringify(config),
  ]);
  const restored = parseBusinessConfiguration(SettingsService.getValue('businessProfileConfig'), 'restaurant');
  assert.equal(restored.businessType, 'restaurant');
  assert.equal(restored.trackInventory, true);
  assert.deepEqual(restored.units, config.units);
});

test('business terminology resolves Arabic organization overrides before profile defaults', () => {
  const key = 'entities.products.plural';
  assert.equal(resolveBusinessTerm(key, {
    businessType: 'ceramics',
    language: 'ar',
  }), 'البلاط والسيراميك');
  assert.equal(resolveBusinessTerm(key, {
    businessType: 'restaurant',
    language: 'ar',
  }), 'أصناف المنيو');
  assert.equal(resolveBusinessTerm(key, {
    businessType: 'removed_activity',
    language: 'ar',
  }), 'المنتجات');
  assert.equal(resolveBusinessTerm(key, {
    businessType: 'ceramics',
    language: 'ar',
    overrides: { ar: { [key]: 'مواد' } },
  }), 'مواد');
  assert.equal(resolveBusinessTerm('entities.customers.plural', {
    businessType: 'ceramics',
    language: 'ar',
  }), 'العملاء والمهندسون');
});

test('business terminology rejects unknown keys, malformed values, and duplicate labels', () => {
  assert.throws(() => validateBusinessTermOverrides({ ar: { 'tables.products': 'مواد' } }), /مفتاح مصطلح غير مسموح/);
  assert.throws(() => validateBusinessTermOverrides({ ar: { 'entities.products.plural': 12 } }), /يجب أن تكون نصًا/);
  assert.throws(() => validateBusinessTermOverrides({
    ar: {
      'entities.products.plural': 'العملاء',
      'entities.customers.plural': 'العملاء',
    },
  }), /مكرر/);
  assert.deepEqual(validateBusinessTermOverrides({
    ar: { 'entities.products.plural': '   ' },
  }), { ar: {} });
  assert.deepEqual(validateBusinessTermOverrides({
    en: { 'entities.products.plural': 'Products' },
  }), {});
});

test('terminology settings drive navigation labels and retain explicit navigation overrides', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  const keys = ['businessType', 'businessTerminologyOverrides', 'nav.labels'];
  const previous = new Map(keys.map((key) => [
    key,
    manager.query<{ value: string }>('SELECT value FROM system_settings WHERE key = ?', [key])[0]?.value,
  ]));

  try {
    manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', ['businessType', 'restaurant']);
    manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
      'businessTerminologyOverrides',
      JSON.stringify({ ar: { 'entities.products.plural': 'حلول المنشأة' } }),
    ]);
    manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
      'nav.labels',
      JSON.stringify({ 'group:sales': 'تسمية القائمة', '/products': 'تسمية الدليل' }),
    ]);

    assert.equal(TerminologyService.getTerm('entities.products.plural'), 'حلول المنشأة');
    const groups = NavigationService.getGroups();
    const sales = groups.find((group) => group.id === 'sales');
    assert.equal(sales?.label, 'تسمية القائمة');
    assert.equal(groups.flatMap((group) => group.items).find((item) => item.to === '/products')?.label, 'تسمية الدليل');
    assert.equal(sales?.items.find((item) => item.to === '/sales')?.label, 'مركز مبيعات المطعم');
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) manager.run('DELETE FROM system_settings WHERE key = ?', [key]);
      else manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [key, value]);
    }
  }
});

test('activity configuration versions are permission-checked, deduplicated, validated, and append-only', async () => {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const actor = AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) __u.mustChangePassword = false; }
  const keys = ['businessType', 'businessTypeLabel', 'businessProfileConfig', 'businessTerminologyOverrides'];
  const previous = new Map(keys.map((key) => [
    key,
    manager.query<{ value: string }>('SELECT value FROM system_settings WHERE key = ?', [key])[0]?.value,
  ]));

  const writeSettings = (businessType: string, businessTypeLabel: string) => {
    manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', ['businessType', businessType]);
    manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', ['businessTypeLabel', businessTypeLabel]);
    manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
      'businessProfileConfig',
      JSON.stringify(getDefaultBusinessConfiguration(businessType)),
    ]);
    manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', ['businessTerminologyOverrides', '{}']);
  };

  try {
    writeSettings('ceramics', 'سيراميك الاختبار');
    const first = ConfigurationVersionService.recordCurrent('اختبار التكوين', actor);
    assert.ok(first);
    assert.equal(ConfigurationVersionService.recordCurrent('نسخة مكررة', actor), null);
    assert.equal(first.snapshot.businessType, 'ceramics');

    writeSettings('restaurant', 'مطعم الاختبار');
    const second = ConfigurationVersionService.recordCurrent('تغيير النشاط', actor);
    assert.ok(second);
    assert.ok(second.version > first.version);

    const versions = ConfigurationVersionService.getVersions(actor);
    assert.equal(versions[0].id, second.id);
    assert.equal(versions[1].id, first.id);
    assert.throws(() => ConfigurationVersionService.getVersions({
      ...actor,
      id: 'user_without_permissions',
      role: 'CASHIER',
    }), /audit\.view/);
    assert.throws(() => manager.run(
      'UPDATE activity_configuration_versions SET reason = ? WHERE id = ?',
      ['tampered', first.id],
    ), /append-only/i);
    assert.throws(() => manager.run(
      'DELETE FROM activity_configuration_versions WHERE id = ?',
      [first.id],
    ), /append-only/i);

    const database = manager.getDatabase();
    database.run('BEGIN TRANSACTION');
    try {
      const invalidVersion = Number(manager.query<{ version: number }>(
        'SELECT COALESCE(MAX(version), 0) + 1 AS version FROM activity_configuration_versions'
      )[0].version);
      manager.run(
        `INSERT INTO activity_configuration_versions
          (id, version, snapshot_json, created_by, created_by_name, reason)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          'acv_invalid_test',
          invalidVersion,
          JSON.stringify({
            schemaVersion: 1,
            businessType: 'ceramics',
            configuration: {},
            enabledModules: ['unknown-module'],
            terminologyOverrides: {},
          }),
          actor.id,
          actor.fullName,
          'invalid snapshot test',
        ],
      );
      assert.throws(
        () => ConfigurationVersionService.getVersions(actor),
        /وحدات غير صالحة/,
      );
    } finally {
      database.run('ROLLBACK');
    }
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) manager.run('DELETE FROM system_settings WHERE key = ?', [key]);
      else manager.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [key, value]);
    }
  }
});
