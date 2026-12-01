import { isSodViolation } from '../../services/domains/security/SodEngine';

/**
 * Runs `action`; if an OVERRIDE-mode segregation-of-duties rule stops it, asks
 * the user for a written justification and retries once with it. BLOCK rules
 * (and a missing justification) propagate the original error to the caller.
 */
export function runWithSodOverride<T>(action: (overrideReason?: string) => T): T {
  try {
    return action();
  } catch (error) {
    if (isSodViolation(error) && error.overridable && typeof window !== 'undefined') {
      const reason = window.prompt(`${error.message}\n\nاكتب سبب الاستثناء (يُسجَّل للمراجعة):`);
      if (reason && reason.trim()) return action(reason.trim());
    }
    throw error;
  }
}
