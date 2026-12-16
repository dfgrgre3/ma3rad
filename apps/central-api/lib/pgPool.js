'use strict';
const { Pool } = require('pg');
let pool = null;
/** Lazily create the PostgreSQL pool from DATABASE_URL (or inject one, e.g. in tests). */
function getPgPool() {
  if (pool) return pool;
  if (!process.env.DATABASE_URL) return null;
  pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 20 });
  return pool;
}
function setPgPool(p) { pool = p; }
module.exports = { getPgPool, setPgPool };
