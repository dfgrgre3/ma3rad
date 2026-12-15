import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { MODULE_IDS } from '../src/config/moduleRegistry.ts';
import { RestaurantService } from '../src/services/domains/restaurant/RestaurantService.ts';
import { loadReservationMeta } from '../src/services/domains/restaurant/restaurantFloorRules.ts';

const q = (sql: string, params: any[] = []) => DatabaseManager.getInstance().query<any>(sql, params);
const pad = (n: number) => String(n).padStart(2, '0');
const futureDay = (days: number) => { const d = new Date(Date.now() + days * 86400000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

async function prepare() {
  await DatabaseManager.getInstance().initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules([...MODULE_IDS], user, 'reservations completion test');
  return new RestaurantService();
}

test('reservations: double-booking the same table within the occupancy window is rejected; later slot is free', async () => {
  const restaurant = await prepare();
  const base = Math.floor(Date.now() / 100000);
  const table = restaurant.saveTable({ tableNumber: 900000 + (base % 90000), label: `T-${base}`, capacity: 4 });
  const date = futureDay(2);
  const first = await restaurant.saveReservation({
    customerName: 'حجز أول', guestsCount: 3, tableId: table.id, status: 'CONFIRMED',
    reservationDate: date, reservationTime: '12:00', childrenCount: 1, sourceChannel: 'WEBSITE',
  });
  assert.ok(first.id);
  const meta = loadReservationMeta()[first.id];
  assert.equal(meta?.childrenCount, 1);
  assert.equal(meta?.sourceChannel, 'WEBSITE');

  // Same table 30 minutes later — inside the 90-minute occupancy window
  await assert.rejects(restaurant.saveReservation({
    customerName: 'حجز متداخل', guestsCount: 2, tableId: table.id, status: 'CONFIRMED',
    reservationDate: date, reservationTime: '12:30',
  }), /محجوزة بالفعل/);

  // Same table in the evening — free
  const evening = await restaurant.saveReservation({
    customerName: 'حجز مسائي', guestsCount: 2, tableId: table.id, status: 'CONFIRMED',
    reservationDate: date, reservationTime: '19:00',
  });
  assert.ok(evening.id);
});

test('reservations: party larger than table capacity is rejected (non-event)', async () => {
  const restaurant = await prepare();
  const base = Math.floor(Date.now() / 100000) + 5000;
  const table = restaurant.saveTable({ tableNumber: 900000 + (base % 90000), label: `S-${base}`, capacity: 2 });
  await assert.rejects(restaurant.saveReservation({
    customerName: 'مجموعة كبيرة', guestsCount: 9, tableId: table.id, status: 'CONFIRMED',
    reservationDate: futureDay(3), reservationTime: '13:00',
  }), /أكبر من سعة/);
});

test('reservations: per-slot capacity cap rejects the 9th booking in one slot', async () => {
  const restaurant = await prepare();
  const date = futureDay(4);
  for (let i = 0; i < 8; i++) {
    await restaurant.saveReservation({ customerName: `ضيف فترة ${i}`, guestsCount: 2, status: 'CONFIRMED', reservationDate: date, reservationTime: '18:00' });
  }
  await assert.rejects(restaurant.saveReservation({
    customerName: 'ضيف زائد', guestsCount: 2, status: 'CONFIRMED', reservationDate: date, reservationTime: '18:10',
  }), /الحد الأقصى للحجوزات/);
});

test('reservations: card deposit posts a ledger liability, no-show forfeits it, early cancel keeps it refundable', async () => {
  const restaurant = await prepare();
  const depositEntries = () => Number(q(`SELECT COUNT(*) AS c FROM journal_entries WHERE reference_type = 'RESERVATION_DEPOSIT' AND reference_id LIKE ?`, ['%rcv%'])[0]?.c ?? 0);

  const noShow = await restaurant.saveReservation({
    customerName: 'لن يحضر', guestsCount: 2, status: 'CONFIRMED',
    reservationDate: futureDay(5), reservationTime: '20:00', depositMinor: 2000, depositMethod: 'CARD',
  });
  assert.ok(depositEntries() >= 1, 'deposit receipt must post a ledger entry');
  await restaurant.updateReservationStatus(noShow.id, 'NO_SHOW', { reason: 'اختبار' });
  assert.equal(loadReservationMeta()[noShow.id]?.depositState, 'FORFEITED');

  const early = await restaurant.saveReservation({
    customerName: 'سيلغي مبكرًا', guestsCount: 2, status: 'CONFIRMED',
    reservationDate: futureDay(6), reservationTime: '20:00', depositMinor: 1500, depositMethod: 'CARD',
  });
  await restaurant.updateReservationStatus(early.id, 'CANCELLED', { reason: 'اختبار إلغاء مبكر' });
  assert.equal(loadReservationMeta()[early.id]?.depositState, 'HELD');
  await restaurant.refundReservationDeposit(early.id, 'إلغاء مبكر اختبار');
  assert.equal(loadReservationMeta()[early.id]?.depositState, 'REFUNDED');
});
