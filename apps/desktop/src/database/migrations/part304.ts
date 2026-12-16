import type { Migration } from './support';
import { addColumn } from './support';

/**
 * Migration 304: Logistics — shipments grouping delivery orders, loading
 * permits, and proof-of-delivery records.
 *
 * The `deliveries` table already carries POD columns (recipient_name,
 * received_by_name, signature_path, proof_image_path) and invoice/order
 * links; this migration adds the shipment layer above deliveries plus
 * per-item rejected quantities and a returns link for POD discrepancies.
 */
export const MIGRATION_304_LOGISTICS_MODULE: Migration = {
  id: '304_logistics_module',
  description: 'Add shipments, shipment-delivery links, loading permits and POD rejected quantities',
  up: (db) => {
    db.exec(`
      -- Page 74: shipments (a truck trip carrying one or more delivery orders)
      CREATE TABLE IF NOT EXISTS logistics_shipments (
        id TEXT PRIMARY KEY,
        shipment_number TEXT UNIQUE NOT NULL,
        status TEXT NOT NULL DEFAULT 'DRAFT'
          CHECK(status IN ('DRAFT','LOADING','IN_TRANSIT','ARRIVED','CLOSED','CANCELLED')),
        vehicle_id TEXT,
        driver_id TEXT,
        planned_departure_at TEXT,
        planned_arrival_at TEXT,
        departed_at TEXT,
        arrived_at TEXT,
        closed_at TEXT,
        loading_permit_number TEXT,
        loading_permit_issued_at TEXT,
        loading_permit_issued_by TEXT,
        notes TEXT,
        branch_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (vehicle_id) REFERENCES vehicles(id) ON DELETE SET NULL,
        FOREIGN KEY (driver_id) REFERENCES drivers(id) ON DELETE SET NULL,
        FOREIGN KEY (branch_id) REFERENCES branches(id) ON DELETE SET NULL,
        FOREIGN KEY (created_by) REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS idx_logi_ship_status ON logistics_shipments(status);
      CREATE INDEX IF NOT EXISTS idx_logi_ship_vehicle ON logistics_shipments(vehicle_id);
      CREATE INDEX IF NOT EXISTS idx_logi_ship_driver ON logistics_shipments(driver_id);

      CREATE TABLE IF NOT EXISTS logistics_shipment_deliveries (
        id TEXT PRIMARY KEY,
        shipment_id TEXT NOT NULL,
        delivery_id TEXT NOT NULL,
        sequence_no INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(shipment_id, delivery_id),
        FOREIGN KEY (shipment_id) REFERENCES logistics_shipments(id) ON DELETE CASCADE,
        FOREIGN KEY (delivery_id) REFERENCES deliveries(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_lsd_shipment ON logistics_shipment_deliveries(shipment_id);
      CREATE INDEX IF NOT EXISTS idx_lsd_delivery ON logistics_shipment_deliveries(delivery_id);

      -- Page 76: POD records — one per confirmation event on a delivery
      CREATE TABLE IF NOT EXISTS delivery_pod_records (
        id TEXT PRIMARY KEY,
        delivery_id TEXT NOT NULL,
        receiver_name TEXT,
        receiver_phone TEXT,
        delivered_at TEXT NOT NULL,
        signature_data TEXT,
        proof_image_data TEXT,
        notes TEXT,
        has_discrepancy INTEGER NOT NULL DEFAULT 0,
        return_case_note TEXT,
        recorded_by TEXT,
        recorded_by_name TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (delivery_id) REFERENCES deliveries(id) ON DELETE CASCADE,
        FOREIGN KEY (recorded_by) REFERENCES users(id)
      );
      CREATE INDEX IF NOT EXISTS idx_pod_delivery ON delivery_pod_records(delivery_id);

      -- Page 76: per-item rejected quantities on POD
    `);
    addColumn(db, 'delivery_items', 'rejected_m2', 'REAL NOT NULL DEFAULT 0');
    addColumn(db, 'delivery_items', 'rejection_reason', 'TEXT');
    addColumn(db, 'deliveries', 'pod_confirmed_at', 'TEXT');
  },
};
