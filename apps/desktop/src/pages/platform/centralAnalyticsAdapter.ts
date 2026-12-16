/**
 * Maps the central analytics payloads (flat numbers + a `comparison` block of
 * {current, previous|null}) onto the metric shape the analytics page renders.
 * `previous: null` means the server keeps no history for that metric; the
 * result then has no changePercent, so the page shows no delta instead of a fake one.
 */
export interface PageMetric {
  current: number | null;
  previous: number | null;
  change: number | null;
  changePercent?: number;
}

type Pair = { current?: number | null; previous?: number | null } | undefined;

export function toPageMetric(pair: Pair): PageMetric {
  const current = typeof pair?.current === 'number' ? pair.current : null;
  const previous = typeof pair?.previous === 'number' ? pair.previous : null;
  if (current === null || previous === null) return { current, previous, change: null };
  const change = current - previous;
  const changePercent = previous === 0 ? (current === 0 ? 0 : 100) : Math.round((change / Math.abs(previous)) * 1000) / 10;
  return { current, previous, change, changePercent };
}

const cmp = (data: any) => (data && typeof data === 'object' && data.comparison) || {};

export function adaptBusiness(data: any) {
  const c = cmp(data);
  return { revenue: { total: toPageMetric(c.revenueTotal), mrr: toPageMetric(c.mrr), arr: toPageMetric(c.arr) } };
}
export function adaptCustomers(data: any) {
  const c = cmp(data);
  return {
    activeCustomers: toPageMetric(c.activeCustomers),
    newCustomers: toPageMetric(c.newCustomers),
    churnRate: toPageMetric(c.churnRate),
    averageRevenuePerCustomer: toPageMetric(c.averageRevenuePerCustomer),
  };
}
export function adaptSubscriptions(data: any) {
  const c = cmp(data);
  return {
    upcomingRenewals: toPageMetric(c.upcomingRenewals),
    expiredTrials: toPageMetric(c.expiredTrials),
    trialConversionRate: toPageMetric(c.trialConversionRate), // not computed centrally → null
  };
}
export function adaptLicenses(data: any) {
  const c = cmp(data);
  return { activatedDevices: toPageMetric(c.activatedDevices), utilizationRate: toPageMetric(c.utilizationRate) };
}
export function adaptOperations(data: any) {
  const c = cmp(data);
  return { syncErrors: toPageMetric(c.syncErrors), apiHealth: toPageMetric(c.apiHealth) }; // apiHealth not tracked → null
}
