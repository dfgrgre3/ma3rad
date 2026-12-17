import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PlatformStaffAuthService } from './PlatformStaffAuthService';
import { PlatformAuthorizationService } from './PlatformAuthorizationService';
import { centralAuditService } from './CentralAuditService';
import type {
  PlatformSupportTicket,
  PlatformSupportMessage,
  PlatformCannedReply,
  PlatformRemoteSession,
  PlatformSupportTicketDetails,
} from './platformTypes';
import { nowIso, toNumber, safeJsonArray } from './platformUtils';

export class PlatformSupportService {
  private db = DatabaseManager.getInstance();

  private static requirePlatformAccess(modules: string | string[], action?: string) {
    const user = AuthService.getCurrentUser();
    if (!user || !user.isActive) {
      throw new Error('هذه العملية تتطلب جلسة منصة صالحة.');
    }

    if (user.role === 'SUPER_ADMIN') {
      return user;
    }

    const allowedRoles = new Set(['PLATFORM_ADMIN', 'SUPPORT_AGENT', 'OPERATIONS_ENGINEER', 'BILLING_SPECIALIST', 'LICENSE_MANAGER']);
    if (!allowedRoles.has(String(user.role))) {
      throw new Error('هذه العملية متاحة لمستخدمي المنصة المصرح لهم فقط.');
    }

    const permissionsOverride = PlatformStaffAuthService.getCurrentPermissionsOverride();
    const required = Array.isArray(modules) ? modules : [modules];
    const permitted = required.some((moduleKey) => {
      if (action && action.startsWith('platform.')) {
        return PlatformAuthorizationService.canAccessPermission(user.role, action, permissionsOverride);
      }
      return PlatformAuthorizationService.canAccessModule(user.role, moduleKey, permissionsOverride)
        && (!action || PlatformAuthorizationService.canAccessModule(user.role, action, permissionsOverride));
    });

    if (!permitted) {
      throw new Error('لا تملك صلاحية تنفيذ هذه العملية.');
    }

    return user;
  }

  private audit(
    action: string,
    entityType: string,
    entityId: string | null,
    details?: unknown,
    options?: {
      severity?: import('./platformTypes').AuditSeverity;
      status?: import('./platformTypes').AuditStatus;
      actorType?: import('./platformTypes').AuditActorType;
      tenantId?: string | null;
      deviceId?: string | null;
      deviceName?: string | null;
      ipAddress?: string | null;
      oldValues?: unknown;
      newValues?: unknown;
      errorMessage?: string | null;
    }
  ): void {
    const actor = AuthService.getCurrentUser();
    if (!actor) throw new Error('هذه العملية تتطلب جلسة منصة صالحة.');
    centralAuditService.log(actor, {
      action,
      entityType,
      entityId,
      details,
      severity: options?.severity,
      status: options?.status,
      actorType: options?.actorType,
      tenantId: options?.tenantId,
      deviceId: options?.deviceId,
      deviceName: options?.deviceName,
      ipAddress: options?.ipAddress,
      oldValues: options?.oldValues,
      newValues: options?.newValues,
      errorMessage: options?.errorMessage,
    });
  }

  // ─── Support Tickets ──────────────────────────────────────────────────────────

  public listSupportTickets(search = '', status = ''): PlatformSupportTicket[] {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.view');

    const where: string[] = [];
    const params: (string | number)[] = [];

    if (search) {
      where.push('(st.subject LIKE ? OR st.id LIKE ? OR t.name LIKE ? OR t.code LIKE ?)');
      const term = `%${search}%`;
      params.push(term, term, term, term);
    }
    if (status) {
      where.push('st.status = ?');
      params.push(status);
    }

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const rows = this.db.query<any>(
      `SELECT st.*, t.name AS tenantName, t.code AS tenantCode
       FROM platform_support_tickets st
       JOIN platform_tenants t ON t.id = st.tenant_id
       ${whereSql}
       ORDER BY st.created_at DESC`,
      params
    );

    return rows.map(this.mapTicket);
  }

