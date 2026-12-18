import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 490: Strengthen regulated manufacturing electronic signatures.
 *
 * The original 489 table stored a 32-bit FNV-1a `content_hash`, which is not a
 * cryptographic integrity proof, and did not chain signatures to the prior
 * record. This migration adds:
 *  - `hash_algorithm`  — algorithm used for `content_hash` (SHA-256 after this
 *    migration, FNV-1A_32 for legacy rows);
 *  - `previous_hash`   — SHA-256 of the previous signature for the same entity,
 *    forming an append-only tamper-evident chain;
 *  - `signed_content`  — the exact canonical string that was hashed, so a
 *    signature can be re-verified without access to the original payload.
 *
 * Existing rows are backfilled as legacy FNV-1A_32 with a null chain link; they
 * stay readable and are explicitly marked as legacy by the service.
 */
export const MIGRATION_490_ESIGNATURE_STRENGTHENING: Migration = {
  id: '490_esignature_strengthening',
  description: 'Add cryptographic SHA-256 content hashes and chained previous hashes to manufacturing e-signatures.',
  up: (db) => {
    if (!tableExists(db, 'manufacturing_esignatures')) return;
    addColumn(db, 'manufacturing_esignatures', 'hash_algorithm', 'TEXT');
    addColumn(db, 'manufacturing_esignatures', 'previous_hash', 'TEXT');
    addColumn(db, 'manufacturing_esignatures', 'signed_content', 'TEXT');
    db.run(`UPDATE manufacturing_esignatures
               SET hash_algorithm = 'FNV-1A_32'
             WHERE hash_algorithm IS NULL`);
  },
};
