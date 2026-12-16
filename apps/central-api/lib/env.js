'use strict';

/**
 * Single access point for validated configuration in central-api.
 * Layers call getEnv() instead of reading process.env directly; parsing is
 * cheap (dozens of keys) and re-run per call so tests that mutate
 * process.env before exercising a function keep their previous semantics.
 */
const { parseCentralApiEnv } = require('@ceramisys/config');

function getEnv() {
  return parseCentralApiEnv(process.env);
}

module.exports = { getEnv };
