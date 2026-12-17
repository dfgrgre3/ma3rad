/**
 * Enhanced secret management for integration keys and API credentials.
 *
 * This service provides:
 * - Secure storage of secrets with encryption
 * - Masking of secrets in UI and logs
 * - Secret rotation capabilities
 * - Audit trail for secret access and changes
 */

import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { encryptSecret, decryptSecret, isEncryptedSecret, isSecureEncryptedSecret } from '../security/secretBox';

export interface SecretAuditLog {
  id: string;
  secretId: string;
  secretType: string;
  action: 'CREATED' | 'UPDATED' | 'ACCESSED' | 'ROTATED' | 'DELETED';
  userId: string;
  userName: string;
  timestamp: string;
  ipAddress?: string;
  details?: string;
}

/**
 * Mask a secret for display in UI or logs.
 * Shows only first 4 characters followed by asterisks.
 */
export function maskSecret(secret: string | null | undefined): string {
  if (!secret) return '';
  if (isEncryptedSecret(secret)) {
    // For encrypted secrets, show a placeholder
    return '•••••••••••• (مشفر)';
  }
  const visible = Math.min(4, secret.length);
  const masked = '*'.repeat(Math.max(8, secret.length - visible));
  return secret.slice(0, visible) + masked;
}

/**
 * Mask a secret for display showing first and last characters.
 * Useful for partial verification without full exposure.
 */
export function maskSecretPartial(secret: string | null | undefined): string {
  if (!secret) return '';
  if (isEncryptedSecret(secret)) {
    return '•••••••••••• (مشفر)';
  }
  if (secret.length <= 8) {
    return maskSecret(secret);
  }
  const first = secret.slice(0, 4);
  const last = secret.slice(-4);
  const middle = '*'.repeat(secret.length - 8);
  return `${first}${middle}${last}`;
}

/**
 * Validate that a secret string meets minimum security requirements.
 */
export function validateSecretStrength(secret: string): { valid: boolean; issues: string[] } {
  const issues: string[] = [];

  if (!secret || secret.length < 16) {
    issues.push('المفتاح يجب أن يكون 16 حرف على الأقل');
  }

  if (secret === secret.toLowerCase()) {
    issues.push('يجب أن يحتوي على حروف كبيرة');
  }

  if (!/[0-9]/.test(secret)) {
    issues.push('يجب أن يحتوي على أرقام');
  }

  if (!/[^a-zA-Z0-9]/.test(secret)) {
    issues.push('يجب أن يحتوي على رموز خاصة');
  }

  return {
    valid: issues.length === 0,
    issues,
  };
}

export class SecretManager {
  private db = DatabaseManager.getInstance();

  private actor() {
    return AuthService.requireAuth();
  }

