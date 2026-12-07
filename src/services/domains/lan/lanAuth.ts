import bcrypt from 'bcryptjs';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { twoFactorAuth } from '../auth/twoFactorAuth';
import { loadActiveUser } from './lanActor';
import type { User } from '../../../types';

/**
 * Host-side authentication for Client devices.
 *
 * A paired device is NOT trusted to act as any user. The cashier logs in with
 * a password (and 2FA code when enabled); the Host verifies it against its own
 * users table and returns an opaque session token bound to that user AND that
 * device. Every write then carries the token, so a stolen device secret alone
 * cannot impersonate a cashier. This check never touches the Host screen's own
 * session (no AuthService.login side effects).
 */

const SESSION_IDLE_MS = 8 * 60 * 60 * 1000;
const MAX_FAILURES = 5;
const LOCK_WINDOW_MS = 10 * 60 * 1000;

interface LanSession { userId: string; deviceId: string; lastUsed: number }
const sessions = new Map<string, LanSession>();
const failures = new Map<string, number[]>();

function randomToken(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function recentFailures(key: string): number[] {
  const now = Date.now();
  const list = (failures.get(key) ?? []).filter((t) => now - t < LOCK_WINDOW_MS);
  failures.set(key, list);
  return list;
}

export function lanLogin(
  deviceId: string,
  input: { username?: string; password?: string; twoFactorCode?: string },
): { token: string; user: User } {
  const username = String(input.username ?? '').trim();
  const password = String(input.password ?? '');
  if (!username || !password) throw new Error('أدخل اسم المستخدم وكلمة المرور.');

  const key = username.toLowerCase();
  if (recentFailures(key).length >= MAX_FAILURES) {
    throw new Error('تم إيقاف المحاولات مؤقتاً بسبب كثرة الأخطاء. حاول مجدداً بعد دقائق.');
  }
  const fail = (): never => {
    recentFailures(key).push(Date.now());
    throw new Error('بيانات الدخول غير صحيحة أو الحساب غير موجود.');
  };

  const row = DatabaseManager.getInstance().query<{ id: string; passwordHash: string }>(
    'SELECT id, password_hash AS passwordHash FROM users WHERE username = ? AND is_active = 1', [username],
  )[0];
  if (!row || !bcrypt.compareSync(password, row.passwordHash)) return fail();

  if (twoFactorAuth.isEnabled(row.id)) {
    const code = String(input.twoFactorCode ?? '').replace(/\s+/g, '');
    if (!code) throw new Error('TWO_FACTOR_REQUIRED');
    if (!twoFactorAuth.verifyLoginCodeSync(row.id, code)) return fail();
  }

  failures.delete(key);
  const user = loadActiveUser(row.id);
  const token = randomToken();
  sessions.set(token, { userId: user.id, deviceId, lastUsed: Date.now() });
  return { token, user };
}

export function lanLogout(token: string): void {
  sessions.delete(String(token ?? ''));
}

/** Returns the user id for a valid token issued to THIS device; throws otherwise. */
export function resolveLanSession(token: unknown, deviceId: string): string {
  const session = sessions.get(String(token ?? ''));
  if (!session || session.deviceId !== deviceId) {
    throw new Error('انتهت الجلسة على الجهاز الرئيسي — سجّل الدخول مجدداً.');
  }
  if (Date.now() - session.lastUsed > SESSION_IDLE_MS) {
    sessions.delete(String(token));
    throw new Error('انتهت الجلسة على الجهاز الرئيسي — سجّل الدخول مجدداً.');
  }
  session.lastUsed = Date.now();
  return session.userId;
}

export function revokeSessionsForDevice(deviceId: string): void {
  for (const [token, s] of sessions) if (s.deviceId === deviceId) sessions.delete(token);
}
