import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { PurchaseOrderService } from '../src/services/domains/purchases/PurchaseOrderService.ts';
import { CustomerService } from '../src/services/domains/customers/CustomerService.ts';
import { SalesService } from '../src/services/domains/sales/SalesService.ts';
import { SupplierService } from '../src/services/domains/suppliers/SupplierService.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { DATA_INTEGRITY_BASELINE } from './fixtures/data-integrity-baseline.ts';

test('purchase order partial and full receipts post only received stock and preserve history', async () => {
  const db = DatabaseManager.getInstance(); await db.initialize(); await PermissionService.seed(); AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) __u.mustChangePassword = false; }
  const pid = 'prod_receivable_test'; const sid = 'sup_receivable_test';
  db.run(`INSERT INTO products (id,sku,barcode,name,category_id,brand_id,grade,size,base_unit,sell_unit,pieces_per_box,meters_per_box,cost_price,selling_price_m2,wholesale_price_m2,min_selling_price_m2,min_stock_level,is_active) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`,
    [pid,'SKU-RCV','BAR-RCV','وحدة اختبار','cat_floor','br_cleo','GRADE_1','60x60','M2','M2',4,1.44,2000,3000,2500,0,0]);
  db.run(`INSERT INTO suppliers (id,code,name,phone,current_balance,total_purchases) VALUES (?,?,?,?,0,0)`, [sid,'SUP-RCV','مورد اختبار','01000000000']);
  const before = Number(db.query<any>(`SELECT quantity_m2 FROM warehouse_stock WHERE product_id=? AND warehouse_id='wh_main'`,[pid])[0]?.quantityM2 || 0);
  const service = new PurchaseOrderService();
  const order = await service.createOrder({ supplierId:sid, warehouseId:'wh_main', items:[{productId:pid,quantityM2:10,unitCost:20}] });
  await service.updateStatus(order.id,'SENT');
  const detail = service.getOrderById(order.id)!;
  assert.equal(detail.items[0].receivedM2,0);
  assert.equal(Number(db.query<any>(`SELECT quantity_m2 FROM warehouse_stock WHERE product_id=? AND warehouse_id='wh_main'`,[pid])[0]?.quantityM2 || 0), before);
  await service.receiveQuantities(order.id,{[detail.items[0].id]:4});
  assert.equal(service.getOrderById(order.id)!.items[0].receivedM2,DATA_INTEGRITY_BASELINE.purchaseReceipt.partialQuantityM2);
  assert.equal(service.getOrderById(order.id)!.status,'PARTIAL');
  assert.equal(Number(db.query<any>(`SELECT quantity_m2 FROM warehouse_stock WHERE product_id=? AND warehouse_id='wh_main'`,[pid])[0].quantityM2), before+4);
  assert.equal(service.getReceiptHistory(order.id).length,1);
  await assert.rejects(service.receiveQuantities(order.id,{[detail.items[0].id]:7}));
  await service.receiveQuantities(order.id,{[detail.items[0].id]:6});
  assert.equal(service.getOrderById(order.id)!.items[0].receivedM2,DATA_INTEGRITY_BASELINE.purchaseReceipt.finalQuantityM2);
  assert.equal(service.getOrderById(order.id)!.status,'RECEIVED');
  assert.equal(Number(db.query<any>(`SELECT quantity_m2 FROM warehouse_stock WHERE product_id=? AND warehouse_id='wh_main'`,[pid])[0].quantityM2), before+10);
  assert.equal(service.getReceiptHistory(order.id).length,DATA_INTEGRITY_BASELINE.purchaseReceipt.receiptCount);
  await assert.rejects(service.receiveOrder(order.id));
});

