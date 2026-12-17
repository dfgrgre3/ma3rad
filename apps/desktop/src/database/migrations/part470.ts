import type { Migration } from './support';
import { tableExists } from './support';

/**
 * Recipe process-parameter specifications for batch manufacturing.
 * Each row bounds one (phase, parameter) reading of a recipe: batch readings
 * are recorded freely (evidence), but RELEASE of a batch record is blocked
 * when a required parameter is missing or a numeric reading is outside its
 * [min_value, max_value] range (electronic batch-record release gate).
 */
export const MIGRATION_470_MANUFACTURING_RECIPE_PARAMETERS: Migration = {
  id: '470_manufacturing_recipe_parameters',
  description: 'Add recipe process-parameter limits gating batch release',
  up: (db) => {
    if (!tableExists(db, 'manufacturing_recipes')) return;
    db.exec(`
      CREATE TABLE IF NOT EXISTS manufacturing_recipe_parameters (
        id TEXT PRIMARY KEY,
        recipe_id TEXT NOT NULL,
        phase_name TEXT NOT NULL,
        parameter_name TEXT NOT NULL,
        min_value REAL,
        max_value REAL,
        unit TEXT,
        is_required INTEGER NOT NULL DEFAULT 1 CHECK(is_required IN (0, 1)),
        sequence INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (recipe_id) REFERENCES manufacturing_recipes(id) ON DELETE CASCADE,
        CHECK(min_value IS NULL OR max_value IS NULL OR max_value >= min_value)
      );
      CREATE INDEX IF NOT EXISTS idx_mfg_recipe_params_recipe
        ON manufacturing_recipe_parameters(recipe_id, sequence);
    `);
  },
};
