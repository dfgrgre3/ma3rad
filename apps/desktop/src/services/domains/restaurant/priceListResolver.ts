/**
 * Shared price-list resolver.
 *
 * The menu UI, POS, QR self-ordering and online ordering must all read the same
 * active price list for a branch/channel, otherwise the price a guest sees can
 * differ from the price saved on the order. Keeping the query here (instead of
 * per page) gives every sales channel one source of truth.
 */
export type PriceListChannel = 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'COUNTER';

interface Queryable {
  query<T = any>(sql: string, params?: any[]): T[];
}

/**
 * Returns active price-list prices for the branch/channel, keyed by product id.
 * When several lists apply, later lists (by creation order) win, matching the
 * historical menu behaviour.
 */
export function resolvePriceListMap(
  db: Queryable,
  branchId: string,
  channel: PriceListChannel,
  nowIso: string = new Date().toISOString(),
): Record<string, number> {
  if (!branchId) return {};
  const mappedChannel = channel === 'COUNTER' ? 'TAKEAWAY' : channel;
  const lists = db.query<{ id: string; channel: string; startsAt: string | null; endsAt: string | null }>(
    `SELECT id, channel, starts_at AS startsAt, ends_at AS endsAt
     FROM restaurant_price_lists
     WHERE branch_id = ? AND is_active = 1 AND channel IN ('ALL', ?)
     ORDER BY CASE WHEN channel = ? THEN 1 ELSE 0 END ASC, created_at ASC`,
    [branchId, mappedChannel, mappedChannel]
  );
  const activeIds = lists
    .filter((l) => (!l.startsAt || nowIso >= l.startsAt) && (!l.endsAt || nowIso <= l.endsAt))
    .map((l) => l.id);
  if (activeIds.length === 0) return {};
  const result: Record<string, number> = {};
  for (const lid of activeIds) {
    const items = db.query<{ productId: string; price: number }>(
      `SELECT product_id AS productId, price FROM restaurant_price_list_items WHERE list_id = ?`,
      [lid]
    );
    for (const it of items) result[it.productId] = Number(it.price);
  }
  return result;
}
