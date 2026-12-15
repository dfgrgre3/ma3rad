/**
 * Period sales targets entered by the manager on the dashboard itself.
 * Stored per branch + period range in local storage (same pattern as the
 * dashboard layout cache): a target is a management input for the selected
 * period, and clearing it removes the achievement indicator entirely.
 */
const KEY = 'restaurant.dashboard.targets.v1';

type TargetMap = Record<string, Record<string, number>>;

const readAll = (): TargetMap => {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as TargetMap;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
};

export const targetRangeKey = (from?: string | null, to?: string | null) => `${from ?? ''}..${to ?? ''}`;

export const loadPeriodTarget = (branchId: string, rangeKey: string): number | null => {
  const value = readAll()[branchId]?.[rangeKey];
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
};

export const savePeriodTarget = (branchId: string, rangeKey: string, amount: number | null): void => {
  try {
    const all = readAll();
    const perBranch = { ...(all[branchId] ?? {}) };
    if (amount != null && Number.isFinite(amount) && amount > 0) perBranch[rangeKey] = amount;
    else delete perBranch[rangeKey];
    all[branchId] = perBranch;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch { /* storage unavailable: target simply does not persist */ }
};
