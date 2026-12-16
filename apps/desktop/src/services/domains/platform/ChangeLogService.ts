import { platformAdminApiClient } from './PlatformAdminApiClient';

export interface ChangeLogEntry {
  id: string;
  tenantId: string;
  tenantName: string;
  changeType: 'PAGE_CONTROL' | 'UPDATE_POLICY' | 'COMMAND' | 'DISCOVERED_CATALOG' | 'INSTALLATION';
  description: string;
  details: Record<string, unknown>;
  changedBy: string;
  changedAt: string;
  scope: 'GLOBAL' | 'TENANT';
}

const CHANGELOG_KEY = 'ceramisys_changelog_v1';
const MAX_ENTRIES = 1000;

function readChangelog(): ChangeLogEntry[] {
  try {
    const raw = localStorage.getItem(CHANGELOG_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeChangelog(entries: ChangeLogEntry[]): void {
  try {
    // Keep only the most recent entries
    const trimmed = entries.slice(0, MAX_ENTRIES);
    localStorage.setItem(CHANGELOG_KEY, JSON.stringify(trimmed));
  } catch (err) {
    console.error('[ChangeLogService] Failed to write changelog:', err);
  }
}

export const ChangeLogService = {
  addEntry(entry: Omit<ChangeLogEntry, 'id' | 'changedAt'>): ChangeLogEntry {
    const entries = readChangelog();
    const newEntry: ChangeLogEntry = {
      ...entry,
      id: `chg-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      changedAt: new Date().toISOString(),
    };
    entries.unshift(newEntry);
    writeChangelog(entries);

    // Sync to server
    void this.syncToServer(newEntry).catch((err) => {
      console.warn('[ChangeLogService] Failed to sync changelog entry:', err);
    });

    return newEntry;
  },

  async syncToServer(entry: ChangeLogEntry): Promise<void> {
    try {
      await platformAdminApiClient.requestEnvelope({
        path: '/api/v1/admin/full-control/changelog',
        method: 'POST',
        body: {
          tenantId: entry.tenantId,
          tenantName: entry.tenantName,
          changeType: entry.changeType,
          description: entry.description,
          details: entry.details,
          changedBy: entry.changedBy,
          scope: entry.scope,
        },
      });
    } catch (err) {
      console.debug('[ChangeLogService] Server sync failed:', err);
    }
  },

  getEntries(tenantId?: string, changeType?: ChangeLogEntry['changeType']): ChangeLogEntry[] {
    let entries = readChangelog();
    if (tenantId) {
      entries = entries.filter((e) => e.tenantId === tenantId || e.scope === 'GLOBAL');
    }
    if (changeType) {
      entries = entries.filter((e) => e.changeType === changeType);
    }
    return entries;
  },

  async fetchFromServer(tenantId?: string, changeType?: ChangeLogEntry['changeType'], limit = 100): Promise<ChangeLogEntry[]> {
    try {
      const params = new URLSearchParams();
      if (tenantId) params.set('tenantId', tenantId);
      if (changeType) params.set('changeType', changeType);
      params.set('limit', limit.toString());

      const res = await platformAdminApiClient.requestEnvelope<{ entries: ChangeLogEntry[] }>({
        path: `/api/v1/admin/full-control/changelog?${params.toString()}`,
        method: 'GET',
      });

      if (res.success && Array.isArray(res.data?.entries)) {
        return res.data.entries;
      }
      return [];
    } catch (err) {
      console.debug('[ChangeLogService] Failed to fetch from server:', err);
      return [];
    }
  },

  getRecentEntries(limit = 50): ChangeLogEntry[] {
    return readChangelog().slice(0, limit);
  },

  /**
   * Merges server-side entries (source of truth when reachable) with the
   * local mirror, deduplicated by id and sorted newest-first.
   */
  async getMergedRecentEntries(limit = 50): Promise<ChangeLogEntry[]> {
    const local = readChangelog();
    const server = await this.fetchFromServer(undefined, undefined, limit);
    if (!server.length) return local.slice(0, limit);
    const seen = new Set<string>();
    const merged: ChangeLogEntry[] = [];
    for (const entry of [...server, ...local]) {
      if (!entry?.id || seen.has(entry.id)) continue;
      seen.add(entry.id);
      merged.push(entry);
    }
    merged.sort((a, b) => String(b.changedAt).localeCompare(String(a.changedAt)));
    return merged.slice(0, limit);
  },

  clearChangelog(): void {
    localStorage.removeItem(CHANGELOG_KEY);
  },

  // Helper methods for common change types
  logPageControlChange(tenantId: string, tenantName: string, route: string, description: string, details?: Record<string, unknown>): ChangeLogEntry {
    return this.addEntry({
      tenantId,
      tenantName,
      changeType: 'PAGE_CONTROL',
      description,
      details: { route, ...details },
      changedBy: 'admin',
      scope: tenantId === 'GLOBAL' ? 'GLOBAL' : 'TENANT',
    });
  },

  logUpdatePolicyChange(tenantId: string, tenantName: string, description: string, details?: Record<string, unknown>): ChangeLogEntry {
    return this.addEntry({
      tenantId,
      tenantName,
      changeType: 'UPDATE_POLICY',
      description,
      details: details ?? {},
      changedBy: 'admin',
      scope: 'TENANT',
    });
  },

  logCommandExecution(tenantId: string, tenantName: string, command: string, description: string, details?: Record<string, unknown>): ChangeLogEntry {
    return this.addEntry({
      tenantId,
      tenantName,
      changeType: 'COMMAND',
      description,
      details: { command, ...details },
      changedBy: 'admin',
      scope: 'TENANT',
    });
  },

  logDiscoveredCatalog(tenantId: string, tenantName: string, routeCount: number): ChangeLogEntry {
    return this.addEntry({
      tenantId,
      tenantName,
      changeType: 'DISCOVERED_CATALOG',
      description: `تم اكتشاف ${routeCount} صفحة جديدة`,
      details: { routeCount },
      changedBy: 'system',
      scope: tenantId === 'GLOBAL' ? 'GLOBAL' : 'TENANT',
    });
  },

  logInstallationEvent(tenantId: string, tenantName: string, eventType: string, description: string, details?: Record<string, unknown>): ChangeLogEntry {
    return this.addEntry({
      tenantId,
      tenantName,
      changeType: 'INSTALLATION',
      description,
      details: { eventType, ...details },
      changedBy: 'system',
      scope: 'TENANT',
    });
  },
};