  /**
   * Log a secret-related action for audit purposes.
   */
  private logAction(input: {
    secretId: string;
    secretType: string;
    action: SecretAuditLog['action'];
    details?: string;
  }): void {
    const user = this.actor();
    const id = `audit_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;

    this.db.run(
      `INSERT INTO secret_audit_log
        (id, secret_id, secret_type, action, user_id, user_name, timestamp, details)
       VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?)`,
      [
        id,
        input.secretId,
        input.secretType,
        input.action,
        user.id,
        user.fullName || 'Unknown',
        input.details || null,
      ]
    );
  }

  /**
   * Store a secret with encryption and audit logging.
   */
  public async storeSecret(input: {
    id: string;
    type: string;
    value: string;
    rotate?: boolean;
  }): Promise<void> {
    const user = this.actor();

    // Validate secret strength
    const validation = validateSecretStrength(input.value);
    if (!validation.valid) {
      throw new Error(`المفتاح ضعيف: ${validation.issues.join(', ')}`);
    }

    // Encrypt the secret
    const encrypted = await encryptSecret(input.value);

    // Check if secret already exists
    const existing = (await this.db.queryAsync<{ value: string }>(
      `SELECT value FROM integration_secrets WHERE id = ?`,
      [input.id]
    ))[0];

    if (existing) {
      if (input.rotate) {
        const oldSecret = await decryptSecret(existing.value);
        const archivedSecret = await encryptSecret(oldSecret);
        await this.db.runAsync(
          `INSERT INTO integration_secrets_archive
            (id, secret_id, secret_type, value, rotated_at, rotated_by)
           VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, ?)`,
          [
            `archive_${Date.now()}_${input.id}`,
            input.id,
            input.type,
            archivedSecret,
            user.id,
          ]
        );
        this.logAction({
          secretId: input.id,
          secretType: input.type,
          action: 'ROTATED',
          details: 'Secret rotated by user',
        });
      } else {
        this.logAction({
          secretId: input.id,
          secretType: input.type,
          action: 'UPDATED',
          details: 'Secret updated by user',
        });
      }
    } else {
      this.logAction({
        secretId: input.id,
        secretType: input.type,
        action: 'CREATED',
        details: 'Secret created by user',
      });
    }

    // Store or update the secret
    await this.db.runAsync(
      `INSERT OR REPLACE INTO integration_secrets (id, type, value, updated_at, updated_by)
       VALUES (?, ?, ?, CURRENT_TIMESTAMP, ?)`,
      [input.id, input.type, encrypted, user.id]
    );
  }

  /**
   * Retrieve a secret (decrypted) with audit logging.
   */
  public async retrieveSecret(id: string): Promise<string | null> {
    const user = this.actor();

    const row = (await this.db.queryAsync<{ value: string; type: string }>(
      `SELECT value, type FROM integration_secrets WHERE id = ?`,
      [id]
    ))[0];

    if (!row) return null;

    // Log access
    this.logAction({
      secretId: id,
      secretType: row.type,
      action: 'ACCESSED',
      details: `Secret accessed by ${user.fullName}`,
    });

    const secret = await decryptSecret(row.value);
    if (secret && !isSecureEncryptedSecret(row.value)) {
      const encrypted = await encryptSecret(secret);
      await this.db.runAsync(
        'UPDATE integration_secrets SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [encrypted, id]
      );
    }
    return secret;
  }

  /** Re-seal legacy plaintext/device-derived values when integrations are used. */
  public async migrateLegacySecrets(): Promise<void> {
    const currentRows = this.db.query<{ id: string; value: string }>(
      'SELECT id, value FROM integration_secrets'
    );
    const archivedRows = this.db.query<{ id: string; value: string }>(
      'SELECT id, value FROM integration_secrets_archive'
    );

    for (const row of currentRows) {
      if (!row.value || isSecureEncryptedSecret(row.value)) continue;
      const encrypted = await encryptSecret(await decryptSecret(row.value));
      this.db.run(
        'UPDATE integration_secrets SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        [encrypted, row.id]
      );
    }
    for (const row of archivedRows) {
      if (!row.value || isSecureEncryptedSecret(row.value)) continue;
      const encrypted = await encryptSecret(await decryptSecret(row.value));
      this.db.run(
        'UPDATE integration_secrets_archive SET value = ? WHERE id = ?',
        [encrypted, row.id]
      );
    }

    const settings = this.db.query<{ value: string }>(
      'SELECT value FROM system_settings WHERE key = ?',
      ['restaurant.external_integrations']
    )[0];
    if (!settings?.value) return;

    const configs: unknown = JSON.parse(settings.value);
    if (!Array.isArray(configs)) {
      throw new Error('إعدادات تكاملات المطعم تالفة ولا يمكن ترحيل أسرارها.');
    }

    let changed = false;
    const secretFields = new Set([
      'apikey',
      'api_key',
      'webhooksecret',
      'webhook_secret',
      'webhooksigningsecret',
      'webhook_signing_secret',
    ]);
    const sealSecrets = async (value: unknown): Promise<unknown> => {
      if (Array.isArray(value)) return Promise.all(value.map(sealSecrets));
      if (!value || typeof value !== 'object') return value;
      const entries = await Promise.all(Object.entries(value).map(async ([key, child]) => {
        if (secretFields.has(key.toLowerCase()) && typeof child === 'string' && child) {
          if (isSecureEncryptedSecret(child)) return [key, child];
          changed = true;
          return [key, await encryptSecret(await decryptSecret(child))];
        }
        return [key, await sealSecrets(child)];
      }));
      return Object.fromEntries(entries);
    };

    const securedConfigs = await sealSecrets(configs);
    if (changed) {
      this.db.executeTransaction((db) => {
        db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
          'restaurant.external_integrations',
          JSON.stringify(securedConfigs),
        ]);
      });
    }
  }

  /**
   * Get a masked version of a secret for display (no decryption, no audit log).
   */
  public getMaskedSecret(id: string): string | null {
    const row = this.db.query<{ value: string }>(
      `SELECT value FROM integration_secrets WHERE id = ?`,
      [id]
    )[0];

    if (!row) return null;
    return maskSecret(row.value);
  }

  /**
   * Delete a secret with audit logging.
   */
  public deleteSecret(id: string): void {
    const row = this.db.query<{ type: string }>(
      `SELECT type FROM integration_secrets WHERE id = ?`,
      [id]
    )[0];

    if (!row) return;

    this.logAction({
      secretId: id,
      secretType: row.type,
      action: 'DELETED',
      details: 'Secret deleted by user',
    });

    this.db.run(`DELETE FROM integration_secrets WHERE id = ?`, [id]);
  }

  /**
   * Get audit log for a specific secret.
   */
  public getAuditLog(secretId: string, limit = 50): SecretAuditLog[] {
    return this.db.query<SecretAuditLog>(
      `SELECT id, secret_id AS secretId, secret_type AS secretType, action,
              user_id AS userId, user_name AS userName, timestamp, details
       FROM secret_audit_log
       WHERE secret_id = ?
       ORDER BY timestamp DESC
       LIMIT ?`,
      [secretId, limit]
    );
  }

  /**
   * Get all secrets (masked) for a user with appropriate permissions.
   */
  public getAllSecrets(): Array<{ id: string; type: string; maskedValue: string; updatedAt: string }> {
    const rows = this.db.query<{ id: string; type: string; value: string; updatedAt: string }>(
      `SELECT id, type, value, updated_at AS updatedAt
       FROM integration_secrets
       ORDER BY updated_at DESC`
    );

    return rows.map((row) => ({
      id: row.id,
      type: row.type,
      maskedValue: maskSecret(row.value),
      updatedAt: row.updatedAt,
    }));
  }
}

export const secretManager = new SecretManager();
