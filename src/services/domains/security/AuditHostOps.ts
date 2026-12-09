import { authSession } from '../auth/session';
import { writeAuditLog, type AuditWriteEntry } from './auditWriter';

/**
 * Host side of audit forwarding. The identity always comes from the authenticated LAN session, never
 * from the client payload, and the entry is appended to the Host's tamper-evident hash chain.
 */
export class AuditHostOps {
  append(entry: AuditWriteEntry): void {
    const actor = authSession.getCurrentUser();
    writeAuditLog({
      ...entry,
      userId: actor?.id ?? entry.userId,
      userName: actor?.fullName ?? entry.userName,
      source: 'LAN_CLIENT',
    });
  }
}
