import type { DatabaseManager } from '../../../database/repositories/databaseManager';

/**
 * Activity-specific work queues for "My tasks".
 *
 * Each activity contributes its own real operational items (not just relabeled
 * generic ones): factories see production orders and maintenance work orders,
 * restaurants see reservations and bills waiting to be settled, showrooms see
 * quotations about to expire. Every source is isolated in try/catch so a missing
 * table never breaks the page.
 */

export interface ActivityTask {
  key: string;
  badge: string;
  title: string;
  subtitle: string;
  meta: string;
  link: string;
  tone: 'danger' | 'warning' | 'primary' | 'muted';
}

export interface ActivityTaskContext {
  db: DatabaseManager;
  today: string;
  userNames: string[];
}

export interface ActivityTaskSection {
  /** Summary chip label. */
  label: string;
  /** Route the summary chip opens. */
  link: string;
  load: (ctx: ActivityTaskContext) => Promise<ActivityTask[]>;
}

const safeAsync = async <T,>(fn: () => Promise<T[]>): Promise<T[]> => {
  try {
    return await fn();
  } catch {
    return [];
  }
};

const PRIORITY_TONE = (priority: string | null | undefined): ActivityTask['tone'] =>
  priority === 'URGENT' || priority === 'HIGH' ? 'danger' : 'primary';

const productionOrders: ActivityTaskSection = {
  label: 'أوامر الإنتاج',
  link: '/manufacturing/orders',
  load: ({ db, today }) =>
    safeAsync(async () =>
      (await db
        .queryAsync<{ id: string; orderNumber: string; productName: string | null; quantity: number; status: string; priority: string; dueDate: string | null }>(
          `SELECT o.id, o.order_number AS orderNumber, p.name AS productName, o.quantity,
                  o.status, o.priority, o.due_date AS dueDate
           FROM production_orders o LEFT JOIN products p ON p.id = o.product_id
           WHERE o.status IN ('PLANNED','RELEASED','IN_PROGRESS')
           ORDER BY CASE WHEN o.due_date IS NOT NULL AND o.due_date < ? THEN 0 ELSE 1 END,
                    o.due_date ASC LIMIT 15`,
          [today],
        ))
        .map((o) => {
          const late = !!o.dueDate && o.dueDate < today;
          const stage = o.status === 'IN_PROGRESS' ? 'قيد التنفيذ' : o.status === 'RELEASED' ? 'جاهز للتشغيل' : 'مخطط';
          return {
            key: `po-${o.id}`,
            badge: late ? 'أمر إنتاج متأخر' : 'أمر إنتاج',
            title: `${o.orderNumber} · ${o.productName ?? 'منتج'}`,
            subtitle: `الكمية ${o.quantity} · ${stage}`,
            meta: o.dueDate ? `التسليم: ${o.dueDate}` : '',
            link: `/manufacturing/orders/${o.id}`,
            tone: late ? 'danger' : PRIORITY_TONE(o.priority),
          } satisfies ActivityTask;
        }),
    ),
};

const maintenanceOrders: ActivityTaskSection = {
  label: 'أوامر الصيانة',
  link: '/operations/maintenance',
  load: ({ db, today, userNames }) =>
    safeAsync(async () => {
      const assigned = userNames.length
        ? `AND (technician_name IS NULL OR technician_name IN (${userNames.map(() => '?').join(',')}))`
        : '';
      return (await db
        .queryAsync<{ id: string; woNumber: string; title: string; priority: string; status: string; scheduledDate: string | null }>(
          `SELECT id, wo_number AS woNumber, title, priority, status, scheduled_date AS scheduledDate
           FROM cmms_work_orders
           WHERE status IN ('OPEN','IN_PROGRESS','ON_HOLD','PENDING_TEST') ${assigned}
           ORDER BY CASE priority WHEN 'URGENT' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END, scheduled_date ASC LIMIT 10`,
          userNames,
        ))
        .map((w) => ({
          key: `wo-${w.id}`,
          badge: 'صيانة آلات',
          title: `${w.woNumber} · ${w.title}`,
          subtitle: w.status === 'PENDING_TEST' ? 'بانتظار اختبار ما بعد الصيانة' : w.status === 'IN_PROGRESS' ? 'قيد التنفيذ' : 'مفتوح',
          meta: w.scheduledDate ? `الموعد: ${w.scheduledDate}` : '',
          link: '/operations/maintenance',
          tone: w.scheduledDate && w.scheduledDate < today ? 'danger' : PRIORITY_TONE(w.priority),
        }));
    }),
};

