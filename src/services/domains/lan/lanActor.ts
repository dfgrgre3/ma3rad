import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { authSession } from '../auth/session';
import { PermissionService } from '../auth/PermissionService';
import type { User } from '../../../types';

/**
 * Remote commands must run with the identity and permissions of the cashier
 * who issued them, not of whoever is logged in on the Host screen. Services
 * read the actor from the module-level auth session, so we swap it for the
 * duration of one SYNCHRONOUS call and always restore it.
 *
 * Safety: the Host serialises LAN commands and the swap never spans an await,
 * so the Host's own UI cannot observe the borrowed identity.
 */
export function loadActiveUser(userId: string): User {
  const row = DatabaseManager.getInstance().query<{
    id: string; username: string; fullName: string; role: string; phone: string | null;
    email: string | null; isActive: number; mustChangePassword: number;
    createdAt: string; updatedAt: string;
  }>(
    `SELECT id, username, full_name AS fullName, role, phone, email,
            is_active AS isActive, must_change_password AS mustChangePassword,
            created_at AS createdAt, updated_at AS updatedAt
       FROM users WHERE id = ?`,
    [userId],
  )[0];
  if (!row || !row.isActive) throw new Error('المستخدم غير موجود أو موقوف على الجهاز الرئيسي.');
  return {
    id: row.id,
    username: row.username,
    fullName: row.fullName,
    role: row.role,
    phone: row.phone,
    email: row.email ?? null,
    isActive: true,
    mustChangePassword: Boolean(row.mustChangePassword),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  } as User;
}

export function runAsActor<T>(userId: string, fn: () => T): T {
  if (!userId) throw new Error('هوية المستخدم مطلوبة لتنفيذ العملية.');
  const actor = loadActiveUser(userId);
  const previous = authSession.getCurrentUser();
  authSession.setCurrentUser(actor);
  PermissionService.invalidate(actor);
  try {
    const result = fn();
    if (result && typeof (result as { then?: unknown }).then === 'function') {
      throw new Error('عملية LAN يجب أن تكون متزامنة.');
    }
    return result;
  } finally {
    authSession.setCurrentUser(previous);
    if (previous) PermissionService.invalidate(previous);
  }
}

let asyncChain: Promise<unknown> = Promise.resolve();

/**
 * Async variant for the few operations that must await (secret encryption/storage).
 * Calls are serialised so identities never interleave, and the borrowed identity is
 * restored in `finally`. Unlike `runAsActor` the swap DOES span awaits, so use it only for
 * short operations (no network / user interaction inside `fn`).
 */
export function runAsActorAsync<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  if (!userId) return Promise.reject(new Error('هوية المستخدم مطلوبة لتنفيذ العملية.'));
  const task = asyncChain.then(async () => {
    const actor = loadActiveUser(userId);
    const previous = authSession.getCurrentUser();
    authSession.setCurrentUser(actor);
    PermissionService.invalidate(actor);
    try {
      return await fn();
    } finally {
      authSession.setCurrentUser(previous);
      if (previous) PermissionService.invalidate(previous);
    }
  });
  asyncChain = task.catch(() => undefined);
  return task;
}