  public createSupportTicket(input: {
    tenantId: string;
    subject: string;
    description?: string;
    category?: string;
    priority?: PlatformSupportTicket['priority'];
    assignedTo?: string | null;
  }): PlatformSupportTicket {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.create');

    const tenant = this.db.query<any>('SELECT * FROM platform_tenants WHERE id = ?', [input.tenantId])[0];
    if (!tenant) throw new Error('العميل غير موجود.');

    const id = `st_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = nowIso();

    this.db.run(
      `INSERT INTO platform_support_tickets
        (id, tenant_id, subject, description, priority, status, assigned_to, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)`,
      [id, input.tenantId, input.subject.trim(), input.description?.trim() ?? null, input.priority ?? 'MEDIUM', input.assignedTo ?? null, now, now]
    );

    this.audit('إنشاء تذكرة دعم', 'SUPPORT_TICKET', id, { tenantId: input.tenantId, subject: input.subject });

    const ticket = this.getSupportTicket(id);
    if (!ticket) throw new Error('فشل إنشاء التذكرة.');
    return ticket;
  }

  public getSupportTicket(id: string): PlatformSupportTicket | null {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.view');
    const row = this.db.query<any>('SELECT * FROM platform_support_tickets WHERE id = ?', [id])[0];
    return row ? this.mapTicket(row) : null;
  }

  public deleteSupportTicket(id: string): { id: string; deleted: true } {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.delete');

    const ticket = this.getSupportTicket(id);
    if (!ticket) throw new Error('التذكرة غير موجودة.');

    // Messages and remote sessions cascade via their foreign keys.
    this.db.run('DELETE FROM platform_support_tickets WHERE id = ?', [id]);
    this.audit('حذف تذكرة دعم', 'SUPPORT_TICKET', id, { subject: ticket.subject });
    return { id, deleted: true };
  }

  public setSupportTicketStatus(id: string, status: PlatformSupportTicket['status']): PlatformSupportTicket {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.update');

    const ticket = this.getSupportTicket(id);
    if (!ticket) throw new Error('التذكرة غير موجودة.');

    const now = nowIso();
    const updates = ['status = ?', 'updated_at = ?'];
    const params: (string | number)[] = [status, now];

    if (status === 'RESOLVED' || status === 'CLOSED') {
      updates.push('resolved_at = ?');
      params.push(now);
    }

    this.db.run(`UPDATE platform_support_tickets SET ${updates.join(', ')} WHERE id = ?`, [...params, id]);

    this.audit('تغيير حالة التذكرة', 'SUPPORT_TICKET', id, { status });

    const updated = this.getSupportTicket(id);
    if (!updated) throw new Error('فشل تحديث التذكرة.');
    return updated;
  }

  public assignSupportTicket(id: string, assignedTo: string | null): PlatformSupportTicket {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.update');

    const ticket = this.getSupportTicket(id);
    if (!ticket) throw new Error('التذكرة غير موجودة.');

    if (assignedTo) {
      const staff = this.db.query<any>('SELECT * FROM platform_staff WHERE id = ?', [assignedTo])[0];
      if (!staff) throw new Error('الموظف غير موجود.');
    }

    const now = nowIso();
    this.db.run('UPDATE platform_support_tickets SET assigned_to = ?, updated_at = ? WHERE id = ?', [assignedTo, now, id]);

    this.audit(assignedTo ? 'تعيين تذكرة' : 'إلغاء تعيين تذكرة', 'SUPPORT_TICKET', id, { assignedTo });

    const updated = this.getSupportTicket(id);
    if (!updated) throw new Error('فشل تحديث التذكرة.');
    return updated;
  }

  public setSupportTicketPriority(id: string, priority: PlatformSupportTicket['priority']): PlatformSupportTicket {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.update');

    const ticket = this.getSupportTicket(id);
    if (!ticket) throw new Error('التذكرة غير موجودة.');

    const now = nowIso();
    this.db.run('UPDATE platform_support_tickets SET priority = ?, updated_at = ? WHERE id = ?', [priority, now, id]);

    this.audit('تغيير أولوية التذكرة', 'SUPPORT_TICKET', id, { priority });

    const updated = this.getSupportTicket(id);
    if (!updated) throw new Error('فشل تحديث التذكرة.');
    return updated;
  }

  public rateSupportTicket(id: string, rating: number, feedback?: string): PlatformSupportTicket {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.update');

    const ticket = this.getSupportTicket(id);
    if (!ticket) throw new Error('التذكرة غير موجودة.');

    if (rating < 1 || rating > 5) throw new Error('التقييم يجب أن يكون بين 1 و 5.');

    const now = nowIso();
    this.db.run(
      'UPDATE platform_support_tickets SET rating = ?, feedback = ?, rated_at = ?, updated_at = ? WHERE id = ?',
      [rating, feedback ?? null, now, now, id]
    );

    this.audit('تقييم تذكرة', 'SUPPORT_TICKET', id, { rating, feedback });

    const updated = this.getSupportTicket(id);
    if (!updated) throw new Error('فشل تحديث التذكرة.');
    return updated;
  }

  public requestRemoteAccess(id: string, requested: boolean, durationMinutes = 60): PlatformSupportTicket {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.remote');

    const ticket = this.getSupportTicket(id);
    if (!ticket) throw new Error('التذكرة غير موجودة.');

    const now = nowIso();
    const clampedDuration = Math.min(480, Math.max(1, Math.round(Number(durationMinutes) || 60)));
    const actor = AuthService.getCurrentUser();
    const actorId = actor ? String((actor as any).id ?? '') || null : null;
    if (requested) {
      this.db.run(
        'UPDATE platform_support_tickets SET remote_access_requested = 1, remote_access_requested_at = ?, remote_access_requested_by = ?, remote_access_duration_minutes = ?, updated_at = ? WHERE id = ?',
        [now, actorId, clampedDuration, now, id]
      );
    } else {
      // Cancelling must revoke any previously granted approval (mirrors central).
      this.db.run(
        'UPDATE platform_support_tickets SET remote_access_requested = 0, remote_access_requested_at = ?, remote_access_requested_by = NULL, remote_access_approved = 0, remote_access_approved_at = NULL, remote_access_approved_by = NULL, remote_access_duration_minutes = NULL, updated_at = ? WHERE id = ?',
        [now, now, id]
      );
    }

    this.audit(requested ? 'طلب وصول عن بعد' : 'إلغاء طلب وصول عن بعد', 'SUPPORT_TICKET', id, { durationMinutes });

    const updated = this.getSupportTicket(id);
    if (!updated) throw new Error('فشل تحديث التذكرة.');
    return updated;
  }

  public approveRemoteAccess(id: string, approved: boolean): PlatformSupportTicket {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.remote');

    const ticket = this.getSupportTicket(id);
    if (!ticket) throw new Error('التذكرة غير موجودة.');
    if (approved && !ticket.remoteAccessRequested) {
      throw new Error('لا يمكن اعتماد الوصول عن بعد دون طلب معلّق.');
    }
    const actor = AuthService.getCurrentUser();
    const actorId = actor ? String((actor as any).id ?? '') || null : null;
    // Four-eyes (mirrors central): the requester cannot approve their own request.
    if (approved && ticket.remoteAccessRequestedBy && actorId && ticket.remoteAccessRequestedBy === actorId) {
      throw new Error('لا يمكنك اعتماد طلب الوصول عن بعد الخاص بك — يلزم معتمِد آخر.');
    }

    const now = nowIso();
    this.db.run(
      'UPDATE platform_support_tickets SET remote_access_approved = ?, remote_access_approved_at = ?, remote_access_approved_by = ?, updated_at = ? WHERE id = ?',
      [approved ? 1 : 0, approved ? now : null, approved ? actorId : null, now, id]
    );

    this.audit(approved ? 'الموافقة على وصول عن بعد' : 'رفض وصول عن بعد', 'SUPPORT_TICKET', id, {});

    const updated = this.getSupportTicket(id);
    if (!updated) throw new Error('فشل تحديث التذكرة.');
    return updated;
  }

  // ─── Support Messages ─────────────────────────────────────────────────────────

  public addSupportMessage(input: {
    ticketId: string;
    authorId?: string;
    authorType?: 'STAFF' | 'TENANT';
    authorName?: string;
    authorRole?: 'CUSTOMER' | 'SUPPORT' | 'SYSTEM';
    body: string;
    internal?: boolean;
    isInternal?: boolean;
    attachmentUrl?: string | null;
    attachmentName?: string | null;
    attachmentSize?: string | null;
  }): PlatformSupportMessage {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.message');

    const ticket = this.getSupportTicket(input.ticketId);
    if (!ticket) throw new Error('التذكرة غير موجودة.');

    const actor = AuthService.getCurrentUser();
    let authorName = input.authorName?.trim() || '';
    if (!authorName && input.authorId) {
      const staff = this.db.query<any>('SELECT full_name, username FROM platform_staff WHERE id = ?', [input.authorId])[0];
      if (staff) authorName = String(staff.full_name || staff.username || '');
    }
    if (!authorName && actor) authorName = String((actor as any).fullName || (actor as any).username || (actor as any).email || '');
    if (!authorName) authorName = input.authorType === 'TENANT' ? 'العميل' : 'فريق الدعم';

    const authorRole: 'CUSTOMER' | 'SUPPORT' | 'SYSTEM' =
      input.authorRole ?? (input.authorType === 'TENANT' ? 'CUSTOMER' : 'SUPPORT');

    const id = `sm_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = nowIso();
    const isInternal = input.internal ?? input.isInternal ?? false;

    this.db.run(
      `INSERT INTO platform_support_messages
        (id, ticket_id, author_name, author_role, body, attachment_url, attachment_name, is_internal, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.ticketId, authorName, authorRole, input.body.trim(), input.attachmentUrl ?? null, input.attachmentName ?? null, isInternal ? 1 : 0, now]
    );

    // Bump last_message_at and reopen resolved/closed tickets (mirrors central).
    this.db.run(
      `UPDATE platform_support_tickets SET last_message_at = ?, updated_at = ?,
         status = CASE WHEN status IN ('RESOLVED','CLOSED') THEN 'IN_PROGRESS' ELSE status END
       WHERE id = ?`,
      [now, now, input.ticketId]
    );

    this.audit('إضافة رسالة دعم', 'SUPPORT_MESSAGE', id, { ticketId: input.ticketId });

    const message = this.getSupportMessage(id);
    if (!message) throw new Error('فشل إضافة الرسالة.');
    return message;
  }

  public listSupportMessages(ticketId: string): PlatformSupportMessage[] {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.view');
    const rows = this.db.query<any>('SELECT * FROM platform_support_messages WHERE ticket_id = ? ORDER BY created_at', [ticketId]);
    return rows.map(this.mapMessage);
  }

  public getSupportMessage(id: string): PlatformSupportMessage | null {
    const row = this.db.query<any>('SELECT * FROM platform_support_messages WHERE id = ?', [id])[0];
    return row ? this.mapMessage(row) : null;
  }

  public getSupportTicketDetails(ticketId: string): PlatformSupportTicketDetails {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.view');

    const ticket = this.getSupportTicket(ticketId);
    if (!ticket) throw new Error('التذكرة غير موجودة.');

    const messages = this.listSupportMessages(ticketId);
    const tenant = this.db.query<any>('SELECT * FROM platform_tenants WHERE id = ?', [ticket.tenantId])[0];
    const assignedStaff = ticket.assignedTo ? this.db.query<any>('SELECT * FROM platform_staff WHERE id = ?', [ticket.assignedTo])[0] : null;

    return {
      ticket,
      messages,
      remoteSessions: this.listRemoteSessions(ticketId),
      tenant: tenant ? {
        id: String(tenant.id),
        code: String(tenant.code),
        name: String(tenant.name),
        email: tenant.email ?? null,
        phone: tenant.phone ?? null,
        status: tenant.status,
      } : null,
      assignedStaff: assignedStaff ? {
        id: String(assignedStaff.id),
        username: String(assignedStaff.username),
        fullName: String(assignedStaff.full_name),
        email: assignedStaff.email ?? null,
        role: String(assignedStaff.role),
      } : null,
    };
  }

  // ─── Canned Replies ───────────────────────────────────────────────────────────

  public listCannedReplies(): PlatformCannedReply[] {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.canned');
    const rows = this.db.query<any>('SELECT * FROM platform_support_canned_replies ORDER BY category, title');
    return rows.map(this.mapCannedReply);
  }

  public createCannedReply(input: { title: string; category?: string; body: string }): PlatformCannedReply {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.canned');

    const id = `cr_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = nowIso();

    this.db.run(
      `INSERT INTO platform_support_canned_replies (id, title, category, body, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [id, input.title.trim(), input.category ?? 'GENERAL', input.body.trim(), now]
    );

    this.audit('إنشاء رد جاهز', 'CANNED_REPLY', id, { title: input.title });

    const reply = this.getCannedReply(id);
    if (!reply) throw new Error('فشل إنشاء الرد الجاهز.');
    return reply;
  }

  public getCannedReply(id: string): PlatformCannedReply | null {
    const row = this.db.query<any>('SELECT * FROM platform_support_canned_replies WHERE id = ?', [id])[0];
    return row ? this.mapCannedReply(row) : null;
  }

  // ─── Remote Sessions ──────────────────────────────────────────────────────────

  public startRemoteSession(input: {
    ticketId: string;
    staffId?: string;
    tenantId?: string;
    technicianName?: string;
    durationMinutes?: number;
  }): PlatformRemoteSession {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.remote');

    const ticket = this.getSupportTicket(input.ticketId);
    if (!ticket) throw new Error('التذكرة غير موجودة.');
    if (!ticket.remoteAccessRequested || !ticket.remoteAccessApproved) {
      throw new Error('الوصول عن بعد يتطلب طلبًا معتمدًا وساريًا.');
    }

    const tenantId = input.tenantId ?? ticket.tenantId;
    const durationMinutes = Math.min(480, Math.max(1, Math.round(
      Number(input.durationMinutes ?? ticket.remoteAccessDurationMinutes ?? 60) || 60
    )));

    // One live session per ticket (mirrors central): expire stale rows first.
    const startedClock = nowIso();
    this.db.run(
      "UPDATE platform_remote_sessions SET status = 'TERMINATED', ended_at = COALESCE(ended_at, ?) WHERE ticket_id = ? AND status = 'ACTIVE' AND expires_at IS NOT NULL AND expires_at < ?",
      [startedClock, input.ticketId, startedClock]
    );
    const active = this.db.query<any>(
      "SELECT id FROM platform_remote_sessions WHERE ticket_id = ? AND status = 'ACTIVE' LIMIT 1",
      [input.ticketId]
    )[0];
    if (active) throw new Error('توجد جلسة وصول عن بعد نشطة بالفعل لهذه التذكرة.');

    let technicianName = input.technicianName?.trim() || '';
    if (!technicianName && input.staffId) {
      const staff = this.db.query<any>('SELECT full_name, username FROM platform_staff WHERE id = ?', [input.staffId])[0];
      if (staff) technicianName = String(staff.full_name || staff.username || '');
    }
    if (!technicianName) {
      const actor = AuthService.getCurrentUser();
      technicianName = String((actor as any)?.fullName || (actor as any)?.username || 'فني المنصة');
    }

    const id = `rs_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = startedClock;
    const expiresAt = new Date(Date.now() + durationMinutes * 60 * 1000).toISOString();

    this.db.run(
      `INSERT INTO platform_remote_sessions
        (id, ticket_id, tenant_id, technician_name, started_at, duration_minutes, status, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      [id, input.ticketId, tenantId, technicianName, now, durationMinutes, expiresAt]
    );

    this.audit('بدء جلسة وصول عن بعد', 'REMOTE_SESSION', id, { ticketId: input.ticketId, tenantId });

    const session = this.getRemoteSession(id);
    if (!session) throw new Error('فشل بدء الجلسة.');
    return session;
  }

  public endRemoteSession(sessionId: string, actionsSummary?: string): PlatformRemoteSession {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.remote');

    const session = this.getRemoteSession(sessionId);
    if (!session) throw new Error('الجلسة غير موجودة.');

    const now = nowIso();
    this.db.run(
      'UPDATE platform_remote_sessions SET status = \'COMPLETED\', ended_at = ?, actions_summary = ? WHERE id = ?',
      [now, actionsSummary ?? null, sessionId]
    );

    this.audit('إنهاء جلسة وصول عن بعد', 'REMOTE_SESSION', sessionId, { actionsSummary });

    const updated = this.getRemoteSession(sessionId);
    if (!updated) throw new Error('فشل إنهاء الجلسة.');
    return updated;
  }

  public listRemoteSessions(ticketId: string): PlatformRemoteSession[] {
    PlatformSupportService.requirePlatformAccess('support', 'platform.support.view');
    const rows = this.db.query<any>('SELECT * FROM platform_remote_sessions WHERE ticket_id = ? ORDER BY created_at DESC', [ticketId]);
    return rows.map(this.mapRemoteSession);
  }

  public getRemoteSession(id: string): PlatformRemoteSession | null {
    const row = this.db.query<any>('SELECT * FROM platform_remote_sessions WHERE id = ?', [id])[0];
    return row ? this.mapRemoteSession(row) : null;
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────────

  private mapTicket(row: any): PlatformSupportTicket {
    return {
      id: String(row.id),
      tenantId: String(row.tenant_id),
      subject: String(row.subject),
      description: String(row.description),
      category: row.category ?? null,
      priority: row.priority,
      status: row.status,
      assignedTo: row.assigned_to ?? null,
      remoteAccessRequested: Boolean(row.remote_access_requested),
      remoteAccessApproved: Boolean(row.remote_access_approved),
      remoteAccessDurationMinutes: row.remote_access_duration_minutes ?? null,
      remoteAccessExpiresAt: row.remote_access_expires_at ?? null,
      remoteAccessRequestedBy: row.remote_access_requested_by ?? null,
      remoteAccessApprovedBy: row.remote_access_approved_by ?? null,
      remoteAccessRequestedAt: row.remote_access_requested_at ?? null,
      remoteAccessApprovedAt: row.remote_access_approved_at ?? null,
      lastMessageAt: row.last_message_at ?? null,
      rating: row.rating ?? null,
      feedback: row.feedback ?? null,
      ratedAt: row.rated_at ?? null,
      resolvedAt: row.resolved_at ?? null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  private mapMessage(row: any): PlatformSupportMessage {
    return {
      id: String(row.id),
      ticketId: String(row.ticket_id),
      authorId: String(row.author_name ?? ''),
      authorType: row.author_role === 'CUSTOMER' ? 'TENANT' : 'STAFF',
      authorName: String(row.author_name ?? ''),
      authorRole: row.author_role ?? 'SUPPORT',
      body: String(row.body),
      isInternal: Boolean(row.is_internal),
      attachmentUrl: row.attachment_url ?? null,
      attachmentName: row.attachment_name ?? null,
      attachmentSize: row.attachment_size ?? null,
      createdAt: String(row.created_at),
    };
  }

  private mapCannedReply(row: any): PlatformCannedReply {
    return {
      id: String(row.id),
      title: String(row.title),
      category: row.category ?? 'GENERAL',
      body: String(row.body),
      createdAt: String(row.created_at),
      updatedAt: row.updated_at != null ? String(row.updated_at) : String(row.created_at),
    };
  }

  private mapRemoteSession(row: any): PlatformRemoteSession {
    return {
      id: String(row.id),
      ticketId: String(row.ticket_id),
      tenantId: String(row.tenant_id),
      staffId: '',
      technicianName: String(row.technician_name ?? ''),
      status: row.status,
      startedAt: String(row.started_at),
      endedAt: row.ended_at ?? null,
      expiresAt: row.expires_at ?? null,
      durationMinutes: toNumber(row.duration_minutes, 60),
      actionsSummary: row.actions_summary ?? null,
    };
  }
}

export const platformSupportService = new PlatformSupportService();