import type { Migration } from './support';
import { addColumn, tableExists } from './support';

export const MIGRATION_359_CONTRACT_SIGNED_DOCUMENT: Migration = {
  id: '359_contract_signed_document',
  description: 'Link employee contracts to the uploaded signed copy stored in employee documents',
  up: (db) => {
    if (!tableExists(db, 'employee_contracts')) return;
    addColumn(db, 'employee_contracts', 'signed_document_id', 'TEXT');
  },
};
