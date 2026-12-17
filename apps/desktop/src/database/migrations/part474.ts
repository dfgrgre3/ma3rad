import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/**
 * 474: Work-instruction master repository.
 *
 * Extends the MES-12 versioned work instructions with everything a shop-floor
 * instruction needs: product/process/machine/BOM/routing linkage, bilingual
 * content, ordered steps with hazards and checkpoints, media, tools/gauges/PPE,
 * operating-parameter limits, technical + quality approvals, effective/expiry
 * dates, periodic review, re-read requests after a new revision and offline
 * copy tracking.
 *
 * Every child table hangs off work_instruction_versions, so a published
 * version stays immutable and a new revision copies the previous one.
 */
export const MIGRATION_474_WORK_INSTRUCTION_MASTER: Migration = {
  id: '474_work_instruction_master',
  description: 'Work-instruction master repository: engineering linkage, steps, media, resources, parameters, approvals, review, re-read and offline copies',
  up: (db) => {
    if (!tableExists(db, 'work_instructions')) return;

    addColumn(db, 'work_instructions', 'machine_id', 'TEXT');
    addColumn(db, 'work_instructions', 'bom_id', 'TEXT');
    addColumn(db, 'work_instructions', 'route_id', 'TEXT');
    addColumn(db, 'work_instructions', 'operation_sequence', 'INTEGER');
    addColumn(db, 'work_instructions', 'instruction_type', "TEXT NOT NULL DEFAULT 'PROCESS'");
    addColumn(db, 'work_instructions', 'owner_id', 'TEXT');
    addColumn(db, 'work_instructions', 'review_interval_days', 'INTEGER');
    addColumn(db, 'work_instructions', 'offline_policy', "TEXT NOT NULL DEFAULT 'ALLOWED'");
    addColumn(db, 'work_instructions', 'tags', 'TEXT');

    if (tableExists(db, 'work_instruction_versions')) {
      addColumn(db, 'work_instruction_versions', 'content_en', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'safety_notes_en', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'effective_to', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'review_due_at', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'bom_id', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'bom_version', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'route_id', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'route_version', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'approval_status', "TEXT NOT NULL DEFAULT 'DRAFT'");
      addColumn(db, 'work_instruction_versions', 'technical_approved_by', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'technical_approved_at', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'quality_approved_by', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'quality_approved_at', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'rejection_reason', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'superseded_at', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'source_version_id', 'TEXT');
      addColumn(db, 'work_instruction_versions', 'require_reack', 'INTEGER NOT NULL DEFAULT 1');
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS work_instruction_steps (
        id TEXT PRIMARY KEY,
        version_id TEXT NOT NULL,
        sequence INTEGER NOT NULL DEFAULT 0,
        step_type TEXT NOT NULL DEFAULT 'WORK',
        title_ar TEXT,
        title_en TEXT,
        description_ar TEXT,
        description_en TEXT,
        hazard_ar TEXT,
        hazard_en TEXT,
        control_ar TEXT,
        control_en TEXT,
        checkpoint TEXT,
        expected_result TEXT,
        abnormal_action_ar TEXT,
        abnormal_action_en TEXT,
        machine_settings TEXT,
        tools TEXT,
        ppe TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (version_id) REFERENCES work_instruction_versions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wi_steps_version ON work_instruction_steps(version_id, sequence);

      CREATE TABLE IF NOT EXISTS work_instruction_media (
        id TEXT PRIMARY KEY,
        version_id TEXT NOT NULL,
        step_sequence INTEGER,
        media_kind TEXT NOT NULL DEFAULT 'IMAGE',
        media_url TEXT NOT NULL,
        caption_ar TEXT,
        caption_en TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (version_id) REFERENCES work_instruction_versions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wi_media_version ON work_instruction_media(version_id, sort_order);

      CREATE TABLE IF NOT EXISTS work_instruction_resources (
        id TEXT PRIMARY KEY,
        version_id TEXT NOT NULL,
        step_sequence INTEGER,
        resource_kind TEXT NOT NULL DEFAULT 'TOOL',
        name TEXT NOT NULL,
        specification TEXT,
        quantity REAL NOT NULL DEFAULT 1,
        unit TEXT,
        is_mandatory INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (version_id) REFERENCES work_instruction_versions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wi_resources_version ON work_instruction_resources(version_id, resource_kind);

      CREATE TABLE IF NOT EXISTS work_instruction_parameters (
        id TEXT PRIMARY KEY,
        version_id TEXT NOT NULL,
        step_sequence INTEGER,
        name TEXT NOT NULL,
        target_value REAL,
        min_value REAL,
        max_value REAL,
        unit TEXT,
        is_critical INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (version_id) REFERENCES work_instruction_versions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wi_parameters_version ON work_instruction_parameters(version_id);

      CREATE TABLE IF NOT EXISTS work_instruction_approvals (
        id TEXT PRIMARY KEY,
        version_id TEXT NOT NULL,
        approver_role TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        approver_id TEXT,
        approver_name TEXT,
        comment TEXT,
        decided_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(version_id, approver_role),
        FOREIGN KEY (version_id) REFERENCES work_instruction_versions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wi_approvals_version ON work_instruction_approvals(version_id, status);

      CREATE TABLE IF NOT EXISTS work_instruction_read_requests (
        id TEXT PRIMARY KEY,
        version_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT,
        requested_by TEXT,
        requested_at TEXT NOT NULL,
        acknowledged_at TEXT,
        UNIQUE(version_id, user_id),
        FOREIGN KEY (version_id) REFERENCES work_instruction_versions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wi_read_requests_user ON work_instruction_read_requests(user_id, acknowledged_at);

      CREATE TABLE IF NOT EXISTS work_instruction_offline_exports (
        id TEXT PRIMARY KEY,
        version_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        user_name TEXT,
        device_id TEXT,
        exported_at TEXT NOT NULL,
        expires_at TEXT,
        revoked_at TEXT,
        FOREIGN KEY (version_id) REFERENCES work_instruction_versions(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_wi_offline_exports_version ON work_instruction_offline_exports(version_id, revoked_at);

      CREATE INDEX IF NOT EXISTS idx_work_instr_engineering
        ON work_instructions(bom_id, route_id, machine_id);
    `);
  },
};
