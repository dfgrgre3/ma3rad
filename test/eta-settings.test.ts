import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import {
  DEFAULT_ETA_ISSUER, createEtaIntegration, getEtaSettingsForForm, loadEtaConfig, saveEtaSettings,
} from '../src/services/domains/sales/EtaIntegration.ts';

test('ETA settings validate, encrypt the secret, never echo it, and keep it when left blank', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const admin = AuthService.login('admin', 'admin123');
  admin.mustChangePassword = false;
  admin.securityKeySetupRequired = false;
  AuthService.setCurrentUser(admin);

  const issuer = {
    ...DEFAULT_ETA_ISSUER, taxpayerId: '123456789', name: 'Co', governate: 'Cairo', regionCity: 'X',
    street: 'S', buildingNumber: '1', activityCode: '4663',
  };
  await assert.rejects(
    saveEtaSettings({ environment: 'preprod', clientId: 'id', clientSecret: '', issuer }),
    /client secret/,
  );
  await assert.rejects(
    saveEtaSettings({ environment: 'preprod', clientId: 'id', clientSecret: 's', issuer: { ...issuer, taxpayerId: '12' } }),
    /الرقم الضريبي/,
  );

  await saveEtaSettings({ environment: 'preprod', clientId: 'id', clientSecret: 'top-secret', issuer });
  const stored = loadEtaConfig()!;
  assert.match(stored.clientSecret!, /^enc:v1:/);
  assert.ok(!JSON.stringify(stored).includes('top-secret'));
  const form = getEtaSettingsForForm();
  assert.equal(form.hasSecret, true);
  assert.ok(!('clientSecret' in form));

  // Blank secret keeps the stored one.
  await saveEtaSettings({ environment: 'preprod', clientId: 'id2', clientSecret: '', issuer });
  assert.equal(loadEtaConfig()!.clientSecret, stored.clientSecret);
  assert.equal(loadEtaConfig()!.clientId, 'id2');

  // Without a signer the provider is still not configured, and the reason is reported.
  const integration = createEtaIntegration(loadEtaConfig(), undefined);
  assert.equal(integration.providerFactory, undefined);
  assert.ok(integration.missing.some((m) => m.includes('موقّع')));
});
