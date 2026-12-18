'use strict';

/**
 * Composition root for the Sync API environment.
 * `@ceramisys/config` is ESM, so it is loaded with a dynamic import from this
 * CommonJS serverless entry point. Validation happens once per instance.
 */
let cached = null;

async function getConfig(raw = process.env) {
  if (!cached) {
    const { parseSyncApiEnv } = await import('@ceramisys/config');
    cached = parseSyncApiEnv(raw);
  }
  return cached;
}

module.exports = { getConfig };
