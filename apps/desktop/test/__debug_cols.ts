import "./integration.setup.ts";
import { DatabaseManager } from "../src/database/repositories/databaseManager.ts";
const db = DatabaseManager.getInstance();
await db.initialize();
for (const t of ["departments","cost_centers","warehouses","work_centers","production_lines"]) {
  const cols = db.query(`SELECT name FROM pragma_table_info('${t}')`).map((r: any) => r.name);
  console.log("COLCHECK", t, cols.includes("site_id"), cols.includes("branch_id"));
}
