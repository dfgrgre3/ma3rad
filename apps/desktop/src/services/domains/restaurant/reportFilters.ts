/**
 * Optional sales filters shared by the restaurant dashboard queries so every
 * widget aggregates the same set of orders and the numbers stay reconcilable.
 */
export interface RestaurantReportFilters {
  /** Order channel: POS or QR. */
  channel?: string;
  /** Service mode: DINE_IN, TAKEAWAY, DELIVERY or COUNTER. */
  serviceMode?: string;
  /** Collection status of the order's posted invoices: PAID, PARTIAL or UNPAID. */
  paymentStatus?: string;
  /** Advanced: restrict to these branches (always intersected with the actor's branch scope). */
  branchIds?: string[];
  waiterId?: string;
  customerId?: string;
}

export const REPORT_CHANNELS = ['POS', 'QR'] as const;
export const REPORT_SERVICE_MODES = ['DINE_IN', 'TAKEAWAY', 'DELIVERY', 'COUNTER'] as const;
export const REPORT_PAYMENT_STATUSES = ['PAID', 'PARTIAL', 'UNPAID'] as const;

const pick = <T extends readonly string[]>(allowed: T, value?: string): T[number] | undefined =>
  value && (allowed as readonly string[]).includes(value) ? value : undefined;

/** WHERE fragments for a query whose restaurant_orders alias is `orderAlias`. Unknown values are ignored. */
export function reportFilterClauses(
  filters: RestaurantReportFilters | undefined,
  orderAlias = 'o',
): { clauses: string[]; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  const channel = pick(REPORT_CHANNELS, filters?.channel);
  const mode = pick(REPORT_SERVICE_MODES, filters?.serviceMode);
  const pay = pick(REPORT_PAYMENT_STATUSES, filters?.paymentStatus);
  if (channel) {
    // Legacy external-platform orders are counted as QR online orders.
    if (channel === 'QR') clauses.push(`(${orderAlias}.channel = 'QR' OR ${orderAlias}.channel = 'EXTERNAL')`);
    else { clauses.push(`${orderAlias}.channel = ?`); params.push(channel); }
  }
  if (mode) { clauses.push(`${orderAlias}.service_mode = ?`); params.push(mode); }
  if (pay) {
    clauses.push(
      `EXISTS (SELECT 1 FROM sales_invoices pf WHERE pf.restaurant_order_id = ${orderAlias}.id`
      + ` AND pf.invoice_status != 'VOID' AND pf.payment_status = ?)`,
    );
    params.push(pay);
  }
  if (filters?.branchIds?.length) {
    clauses.push(`${orderAlias}.branch_id IN (${filters.branchIds.map(() => '?').join(',')})`);
    params.push(...filters.branchIds);
  }
  if (filters?.waiterId) { clauses.push(`${orderAlias}.waiter_id = ?`); params.push(filters.waiterId); }
  if (filters?.customerId) { clauses.push(`${orderAlias}.customer_id = ?`); params.push(filters.customerId); }
  return { clauses, params };
}
