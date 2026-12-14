import type { Database } from 'sql.js';

/**
 * Renderer side of the main-process database engine (electron/mainDatabase.js).
 *
 * The live SQLite database executes in the Electron main process; this module
 * presents the exact sql.js-shaped surface the rest of the codebase already
 * uses (run/exec/prepare/bind/step/getAsObject/free/export/getRowsModified)
 * so DatabaseManager, migrations and services keep working unchanged — only
 * the object behind `h.db` changes. Synchronous methods go through the
 * `dbMain:sync` sendSync channel (the renderer blocks during the call,
 * exactly as it did executing sql.js locally); `call` is the async channel
 * used for open/export/queryAll by the async service.
 *
 * Kill switch: localStorage `ceramisys:db-backend=sqljs` (or absence of the
 * preload API — browser build, tests, older Electron) selects the renderer
 * sql.js engine and this module stays inert.
 */

export interface MainDbRequest {
  op: string;
  sql?: string;
  params?: unknown;
  bytes?: Uint8Array;
  id?: number;
  [key: string]: unknown;
}

export interface MainDbResponse<T = any> {
  ok: boolean;
  data?: T;
  error?: string;
  code?: string;
  /** Engine statement-seq consumed by a failed counted op. */
  seq?: number;
}

export interface MainDbTransport {
  sync: <T = any>(request: MainDbRequest) => T;
  call: <T = any>(request: MainDbRequest) => Promise<T>;
}

export const MAIN_DB_KILL_SWITCH_KEY = 'ceramisys:db-backend';

function unwrap<T>(res: MainDbResponse<T> | null | undefined, op: string): T {
  if (!res || res.ok !== true) {
    const error = new Error(res?.error || `Main-process database operation '${op}' failed.`) as Error & { statementSeq?: number };
    if (typeof res?.seq === 'number') error.statementSeq = res.seq;
    throw error;
  }
  return res.data as T;
}

/** Transport over the Electron preload bridge, or null outside Electron. */
export function getSystemMainDbTransport(): MainDbTransport | null {
  const api = typeof window !== 'undefined' ? window.ceramisys?.dbMain : undefined;
  if (!api || typeof api.call !== 'function' || typeof api.sendSync !== 'function') return null;
  return {
    sync: <T = any>(request: MainDbRequest): T => unwrap<T>(api.sendSync!(request as Record<string, unknown>), request.op),
    call: async <T = any>(request: MainDbRequest): Promise<T> => {
      let res: MainDbResponse<T>;
      try {
        res = await api.call!(request as Record<string, unknown>);
      } catch (error) {
        throw error instanceof Error ? error : new Error(String(error));
      }
      return unwrap<T>(res, request.op);
    },
  };
}

/** True when the main-process backend should own the live database. */
export function isMainDbBackendEnabled(): boolean {
  try {
    if (globalThis.localStorage?.getItem(MAIN_DB_KILL_SWITCH_KEY) === 'sqljs') return false;
  } catch { /* storage unavailable: fall through to capability check */ }
  return getSystemMainDbTransport() !== null;
}

function normalizeParam(value: unknown): unknown {
  if (value === undefined) return null;
  if (value instanceof Uint8Array || value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  return value;
}

function normalizeParams(params: unknown): unknown {
  if (params === undefined || params === null) return [];
  if (Array.isArray(params)) return params.map(normalizeParam);
  if (typeof params === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(params as Record<string, unknown>)) {
      out[key] = normalizeParam(value);
    }
    return out;
  }
  return params;
}

interface FacadeStatement {
  bind: (values?: unknown) => void;
  step: () => boolean;
  getAsObject: () => Record<string, unknown>;
  free: () => void;
  reset: () => void;
  run: (values?: unknown) => FacadeStatement;
  get: (values?: unknown) => Record<string, unknown> | undefined;
}

/** Opens a scratch connection in the main engine; pair with a targeted facade. */
export function openScratchDb(transport: MainDbTransport, bytes?: Uint8Array): number {
  const data = transport.sync<{ id: number }>({ op: 'scratchOpen', bytes });
  return data.id;
}

/**
 * sql.js-shaped facade over the main-process engine. Cast to sql.js
 * `Database` by callers; the implemented surface is exactly what
 * DatabaseManager/migrations/services use on `getDatabase()`.
 * With `target` set, every request is routed to that scratch connection
 * (import verification, replica sanitize, retention archives) instead of
 * the live database.
 */
