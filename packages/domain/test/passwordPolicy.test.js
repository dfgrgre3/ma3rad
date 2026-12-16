import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PASSWORD_POLICY, isPasswordPolicyValid,
  validatePasswordPolicy, parsePasswordPolicyFromSecurityConfig,
} from '../src/index.js';

const valid = { minLength: 12, requireUppercase: true, requireNumbers: false, requireSpecialChars: true };

test('default policy is valid and frozen', () => {
  assert.ok(isPasswordPolicyValid(DEFAULT_PASSWORD_POLICY));
  assert.throws(() => { DEFAULT_PASSWORD_POLICY.minLength = 1; }, TypeError);
});

test('validate returns a normalized copy', () => {
  assert.deepEqual(validatePasswordPolicy(valid), valid);
});

test('rejects out-of-range and mistyped policies with the UI message', () => {
  for (const bad of [
    null, undefined, 'x', {},
    { ...valid, minLength: 7 }, { ...valid, minLength: 129 },
    { ...valid, minLength: 8.5 }, { ...valid, requireNumbers: 'yes' },
  ]) {
    assert.equal(isPasswordPolicyValid(bad), false);
    assert.throws(() => validatePasswordPolicy(bad), /إعداد سياسة كلمة المرور غير صالح/);
  }
});

test('parse from serialized security config', () => {
  assert.deepEqual(
    parsePasswordPolicyFromSecurityConfig(JSON.stringify({ passwordPolicy: valid })),
    valid,
  );
  assert.throws(() => parsePasswordPolicyFromSecurityConfig('{bad json'), /إعدادات الأمان غير صالحة/);
  assert.throws(() => parsePasswordPolicyFromSecurityConfig('{}'), /غير موجود أو غير صالح/);
  assert.throws(() => parsePasswordPolicyFromSecurityConfig('{"passwordPolicy":null}'), /غير موجود أو غير صالح/);
});
