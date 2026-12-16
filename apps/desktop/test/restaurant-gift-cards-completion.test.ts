import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantGiftCardService } from '../src/services/domains/restaurant/RestaurantGiftCardService.ts';

async function prepare() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'gift cards completion test');
  return { db, user, gifts: new RestaurantGiftCardService() };
}

test('gift cards: issue → reload → partial redeem → transfer keeps ledger-consistent balance (success path)', async () => {
  const { user, gifts } = await prepare();
  const card = await gifts.issue({ amount: 100, method: 'CARD', cardKind: 'ELECTRONIC', recipientName: 'سارة', recipientEmail: 'sara@example.com' });
  assert.equal(card.balance, 100);
  assert.equal(card.cardKind, 'ELECTRONIC');

  const reloaded = await gifts.reload(card.id, 50, 'CARD');
  assert.equal(reloaded.balance, 150);

  const redeemed = await gifts.redeem(card.code, 60, { orderId: 'ord_gc_1', invoiceId: 'inv_gc_1', branchId: card.branchId, actorId: user.id });
  assert.equal(redeemed.balance, 90);
  assert.equal(redeemed.status, 'ACTIVE');

  const transferred = await gifts.transfer(card.id, 'محمود', 'mahmoud@example.com');
  assert.equal(transferred.recipientName, 'محمود');
  assert.equal(transferred.balance, 90);

  const types = gifts.getTransactions(card.id).map((t) => t.type);
  assert.ok(types.includes('ISSUE') && types.includes('RELOAD') && types.includes('REDEEM') && types.includes('TRANSFER'), types.join(','));

  const integrity = gifts.getIntegrityReport();
  assert.equal(integrity.mismatches.filter((m) => m.cardId === card.id).length, 0);
});

test('gift cards: double-spend, expired and frozen cards are rejected (failure paths)', async () => {
  const { user, gifts } = await prepare();
  const card = await gifts.issue({ amount: 30, method: 'CARD' });
  await gifts.redeem(card.code, 30, { orderId: 'ord_gc_2', invoiceId: 'inv_gc_2', branchId: card.branchId, actorId: user.id });
  assert.equal(gifts.getByCode(card.code)!.status, 'REDEEMED');
  // Double-spend attempt on exhausted card
  await assert.rejects(gifts.redeem(card.code, 1, { orderId: 'ord_gc_3', invoiceId: 'inv_gc_3', branchId: card.branchId, actorId: user.id }), /غير فعالة/);
  // Balance can never go below zero even via assert path
  const card2 = await gifts.issue({ amount: 10, method: 'CARD' });
  await assert.rejects(gifts.redeem(card2.code, 11, { orderId: 'ord_gc_4', invoiceId: 'inv_gc_4', branchId: card2.branchId, actorId: user.id }), /لا يكفي/);
  assert.equal(gifts.getByCode(card2.code)!.balance, 10);

  // Expired card cannot be redeemed or reloaded
  const expired = await gifts.issue({ amount: 20, method: 'CARD', expiresAt: '2999-01-01' });
  const db = DatabaseManager.getInstance();
  db.run(`UPDATE restaurant_gift_cards SET expires_at = '2000-01-01' WHERE id = ?`, [expired.id]);
  await assert.rejects(gifts.redeem(expired.code, 5, { orderId: 'ord_gc_5', invoiceId: 'inv_gc_5', branchId: expired.branchId, actorId: user.id }), /منتهية/);
  await assert.rejects(gifts.reload(expired.id, 10, 'CARD'), /منتهية/);

  // Frozen card cannot be redeemed or reloaded; cancel of partially-used card is rejected
  const frozen = await gifts.issue({ amount: 25, method: 'CARD' });
  await gifts.setFrozen(frozen.id, true, 'اشتباه احتيال');
  await assert.rejects(gifts.redeem(frozen.code, 5, { orderId: 'ord_gc_6', invoiceId: 'inv_gc_6', branchId: frozen.branchId, actorId: user.id }), /مجم/);
  await assert.rejects(gifts.reload(frozen.id, 10, 'CARD'), /مجم/);
  await gifts.setFrozen(frozen.id, false);
  await gifts.redeem(frozen.code, 5, { orderId: 'ord_gc_7', invoiceId: 'inv_gc_7', branchId: frozen.branchId, actorId: user.id });
  await assert.rejects(gifts.cancel(frozen.id, 'تجربة'), /استُخدم جزء/);
});

test('gift cards: fraud velocity signal fires after 5 same-day redemptions (stress/abuse path)', async () => {
  const { user, gifts } = await prepare();
  const card = await gifts.issue({ amount: 1000, method: 'CARD' });
  for (let i = 0; i < 5; i++) {
    await gifts.redeem(card.code, 1, { orderId: `ord_gc_burst_${i}`, invoiceId: `inv_gc_burst_${i}`, branchId: card.branchId, actorId: user.id });
  }
  const signals = gifts.getFraudSignals();
  assert.ok(signals.some((s) => s.cardId === card.id && s.kind.includes('متكررة')), JSON.stringify(signals));
  const report = gifts.getSalesReport();
  assert.ok(report.issued >= 1000);
  assert.ok(report.outstanding >= 0);
});
