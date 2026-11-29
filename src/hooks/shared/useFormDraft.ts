import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface FormDraftScope {
  companyId?: string | number | null;
  userId?: string | number | null;
  formKey: string;
  recordId?: string | number | null;
}

export interface StoredFormDraft<T> {
  data: T;
  savedAt: number;
  version: number;
}

export interface UseFormDraftOptions {
  /** Debounce delay in milliseconds when auto-saving via `scheduleDraftSave`. Defaults to 400ms. */
  debounceMs?: number;
  /** Schema version; mismatched versions are ignored on load. Defaults to 1. */
  version?: number;
  /** Disable persistence (e.g. when viewing read-only records). */
  enabled?: boolean;
}

export interface UseFormDraftResult<T> {
  storageKey: string;
  hasDraft: boolean;
  draftSavedAt: number | null;
  loadDraft: () => T | null;
  saveDraft: (data: T) => boolean;
  scheduleDraftSave: (data: T) => void;
  clearDraft: () => void;
}

const DRAFT_PREFIX = 'ceramisys:draft:v1';

/** Build a deterministic, collision-free storage key scoped to company, user, form, and record. */
export function buildFormDraftKey(scope: FormDraftScope): string {
  const company = scope.companyId != null && scope.companyId !== '' ? String(scope.companyId) : 'default';
  const user = scope.userId != null && scope.userId !== '' ? String(scope.userId) : 'anon';
  const record = scope.recordId != null && scope.recordId !== '' ? String(scope.recordId) : 'new';
  return `${DRAFT_PREFIX}:${company}:${user}:${scope.formKey}:${record}`;
}

function getSafeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors in restricted contexts.
  }
  return null;
}

export function readStoredDraft<T>(
  storageKey: string,
  expectedVersion = 1,
  storage: Storage | null = getSafeStorage()
): StoredFormDraft<T> | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredFormDraft<T>;
    if (!parsed || typeof parsed !== 'object' || parsed.version !== expectedVersion) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeStoredDraft<T>(
  storageKey: string,
  data: T,
  version = 1,
  storage: Storage | null = getSafeStorage()
): StoredFormDraft<T> | null {
  if (!storage) return null;
  try {
    const payload: StoredFormDraft<T> = {
      data,
      savedAt: Date.now(),
      version,
    };
    storage.setItem(storageKey, JSON.stringify(payload));
    return payload;
  } catch {
    return null;
  }
}

export function removeStoredDraft(
  storageKey: string,
  storage: Storage | null = getSafeStorage()
): void {
  if (!storage) return;
  try {
    storage.removeItem(storageKey);
  } catch {
    // Ignore storage removal errors.
  }
}

/**
 * Unified hook for saving, restoring, and clearing form drafts across sensitive screens.
 */
export function useFormDraft<T>(
  scope: FormDraftScope,
  options: UseFormDraftOptions = {}
): UseFormDraftResult<T> {
  const { debounceMs = 400, version = 1, enabled = true } = options;

  const storageKey = useMemo(
    () =>
      buildFormDraftKey({
        companyId: scope.companyId,
        userId: scope.userId,
        formKey: scope.formKey,
        recordId: scope.recordId,
      }),
    [scope.companyId, scope.userId, scope.formKey, scope.recordId]
  );

  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(() => {
    if (!enabled) return null;
    return readStoredDraft<T>(storageKey, version)?.savedAt ?? null;
  });

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!enabled) {
      setDraftSavedAt(null);
      return;
    }
    setDraftSavedAt(readStoredDraft<T>(storageKey, version)?.savedAt ?? null);
  }, [storageKey, version, enabled]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const loadDraft = useCallback((): T | null => {
    if (!enabled) return null;
    return readStoredDraft<T>(storageKey, version)?.data ?? null;
  }, [storageKey, version, enabled]);

  const saveDraft = useCallback(
    (data: T): boolean => {
      if (!enabled) return false;
      const saved = writeStoredDraft(storageKey, data, version);
      if (!saved) return false;
      setDraftSavedAt(saved.savedAt);
      return true;
    },
    [storageKey, version, enabled]
  );

  const scheduleDraftSave = useCallback(
    (data: T) => {
      if (!enabled) return;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        saveDraft(data);
      }, debounceMs);
    },
    [enabled, debounceMs, saveDraft]
  );

  const clearDraft = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    removeStoredDraft(storageKey);
    setDraftSavedAt(null);
  }, [storageKey]);

  return {
    storageKey,
    hasDraft: draftSavedAt !== null,
    draftSavedAt,
    loadDraft,
    saveDraft,
    scheduleDraftSave,
    clearDraft,
  };
}
