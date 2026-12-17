import type { Migration } from './support';
import { addColumn, tableExists } from './support';

/** 485: quality certificate reference linked to each finished-goods batch. */
export const MIGRATION_485_RECEIPT_QC_CERTIFICATE: Migration = {
  id: '485_receipt_qc_certificate',
  description: 'Link a quality certificate reference to production receipt batches.',
  up: (db) => {
    if (tableExists(db, 'product_batches')) addColumn(db, 'product_batches', 'quality_certificate_ref', 'TEXT');
  },
};