const reservations: ActivityTaskSection = {
  label: 'حجوزات اليوم',
  link: '/restaurant/reservations',
  load: ({ db, today }) =>
    safeAsync(async () =>
      (await db
        .queryAsync<{ id: string; reservationNumber: string; guestCount: number; reservedAt: string; customerName: string | null }>(
          `SELECT r.id, r.reservation_number AS reservationNumber, r.guest_count AS guestCount,
                  r.reserved_at AS reservedAt, c.name AS customerName
           FROM restaurant_reservations r LEFT JOIN customers c ON c.id = r.customer_id
           WHERE r.status = 'PENDING' AND substr(r.reserved_at, 1, 10) >= ?
           ORDER BY r.reserved_at ASC LIMIT 15`,
          [today],
        ))
        .map((r) => ({
          key: `rs-${r.id}`,
          badge: 'حجز طاولة',
          title: `${r.customerName ?? 'ضيف'} · ${r.guestCount} أفراد`,
          subtitle: r.reservationNumber,
          meta: r.reservedAt.replace('T', ' ').slice(0, 16),
          link: '/restaurant/reservations',
          tone: r.reservedAt.slice(0, 10) === today ? 'warning' : 'primary',
        })),
    ),
};

const billRequests: ActivityTaskSection = {
  label: 'فواتير بانتظار التحصيل',
  link: '/restaurant/orders',
  load: ({ db }) =>
    safeAsync(async () =>
      (await db
        .queryAsync<{ id: string; orderNumber: string; serviceMode: string; tableName: string | null; billRequested: number }>(
          `SELECT o.id, o.order_number AS orderNumber, o.service_mode AS serviceMode,
                  COALESCE(t.label, CAST(t.table_number AS TEXT)) AS tableName, o.bill_requested AS billRequested
           FROM restaurant_orders o LEFT JOIN restaurant_tables t ON t.id = o.table_id
           WHERE o.status = 'OPEN'
           ORDER BY o.bill_requested DESC, o.created_at ASC LIMIT 15`,
        ))
        .map((o) => ({
          key: `bo-${o.id}`,
          badge: o.billRequested ? 'طلب الحساب' : 'طلب مفتوح',
          title: `${o.orderNumber}${o.tableName ? ` · طاولة ${o.tableName}` : ''}`,
          subtitle:
            o.serviceMode === 'DELIVERY' ? 'توصيل' : o.serviceMode === 'TAKEAWAY' ? 'سفري' : o.serviceMode === 'COUNTER' ? 'كاونتر' : 'صالة',
          meta: o.billRequested ? 'العميل طلب الحساب' : 'لم يُسدَّد بعد',
          link: '/restaurant/orders',
          tone: o.billRequested ? 'danger' : 'warning',
        })),
    ),
};

const expiringQuotations: ActivityTaskSection = {
  label: 'عروض أسعار للمتابعة',
  link: '/quotations',
  load: ({ db, today }) =>
    safeAsync(async () =>
      (await db
        .queryAsync<{ id: string; quotationNumber: string; customerName: string | null; validUntil: string }>(
          `SELECT id, quotation_number AS quotationNumber, customer_name AS customerName, valid_until AS validUntil
           FROM quotations
           WHERE status = 'PENDING' AND valid_until <= date(?, '+7 day')
           ORDER BY valid_until ASC LIMIT 15`,
          [today],
        ))
        .map((q) => {
          const expired = q.validUntil < today;
          return {
            key: `qt-${q.id}`,
            badge: expired ? 'عرض منتهٍ' : 'عرض يوشك على الانتهاء',
            title: `${q.quotationNumber} · ${q.customerName ?? 'عميل'}`,
            subtitle: 'اتصل بالعميل لتحويله إلى فاتورة أو تجديده',
            meta: `ينتهي: ${q.validUntil}`,
            link: `/quotations/${q.id}`,
            tone: expired ? 'danger' : 'warning',
          } satisfies ActivityTask;
        }),
    ),
};

const ACTIVITY_TASK_SECTIONS: Record<string, ActivityTaskSection[]> = {
  manufacturing: [productionOrders, maintenanceOrders],
  restaurant: [billRequests, reservations],
  ceramics: [expiringQuotations],
  showroom: [expiringQuotations],
  custom: [expiringQuotations],
};

export function getActivityTaskSections(businessType: string): ActivityTaskSection[] {
  return ACTIVITY_TASK_SECTIONS[businessType] ?? [];
}
