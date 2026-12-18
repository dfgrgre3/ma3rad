'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SCHEMA_PATH = path.join(__dirname, '..', 'schema.sql');
const ensured = new WeakSet();

/** Applies schema.sql once per pool. Idempotent (CREATE ... IF NOT EXISTS). */
async function ensureSchema(pool) {
  if (ensured.has(pool)) return;
  const sql = fs.readFileSync(SCHEMA_PATH, 'utf8');
  await pool.query(sql);
  ensured.add(pool);
}

function createPool(config) {
  const { Pool } = require('pg');
  return new Pool({
    connectionString: config.DATABASE_URL,
    ssl: config.PGSSL ? { rejectUnauthorized: false } : false,
  });
}

module.exports = { ensureSchema, createPool };