export function createMainDbFacade(transport: MainDbTransport, target?: number, initialStatementSeq = 0): Database {
  let closed = false;
  let lastChanges = 0;
  let lastInsertRowid = 0;
  // Engine statement-seq of the most recent counted op on THIS facade.
  // mutationSync adopts it so the LAN delta stream and snapshot barriers
  // share one authority (the main engine) instead of a renderer counter.
  // Seeded from `open` so a re-created facade (import/restore) continues the
  // engine's sequence instead of restarting at zero.
  let lastStatementSeq = initialStatementSeq;

  const assertOpen = () => {
    if (closed) throw new Error('Database is closed.');
  };

  const sync = <T = any>(request: MainDbRequest): T =>
    transport.sync<T>(target === undefined ? request : { ...request, target });

  const facade = {
    run(sql: string, params: unknown[] = []): unknown {
      assertOpen();
      const data = sync<{ changes: number; lastInsertRowid: number; seq?: number }>({
        op: 'run', sql, params: normalizeParams(params),
      });
      lastChanges = Number(data?.changes ?? 0);
      lastInsertRowid = Number(data?.lastInsertRowid ?? 0);
      if (typeof data?.seq === 'number') lastStatementSeq = data.seq;
      return facade;
    },

    exec(sql: string, params?: unknown[]): Array<{ columns: string[]; values: unknown[][] }> {
      assertOpen();
      const data = sync<{ results: Array<{ columns: string[]; values: unknown[][] }>; changes: number; seq?: number }>({
        op: 'exec', sql, params: normalizeParams(params),
      });
      if (typeof data?.changes === 'number') lastChanges = Number(data.changes);
      if (typeof data?.seq === 'number') lastStatementSeq = data.seq;
      return data?.results ?? [];
    },

    /** Prepared statement applied to many rows in one round trip. */
    runMany(sql: string, rows: unknown[][]): { changes: number; count: number } {
      assertOpen();
      const data = sync<{ changes: number; count: number; seq?: number }>({
        op: 'runMany', sql, rows: rows.map((r) => normalizeParams(r)),
      });
      lastChanges = Number(data?.changes ?? 0);
      if (typeof data?.seq === 'number') lastStatementSeq = data.seq;
      return { changes: lastChanges, count: Number(data?.count ?? rows.length) };
    },

    /** Fast path used by DatabaseManager.query (single round trip). */
    queryAll(sql: string, params: unknown[] = []): Array<Record<string, unknown>> {
      assertOpen();
      return sync<Array<Record<string, unknown>>>({
        op: 'queryAll', sql, params: normalizeParams(params),
      });
    },

    prepare(sql: string): FacadeStatement {
      assertOpen();
      const { id } = sync<{ id: number }>({ op: 'stmtPrepare', sql });
      let boundParams: unknown = [];
      let bound = false;
      let currentRow: Record<string, unknown> | null = null;
      let exhausted = false;
      const statement: FacadeStatement = {
        bind(values?: unknown) {
          assertOpen();
          boundParams = values ?? [];
          sync({ op: 'stmtBind', id, params: normalizeParams(boundParams) });
          bound = true;
          currentRow = null;
          exhausted = false;
        },
        step() {
          assertOpen();
          // sql.js allows stepping a never-bound statement (parameterless
          // SELECTs in binaryIO/migrations rely on it); bind [] implicitly.
          if (!bound) statement.bind(boundParams);
          if (exhausted) return false;
          const data = sync<{ done: boolean; row: Record<string, unknown> | null }>({
            op: 'stmtNext', id,
          });
          if (data?.done) {
            exhausted = true;
            currentRow = null;
            return false;
          }
          currentRow = data?.row ?? {};
          return true;
        },
        getAsObject() {
          return currentRow ? { ...currentRow } : {};
        },
        free() {
          try { sync({ op: 'stmtFree', id }); } catch { /* already gone */ }
        },
        reset() {
          assertOpen();
          sync({ op: 'stmtBind', id, params: normalizeParams(boundParams) });
          bound = true;
          currentRow = null;
          exhausted = false;
        },
        run(values?: unknown) {
          assertOpen();
          const effective = values === undefined ? boundParams : values;
          const data = sync<{ changes: number; lastInsertRowid: number; seq?: number }>({
            op: 'stmtRun', id, params: normalizeParams(effective),
          });
          lastChanges = Number(data?.changes ?? 0);
          lastInsertRowid = Number(data?.lastInsertRowid ?? 0);
          if (typeof data?.seq === 'number') lastStatementSeq = data.seq;
          currentRow = null;
          return statement;
        },
        get(values?: unknown) {
          assertOpen();
          if (values !== undefined) statement.bind(values);
          else if (!currentRow && !exhausted) statement.bind(boundParams);
          return statement.step() ? statement.getAsObject() : undefined;
        },
      };
      return statement;
    },

    export(): Uint8Array {
      assertOpen();
      const data = sync<{ bytes: Uint8Array }>({ op: 'export' });
      const bytes = data?.bytes;
      return bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as ArrayLike<number>);
    },

    close(): void {
      if (closed) return;
      closed = true;
      try { sync({ op: 'close' }); } catch { /* engine may already be gone */ }
    },

    getRowsModified(): number {
      return lastChanges;
    },

    getTotalChanges(): number {
      assertOpen();
      const data = sync<{ total: number }>({ op: 'totalChanges' });
      return Number(data?.total ?? 0);
    },

    /** sql.js exposes lastInsertRowid via exec; kept for parity callers. */
    getLastInsertRowid(): number {
      return lastInsertRowid;
    },

    /** Engine statement-seq of the last counted op (mutationSync adoption). */
    getLastStatementSeq(): number {
      return lastStatementSeq;
    },
  };

  return facade as unknown as Database;
}
