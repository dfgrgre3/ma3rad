/**
 * LanHostBridge — renderer side of the shop Host (electron/lanHostServer.js).
 *
 * The Electron main process authenticates a paired client, serialises its
 * command and forwards it here as `lan-host:request`. We dispatch it to a
 * registered operation that runs the existing domain service against the
 * Host's live database, then reply with `lan-host:response`.
 *
 * Operations are registered by name (see registerLanOperation). Only
 * explicitly registered operations are reachable from the network.
 */

export interface LanCallContext {
  device: { id: string; name: string; deviceCode: string };
}

export type LanOperation = (payload: unknown, context: LanCallContext) => unknown | Promise<unknown>;

const operations = new Map<string, LanOperation>();
let started = false;

export function registerLanOperation(name: string, handler: LanOperation): void {
  operations.set(name, handler);
}

export function listLanOperations(): string[] {
  return [...operations.keys()].sort();
}

/** Tells every connected client that data changed so they can refresh. */
export function notifyLanClients(event: Record<string, unknown>): void {
  window.ceramisys?.lanHost?.broadcast?.(event);
}

// Built-in diagnostics operation.
registerLanOperation('ping', (_payload, ctx) => ({
  pong: true,
  deviceCode: ctx.device.deviceCode,
  serverTime: new Date().toISOString(),
}));

export function initLanHostBridge(): void {
  if (started || typeof window === 'undefined') return;
  const api = window.ceramisys?.lanHost;
  if (!api?.onRequest || !api?.respond) return;
  started = true;
  const respond = api.respond;
  void import('./lanOperations').then((m) => m.registerSalesLanOperations());

  api.onRequest(async (req) => {
    try {
      const handler = operations.get(req.op);
      if (!handler) throw new Error('عملية غير معروفة على الجهاز الرئيسي.');
      const data = await handler(req.payload, { device: req.device });
      respond({ id: req.id, ok: true, data });
    } catch (error) {
      respond({
        id: req?.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}

/** Runs a registered operation directly (used by tests and in-process callers). */
export async function invokeLanOperation(name: string, payload: unknown, context: LanCallContext): Promise<unknown> {
  const handler = operations.get(name);
  if (!handler) throw new Error('عملية غير معروفة على الجهاز الرئيسي.');
  return handler(payload, context);
}
