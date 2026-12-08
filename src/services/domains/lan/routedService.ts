import { routeCall } from './LanClientService';

/** Service type whose listed write methods become async (routed to the Host on a LAN client). */
export type Routed<S, Ops extends keyof S> = {
  [K in keyof S]: K extends Ops ? (S[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<R> : never) : S[K];
};

/** Wraps `base` so calls to `ops` go through routeCall as `<prefix>.<method>`; other members pass through. */
export function createRoutedByOps<S extends object>(base: S, prefix: string, ops: readonly string[]): S {
  const set = new Set<string>(ops);
  return new Proxy(base, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop === 'string' && set.has(prop) && typeof value === 'function') {
        return (...args: unknown[]) => routeCall(`${prefix}.${prop}`, target, prop as never, args as never);
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
