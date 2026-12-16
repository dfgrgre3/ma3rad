import type { DatabaseManager } from '../databaseManager';
import type { DatabaseManagerInternals, MutationForwarder } from './internals';
import { cancelIdleSave } from './persistence';

/**
 * Dirty/mutation tracking and the worker statement forwarder.
 * Extracted from databaseManager.ts; behaviour is identical.
 */

export function markDirty(host: DatabaseManager): void {
  const h = host as unknown as DatabaseManagerInternals;
  h.dirtySinceLastSave = true;
  h.mutationSeq++;
}

/**
 * Disables all snapshot persistence. Used inside the database Web Worker,
 * which keeps a replica solely for off-thread queries — the renderer's
 * DatabaseManager is the single writer of database snapshots.
 */
export function suppressPersistence(host: DatabaseManager): void {
  const h = host as unknown as DatabaseManagerInternals;
  h.persistenceSuppressed = true;
  if (h.debounceSaveTimer) {
    clearTimeout(h.debounceSaveTimer);
    h.debounceSaveTimer = null;
  }
  cancelIdleSave(host);
}

/** Monotonic counter bumped on every mutation; used to detect main↔worker drift. */
export function getMutationSeq(host: DatabaseManager): number {
  const h = host as unknown as DatabaseManagerInternals;
  return h.mutationSeq;
}

/**
 * Installs the callback that mirrors mutations to the database Web Worker.
 * Installed once by databaseAsyncService; safe to call with null to detach.
 */
export function setMutationForwarder(
  host: DatabaseManager,
  forwarder: MutationForwarder | null,
): void {
  const h = host as unknown as DatabaseManagerInternals;
  h.mutationForwarder = forwarder;
}

export interface HostStatement {
  kind: 'run' | 'exec' | 'reset';
  sql: string;
  params: unknown[];
  /** Monotonic per-statement sequence on this database (1-based). */
  seq: number;
}

export type MutationStatementListener = (statement: HostStatement) => void;

const statementListeners = new Set<MutationStatementListener>();
let hostStatementSeq = 0;

/**
 * Subscribes to every statement the moment it is applied to this database
 * (the same stream the Web Worker replica consumes). Used for LAN delta
 * replication: paired clients replay these statements on their replica
 * instead of re-downloading whole snapshots. Listeners must never throw
 * back into a write that already succeeded.
 */
export function addMutationStatementListener(listener: MutationStatementListener): () => void {
  statementListeners.add(listener);
  return () => { statementListeners.delete(listener); };
}

/** Sequence number of the most recently applied statement (0 = none yet). */
export function getHostStatementSeq(): number {
  return hostStatementSeq;
}

export function forwardMutation(host: DatabaseManager, kind: 'run' | 'exec' | 'reset', sql: string, params: unknown[], engineSeq?: number): void {
  const h = host as unknown as DatabaseManagerInternals;
  // Main-process backend: the engine assigns the sequence (see
  // electron/mainDatabase.js COUNTED_OPS) and the facade reports it back;
  // adopt it verbatim so LAN delta streams and snapshot barriers share one
  // authority. The engine's counter survives reopens (import/restore), so
  // adoption can never move backwards. Renderer sql.js / worker paths keep
  // the local counter.
  hostStatementSeq = engineSeq === undefined ? hostStatementSeq + 1 : engineSeq;
  const statement: HostStatement = { kind, sql, params, seq: hostStatementSeq };
  for (const listener of statementListeners) {
    try { listener(statement); } catch { /* replication must never break a write */ }
  }
  try {
    h.mutationForwarder?.(kind, sql, params);
  } catch {
    // Forwarding must never break a write that already succeeded locally.
  }
}

/**
 * The whole database was replaced (import/restore). Individual statement
 * forwarding cannot express this — the worker must resync from a snapshot.
 * On the main-process backend the engine keeps its statement counter across
 * the reopen, so the reset adopts it (keeping the delta seq space aligned).
 */
export function notifyDatabaseReplaced(host: DatabaseManager): void {
  let engineSeq: number | undefined;
  try {
    const seq = (host.getDatabase() as unknown as { getLastStatementSeq?: () => number }).getLastStatementSeq?.();
    if (typeof seq === 'number') engineSeq = seq;
  } catch { /* engine closed / sql.js backend */ }
  forwardMutation(host, 'reset', '', [], engineSeq);
}
