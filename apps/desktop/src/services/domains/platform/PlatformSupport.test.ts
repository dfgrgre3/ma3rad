import { test } from 'node:test';
import assert from 'node:assert/strict';
import type {
  PlatformSupportTicket,
  PlatformSupportMessage,
  PlatformCannedReply,
  PlatformRemoteSession,
  PlatformSupportTicketDetails,
} from './platformTypes';
import { mapCentralTicket, mapCentralMessage, mapPriorityToCentral } from '../../../pages/platform/PlatformSupportPage/mappers';

test('should model support ticket with SLA, ratings, and remote access duration', () => {
  const ticket: PlatformSupportTicket = {
    id: 'tkt_001',
    tenantId: 'tenant_abc',
    tenantName: 'شركة السيراميك الذهبي',
    subject: 'توقف مزامنة نقطة البيع في فرع المعادي',
    description: 'فشل إرسال الفواتير لمركز المنصة مع كود خطأ 504',
    priority: 'HIGH',
    status: 'IN_PROGRESS',
    assignedTo: 'مهندس أحمد كمال',
    remoteAccessRequested: true,
    remoteAccessApproved: true,
    remoteAccessDurationMinutes: 60,
    remoteAccessExpiresAt: '2026-11-14T22:30:00Z',
    slaDueAt: '2026-11-15T04:00:00Z',
    firstRespondedAt: '2026-11-14T20:45:00Z',
    rating: 5,
    feedback: 'تم الحل بسرعة واحترافية ممتازة',
    createdAt: '2026-11-14T20:00:00Z',
    updatedAt: '2026-11-14T21:00:00Z',
  };

  assert.strictEqual(ticket.priority, 'HIGH');
  assert.strictEqual(ticket.remoteAccessApproved, true);
  assert.strictEqual(ticket.remoteAccessDurationMinutes, 60);
  assert.strictEqual(ticket.rating, 5);
  assert.ok(ticket.slaDueAt);
});

test('should differentiate between customer messages and internal notes', () => {
  const publicMsg: PlatformSupportMessage = {
    id: 'msg_01',
    ticketId: 'tkt_001',
    authorId: 'staff_001',
    authorType: 'STAFF',
    authorName: 'مسؤول الدعم',
    authorRole: 'SUPPORT',
    body: 'أهلاً بك، جارٍ فحص سجلات المزامنة الآن.',
    isInternal: false,
    createdAt: '2026-11-14T20:10:00Z',
  };

  const internalNote: PlatformSupportMessage = {
    id: 'msg_02',
    ticketId: 'tkt_001',
    authorId: 'staff_002',
    authorType: 'STAFF',
    authorName: 'أحمد كمال',
    authorRole: 'SUPPORT',
    body: 'ملاحظة: جهاز العميل لم يقم بتحديث الـ Schema إلى الإصدار 155.',
    isInternal: true,
    createdAt: '2026-11-14T20:15:00Z',
  };

  assert.strictEqual(publicMsg.isInternal, false);
  assert.strictEqual(internalNote.isInternal, true);
  assert.strictEqual(internalNote.authorRole, 'SUPPORT');
});

test('should model canned replies for fast responses', () => {
  const reply: PlatformCannedReply = {
    id: 'cr_01',
    title: 'طلب تفاصيل إضافية',
    category: 'DIAGNOSIS',
    body: 'نرجو تزويدنا برقم الفاتورة وصورة الخطأ الظاهر.',
    createdAt: '2026-11-14T20:00:00Z',
    updatedAt: '2026-11-14T20:00:00Z',
  };

  assert.strictEqual(reply.category, 'DIAGNOSIS');
  assert.ok(reply.title);
  assert.ok(reply.body.includes('نرجو تزويدنا'));
});

