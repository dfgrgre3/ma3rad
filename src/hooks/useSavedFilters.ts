import { useCallback, useState } from 'react';

export interface SavedFilter<T> {
  name: string;
  filters: T;
  savedAt: string;
}

function storageKey(scope: string) {
  return `saved-filters:${scope}`;
}

function readAll<T>(scope: string): SavedFilter<T>[] {
  try {
    const raw = localStorage.getItem(storageKey(scope));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAll<T>(scope: string, items: SavedFilter<T>[]) {
  try {
    localStorage.setItem(storageKey(scope), JSON.stringify(items.slice(0, 20)));
  } catch {
    // storage full or unavailable — saved filters are a convenience, never fatal
  }
}

/**
 * Named filter presets per page (document list spec: «حفظ فلاتر المستخدم
 * المفضلة»). Filters are stored per browser profile under `saved-filters:<scope>`.
 */
export function useSavedFilters<T extends Record<string, unknown>>(scope: string) {
  const [saved, setSaved] = useState<SavedFilter<T>[]>(() => readAll<T>(scope));

  const persist = useCallback(
    (next: SavedFilter<T>[]) => {
      setSaved(next);
      writeAll(scope, next);
    },
    [scope]
  );

  const save = useCallback(
    (name: string, filters: T) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      const existing = saved.filter((item) => item.name !== trimmed);
      persist([{ name: trimmed, filters, savedAt: new Date().toISOString() }, ...existing]);
    },
    [saved, persist]
  );

  const remove = useCallback(
    (name: string) => persist(saved.filter((item) => item.name !== name)),
    [saved, persist]
  );

  return { saved, save, remove };
}
