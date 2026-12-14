import { DatabaseManager } from '../../../../database/repositories/databaseManager';
import type { User } from '../../../../types';
import { authSession } from '../session';
import { AuthServiceAccountSecurity } from './accountSecurity';

/** Context of an active platform-staff support session (shown in the banner). */
export interface SupportAccessContext {
  jti: string;
  staffId: string;
  staffName: string | null;
  tenantUserId: string;
  username: string | null;
  ticketId: string | null;
  expiresAt: string;
}

interface SupportAccessClaims {
  v: number;
  typ: string;
  jti: string;
  tenantId: string;
  tenantUserId: string;
  username: string | null;
  identityUserId: string | null;
  staffId: string;
  staffName: string | null;
  ticketId: string | null;
  iat: number;
  exp: number;
}

const SUPPORT_CONTEXT_KEY = 'ceramisys_support_access';
const CONSUMED_JTI_KEY = 'ceramisys_support_access_used';
const CLOCK_SKEW_SECONDS = 120;
const ED25519_SPKI_PREFIX = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00];

function b64urlToBytes(value: string): Uint8Array {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

/**
 * Support access: lets a platform staff member (with a customer-approved
 * remote-access session) enter this installation as an existing local user
 * using a short-lived token signed by the central server (Ed25519). The token is
 * verified against the central public key, is single-use, is bound to this
 * installation's tenant, is never persisted as a normal session, and every use
 * is written to the login history with the staff identity.
 */
export class AuthServiceSupportAccess extends AuthServiceAccountSecurity {
  private static supportTimer: ReturnType<typeof setTimeout> | null = null;

  public static getSupportAccessContext(): SupportAccessContext | null {
    try {
      const raw = sessionStorage.getItem(SUPPORT_CONTEXT_KEY);
      if (!raw) return null;
      const ctx = JSON.parse(raw) as SupportAccessContext;
      if (Date.parse(ctx.expiresAt) <= Date.now()) {
        AuthServiceSupportAccess.endSupportAccess('EXPIRED');
        return null;
      }
      return ctx;
    } catch {
      return null;
    }
  }

  public static endSupportAccess(reason: 'LOGOUT' | 'EXPIRED' = 'LOGOUT'): void {
    if (AuthServiceSupportAccess.supportTimer) {
      clearTimeout(AuthServiceSupportAccess.supportTimer);
      AuthServiceSupportAccess.supportTimer = null;
    }
    let ctx: SupportAccessContext | null = null;
    try {
      ctx = JSON.parse(sessionStorage.getItem(SUPPORT_CONTEXT_KEY) || 'null');
      sessionStorage.removeItem(SUPPORT_CONTEXT_KEY);
    } catch { /* ignore */ }
    if (ctx) {
      AuthServiceSupportAccess.recordLogin(
        authSession.getCurrentUser()?.id ?? null,
        ctx.username || ctx.tenantUserId,
        true,
        `SUPPORT_ACCESS_ENDED:${reason}:${ctx.staffId}:${ctx.jti}`,
      );
    }
    AuthServiceSupportAccess.logout();
  }

  public static async loginWithSupportToken(token: string): Promise<User> {
    const claims = await AuthServiceSupportAccess.verifySupportToken(token);

    const db = DatabaseManager.getInstance();
    const rows = await db.queryAsync<any>(
      `SELECT id, username, full_name AS fullName, role, phone, is_active AS isActive,
              created_at AS createdAt, updated_at AS updatedAt
       FROM users
       WHERE is_active = 1 AND (id = ? OR (username IS NOT NULL AND username = ?))`,
      [claims.identityUserId ?? '', claims.username ?? ''],
    );
    if (rows.length !== 1) {
      AuthServiceSupportAccess.recordLogin(null, claims.username || claims.tenantUserId, false, `SUPPORT_ACCESS_USER_${rows.length ? 'AMBIGUOUS' : 'NOT_FOUND'}:${claims.jti}`);
      throw new Error('تعذر مطابقة المستخدم المطلوب في هذه النسخة.');
    }

    AuthServiceSupportAccess.markConsumed(claims.jti);

    const row = rows[0];
    const user: User = {
      id: row.id,
      username: row.username,
      fullName: row.fullName,
      role: row.role,
      phone: row.phone,
      isActive: true,
      mustChangePassword: false,
      securityKeySetupRequired: false,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
    AuthServiceSupportAccess.setCurrentUser(user);
    AuthServiceSupportAccess.recordLogin(user.id, user.username, true, `SUPPORT_ACCESS:${claims.staffId}:${claims.jti}`);
    AuthServiceSupportAccess.startSession(user.id);
    // Deliberately NOT persisting SESSION_KEY: a support session must not survive a restart.

    const ctx: SupportAccessContext = {
      jti: claims.jti,
      staffId: claims.staffId,
      staffName: claims.staffName,
      tenantUserId: claims.tenantUserId,
      username: claims.username,
      ticketId: claims.ticketId,
      expiresAt: new Date(claims.exp * 1000).toISOString(),
    };
    try { sessionStorage.setItem(SUPPORT_CONTEXT_KEY, JSON.stringify(ctx)); } catch { /* ignore */ }
    const remainingMs = Math.max(0, claims.exp * 1000 - Date.now());
    AuthServiceSupportAccess.supportTimer = setTimeout(() => AuthServiceSupportAccess.endSupportAccess('EXPIRED'), remainingMs);
    return user;
  }

  private static markConsumed(jti: string): void {
    try {
      const used: Record<string, number> = JSON.parse(localStorage.getItem(CONSUMED_JTI_KEY) || '{}');
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      for (const key of Object.keys(used)) if (used[key] < cutoff) delete used[key];
      used[jti] = Date.now();
      localStorage.setItem(CONSUMED_JTI_KEY, JSON.stringify(used));
    } catch { /* ignore */ }
  }

  private static isConsumed(jti: string): boolean {
    try {
      const used: Record<string, number> = JSON.parse(localStorage.getItem(CONSUMED_JTI_KEY) || '{}');
      return Boolean(used[jti]);
    } catch {
      return false;
    }
  }

  /** Fails closed: every unverifiable / mismatching condition throws a generic error. */
  private static async verifySupportToken(token: string): Promise<SupportAccessClaims> {
    const invalid = () => new Error('رمز الدعم غير صالح أو منتهي.');
    const parts = String(token || '').trim().split('.');
    if (parts.length !== 2) throw invalid();

    let payloadBytes: Uint8Array;
    let sigBytes: Uint8Array;
    try {
      payloadBytes = b64urlToBytes(parts[0]);
      sigBytes = b64urlToBytes(parts[1]);
    } catch {
      throw invalid();
    }

    // Dynamic import avoids a licensing <-> auth import cycle.
    const { CentralLicenseService } = await import('../../licensing/CentralLicenseService');
    const pub = await CentralLicenseService.fetchPublicKey();
    if (!pub) throw new Error('تعذر الوصول للسيرفر المركزي للتحقق من رمز الدعم.');
    try {
      // The central server publishes the raw 32-byte Ed25519 key; WebCrypto needs SPKI.
      const raw = Uint8Array.from(atob(pub), (c) => c.charCodeAt(0));
      const der = raw.length === 32 ? new Uint8Array([...ED25519_SPKI_PREFIX, ...raw]) : raw;
      const key = await (crypto as any).subtle.importKey('spki', der, { name: 'Ed25519' }, false, ['verify']);
      const ok = await (crypto as any).subtle.verify('Ed25519', key, sigBytes, payloadBytes);
      if (ok !== true) throw invalid();
    } catch {
      throw invalid();
    }

    let claims: SupportAccessClaims;
    try {
      claims = JSON.parse(new TextDecoder().decode(payloadBytes)) as SupportAccessClaims;
    } catch {
      throw invalid();
    }
    const now = Math.floor(Date.now() / 1000);
    if (
      claims.v !== 1
      || claims.typ !== 'support-access'
      || !claims.jti
      || !claims.staffId
      || !Number.isFinite(claims.exp)
      || claims.exp <= now
      || claims.exp - claims.iat > 30 * 60 + CLOCK_SKEW_SECONDS
      || claims.iat > now + CLOCK_SKEW_SECONDS
    ) throw invalid();

    let localTenantId = '';
    try { localTenantId = localStorage.getItem('central_tenant_id') || ''; } catch { /* ignore */ }
    if (!localTenantId || claims.tenantId !== localTenantId) {
      throw new Error('هذا الرمز لا يخص هذه المنشأة.');
    }
    if (AuthServiceSupportAccess.isConsumed(claims.jti)) {
      throw new Error('تم استخدام هذا الرمز من قبل.');
    }
    return claims;
  }
}
