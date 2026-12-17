import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = { id: 'usr_mch_admin', username: 'mch-admin', fullName: 'MCH Admin', role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '' };

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES (?, ?, 'test', ?, 'ADMIN', 1)`, [admin.id, admin.username, admin.fullName]);
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', admin);
    AuthService.setCurrentUser(admin);
    PermissionService.invalidate(admin);
  }
  return db;
}

let seq = 0;
function insertAsset(db: DatabaseManager, workCenterId: string): string {
  const n = ++seq;
  const id = `asset_mch_${n}`;
  db.run(
    `INSERT INTO cmms_assets (id, work_center_id, code, name, category, status, manufacturer, model, serial_number,
       power_kw, purchase_date, purchase_price, commission_date, runtime_hours, branch_id, site_id, production_line_id)
     VALUES (?, ?, ?, ?, 'CNC', 'ACTIVE', 'Siemens', 'S7-1500', ?, 22.5, '2024-01-01', 500000, '2024-02-01', 1000, 'br_main', NULL, NULL)`,
    [id, workCenterId, `MCH-${n}`, `ماكينة اختبار ${n}`, `SN-${n}`]);
  return id;
}

test('machines: asset register identity, lifecycle fields, components, controllers, sensors, limits, energy, compliance and history', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const wc = service.createWorkCenter({ code: `WC-MCH-${++seq}`, name: `Machine Center ${seq}` });
  const assetId = insertAsset(db, wc.id);

  const assets = service.getMachineAssets();
  let asset = assets.find((a) => a.assetId === assetId)!;
  assert.ok(asset);
  assert.equal(asset.manufacturer, 'Siemens');
  assert.equal(asset.model, 'S7-1500');
  assert.equal(asset.workCenterId, wc.id);
  assert.equal(asset.runtimeHours, 1000);
  assert.equal(asset.purchasePrice, 500000);

  service.updateMachineAsset(assetId, {
    usefulLifeYears: 10, plcRef: 'PLC-01', controllerRef: 'CTRL-01', gatewayRef: 'GW-01',
    energyKw: 22.5, energyKwhPerHour: 18, criticality: 'HIGH', operatingSpecs: 'سرعة قصوى 3000 لفة/د',
  });
  asset = service.getMachineAssets().find((a) => a.assetId === assetId)!;
  assert.equal(asset.usefulLifeYears, 10);
  assert.equal(asset.plcRef, 'PLC-01');
  assert.equal(asset.criticality, 'HIGH');
  assert.ok(asset.lifeUsedPercent != null && asset.lifeUsedPercent > 0);

  service.saveMachineComponent({ assetId, name: 'وحدة القص', code: 'CUT-1', serialNumber: 'CS-1' });
  service.saveMachineConnection({ assetId, connectionType: 'PLC', name: 'PLC رئيسي', reference: 'PLC-01', protocol: 'S7' });
  const connection = service.getMachineDetail(assetId).connections[0];
  service.saveMachineConnection({ assetId, connectionType: 'GATEWAY', name: 'بوابة الماكينة', reference: 'GW-01' });

  const sensor = service.saveMachineSensor({
    assetId, connectionId: connection.id, sensorCode: 'TEMP-01', name: 'حرارة المحرك', unit: '°C',
    minValue: 0, maxValue: 120, alarmLow: 5, alarmHigh: 100,
  });
  assert.throws(() => service.saveMachineSensor({ assetId, sensorCode: 'BAD', name: 'خطأ', minValue: 10, maxValue: 5 }), /غير صالح/);

  let after = service.recordMachineSensorReading({ sensorId: sensor.id, value: 80 });
  assert.equal(after.lastStatus, 'NORMAL');
  after = service.recordMachineSensorReading({ sensorId: sensor.id, value: 110 });
  assert.equal(after.lastStatus, 'ALARM');

  service.saveMachineOperatingLimit({ assetId, parameter: 'سرعة الدوران', targetValue: 2500, minValue: 1000, maxValue: 3000, unit: 'rpm', isCritical: true });
  service.recordMachineEnergy({ assetId, kwh: 150, cost: 75, source: 'عداد' });
  service.saveMachineCompliance({ assetId, recordType: 'CALIBRATION', reference: 'CAL-1', performedAt: '2026-01-01', dueAt: '2027-01-01', result: 'PASS', certificateRef: 'CERT-1' });
  service.saveMachineCompliance({ assetId, recordType: 'SAFETY', reference: 'SAF-1', dueAt: '2000-01-01', result: 'FAIL' });

  db.run(
    `INSERT INTO cmms_breakdowns (id, report_number, asset_id, work_center_id, reported_at, downtime_start, description, status, resolved_at, branch_id)
     VALUES ('bd_mch_1', 'BD-MCH-1', ?, ?, '2026-01-01T08:00:00.000Z', '2026-01-01T08:00:00.000Z', 'عطل موتور', 'CLOSED', '2026-01-01T10:00:00.000Z', 'br_main')`,
    [assetId, wc.id]);
  db.run(
    `INSERT INTO cmms_pm_plans (id, plan_number, asset_id, name, status, next_due_date, estimated_duration_min, branch_id)
     VALUES ('pm_mch_1', 'PM-MCH-1', ?, 'فحص شهري', 'ACTIVE', '2026-02-01', 60, 'br_main')`, [assetId]);

  const detail = service.getMachineDetail(assetId);
  assert.equal(detail.components.length, 1);
  assert.equal(detail.connections.length, 2);
  assert.equal(detail.sensors.length, 1);
  assert.equal(detail.limits[0].isCritical, true);
  assert.equal(detail.energyLogs[0].kwh, 150);
  assert.equal(detail.compliance.length, 2);
  assert.equal(detail.pmPlans.length, 1);
  assert.equal(detail.breakdowns.length, 1);
  assert.ok(detail.mttrMinutes != null && detail.mttrMinutes >= 119);
  assert.ok((detail.sensorAlarms || 0) >= 1);
  assert.equal(detail.predictive.createsWorkOrder, false);
  assert.ok(detail.predictive.factors.length > 0);

  service.transferMachine({ assetId, toWorkCenterId: wc.id, toLineId: null, reason: 'نقل داخل المصنع' });
  const moved = service.getMachineAssets().find((a) => a.assetId === assetId)!;
  assert.equal(moved.workCenterId, wc.id);
  assert.equal(service.getMachineDetail(assetId).transfers.length, 1);

  const assessment = service.assessMachineCondition({ assetId, conditionScore: 55, notes: 'يحتاج متابعة' });
  assert.equal(assessment.grade, 'C');
  assert.equal(service.getMachineAssets().find((a) => a.assetId === assetId)!.conditionScore, 55);

  const insights = service.getPredictiveMaintenanceInsights(assetId);
  assert.equal(insights.length, 1);
  assert.equal(insights[0].assetId, assetId);
  assert.equal(insights[0].createsWorkOrder, false);
});
