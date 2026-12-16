import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';

export interface CustomerContact {
  id: string; customerId: string; name: string; jobTitle: string | null;
  phone: string | null; email: string | null; isPrimary: boolean; notes: string | null;
}
export type ComplaintStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED' | 'CLOSED';
export type ComplaintSeverity = 'LOW' | 'MEDIUM' | 'HIGH';
export interface CustomerComplaint {
  id: string; customerId: string; subject: string; details: string | null;
  severity: ComplaintSeverity; status: ComplaintStatus; resolution: string | null;
  createdAt: string; resolvedAt: string | null;
}

/** Contacts, complaints, sales rep and price-list assignment for a customer. */
export class CustomerRelationsService {
  private db = DatabaseManager.getInstance();

  private requireView() { const a = AuthService.requireAuth(); PermissionService.require(a, 'ui.customers.list.view'); return a; }
  private requireEdit() { const a = AuthService.requireAuth(); PermissionService.require(a, 'ui.customers.list.update'); return a; }

  public getContacts(customerId: string): CustomerContact[] {
    this.requireView();
    return this.db.query<any>(
      `SELECT id, customer_id AS customerId, name, job_title AS jobTitle, phone, email, is_primary AS isPrimary, notes
       FROM customer_contacts WHERE customer_id = ? ORDER BY is_primary DESC, created_at`, [customerId]
    ).map((r) => ({ ...r, isPrimary: !!r.isPrimary }));
  }

  public async addContact(customerId: string, input: { name: string; jobTitle?: string; phone?: string; email?: string; isPrimary?: boolean; notes?: string }): Promise<void> {
    const actor = this.requireEdit();
    const name = input.name?.trim();
    if (!name) throw new Error('اسم جهة الاتصال مطلوب.');
    if (!input.phone?.trim() && !input.email?.trim()) throw new Error('أدخل هاتفًا أو بريدًا إلكترونيًا.');
    const id = `cc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    await this.db.executeDurableTransaction(async (d) => {
      if (input.isPrimary) d.run(`UPDATE customer_contacts SET is_primary = 0 WHERE customer_id = ?`, [customerId]);
      d.run(
        `INSERT INTO customer_contacts (id, customer_id, name, job_title, phone, email, is_primary, notes) VALUES (?,?,?,?,?,?,?,?)`,
        [id, customerId, name, input.jobTitle?.trim() || null, input.phone?.trim() || null, input.email?.trim() || null, input.isPrimary ? 1 : 0, input.notes?.trim() || null]
      );
      d.run(`INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values) VALUES (?,?,?,?,?,?,?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, 'إضافة جهة اتصال عميل', 'CUSTOMERS', customerId, JSON.stringify({ name })]);
    });
  }

  public deleteContact(id: string): void {
    this.requireEdit();
    this.db.run(`DELETE FROM customer_contacts WHERE id = ?`, [id]);
  }

  public getComplaints(customerId: string): CustomerComplaint[] {
    this.requireView();
    return this.db.query<CustomerComplaint>(
      `SELECT id, customer_id AS customerId, subject, details, severity, status, resolution, created_at AS createdAt, resolved_at AS resolvedAt
       FROM customer_complaints WHERE customer_id = ? ORDER BY created_at DESC`, [customerId]);
  }

  public addComplaint(customerId: string, input: { subject: string; details?: string; severity?: ComplaintSeverity }): void {
    const actor = this.requireEdit();
    const subject = input.subject?.trim();
    if (!subject) throw new Error('موضوع الشكوى مطلوب.');
    const id = `cmp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO customer_complaints (id, customer_id, subject, details, severity, created_by) VALUES (?,?,?,?,?,?)`,
      [id, customerId, subject, input.details?.trim() || null, input.severity || 'MEDIUM', actor.id]
    );
  }

  public updateComplaintStatus(id: string, status: ComplaintStatus, resolution?: string): void {
    this.requireEdit();
    const done = status === 'RESOLVED' || status === 'CLOSED';
    this.db.run(
      `UPDATE customer_complaints SET status = ?, resolution = COALESCE(?, resolution), resolved_at = ${done ? 'CURRENT_TIMESTAMP' : 'NULL'} WHERE id = ?`,
      [status, resolution?.trim() || null, id]
    );
  }

  public getAssignment(customerId: string): { salesRepId: string | null; priceListId: string | null } {
    this.requireView();
    const r = this.db.query<any>(`SELECT sales_rep_id AS salesRepId, price_list_id AS priceListId FROM customers WHERE id = ?`, [customerId])[0];
    return { salesRepId: r?.salesRepId ?? null, priceListId: r?.priceListId ?? null };
  }

  public async setAssignment(customerId: string, input: { salesRepId: string | null; priceListId: string | null }): Promise<void> {
    const actor = this.requireEdit();
    await this.db.executeDurableTransaction(async (d) => {
      d.run(`UPDATE customers SET sales_rep_id = ?, price_list_id = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [input.salesRepId || null, input.priceListId || null, customerId]);
      d.run(`INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values) VALUES (?,?,?,?,?,?,?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, 'تعديل مسؤول المبيعات وقائمة الأسعار', 'CUSTOMERS', customerId, JSON.stringify(input)]);
    });
  }
}
