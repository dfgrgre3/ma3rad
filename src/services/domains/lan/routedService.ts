import { isHostUnreachable, routeCall } from './LanClientService';
import { queueSafeOffline, SAFE_OFFLINE_OPS } from './safeOfflineQueue';

/** Service type whose listed write methods become async (routed to the Host on a LAN client). */
export type Routed<S, Ops extends keyof S> = {
  [K in keyof S]: K extends Ops ? (S[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<Awaited<R>> : never) : S[K];
};

/** Wraps `base` so calls to `ops` go through routeCall as `<prefix>.<method>`; other members pass through. */
export function createRoutedByOps<S extends object>(base: S, prefix: string, ops: readonly string[]): S {
  const set = new Set<string>(ops);
  return new Proxy(base, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop === 'string' && set.has(prop) && typeof value === 'function') {
        const op = `${prefix}.${prop}`;
        return (...args: unknown[]) => routeCall(op, target, prop as never, args as never).catch((error) => {
          if (isHostUnreachable(error) && SAFE_OFFLINE_OPS.has(op as never)) queueSafeOffline(op, args);
          throw error;
        });
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/**
 * One declaration per routed service: the Host registers `<prefix>.<method>` for each op
 * (see `registerRoutedDomains` in lanOperations) and screens use `create()` to get a service
 * whose listed methods are async and executed on the Host when running on a LAN client.
 */
export interface RoutedDomain<S extends object = object> {
  prefix: string;
  entity: string;
  ops: readonly string[];
  /** Ops that await (network / secrets): served through the serialised async path. */
  asyncOps?: readonly string[];
  make: () => S;
}
export function defineRoutedDomain<S extends object, const Ops extends readonly (keyof S & string)[]>(
  prefix: string, entity: string, make: () => S, ops: Ops, asyncOps: readonly Ops[number][] = [],
) {
  return {
    prefix, entity, ops, asyncOps: asyncOps as readonly string[], make,
    create: () => createRoutedByOps(make(), prefix, ops) as unknown as Routed<S, Ops[number]>,
  };
}
