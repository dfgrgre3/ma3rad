/**
 * Stable key for one submit attempt.
 *
 * The first call for an attempt generates a key and keeps it in the ref;
 * retries (double click, lost response) reuse it so the service returns the
 * original record. Reset it only after a confirmed success or when the form
 * starts a genuinely new intent.
 */
export function nextSubmitKey(ref: { current: string }): string {
  if (!ref.current) {
    ref.current = globalThis.crypto?.randomUUID?.()
      ?? `sub-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
  return ref.current;
}

export function resetSubmitKey(ref: { current: string }): void {
  ref.current = '';
}
