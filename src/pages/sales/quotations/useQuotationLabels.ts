import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';

/**
 * Activity-aware labels for the quotations workspace (/quotations).
 * `L(id, fallback)` → label override or fallback;
 * `tpl(id, fallback, vars)` → same with {placeholder} substitution.
 */
export function useQuotationLabels() {
  const el = useActivityElements('/quotations');
  const L = (id: string, fallback: string) => el[id]?.label ?? fallback;
  const tpl = (id: string, fallback: string, vars: Record<string, string | number>) =>
    (el[id]?.label ?? fallback).replace(/\{(\w+)\}/g, (m, k) => String(vars[k] ?? m));
  return { L, tpl };
}