test('one customer receipt allocates across several invoices atomically', async () => {
  const db = DatabaseManager.getInstance(); await db.initialize(); await PermissionService.seed(); AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) {
    __u.mustChangePassword = false;
    const __open = db.query<{ id: string }>(`SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [__u.id])[0];
    if (!__open) await new CashierService().openShift('cr_main', __u.id, 0);
  } }
  const bankAccountId = 'bank_receivable_test';
  const bankGlId = db.query<any>(`SELECT id FROM chart_of_accounts WHERE code='1102'`)[0].id;
  db.run(`INSERT INTO bank_accounts (id,account_name,bank_name,account_number,opening_balance,current_balance,gl_account_id,branch_id,is_active)
    VALUES (?,?,?,?,0,0,?,'br_main',1)`, [bankAccountId,'Test receipt account','Test Bank','BANK-RCV-001',bankGlId]);
  const pid = 'prod_alloc_test'; const customer = await new CustomerService().createCustomer({ name:'عميل توزيع', phone:'01000000002', customerType:'RETAIL', creditLimit:0, paymentTermsDays:15 });
  db.run(`INSERT INTO products (id,sku,barcode,name,category_id,brand_id,grade,size,base_unit,sell_unit,pieces_per_box,meters_per_box,cost_price,selling_price_m2,wholesale_price_m2,min_selling_price_m2,min_stock_level,is_active) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`,
    [pid,'SKU-ALLOC','BAR-ALLOC','صنف توزيع','cat_floor','br_cleo','GRADE_1','60x60','M2','M2',4,1.44,500,1000,900,0,0]);
  db.run(`INSERT INTO warehouse_stock (id,warehouse_id,product_id,quantity_m2,reserved_m2) VALUES (?,?,?,?,0)`, ['stk_alloc','wh_main',pid,10]);
  const sales = new SalesService();
  const makeInvoice = async () => sales.createSale({ customerId:customer.id, warehouseId:'wh_main', items:[{productId:pid,soldBy:'M2',quantityM2:2,boxesCount:0,piecesCount:0,unitPrice:10}], paidAmount:0, paymentType:'CREDIT' });
  const first = await makeInvoice(); const second = await makeInvoice();
  assert.ok(db.query<any>(`SELECT due_date FROM sales_invoices WHERE id=?`,[first.id])[0].dueDate,'invoice due date follows the customer terms');
  await assert.rejects(
    sales.recordCustomerPaymentAllocations(customer.id,[{invoiceId:first.id,amount:1}],'CASH','cr_main','2026-99-99'),
    /تاريخ الدفعة غير صحيح/
  );
  const receiptKey='receipt-key-alloc-test';
  const result = await sales.recordCustomerPaymentAllocations(customer.id,[{invoiceId:first.id,amount:5},{invoiceId:second.id,amount:10}],'BANK_TRANSFER','cr_main','2026-10-24','TR-42','',undefined,receiptKey,bankAccountId);
  assert.equal(result.total,DATA_INTEGRITY_BASELINE.customerAllocation.totalReceipt); assert.equal(result.receipts.length,DATA_INTEGRITY_BASELINE.customerAllocation.paymentRows);
  const replay = await sales.recordCustomerPaymentAllocations(customer.id,[{invoiceId:second.id,amount:10},{invoiceId:first.id,amount:5}],'BANK_TRANSFER','cr_main','2026-10-24','TR-42','',undefined,receiptKey,bankAccountId);
  assert.deepEqual(replay,result,'replaying the same receipt key cannot post duplicate allocations');
  await assert.rejects(sales.recordCustomerPaymentAllocations(customer.id,[{invoiceId:first.id,amount:15}],'BANK_TRANSFER','cr_main','2026-10-24','TR-42','',undefined,receiptKey,bankAccountId), /different customer payment request/);
  await assert.rejects(sales.recordCustomerPaymentAllocations(customer.id,[{invoiceId:first.id,amount:5},{invoiceId:second.id,amount:10}],'CASH','cr_main','2026-10-24','TR-42','',undefined,receiptKey), /different customer payment request/);
  const otherCustomer = await new CustomerService().createCustomer({ name:'Ø¹Ù…ÙŠÙ„ Ø¢Ø®Ø±', phone:'01000000003', customerType:'RETAIL', creditLimit:0, paymentTermsDays:15 });
  await assert.rejects(sales.recordCustomerPaymentAllocations(otherCustomer.id,[{invoiceId:first.id,amount:5},{invoiceId:second.id,amount:10}],'BANK_TRANSFER','cr_main','2026-10-24','TR-42','',undefined,receiptKey), /different customer payment request/);
  assert.equal(db.query<any>(`SELECT remaining_amount / 100.0 AS remainingAmount FROM sales_invoices WHERE id=?`,[first.id])[0].remainingAmount,DATA_INTEGRITY_BASELINE.customerAllocation.invoiceRemainingM2[0]);
  assert.equal(db.query<any>(`SELECT remaining_amount / 100.0 AS remainingAmount FROM sales_invoices WHERE id=?`,[second.id])[0].remainingAmount,DATA_INTEGRITY_BASELINE.customerAllocation.invoiceRemainingM2[1]);
  assert.equal(db.query<any>(`SELECT COUNT(*) AS n FROM customer_payments WHERE payment_group_id=?`,[result.groupId])[0].n,DATA_INTEGRITY_BASELINE.customerAllocation.paymentRows);
  const firstPayment=db.query<any>(`SELECT id FROM customer_payments WHERE payment_group_id=? LIMIT 1`,[result.groupId])[0];
  assert.ok(firstPayment,'payment group has a linked invoice receipt');
  await sales.deleteInvoicePayment(firstPayment.id);
  assert.equal(db.query<any>(`SELECT remaining_amount / 100.0 AS remainingAmount FROM sales_invoices WHERE id=?`,[first.id])[0].remainingAmount,20);
  assert.equal(db.query<any>(`SELECT remaining_amount / 100.0 AS remainingAmount FROM sales_invoices WHERE id=?`,[second.id])[0].remainingAmount,20);
  assert.equal(db.query<any>(`SELECT COUNT(*) AS n FROM customer_payments WHERE payment_group_id=?`,[result.groupId])[0].n,0);
  const customerService=new CustomerService();
  const generalPayment=await customerService.recordPayment(customer.id,5,'BANK_TRANSFER',undefined,undefined,'رصيد مرحل','usr_admin','2026-10-24','generic-payment-key',bankAccountId);
  const genericReplay=await customerService.recordPayment(customer.id,5,'BANK_TRANSFER',undefined,undefined,'رصيد مرحل','usr_admin','2026-10-24','generic-payment-key',bankAccountId);
  assert.equal(genericReplay.id,generalPayment.id);
  await assert.rejects(customerService.recordPayment(customer.id,6,'BANK_TRANSFER',undefined,undefined,'رصيد مرحل','usr_admin','2026-10-24','generic-payment-key',bankAccountId), /already used for a different request/);
  await customerService.deletePayment(generalPayment.id);
  await assert.rejects(sales.recordCustomerPaymentAllocations(customer.id,[{invoiceId:first.id,amount:999}],'CASH','cr_main'));
});

test('supplier payment retry with the same idempotency key posts once and rejects key reuse', async () => {
  const db = DatabaseManager.getInstance(); await db.initialize(); await PermissionService.seed(); AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) __u.mustChangePassword = false; }
  const supplierId = 'sup_payment_retry_test';
  db.run(`INSERT INTO suppliers (id,code,name,phone,current_balance,total_purchases) VALUES (?,?,?,?,?,0)`,
    [supplierId,'SUP-RETRY','مورد إعادة المحاولة','01000000009',DATA_INTEGRITY_BASELINE.supplierPaymentRetry.initialBalance*100]);
  const service = new SupplierService();
  const first = await service.recordPayment(supplierId, DATA_INTEGRITY_BASELINE.supplierPaymentRetry.paymentAmount, 'BANK_TRANSFER', 'cr_main', 'retry test', 'supplier-payment-retry-key');
  const replay = await service.recordPayment(supplierId, DATA_INTEGRITY_BASELINE.supplierPaymentRetry.paymentAmount, 'BANK_TRANSFER', 'cr_main', 'retry test', 'supplier-payment-retry-key');
  assert.equal(replay.id, first.id);
  assert.equal(db.query<any>(`SELECT COUNT(*) AS count FROM supplier_payments WHERE idempotency_key=?`, ['supplier-payment-retry-key'])[0].count, DATA_INTEGRITY_BASELINE.supplierPaymentRetry.paymentRows);
  assert.equal(Number(service.getSupplierById(supplierId)!.currentBalance), DATA_INTEGRITY_BASELINE.supplierPaymentRetry.expectedBalance);
  await assert.rejects(service.recordPayment(supplierId, 30, 'BANK_TRANSFER', 'cr_main', 'retry test', 'supplier-payment-retry-key'), /already used for a different request/);
  assert.equal(Number(service.getSupplierById(supplierId)!.currentBalance), DATA_INTEGRITY_BASELINE.supplierPaymentRetry.expectedBalance, 'conflicting key reuse does not post a second payment');
});

test('supplier payment reallocation preserves prior paid amounts and enforces invoice and payment caps', async () => {
  const db = DatabaseManager.getInstance(); await db.initialize(); await PermissionService.seed(); AuthService.login('admin', 'admin123');
  { const __u = AuthService.getCurrentUser(); if (__u) __u.mustChangePassword = false; }
  const supplierId = 'sup_reallocate_caps_test';
  const branchId = db.query<any>(`SELECT branch_id FROM warehouses WHERE id='wh_main'`)[0].branchId;
  db.run(`INSERT INTO suppliers (id,code,name,phone,current_balance,total_purchases,company_id)
    VALUES (?,?,?,?,100000,200000,'cmp_main')`, [supplierId,'SUP-REALLOC','مورد إعادة التوزيع','01000000008']);
  db.run(`INSERT INTO purchase_invoices
    (id,invoice_number,date,supplier_id,warehouse_id,branch_id,subtotal,total_amount,paid_amount,remaining_amount,payment_status,created_by)
    VALUES
    ('pi_realloc_a','REALLOC-A','2026-10-24',?,'wh_main',?,5000,5000,3500,1500,'PARTIAL','usr_admin'),
    ('pi_realloc_b','REALLOC-B','2026-10-24',?,'wh_main',?,10000,10000,0,10000,'UNPAID','usr_admin')`,
  [supplierId,branchId,supplierId,branchId]);

  const service = new SupplierService();
  const payment = await service.recordPayment(supplierId,40,'BANK_TRANSFER','cr_main','allocation test');
  assert.equal(Number(db.query<any>(`SELECT paid_amount / 100.0 AS paidAmount FROM purchase_invoices WHERE id='pi_realloc_a'`)[0].paidAmount),50);

  await assert.rejects(
    service.reallocateSupplierPayment(payment.id,[{purchaseInvoiceId:'pi_realloc_a',amount:16}]),
    /المتبقي المتاح/
  );
  await assert.rejects(
    service.reallocateSupplierPayment(payment.id,[
      {purchaseInvoiceId:'pi_realloc_a',amount:30},
      {purchaseInvoiceId:'pi_realloc_b',amount:11}
    ]),
    /يتجاوز قيمة السند/
  );
  assert.equal(Number(db.query<any>(`SELECT paid_amount / 100.0 AS paidAmount FROM purchase_invoices WHERE id='pi_realloc_a'`)[0].paidAmount),50,
    'failed reallocations do not remove the payment’s existing allocation');

  await service.reallocateSupplierPayment(payment.id,[
    {purchaseInvoiceId:'pi_realloc_a',amount:15},
    {purchaseInvoiceId:'pi_realloc_b',amount:25}
  ]);
  assert.deepEqual(
    db.query<any>(`SELECT id,paid_amount / 100.0 AS paidAmount,remaining_amount / 100.0 AS remainingAmount FROM purchase_invoices WHERE id IN ('pi_realloc_a','pi_realloc_b') ORDER BY id`),
    [
      { id:'pi_realloc_a', paidAmount:50, remainingAmount:0 },
      { id:'pi_realloc_b', paidAmount:25, remainingAmount:75 }
    ]
  );
  assert.equal(Number(db.query<any>(`SELECT SUM(amount) / 100.0 AS total FROM supplier_payment_allocations WHERE payment_id=?`,[payment.id])[0].total),40);
});
