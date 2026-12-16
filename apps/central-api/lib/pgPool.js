'use strict';
const { Pool } = require('pg');
const { getEnv } = require('./env');
let pool = null;
/** Lazily create the PostgreSQL pool from DATABASE_URL (or inject one, e.g. in tests). */
function getPgPool() {
  if (pool) return pool;
  const env = getEnv();
  if (!env.DATABASE_URL) return null;
  pool = new Pool({ connectionString: env.DATABASE_URL, max: 20 });
  return pool;
}
function setPgPool(p) { pool = p; }
module.exports = { getPgPool, setPgPool };
