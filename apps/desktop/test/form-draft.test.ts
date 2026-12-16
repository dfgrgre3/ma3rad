import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFormDraftKey,
  readStoredDraft,
  removeStoredDraft,
  writeStoredDraft,
} from '../src/hooks/shared/useFormDraft.ts';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('buildFormDraftKey scopes drafts by company, user, formKey, and recordId', () => {
  const keyA = buildFormDraftKey({
    companyId: 10,
    userId: 5,
    formKey: 'purchase-invoice',
    recordId: 42,
  });
  const keyB = buildFormDraftKey({
    companyId: 11,
    userId: 5,
    formKey: 'purchase-invoice',
    recordId: 42,
  });
  const keyNew = buildFormDraftKey({
    formKey: 'purchase-invoice',
  });

  assert.equal(keyA, 'ceramisys:draft:v1:10:5:purchase-invoice:42');
  assert.notEqual(keyA, keyB);
  assert.equal(keyNew, 'ceramisys:draft:v1:default:anon:purchase-invoice:new');
});

test('writeStoredDraft, readStoredDraft, and removeStoredDraft manage draft lifecycle', () => {
  const storage = createMemoryStorage();
  const key = buildFormDraftKey({ companyId: 1, userId: 2, formKey: 'sales-order' });

  const written = writeStoredDraft(key, { customerId: 99, total: 1500 }, 1, storage);
  assert.ok(written);
  assert.equal(written.data.customerId, 99);

  const loaded = readStoredDraft<{ customerId: number; total: number }>(key, 1, storage);
  assert.ok(loaded);
  assert.equal(loaded.data.total, 1500);

  // Version mismatch should be ignored
  const wrongVersion = readStoredDraft(key, 2, storage);
  assert.equal(wrongVersion, null);

  removeStoredDraft(key, storage);
  assert.equal(readStoredDraft(key, 1, storage), null);
});
