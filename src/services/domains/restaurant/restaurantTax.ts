/** Ordered tax rules for restaurant bills — one pure computation shared by the POS preview and `billOrder`. */

export interface RestaurantExtraTax {
  id: string;
  name: string;
  pct: number;
  /** NET: on the discounted items only. RUNNING: on everything charged so far (items + taxable fees + earlier taxes). */
  base: 'NET' | 'RUNNING';
  enabled: boolean;
}

export interface RestaurantTaxRules {
  /** Name shown for the main tax line (VAT). */
  vatLabel: string;
  /** Main tax also applies to the service charge / delivery fee / packaging fee. */
  serviceTaxable: boolean;
  deliveryTaxable: boolean;
  packagingTaxable: boolean;
  /** Extra taxes (municipality, tourism…) applied after VAT, in list order. */
  extra: RestaurantExtraTax[];
}

export const RESTAURANT_TAX_RULES_DEFAULTS: RestaurantTaxRules = {
  vatLabel: 'الضريبة', serviceTaxable: false, deliveryTaxable: false, packagingTaxable: false, extra: [],
};

export interface TaxLine { id: string; name: string; pct: number; base: number; amount: number }

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function computeTax(input: {
  net: number; service: number; delivery: number; packaging: number;
  taxPct: number; rules: RestaurantTaxRules;
  /** Extra taxes follow the order type's tax flag. */
  extraEnabled?: boolean;
}): { lines: TaxLine[]; total: number; vat: number; vatBase: number } {
  const { net, rules } = input;
  const vatBase = round2(net
    + (rules.serviceTaxable ? input.service : 0)
    + (rules.deliveryTaxable ? input.delivery : 0)
    + (rules.packagingTaxable ? input.packaging : 0));
  // Exact amounts are accumulated first and the total is rounded once; the rounding remainder is
  // folded into the last line so the printed lines always add up to the billed tax.
  const exact: Array<{ id: string; name: string; pct: number; base: number; amount: number }> = [];
  const vatExact = Math.max(0, vatBase) * input.taxPct / 100;
  if (vatExact > 0 || input.taxPct > 0) exact.push({ id: 'vat', name: rules.vatLabel, pct: input.taxPct, base: vatBase, amount: vatExact });
  let running = net + input.service + input.delivery + input.packaging + vatExact;
  if (input.extraEnabled !== false) {
    for (const t of rules.extra) {
      if (!t.enabled || !(t.pct > 0)) continue;
      const base = t.base === 'RUNNING' ? running : net;
      const amount = Math.max(0, base) * t.pct / 100;
      exact.push({ id: t.id, name: t.name, pct: t.pct, base: round2(base), amount });
      running += amount;
    }
  }
  const total = round2(exact.reduce((sum, l) => sum + l.amount, 0));
  const lines: TaxLine[] = exact.map((l) => ({ ...l, amount: round2(l.amount) }));
  if (lines.length) {
    const drift = round2(total - lines.reduce((sum, l) => sum + l.amount, 0));
    if (drift !== 0) lines[lines.length - 1].amount = round2(lines[lines.length - 1].amount + drift);
  }
  return { lines, total, vat: lines.find((l) => l.id === 'vat')?.amount ?? 0, vatBase: round2(Math.max(0, vatBase)) };
}
