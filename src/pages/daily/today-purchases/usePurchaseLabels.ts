import { useCallback } from 'react';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';

/**
 * Activity-aware labels for the "today purchases" workspace (/daily/purchases).
 * Resolves `L(id, fallback)` → label override or fallback, and
 * `tpl(id, fallback, vars)` → same with {placeholder} substitution.
 */
export function usePurchaseLabels() {
  const el = useActivityElements('/daily/purchases');
  const L = useCallback((id: string, fallback: string) => el[id]?.label ?? fallback, [el]);
  const tpl = useCallback(
    (id: string, fallback: string, vars: Record<string, string>) =>
      (el[id]?.label ?? fallback).replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m),
    [el],
  );
  return { L, tpl };
}
