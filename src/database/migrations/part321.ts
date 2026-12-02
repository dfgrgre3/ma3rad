import { addColumn, tableExists } from './support';
import type { Migration } from './support';

/**
 * Migration 321: restaurant & café system.
 *
 * Recreates the restaurant schema removed by migration 275, extended for the
 * full vertical: floor sections/tables, POS orders with kitchen workflow,
 * menu categories/items with modifier groups, kitchen stations, reservations,
 * waitlist, internal delivery (zones/orders/drivers/settlements), external
 * delivery platform dashboard, loyalty, coupons and feedback.
 *
 * All money columns are stored in minor units (piastres/cents) as INTEGER,
 * matching the *_minor convention used by the restaurant services.
 */
export const MIGRATION_321_RESTAURANT_SYSTEM: Migration = {
  id: '321_restaurant_system',
  description: 'Create restaurant tables, orders, kitchen, menu, delivery, loyalty and feedback schema',
  up: (db) => {
    db.exec(`
      -- ── Floor plan ──────────────────────────────────────────────────────
      CREATE TABLE IF NOT EXISTS restaurant_sections (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        name TEXT NOT NULL,
        color TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_sections_branch ON restaurant_sections(branch_id, is_active);

      CREATE TABLE IF NOT EXISTS restaurant_tables (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        section_id TEXT,
        table_number INTEGER NOT NULL,
        label TEXT,
        capacity INTEGER NOT NULL DEFAULT 4,
        shape TEXT NOT NULL DEFAULT 'SQUARE' CHECK(shape IN ('SQUARE','ROUND','RECTANGLE')),
        pos_x REAL,
        pos_y REAL,
        waiter_name TEXT,
        needs_cleaning INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(branch_id, table_number)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_tables_branch ON restaurant_tables(branch_id, is_active);
      CREATE INDEX IF NOT EXISTS idx_rest_tables_section ON restaurant_tables(section_id);
      CREATE INDEX IF NOT EXISTS idx_rest_tables_open_order
        ON restaurant_tables(id) WHERE needs_cleaning = 0;

      -- ── POS orders ──────────────────────────────────────────────────────
      CREATE TABLE IF NOT EXISTS restaurant_orders (
        id TEXT PRIMARY KEY,
        order_number TEXT NOT NULL,
        branch_id TEXT NOT NULL,
        table_id TEXT,
        service_mode TEXT NOT NULL DEFAULT 'DINE_IN'
          CHECK(service_mode IN ('DINE_IN','TAKEAWAY','DELIVERY','COUNTER')),
        customer_id TEXT NOT NULL,
        warehouse_id TEXT NOT NULL,
        waiter_id TEXT,
        guest_count INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','BILLED','CANCELLED')),
        bill_requested INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        delivery_zone TEXT,
        delivery_address TEXT,
        delivery_phone TEXT,
        delivery_fee_minor INTEGER NOT NULL DEFAULT 0,
        coupon_code TEXT,
        discount_minor INTEGER NOT NULL DEFAULT 0,
        service_charge_minor INTEGER NOT NULL DEFAULT 0,
        tax_minor INTEGER NOT NULL DEFAULT 0,
        invoice_id TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_orders_branch ON restaurant_orders(branch_id, status);
      CREATE INDEX IF NOT EXISTS idx_rest_orders_table ON restaurant_orders(table_id, status);
      CREATE INDEX IF NOT EXISTS idx_rest_orders_number ON restaurant_orders(order_number);
      CREATE INDEX IF NOT EXISTS idx_rest_orders_created ON restaurant_orders(created_at);

      CREATE TABLE IF NOT EXISTS restaurant_order_items (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        menu_item_id TEXT,
        quantity REAL NOT NULL DEFAULT 1,
        unit_price_minor INTEGER NOT NULL DEFAULT 0,
        discount_minor INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        seat_no INTEGER,
        station_id TEXT,
        kitchen_status TEXT NOT NULL DEFAULT 'NEW'
          CHECK(kitchen_status IN ('NEW','PREPARING','READY','SERVED','VOID')),
        production_order_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_order_items_order ON restaurant_order_items(order_id);
      CREATE INDEX IF NOT EXISTS idx_rest_order_items_kitchen ON restaurant_order_items(kitchen_status, station_id);

      CREATE TABLE IF NOT EXISTS restaurant_order_item_modifiers (
        id TEXT PRIMARY KEY,
        order_item_id TEXT NOT NULL,
        modifier_id TEXT,
        name TEXT NOT NULL,
        price_minor INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_rest_item_mods_item ON restaurant_order_item_modifiers(order_item_id);

      -- ── Menu, modifiers, kitchen stations ───────────────────────────────
      CREATE TABLE IF NOT EXISTS restaurant_menu_categories (
        id TEXT PRIMARY KEY,
        branch_id TEXT,
        name TEXT NOT NULL,
        name_en TEXT,
        image_path TEXT,
        icon TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        available_from TEXT,
        available_until TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_menu_cat_branch ON restaurant_menu_categories(branch_id, is_active);

      CREATE TABLE IF NOT EXISTS restaurant_menu_items (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        menu_category_id TEXT,
        unit_price_minor INTEGER,
        description TEXT,
        image_path TEXT,
        spice_level INTEGER,
        allergens TEXT,
        is_featured INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_available INTEGER NOT NULL DEFAULT 1,
        is_hidden INTEGER NOT NULL DEFAULT 0,
        station_id TEXT,
        available_from TEXT,
        available_until TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_menu_items_branch ON restaurant_menu_items(branch_id, is_available, is_hidden);
      CREATE INDEX IF NOT EXISTS idx_rest_menu_items_cat ON restaurant_menu_items(menu_category_id);
      CREATE INDEX IF NOT EXISTS idx_rest_menu_items_product ON restaurant_menu_items(product_id);

      CREATE TABLE IF NOT EXISTS restaurant_modifier_groups (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        name TEXT NOT NULL,
        is_required INTEGER NOT NULL DEFAULT 0,
        min_select INTEGER NOT NULL DEFAULT 0,
        max_select INTEGER NOT NULL DEFAULT 1,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_mod_groups_branch ON restaurant_modifier_groups(branch_id, is_active);

      CREATE TABLE IF NOT EXISTS restaurant_modifiers (
        id TEXT PRIMARY KEY,
        group_id TEXT NOT NULL,
        name TEXT NOT NULL,
        price_minor INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_modifiers_group ON restaurant_modifiers(group_id, is_active);

      CREATE TABLE IF NOT EXISTS restaurant_item_modifier_map (
        menu_item_id TEXT NOT NULL,
        group_id TEXT NOT NULL,
        PRIMARY KEY (menu_item_id, group_id)
      );

      CREATE TABLE IF NOT EXISTS restaurant_kitchen_stations (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        name TEXT NOT NULL,
        printer_target TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_stations_branch ON restaurant_kitchen_stations(branch_id, is_active);

      -- ── Recipes (menu item → inventory components) ──────────────────────
      CREATE TABLE IF NOT EXISTS restaurant_recipes (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        menu_item_id TEXT NOT NULL UNIQUE,
        yield_quantity REAL NOT NULL DEFAULT 1,
        yield_unit TEXT NOT NULL DEFAULT 'PIECE',
        notes TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_recipes_branch ON restaurant_recipes(branch_id, is_active);

      CREATE TABLE IF NOT EXISTS restaurant_recipe_items (
        id TEXT PRIMARY KEY,
        recipe_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        quantity REAL NOT NULL,
        unit TEXT,
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_recipe_items_recipe ON restaurant_recipe_items(recipe_id);

      -- ── Reservations & waitlist ─────────────────────────────────────────
      CREATE TABLE IF NOT EXISTS restaurant_reservations (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        phone TEXT,
        guests_count INTEGER NOT NULL DEFAULT 2,
        reservation_date TEXT NOT NULL,
        reservation_time TEXT,
        table_id TEXT,
        status TEXT NOT NULL DEFAULT 'PENDING'
          CHECK(status IN ('PENDING','CONFIRMED','SEATED','CANCELLED','NO_SHOW')),
        occasion TEXT,
        deposit_minor INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_reservations_branch ON restaurant_reservations(branch_id, reservation_date);

      CREATE TABLE IF NOT EXISTS restaurant_waitlist (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        customer_name TEXT NOT NULL,
        phone TEXT,
        guests_count INTEGER NOT NULL DEFAULT 2,
        notes TEXT,
        status TEXT NOT NULL DEFAULT 'WAITING'
          CHECK(status IN ('WAITING','NOTIFIED','SEATED','CANCELLED')),
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_waitlist_branch ON restaurant_waitlist(branch_id, status);

      -- ── Internal delivery ───────────────────────────────────────────────
      CREATE TABLE IF NOT EXISTS restaurant_delivery_zones (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        name TEXT NOT NULL,
        fee_minor INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_delivery_zones_branch ON restaurant_delivery_zones(branch_id, is_active);

      CREATE TABLE IF NOT EXISTS restaurant_delivery_orders (
        id TEXT PRIMARY KEY,
        order_id TEXT NOT NULL,
        zone_id TEXT,
        driver_name TEXT,
        driver_phone TEXT,
        status TEXT NOT NULL DEFAULT 'NEW'
          CHECK(status IN ('NEW','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
        proof_note TEXT,
        assigned_at TEXT,
        delivered_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(order_id)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_delivery_orders_status ON restaurant_delivery_orders(status);

      CREATE TABLE IF NOT EXISTS restaurant_driver_settlements (
        id TEXT PRIMARY KEY,
        branch_id TEXT NOT NULL,
        driver_name TEXT NOT NULL,
        period_from TEXT NOT NULL,
        period_to TEXT NOT NULL,
        order_count INTEGER NOT NULL DEFAULT 0,
        amount_minor INTEGER NOT NULL DEFAULT 0,
        method TEXT NOT NULL DEFAULT 'CASH' CHECK(method IN ('CASH','TRANSFER')),
        status TEXT NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SETTLED')),
        settled_at TEXT,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_settlements_branch ON restaurant_driver_settlements(branch_id, status);

      -- ── External delivery platforms (Talabat / HungerStation / …) ───────
      CREATE TABLE IF NOT EXISTS restaurant_external_delivery_orders (
        id TEXT PRIMARY KEY,
        platform TEXT NOT NULL,
        external_ref TEXT NOT NULL,
        branch_id TEXT,
        customer_name TEXT,
        phone TEXT,
        address TEXT,
        items_json TEXT,
        raw_json TEXT,
        status TEXT NOT NULL DEFAULT 'NEW'
          CHECK(status IN ('NEW','ACCEPTED','REJECTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED','CANCELLED')),
        restaurant_order_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(platform, external_ref)
      );
      CREATE INDEX IF NOT EXISTS idx_rest_external_status ON restaurant_external_delivery_orders(status, platform);

      -- ── Loyalty, coupons, feedback ──────────────────────────────────────
      CREATE TABLE IF NOT EXISTS restaurant_loyalty_accounts (
        id TEXT PRIMARY KEY,
        customer_id TEXT NOT NULL UNIQUE,
        branch_id TEXT,
        points_balance INTEGER NOT NULL DEFAULT 0,
        is_frozen INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS restaurant_loyalty_transactions (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        order_id TEXT,
        points INTEGER NOT NULL,
        type TEXT NOT NULL CHECK(type IN ('EARN','REDEEM','ADJUST')),
        balance_after INTEGER NOT NULL,
        notes TEXT,
        created_by TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_loyalty_tx_account ON restaurant_loyalty_transactions(account_id, created_at);

      CREATE TABLE IF NOT EXISTS restaurant_coupons (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        branch_id TEXT,
        type TEXT NOT NULL CHECK(type IN ('PERCENT','FIXED')),
        percent_value REAL,
        value_minor INTEGER NOT NULL DEFAULT 0,
        min_order_minor INTEGER NOT NULL DEFAULT 0,
        max_uses INTEGER,
        used_count INTEGER NOT NULL DEFAULT 0,
        starts_at TEXT,
        ends_at TEXT,
        is_active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS restaurant_coupon_redemptions (
        id TEXT PRIMARY KEY,
        coupon_id TEXT NOT NULL,
        order_id TEXT,
        discount_minor INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_coupon_redemptions_coupon ON restaurant_coupon_redemptions(coupon_id);

      CREATE TABLE IF NOT EXISTS restaurant_feedback (
        id TEXT PRIMARY KEY,
        branch_id TEXT,
        order_id TEXT,
        customer_name TEXT,
        rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
        comment TEXT,
        is_complaint INTEGER NOT NULL DEFAULT 0,
        response TEXT,
        responded_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_rest_feedback_branch ON restaurant_feedback(branch_id, created_at);
    `);

    // ── Link POS orders to sales invoices ───────────────────────────────
    if (tableExists(db, 'sales_invoices')) {
      addColumn(db, 'sales_invoices', 'restaurant_order_id', 'TEXT');
      db.exec(`CREATE INDEX IF NOT EXISTS idx_sales_invoices_restaurant_order
        ON sales_invoices(restaurant_order_id) WHERE restaurant_order_id IS NOT NULL`);
    }
  },
};
