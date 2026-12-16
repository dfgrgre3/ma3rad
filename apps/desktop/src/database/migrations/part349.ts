import { addColumn } from './support';
import type { Migration } from './support';

export const MIGRATION_349_HR_LEAVE_WORKFLOW: Migration = {
  id: '349_hr_leave_workflow',
  description: 'Persist leave workflow states, approval steps, substitute and attachment details',
  up: (db) => {
    addColumn(
      db,
      'employee_leave_requests',
      'workflow_status',
      `TEXT NOT NULL DEFAULT 'PENDING' CHECK(workflow_status IN (
        'DRAFT', 'PENDING', 'RETURNED_FOR_EDIT', 'DOCUMENT_REQUESTED',
        'APPROVED', 'REJECTED', 'CANCELLED'
      ))`
    );
    db.exec(`
      UPDATE employee_leave_requests
      SET workflow_status = status
      WHERE workflow_status = 'PENDING' AND status IN ('APPROVED', 'REJECTED', 'CANCELLED');

      CREATE TABLE IF NOT EXISTS employee_leave_request_details (
        request_id TEXT PRIMARY KEY,
        leave_type_code TEXT,
        leave_type_name TEXT,
        substitute_employee_id TEXT,
        substitute_employee_name TEXT,
        attachment_name TEXT,
        attachment_mime_type TEXT,
        attachment_data_url TEXT,
        approval_steps_json TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (request_id) REFERENCES employee_leave_requests(id) ON DELETE CASCADE,
        FOREIGN KEY (substitute_employee_id) REFERENCES employees(id)
      );
      CREATE INDEX IF NOT EXISTS idx_employee_leave_workflow_status
        ON employee_leave_requests(workflow_status, branch_id, start_date);
    `);
  },
};
