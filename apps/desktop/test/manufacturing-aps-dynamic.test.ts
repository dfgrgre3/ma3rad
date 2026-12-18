import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { localDateString } from '../src/utils/shared/date.ts';
import type { User } from '../src/types/auth/identity.ts';

const admin: User = {
  id: 'usr_aps_admin', username: 'aps-admin', fullName: 'APS Admin', role: 'ADMIN',
  isActive: true, createdAt: '', updatedAt: '',
};
const addDays = (date: string, days: number) => {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
};

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  db.run(`INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
    VALUES (?, ?, 'test', ?, 'ADMIN', 1)`, [admin.id, admin.username, admin.fullName]);
  AuthService.setCurrentUser(admin);
  PermissionService.invalidate(admin);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) ModuleRegistryService.activate('manufacturing', admin);
  return db;
}

function createProduct(name: string): string {
  return new ProductService().createProduct({
    sku: `APS-SKU-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    barcode: `APS-BAR-${Date.now()}`, name, categoryId: 'cat_floor', brandId: 'br_cleo',
  } as any).id;
}

test('dynamic APS rescheduling honours breakdowns, material delays and priority boosts', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  const today = localDateString();
  const finished = createProduct('APS dynamic product');
  const component = createProduct('APS dynamic component');
  const bom = await service.createBom({ productId: finished, name: 'APS dynamic BOM', items: [{ componentProductId: component, quantity: 1 }] });
  service.activateBom(bom.id);
  const center = service.createWorkCenter({ code: `APS-DYN-${Date.now()}`, name: 'APS dynamic center', capacityPerDay: 480, costPerHour: 100 } as any);
  const first = await service.createProductionOrder({
    productId: finished, bomId: bom.id, quantity: 2,
    startDate: addDays(today, 1), dueDate: addDays(today, 3),
    operations: [{ workCenterId: center.id, plannedMinutes: 120 }],
  });
  const second = await service.createProductionOrder({
    productId: finished, bomId: bom.id, quantity: 2,
    startDate: addDays(today, 1), dueDate: addDays(today, 2),
    operations: [{ workCenterId: center.id, plannedMinutes: 120 }],
  });
  const plan = await service.createSchedulePlan({
    name: 'APS dynamic test', horizonFrom: today, horizonTo: addDays(today, 14), minutesScale: 1,
  });
  await service.rescheduleSchedulePlan(plan.id);
  const baseline = service.getSchedulePlan(plan.id)!.entries.filter((e) => [first.id, second.id].includes(e.orderId));
  assert.equal(baseline.length, 2);
  // Earlier due date (second order) should be scheduled first at baseline.
  assert.equal(baseline.slice().sort((a, b) => a.plannedStartMinutes - b.plannedStartMinutes)[0].orderId, second.id);

  // Priority boost: promote the first order ahead of the earlier due date.
  const boosted = service.rescheduleSchedulePlan(plan.id, { priorityBoostOrderIds: [first.id], reasonCode: 'NEW_ORDERS' });
  assert.ok(boosted.updated > 0);
  const boostedEntries = service.getSchedulePlan(plan.id)!.entries.filter((e) => [first.id, second.id].includes(e.orderId));
  assert.equal(boostedEntries.slice().sort((a, b) => a.plannedStartMinutes - b.plannedStartMinutes)[0].orderId, first.id);
  assert.equal(db.query<any>('SELECT reason_code AS rc FROM manufacturing_schedule_plans WHERE id = ?', [plan.id])[0].rc, 'NEW_ORDERS');

  // Material delay: the blocked order must not consume a new slot.
  service.rescheduleWithReason(plan.id, 'MATERIAL_DELAY', { blockedOrderIds: [first.id], respectConstraints: true });
  const blockedEntries = service.getSchedulePlan(plan.id)!.entries.filter((e) => e.orderId === first.id);
  assert.ok(blockedEntries.every((e) => String(e.note || '').includes('MATERIAL_SHORTAGE')),
    'blocked order entries must record why they were left unscheduled');

  // Breakdown: halving capacity pushes starts later (or keeps them, never earlier).
  const beforeBreakdown = service.getSchedulePlan(plan.id)!.entries.map((e) => e.plannedStartMinutes);
  service.rescheduleWithReason(plan.id, 'BREAKDOWN', { affectedCenterIds: [center.id], capacityFactor: 0.5, respectConstraints: false });
  const afterBreakdown = service.getSchedulePlan(plan.id)!.entries.map((e) => e.plannedStartMinutes);
  assert.ok(afterBreakdown.every((start, i) => start >= beforeBreakdown[i] - 0.01),
    'reduced capacity must never move an operation earlier');
  assert.equal(db.query<any>('SELECT reason_code AS rc FROM manufacturing_schedule_plans WHERE id = ?', [plan.id])[0].rc, 'BREAKDOWN');
});