test('should model remote access session logs with duration and status', () => {
  const session: PlatformRemoteSession = {
    id: 'rsess_01',
    ticketId: 'tkt_001',
    tenantId: 'tenant_abc',
    staffId: 'staff_001',
    technicianName: 'مهندس أحمد كمال',
    startedAt: '2026-11-14T20:30:00Z',
    endedAt: '2026-11-14T21:10:00Z',
    durationMinutes: 40,
    actionsSummary: 'إعادة تشغيل خدمة المزامنة المحلية وتحديث التوكن',
    status: 'COMPLETED',
  };

  assert.strictEqual(session.status, 'COMPLETED');
  assert.strictEqual(session.durationMinutes, 40);
  assert.ok(session.actionsSummary);
});

test('central ticket mapper preserves remote-access duration/expiry and requester/approver', () => {
  const mapped = mapCentralTicket({
    id: 'tkt_002',
    tenantId: 'tenant_abc',
    subject: 'Central mapping',
    category: 'TECHNICAL',
    priority: 'NORMAL',
    status: 'IN_PROGRESS',
    remoteAccessRequested: true,
    remoteAccessApproved: true,
    remoteAccessDurationMinutes: 45,
    remoteAccessExpiresAt: '2026-12-17T10:00:00Z',
    remoteAccessRequestedBy: 'staff_1',
    remoteAccessApprovedBy: 'staff_2',
    lastMessageAt: '2026-12-17T08:00:00Z',
    createdAt: '2026-12-17T07:00:00Z',
    updatedAt: '2026-12-17T08:00:00Z',
  });

  assert.strictEqual(mapped.priority, 'MEDIUM', 'NORMAL maps to the UI MEDIUM priority');
  assert.strictEqual(mapPriorityToCentral('MEDIUM'), 'NORMAL');
  assert.strictEqual(mapped.remoteAccessDurationMinutes, 45);
  assert.strictEqual(mapped.remoteAccessExpiresAt, '2026-12-17T10:00:00Z');
  assert.strictEqual(mapped.remoteAccessRequestedBy, 'staff_1');
  assert.strictEqual(mapped.remoteAccessApprovedBy, 'staff_2');
  assert.strictEqual(mapped.lastMessageAt, '2026-12-17T08:00:00Z');
});

test('central message mapper keeps internal notes distinguishable', () => {
  const internal = mapCentralMessage({
    id: 'msg_10', ticket_id: 'tkt_002', author_type: 'STAFF',
    author_name: 'Support', body: 'internal note', internal: true,
    created_at: '2026-12-17T08:05:00Z',
  });
  assert.strictEqual(internal.isInternal, true);
  assert.strictEqual(internal.authorRole, 'SUPPORT');

  const customer = mapCentralMessage({
    id: 'msg_11', ticketId: 'tkt_002', authorType: 'TENANT',
    authorName: 'Client', body: 'public reply', isInternal: false,
    createdAt: '2026-12-17T08:06:00Z',
  });
  assert.strictEqual(customer.isInternal, false);
  assert.strictEqual(customer.authorRole, 'CUSTOMER');
});

test('should aggregate complete ticket details structure', () => {
  const details: PlatformSupportTicketDetails = {
    ticket: {
      id: 'tkt_001',
      tenantId: 'tenant_abc',
      subject: 'استفسار عن الفوترة',
      priority: 'LOW',
      status: 'OPEN',
      remoteAccessRequested: false,
      remoteAccessApproved: false,
      createdAt: '2026-11-14T20:00:00Z',
      updatedAt: '2026-11-14T20:00:00Z',
    },
    messages: [],
    remoteSessions: [],
    tenant: {
      id: 'tenant_abc',
      code: 'ABC',
      name: 'Tenant ABC',
      email: 'tenant@example.com',
      phone: '+1234567890',
      status: 'ACTIVE',
    },
    assignedStaff: {
      id: 'staff_001',
      username: 'support_staff',
      fullName: 'Support Staff',
      email: 'support@example.com',
      role: 'SUPPORT_AGENT',
    },
  };

  assert.strictEqual(details.ticket.subject, 'استفسار عن الفوترة');
  assert.ok(Array.isArray(details.messages));
  assert.ok(Array.isArray(details.remoteSessions));
});
