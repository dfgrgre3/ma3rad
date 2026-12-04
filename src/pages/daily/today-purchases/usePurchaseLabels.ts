import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';

/**
 * Activity-aware labels for the "today purchases" workspace (/daily/purchases).
 * Resolves `L(id, fallback)` → label override or fallback, and
 * `tpl(id, fallback, vars)` → same with {placeholder} substitution.
 */
export function usePurchaseLabels() {
  const el = useActivityElements('/daily/purchases');
  const L = (id: string, fallback: string) => el[id]?.label ?? fallback;
  const tpl = (id: string, fallback: string, vars: Record<string, string>) =>
    (el[id]?.label ?? fallback).replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
  return { L, tpl };
}
