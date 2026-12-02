import { useEffect, useRef, useState } from 'react';

/**
 * Calls `load` every `intervalMs` while the tab is visible and `enabled`.
 * Returns the toggle state so pages can expose a "تحديث تلقائي" switch.
 */
export function useAutoRefresh(load: () => void, intervalMs = 30000, initial = true) {
  const [enabled, setEnabled] = useState(initial);
  const ref = useRef(load);
  ref.current = load;
  useEffect(() => {
    if (!enabled) return undefined;
    const id = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') ref.current();
    }, intervalMs);
    return () => clearInterval(id);
  }, [enabled, intervalMs]);
  return { autoRefresh: enabled, setAutoRefresh: setEnabled };
}
