'use strict';

/**
 * Single access point for validated configuration in the Electron main process.
 * Layers call getEnv() instead of reading process.env directly. Parsing is
 * re-run per call so values loaded later (e.g. dev .env.local) and test-time
 * mutations keep their previous semantics. OS-provided variables that are not
 * app configuration (APPIMAGE, SystemRoot) intentionally stay direct reads.
 * NOTE: this file must ship unpackaged-readable in the packaged app
 * (node_modules/@ceramisys/config is in electron-builder files) — main.js is
 * bytenode-compiled, this helper and the config package are not.
 */
const { parseDesktopServerEnv } = require('@ceramisys/config');

function getEnv() {
  return parseDesktopServerEnv(process.env);
}

module.exports = { getEnv };
