import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantFoodSafetyService } from '../src/services/domains/restaurant/RestaurantFoodSafetyService.ts';
import { RestaurantEquipmentService } from '../src/services/domains/restaurant/RestaurantEquipmentService.ts';

async function setup() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'food safety test');
  return db;
}

test('food safety records cover sanitation, water, receiving, incidents and lot traceability', async () => {
  await setup();
  const s = new RestaurantFoodSafetyService();
  const stamp = Date.now().toString().slice(-8);

  assert.throws(() => s.addSanitationLog({ area: 'مطبخ', task: 'تنظيف', result: 'FAIL' }), /الإجراء التصحيحي/);
  const sanitation = s.addSanitationLog({ area: 'مطبخ', task: 'تنظيف', result: 'PASS' });
  assert.equal(sanitation.result, 'PASS');
  assert.ok(s.getSanitationLogs().some((x) => x.id === sanitation.id));

  const water = s.addWaterQualityLog({ source: 'خزان رئيسي', ph: 7.2, chlorine: 0.5 });
  assert.equal(water.passed, true);
  s.saveWaterQualityLimits({ phMin: 6.8, phMax: 8.2, chlorineMin: 0.3, chlorineMax: 4, turbidityMax: 2 });
  assert.equal(s.getWaterQualityLimits().turbidityMax, 2);
  assert.equal(s.addWaterQualityLog({ source: 'خزان مخصص', ph: 7.0, chlorine: 0.2, correctiveAction: 'زيادة جرعة الكلور' }).passed, false);
  const cloudy = s.addWaterQualityLog({ source: 'خزان ثانوي', turbidity: 6, correctiveAction: 'إيقاف الخزان وتنظيفه' });
  assert.equal(cloudy.passed, false);
  assert.throws(() => s.addWaterQualityLog({ source: 'خزان', ph: 9 }), /الإجراء التصحيحي/);

  assert.throws(() => s.addReceivingLog({ itemName: 'دجاج', condition: 'REJECTED' }), /سبب الرفض/);
  const lot = `LOT-${stamp}`;
  const receiving = s.addReceivingLog({ itemName: 'دجاج', lotNumber: lot, quantity: 12, condition: 'ACCEPTED' });
  assert.equal(receiving.lotNumber, lot);

  const incident = s.addIncident({ incidentType: 'اشتباه تلوث', severity: 'HIGH', description: 'رائحة غير طبيعية', affectedLot: lot });
  assert.equal(incident.status, 'OPEN');
  s.updateIncidentStatus(incident.id, 'CLOSED', 'استبعاد الدفعة');
  assert.equal(s.getIncidents().find((x) => x.id === incident.id)?.status, 'CLOSED');

  const trace = s.traceLot(lot);
  assert.equal(trace.receiving.length, 1);
  assert.equal(trace.incidents.length, 1);

  const review = s.saveReview({ title: 'مراجعة شهرية', status: 'COMPLETED', reviewerName: 'مدير الجودة' });
  assert.equal(review.status, 'COMPLETED');
});

test('equipment service manages register, calibration, contracts and low-stock spares', async () => {
  await setup();
  const s = new RestaurantEquipmentService();

  const equipment = s.saveEquipment({ name: 'ثلاجة主', equipmentType: 'تبريد', location: 'مطبخ', serialNumber: 'SN-1' });
  assert.equal(equipment.status, 'ACTIVE');
  assert.ok(s.getEquipment().some((e) => e.id === equipment.id));
  s.saveEquipment({ id: equipment.id, name: 'ثلاجة مطبخ', equipmentType: 'تبريد', location: 'المطبخ الرئيسي', serialNumber: 'SN-1', status: 'REPAIR' });
  const updated = s.getEquipment(true).find((e) => e.id === equipment.id);
  assert.equal(updated?.name, 'ثلاجة مطبخ');
  assert.equal(updated?.status, 'REPAIR');

  const cal = s.addCalibration({ equipmentId: equipment.id, nextDueDate: '2020-01-01', result: 'PASS' });
  assert.equal(cal.result, 'PASS');
  assert.ok(s.getOverdueCalibrations().some((c) => c.id === cal.id));

  const contract = s.saveContract({ vendorName: 'شركة الصيانة', startDate: '2026-01-01', endDate: '2026-12-31', amount: 5000 });
  assert.equal(contract.status, 'ACTIVE');
  assert.ok(s.getContracts().some((c) => c.id === contract.id));

  const spare = s.saveSparePart({ name: 'فلتر شفاط', quantity: 2, minQuantity: 5 });
  assert.ok(s.getLowStockSpareParts().some((p) => p.id === spare.id));
  s.saveSparePart({ id: spare.id, name: 'فلتر شفاط', quantity: 10, minQuantity: 5 });
  assert.ok(!s.getLowStockSpareParts().some((p) => p.id === spare.id));
});
