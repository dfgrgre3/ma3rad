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

  // ── Full cycle: register with brand/warranty/supplier, PM plan, readings, emergency WO + parts + costs + SLA + downtime ──
  const eq2 = s.saveEquipment({ name: 'قلاية كهربائية', equipmentType: 'قلاية', brand: 'BrandX', model: 'FX-2000', serialNumber: 'SN-FRY-1', supplierName: 'مورد المعدات', warrantyEnd: '2020-01-01', department: 'المطبخ', location: 'المطبخ' });
  assert.equal(eq2.brand, 'BrandX'); assert.equal(eq2.warrantyEnd, '2020-01-01');
  const alerts = s.getEquipmentAlerts();
  assert.ok(alerts.some((a) => a.equipmentId === eq2.id && a.kind === 'WARRANTY_EXPIRED'));

  const spare2 = s.saveSparePart({ name: 'سخان قلاية', quantity: 5, minQuantity: 1 });
  const plan = s.savePmPlan({ equipmentId: eq2.id, title: 'تنظيف القلاية وفحص السخان', cadence: 'WEEKLY', intervalDays: 7, nextDueDate: '2020-01-01', responsible: 'مشرف المطبخ' });
  assert.ok(s.getDuePmPlans().some((p) => p.id === plan.id));
  const pmWo = s.completePmPlan(plan.id, { technician: 'فني داخلي', laborCost: 100 });
  assert.equal(pmWo.type, 'PREVENTIVE'); assert.equal(pmWo.status, 'CLOSED'); assert.equal(pmWo.totalCost, 100);
  assert.ok(new Date(s.getPmPlans(eq2.id)[0].nextDueDate!).getTime() > Date.now(), 'PM next due must advance');

  const reading = s.addReading({ equipmentId: eq2.id, temperatureC: 185, pressure: 1.2, operatingHours: 42 });
  assert.equal(reading.temperatureC, 185);
  assert.throws(() => s.addReading({ equipmentId: eq2.id }), /قراءة واحدة/);

  const wo = s.createWorkOrder({ equipmentId: eq2.id, type: 'EMERGENCY', title: 'تسرب زيت القلاية', priority: 'CRITICAL', technician: 'أحمد', contractor: 'شركة صيانة', responsible: 'مدير المطبخ', resolveSlaHours: -1 });
  assert.equal(s.getEquipment(true).find((e) => e.id === eq2.id)!.status, 'REPAIR');
  assert.equal(wo.slaBreached, true, 'past SLA due must be flagged');
  s.startWorkOrder(wo.id);
  s.addWorkOrderPart({ workOrderId: wo.id, sparePartId: spare2.id, name: 'سخان قلاية', quantity: 2, unitCost: 250 });
  assert.equal(s.getSpareParts().find((p) => p.id === spare2.id)!.quantity, 3, 'spare stock must be deducted');
  s.addAttachment({ equipmentId: eq2.id, workOrderId: wo.id, kind: 'FAULT_PHOTO', title: 'صورة التسرب', reference: 'photo://leak-1' });

  const closed = s.closeWorkOrder(wo.id, { laborCost: 300, otherCost: 50, rootCause: 'تلف جوان السخان', productionDelayMinutes: 45, productionImpactNote: 'تأخر طلبات القلي' });
  assert.equal(closed.totalCost, 850); // 300 labor + 50 other + 2×250 parts
  assert.equal(closed.partsCost, 500);
  assert.ok(closed.downtimeMinutes !== null && closed.downtimeMinutes >= 0);
  assert.equal(closed.productionDelayMinutes, 45);
  assert.equal(s.getEquipment(true).find((e) => e.id === eq2.id)!.status, 'ACTIVE');

  // Technical + financial file and recurring-failure analysis.
  const file = s.getEquipmentFile(eq2.id);
  assert.equal(file.equipment!.brand, 'BrandX');
  assert.equal(file.totals.emergencyWorkOrders, 1);
  assert.equal(file.totals.productionDelayMinutes, 45);
  assert.ok(file.totals.totalCost >= 950); // PM 100 + emergency 850
  assert.ok(file.attachments.some((a) => a.reference === 'photo://leak-1'));
  assert.ok(file.failureAnalysis.some((fa) => fa.rootCause === 'تلف جوان السخان' && fa.count === 1));
  assert.ok(file.readings.some((r) => r.id === reading.id));
  const analysis = s.getFailureAnalysis();
  const row = analysis.find((a) => a.equipmentId === eq2.id)!;
  assert.ok(row.failures >= 2);
  assert.equal(row.emergency, 1);
});
