import type { DatabaseManager } from '../../../database/repositories/databaseManager';
import { normalizeTimePriceRule, type RestaurantTimePriceRule } from '@ceramisys/domain-restaurant';

/**
 * Reads the time-price rules straight from system_settings (no actor needed),
 * for server-side pricing paths such as the QR menu. Falls back to the legacy
 * single Happy Hour document when no rules were saved yet.
 */
export function loadTimePriceRules(db: Pick<DatabaseManager, 'query'>): RestaurantTimePriceRule[] {
  const read = (key: string): unknown => {
    const raw = db.query<{ value: string }>('SELECT value FROM system_settings WHERE key = ?', [key])[0]?.value;
    if (raw == null) return undefined;
    try { return JSON.parse(raw); } catch { return undefined; }
  };
  const doc = read('restaurant.time_price_rules');
  if (Array.isArray(doc)) return doc.map((r, i) => normalizeTimePriceRule(r as Partial<RestaurantTimePriceRule>, i));
  const hh = read('restaurant.happy_hour') as { enabled?: boolean; discountPct?: number; from?: string; until?: string } | undefined;
  if (hh?.enabled && Number(hh.discountPct) > 0 && hh.from && hh.until) {
    return [normalizeTimePriceRule({ id: 'tpr_happy_hour', name: 'Happy Hour', from: hh.from, until: hh.until, adjustPct: -Number(hh.discountPct) })];
  }
  return [];
}
