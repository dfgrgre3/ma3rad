import { useEffect, useRef, useState } from 'react';
import {
  PlatformControlOverridesService,
  type PageControlConfig,
} from '../../../../../services/domains/platform/PlatformControlOverridesService';

interface ToastApi {
  success: (message: string) => void;
  error: (message: string) => void;
}

/**
 * Owns the page-config list of the currently selected scope (GLOBAL / activity / tenant),
 * including unsaved per-scope drafts, undo/redo history, and central-server sync.
 */
export function useScopedPageConfigs(toast: ToastApi) {
  const [pages, setPages] = useState<PageControlConfig[]>([]);
  const [undoStack, setUndoStack] = useState<PageControlConfig[][]>([]);
  const [redoStack, setRedoStack] = useState<PageControlConfig[][]>([]);
  const [scopeTenantId, setScopeTenantId] = useState<string>('GLOBAL');
  const [scopeDirty, setScopeDirty] = useState(false);
  const [, setScopeDrafts] = useState<Record<string, PageControlConfig[]>>({});
  const scopeDraftsRef = useRef<Record<string, PageControlConfig[]>>({});
  const dirtyScopesRef = useRef<Set<string>>(new Set());
  const scopeLoadRequestRef = useRef(0);
  const [selectedRoute, setSelectedRoute] = useState<string>('/dashboard');

  const dropScopeDraft = (scope: string) => {
    delete scopeDraftsRef.current[scope];
    setScopeDrafts((prev) => {
      const next = { ...prev };
      delete next[scope];
      return next;
    });
  };

  const pushToUndo = () => {
    setUndoStack((prev) => [...prev, [...pages]]);
    setRedoStack([]);
    setScopeDirty(true);
    dirtyScopesRef.current.add(scopeTenantId);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, [...pages]]);
    setPages(previous);
    toast.success('تم التراجع عن آخر تغيير');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, [...pages]]);
    setPages(next);
    toast.success('تم إعادة التطبيق');
  };

  // Keyboard shortcuts for undo/redo
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undoStack, redoStack, pages]);

  // Load the page configs whenever the scope changes.
  useEffect(() => {
    const requestId = ++scopeLoadRequestRef.current;
    const loaded = scopeDraftsRef.current[scopeTenantId]
      ?? PlatformControlOverridesService.listPageConfigs(scopeTenantId);
    if (scopeDraftsRef.current[scopeTenantId]) {
      dirtyScopesRef.current.add(scopeTenantId);
      setScopeDirty(true);
    }
    setPages(loaded);
    if (loaded.length > 0 && !loaded.some((p) => p.route === selectedRoute)) {
      setSelectedRoute(loaded[0].route);
    }
    // The central server is the source of truth for what the client app sees.
    void PlatformControlOverridesService.fetchPageConfigsFromServer(scopeTenantId).then((remote) => {
      if (
        requestId === scopeLoadRequestRef.current
        && !dirtyScopesRef.current.has(scopeTenantId)
        && remote?.length
      ) {
        setPages(remote);
        if (!remote.some((p) => p.route === selectedRoute)) {
          setSelectedRoute(remote[0].route);
        }
      }
    });
  }, [scopeTenantId]);

  useEffect(() => {
    if (!scopeDirty) return;
    scopeDraftsRef.current[scopeTenantId] = [...pages];
    setScopeDrafts((prev) => ({ ...prev, [scopeTenantId]: [...pages] }));
  }, [pages, scopeTenantId, scopeDirty]);

  const activePage = pages.find((p) => p.route === selectedRoute) ?? pages[0] ?? null;

  const updateActivePage = (updater: (page: PageControlConfig) => PageControlConfig) => {
    if (!activePage) return;
    pushToUndo();
    setPages((prev) =>
      prev.map((p) =>
        p.route === activePage.route
          ? { ...updater(p), updatedAt: new Date().toISOString() }
          : p,
      ),
    );
  };

  /** Replace the whole page list (bulk actions / add page) and mark the scope dirty. */
  const handlePagesChange = (next: PageControlConfig[]) => {
    setPages(next);
    setScopeDirty(true);
  };

  const handleSavePages = async () => {
    const res = await PlatformControlOverridesService.syncPageConfigsToServer(pages, scopeTenantId);
    if (res.synced) {
      setScopeDirty(false);
      dirtyScopesRef.current.delete(scopeTenantId);
      dropScopeDraft(scopeTenantId);
      toast.success('تم حفظ ومزامنة إعدادات الصفحات والأزرار والنصوص مع السيرفر المركزي');
    } else {
      toast.error(`تعذر الحفظ المركزي${res.error ? `: ${res.error}` : ''}`);
    }
  };

  const handleScopeChange = (nextScope: string) => {
    if (nextScope === scopeTenantId) return;
    if (scopeDirty && !window.confirm('يوجد تعديلات غير محفوظة مركزيًا في النطاق الحالي. هل تريد حفظ النسخة المحلية والتبديل إلى النطاق الآخر؟')) {
      return;
    }
    if (scopeDirty) {
      scopeDraftsRef.current[scopeTenantId] = [...pages];
      setScopeDrafts((prev) => ({ ...prev, [scopeTenantId]: [...pages] }));
      PlatformControlOverridesService.savePageConfigs(pages, scopeTenantId);
    }
    setScopeDirty(false);
    dirtyScopesRef.current.delete(scopeTenantId);
    setUndoStack([]);
    setRedoStack([]);
    ++scopeLoadRequestRef.current;
    setScopeTenantId(nextScope);
  };

  const handleResetScope = async () => {
    if (!window.confirm('سيتم حذف كل تجاوزات الصفحات لهذا النطاق من السيرفر المركزي والعودة للإعداد الموروث. هل تريد المتابعة؟')) return;
    const res = await PlatformControlOverridesService.resetPageConfigsOnServer(scopeTenantId);
    if (!res.reset) {
      toast.error(res.error || 'تعذر إعادة ضبط النطاق.');
      return;
    }
    dropScopeDraft(scopeTenantId);
    dirtyScopesRef.current.delete(scopeTenantId);
    setScopeDirty(false);
    setUndoStack([]);
    setRedoStack([]);
    setPages(PlatformControlOverridesService.listPageConfigs(scopeTenantId));
    toast.success('تمت إعادة ضبط النطاق.');
  };

  /** Called after a central version was restored: drop local drafts and reload from the server. */
  const handleVersionRestored = () => {
    dirtyScopesRef.current.delete(scopeTenantId);
    delete scopeDraftsRef.current[scopeTenantId];
    setScopeDirty(false);
    void PlatformControlOverridesService.fetchPageConfigsFromServer(scopeTenantId).then((remote) => {
      if (remote) setPages(remote);
    });
  };

  return {
    pages,
    setPages,
    scopeTenantId,
    scopeDirty,
    selectedRoute,
    setSelectedRoute,
    activePage,
    updateActivePage,
    handlePagesChange,
    handleSavePages,
    handleScopeChange,
    handleResetScope,
    handleVersionRestored,
    handleUndo,
    handleRedo,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
  };
}
