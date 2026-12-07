import { isSodViolation } from '../../services/domains/security/SodEngine';

/**
 * Runs `action`; if an OVERRIDE-mode segregation-of-duties rule stops it, asks
 * the user for a written justification and retries once with it. BLOCK rules
 * (and a missing justification) propagate the original error to the caller.
 *
 * Works for sync actions and for async ones (calls routed to the LAN Host
 * reject instead of throwing).
 */
export function runWithSodOverride<T>(action: (overrideReason?: string) => T): T {
  const handle = (error: unknown): T => {
    if (isSodViolation(error) && error.overridable && typeof window !== 'undefined') {
      const reason = window.prompt(`${error.message}\n\nاكتب سبب الاستثناء (يُسجَّل للمراجعة):`);
      if (reason && reason.trim()) return action(reason.trim());
    }
    throw error;
  };
  try {
    const result = action();
    if (result instanceof Promise) return result.catch(handle) as T;
    return result;
  } catch (error) {
    return handle(error);
  }
}
