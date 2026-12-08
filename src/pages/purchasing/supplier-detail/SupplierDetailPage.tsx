import { routeCall } from '../../../services/domains/lan/LanClientService';
import React, { useEffect, useState, useMemo, useCallback } from 'react';
import { useIdempotencyKey } from '../../../hooks/shared/useIdempotencyKey';
import { CeramicMath } from '../../../utils/products/ceramicMath';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2, AlertTriangle, ArrowRight } from 'lucide-react';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import { ProcurementService, SupplierScorecard } from '../../../services/domains/procurement/ProcurementService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { Supplier, PaymentType } from '../../../types';
import {
  Tab,
  TABS,
  SupplierInvoiceRow,
  SupplierPaymentRow,
  SupplierOrderRow,
  SupplierReturnRow,
  PurchasePriceHistoryRow,
  SupplierStatement,
  EditSupplierFormData,
  RecordPaymentFormData,
} from '../../../types/purchasing/supplierDetailPage';
import { SupplierHeader } from './SupplierHeader';
import { OverviewTab } from './OverviewTab';
import { InvoicesTab } from './InvoicesTab';
import { PaymentsTab } from './PaymentsTab';
import { OrdersTab } from './OrdersTab';
import { ReturnsTab } from './ReturnsTab';
import { StatementTab } from './StatementTab';
import { ScorecardTab } from './ScorecardTab';
import { PriceHistoryTab } from './PriceHistoryTab';
import { RecordPaymentModal } from './RecordPaymentModal';
import { EditSupplierModal } from './EditSupplierModal';
import { SupplierDocumentsTab } from './SupplierDocumentsTab';
import { SupplierItemsTab } from './SupplierItemsTab';
import { SupplierRatingsTab } from './SupplierRatingsTab';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsForm } from '../../../components/products/OperationalFieldsForm';
import { normalizeDynamicAttributeValue } from '../../../services/domains/products/dynamicAttributes';

import { useToast } from '../../../components/ui/Toast';
export const SupplierDetailPage: React.FC = () => {
  const toast = useToast();
  const paymentIdempotency = useIdempotencyKey();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  // ?tab=invoices (from the suppliers list) opens that tab directly.
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => {
    const requested = searchParams.get('tab');
    return TABS.some((t) => t.id === requested) ? (requested as Tab) : 'overview';
  });
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);

  // Associated lists
  const [invoices, setInvoices] = useState<SupplierInvoiceRow[]>([]);
  const [payments, setPayments] = useState<SupplierPaymentRow[]>([]);
  const [orders, setOrders] = useState<SupplierOrderRow[]>([]);
  const [returns, setReturns] = useState<SupplierReturnRow[]>([]);
  const [statement, setStatement] = useState<SupplierStatement | null>(null);
  const [statementFrom, setStatementFrom] = useState('');
  const [statementTo, setStatementTo] = useState('');
  const [scorecard, setScorecard] = useState<SupplierScorecard | null>(null);
  const [priceHistory, setPriceHistory] = useState<PurchasePriceHistoryRow[]>([]);

  // Modals state
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editFormData, setEditFormData] = useState<EditSupplierFormData>({
    name: '',
    companyName: '',
    phone: '',
    email: '',
    taxNumber: '',
    commercialRecord: '',
    address: '',
    contactPerson: '',
    website: '',
    bankName: '',
    bankAccount: '',
    iban: '',
    leadTimeDays: 0,
    ratingQuality: 0,
    ratingDelivery: 0,
    evaluationNotes: '',
    paymentTermsDays: 30,
    notes: '',
  });

  const [paymentData, setPaymentData] = useState<RecordPaymentFormData>({
    amount: 1000,
    paymentType: 'CASH' as PaymentType,
    notes: 'سداد دفعة نقدية لحساب المورد',
  });
  const [paymentError, setPaymentError] = useState('');

  const supplierService = useMemo(() => new SupplierService(), []);
  const operationalFieldService = useMemo(() => new OperationalFieldService(), []);
  const currentUser = AuthService.getCurrentUser();
  const canUpdate = PermissionService.can(currentUser, 'ui.suppliers.supplier_detail.update');
  const canPay = PermissionService.can(currentUser, 'ui.suppliers.supplier_detail.payment');
  const canDelete = PermissionService.can(currentUser, 'ui.suppliers.supplier_detail.delete');
  const canViewPurchases = PermissionService.can(currentUser, 'ui.purchases.invoices.view');
  const canViewFinancials = PermissionService.can(currentUser, 'ui.finance.receivables.view');
  const canExportStatement = PermissionService.can(currentUser, 'ui.suppliers.supplier_detail.export')
    && PermissionService.can(currentUser, 'ui.finance.receivables.view');

  useEffect(() => {
    const requiredPermission: Partial<Record<Tab, string>> = {
      invoices: 'purchases.view',
      orders: 'purchases.view',
      returns: 'purchases.view',
      scorecard: 'purchases.view',
      price_history: 'purchases.view',
      items: 'purchases.view',
      documents: 'purchases.view',
      ratings: 'purchases.view',
      payments: 'finance.debts.view',
      statement: 'finance.debts.view',
    };
    const required = requiredPermission[tab];
    if (required && !PermissionService.can(currentUser, required)) setTab('overview');
  }, [tab, currentUser]);

  const loadSupplierData = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setLoading(true);
    setLoading(true);
    try {
      const db = DatabaseManager.getInstance();
      const branchAccess = new BranchAccessService();
      const invoiceScope = branchAccess.sqlScope(
        'pi.branch_id',
        '(SELECT w.branch_id FROM warehouses w WHERE w.id = pi.warehouse_id)'
      );
      const paymentScope = branchAccess.sqlScope(
        'sp.branch_id',
        '(SELECT cr.branch_id FROM cash_registers cr WHERE cr.id = sp.register_id)'
      );
      const orderScope = branchAccess.warehouseBranchScope('w');
      const returnScope = branchAccess.sqlScope('pi.branch_id', 'w.branch_id');
      const sup = supplierService.getSupplierById(id);
      setSupplier(sup);
      setOperationalFields(operationalFieldService.getDefinitions('suppliers'));
      setOperationalFieldValues(operationalFieldService.getRecordValues('suppliers', id));

      if (sup) {
        setEditFormData({
          name: sup.name || '',
          companyName: sup.companyName || '',
          phone: sup.phone || '',
          email: sup.email || '',
          taxNumber: sup.taxNumber || '',
          commercialRecord: sup.commercialRecord || '',
          address: sup.address || '',
          contactPerson: sup.contactPerson || '',
          website: sup.website || '',
          bankName: sup.bankName || '',
          bankAccount: sup.bankAccount || '',
          iban: sup.iban || '',
          leadTimeDays: sup.leadTimeDays ?? 0,
          ratingQuality: sup.ratingQuality ?? 0,
          ratingDelivery: sup.ratingDelivery ?? 0,
          evaluationNotes: sup.evaluationNotes || '',
          paymentTermsDays: sup.paymentTermsDays || 30,
          notes: sup.notes || '',
        });

        if (canViewPurchases) {
          const paymentColumns = canViewFinancials
            ? 'pi.paid_amount / 100.0 AS paid_amount, pi.remaining_amount / 100.0 AS remaining_amount, pi.payment_status'
            : '0 AS paid_amount, 0 AS remaining_amount, NULL AS payment_status';
          const invs = db.query<any>(
          `SELECT pi.id, pi.invoice_number, pi.date, pi.total_amount / 100.0 AS total_amount, ${paymentColumns}, pi.notes, pi.created_at
           FROM purchase_invoices pi
           WHERE pi.supplier_id = ? AND ${invoiceScope.clause}
           ORDER BY pi.date DESC, pi.created_at DESC`,
          [id, ...invoiceScope.params]
          );
          setInvoices(invs);

          const ords = db.query<any>(
            `SELECT po.id, po.order_number, po.date, po.expected_date AS expected_delivery_date,
                    po.total_amount / 100.0 AS total_amount, po.status, po.created_at
             FROM purchase_orders po
             LEFT JOIN warehouses w ON w.id = po.warehouse_id
             WHERE po.supplier_id = ? AND ${orderScope.clause}
             ORDER BY po.date DESC, po.created_at DESC`,
            [id, ...orderScope.params]
          );
          setOrders(ords);

          const rets = db.query<any>(
            `SELECT pr.id, pr.return_number, pr.date, pr.total_amount / 100.0 AS total_amount, pr.reason, pr.created_at
             FROM purchase_returns pr
             LEFT JOIN purchase_invoices pi ON pi.id = pr.original_purchase_id
             LEFT JOIN warehouses w ON w.id = pr.warehouse_id
             WHERE pr.supplier_id = ? AND ${returnScope.clause}
             ORDER BY pr.date DESC, pr.created_at DESC`,
            [id, ...returnScope.params]
          );
          setReturns(rets);

          const proc = new ProcurementService();
          try {
            setScorecard(proc.getSupplierScorecard(sup.id));
          } catch {
            // Some suppliers have no scored activity yet.
            setScorecard(null);
          }

          const historyRows = db.query<any>(`
            SELECT
              pi.date,
              pi.invoice_number AS invoiceNumber,
              pii.product_id AS productId,
              pii.product_name AS productName,
              pii.quantity_m2 AS quantityM2,
              pii.unit_cost / 100.0 AS unitCost,
              COALESCE(NULLIF(pii.effective_unit_cost, 0) / 100.0, pii.unit_cost / 100.0) AS effectiveUnitCost,
              pi.matching_status AS matchingStatus
            FROM purchase_invoice_items pii
            JOIN purchase_invoices pi ON pi.id = pii.purchase_id
            WHERE pi.supplier_id = ? AND ${invoiceScope.clause}
            ORDER BY pi.date DESC, pi.created_at DESC
          `, [sup.id, ...invoiceScope.params]);
          setPriceHistory(historyRows);
        } else {
          setInvoices([]);
          setOrders([]);
          setReturns([]);
          setScorecard(null);
          setPriceHistory([]);
        }

        if (canViewFinancials) {
          const pays = db.query<any>(
          `SELECT sp.id, sp.receipt_number, sp.date, sp.amount / 100.0 AS amount, sp.payment_type, sp.notes,
                  sp.register_id, sp.created_at
           FROM supplier_payments sp
           WHERE sp.supplier_id = ? AND ${paymentScope.clause}
           ORDER BY sp.date DESC, sp.created_at DESC`,
          [id, ...paymentScope.params]
          );
          setPayments(pays);
          setStatement(supplierService.getSupplierStatement(sup.id, statementFrom, statementTo));
        } else {
          setPayments([]);
          setStatement(null);
        }
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [setLoading, setSupplier, setOperationalFields, setOperationalFieldValues, setInvoices, setOrders, setReturns, setScorecard, setPriceHistory, setPayments, setStatement, id, statementFrom, statementTo, canViewPurchases, canViewFinancials, operationalFieldService, supplierService]);

  useEffect(() => {
    loadSupplierData();
  }, [loadSupplierData, id, statementFrom, statementTo, canViewPurchases, canViewFinancials]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplier) return;
    setPaymentError('');
    try {
      await routeCall('suppliers.recordPayment', supplierService, 'recordPayment', [supplier.id, Number(paymentData.amount), paymentData.paymentType, 'cr_main', paymentData.notes, paymentIdempotency.getKey()]);
      paymentIdempotency.resetKey();
      setIsPaymentModalOpen(false);
      loadSupplierData();
    } catch (err: any) {
      setPaymentError(err?.message || 'تعذر تسجيل سند الصرف');
    }
  };

  const handleUpdateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplier) return;
    try {
      operationalFields.forEach((field) => normalizeDynamicAttributeValue(field, operationalFieldValues[field.id]));
      await routeCall('suppliers.updateSupplier', supplierService, 'updateSupplier', [supplier.id, {
        name: editFormData.name,
        companyName: editFormData.companyName || undefined,
        phone: editFormData.phone,
        email: editFormData.email || undefined,
        taxNumber: editFormData.taxNumber || undefined,
        commercialRecord: editFormData.commercialRecord || undefined,
        address: editFormData.address || undefined,
        contactPerson: editFormData.contactPerson || undefined,
        website: editFormData.website || undefined,
        bankName: editFormData.bankName || undefined,
        bankAccount: editFormData.bankAccount || undefined,
        iban: editFormData.iban || undefined,
        leadTimeDays: editFormData.leadTimeDays || undefined,
        ratingQuality: editFormData.ratingQuality || undefined,
        ratingDelivery: editFormData.ratingDelivery || undefined,
        evaluationNotes: editFormData.evaluationNotes || undefined,
        paymentTermsDays: Number(editFormData.paymentTermsDays),
        notes: editFormData.notes || undefined,
      }]);
      await routeCall('operationalFields.setRecordValues', operationalFieldService, 'setRecordValues', ['suppliers', supplier.id, operationalFieldValues, 'update']);
      setIsEditModalOpen(false);
      loadSupplierData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث بيانات المورد');
    }
  };

  const handleToggleStatus = async () => {
    if (!canDelete || !canUpdate) return;
    if (!supplier) return;
    const nextStatus = supplier.isActive === 0 ? 1 : 0;
    const msg = nextStatus === 1 ? 'هل تريد تفعيل حساب المورد؟' : 'هل تريد تعطيل حساب المورد؟';
    if (!window.confirm(msg)) return;
    try {
      await routeCall('suppliers.updateSupplier', supplierService, 'updateSupplier', [supplier.id, { isActive: nextStatus }]);
      loadSupplierData();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تعديل حالة المورد');
    }
  };

  const openPaymentModal = () => {
    if (!supplier) return;
    setPaymentError('');
    setPaymentData({
      amount: supplier.currentBalance > 0 ? supplier.currentBalance : 1000,
      paymentType: 'CASH',
      notes: `سداد دفعة لحساب المورد ${supplier.name}`,
    });
    setIsPaymentModalOpen(true);
  };

  const exportStatementCsv = () => {
    if (!canExportStatement) return;
    if (!statement || !supplier) return;
    const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [
      ['التاريخ', 'النوع', 'رقم المستند', 'البيان', 'مدين (مسدد)', 'دائن (مستحق)', 'الرصيد بعد الحركة'],
      ...statement.transactions.map((tx) => [
        tx.date,
        tx.type === 'PURCHASE' ? 'فاتورة شراء' : 'سداد دفعة',
        tx.docNumber,
        tx.description,
        tx.debit,
        tx.credit,
        tx.balanceAfter,
      ]),
    ];
    const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `كشف-حساب-مورد-${supplier.code}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Opens the mail client with the account summary; the full statement is attached via CSV export.
  const sendStatement = () => {
    if (!supplier) return;
    if (!supplier.email) {
      toast.error('لا يوجد بريد إلكتروني مسجل لهذا المورد. أضفه من تعديل البيانات.');
      return;
    }
    const subject = `كشف حساب - ${supplier.name}`;
    const body = [
      `السادة / ${supplier.name}`,
      `الرصيد الحالي المستحق: ${CeramicMath.formatCurrency(supplier.currentBalance)}`,
      statement ? `عدد الحركات: ${statement.transactions.length}` : '',
    ].filter(Boolean).join('\n');
    window.location.href = `mailto:${encodeURIComponent(supplier.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  };

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center bg-surface-muted">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!supplier) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 bg-surface-muted p-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-warning-soft text-warning flex items-center justify-center">
          <AlertTriangle className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-black text-ink">المورد غير موجود</h2>
        <p className="text-sm text-muted">لم يتم العثور على مورد بهذا المعرّف، أو ربما تم حذفه.</p>
        <button
          onClick={() => navigate('/suppliers')}
          className="mt-2 inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-sm font-bold text-white hover:bg-primary"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة لقائمة الموردين</span>
        </button>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Top Header */}
      <SupplierHeader
        supplier={supplier}
        activeTab={tab}
        onTabChange={setTab}
        onBack={() => navigate('/suppliers')}
        invoiceCount={invoices.length}
        paymentCount={payments.length}
        orderCount={orders.length}
        returnCount={returns.length}
        canUpdate={canUpdate}
        canPay={canPay}
        canDelete={canDelete && canUpdate}
        canViewPurchases={canViewPurchases}
        canViewFinancials={canViewFinancials}
        canExportStatement={canExportStatement}
        onOpenPaymentModal={openPaymentModal}
        onOpenEditModal={() => setIsEditModalOpen(true)}
        onToggleStatus={handleToggleStatus}
        onPrintStatement={() => {
          setTab('statement');
          setTimeout(() => window.print(), 200);
        }}
        canCreatePurchase={PermissionService.can(currentUser, 'ui.purchases.invoices.create')}
        onNewInvoice={() => navigate(`/purchases?supplierId=${encodeURIComponent(supplier.id)}&new=1`)}
        onNewReturn={() => navigate(`/purchases/returns?supplierId=${encodeURIComponent(supplier.id)}&new=1`)}
        onSendStatement={sendStatement}
      />

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-6 space-y-6">
        {/* OVERVIEW TAB */}
        {tab === 'overview' && (
          <>
            <OverviewTab
              supplier={supplier}
              invoices={invoices}
              payments={payments}
              orders={orders}
              canUpdate={canUpdate}
              canViewPurchases={canViewPurchases}
              canViewFinancials={canViewFinancials}
              onOpenEditModal={() => {
                setOperationalFieldValues(operationalFieldService.getRecordValues('suppliers', supplier.id));
                setIsEditModalOpen(true);
              }}
              onTabChange={setTab}
            />
            <OperationalFieldsForm
              fields={operationalFields}
              values={operationalFieldValues}
              onChange={() => undefined}
              title="الحقول الإضافية"
              readOnly
            />
          </>
        )}

        {/* INVOICES TAB */}
        {tab === 'invoices' && canViewPurchases && (
          <InvoicesTab
            invoices={invoices}
            canViewFinancials={canViewFinancials}
            canCreatePurchase={PermissionService.can(currentUser, 'ui.purchases.invoices.create')}
          />
        )}

        {/* PAYMENTS TAB */}
        {tab === 'payments' && canViewFinancials && (
          <PaymentsTab
            payments={payments}
            canPay={canPay}
            onOpenPaymentModal={openPaymentModal}
          />
        )}

        {/* PURCHASE ORDERS TAB */}
        {tab === 'orders' && canViewPurchases && <OrdersTab orders={orders} />}

        {/* PURCHASE RETURNS TAB */}
        {tab === 'returns' && canViewPurchases && <ReturnsTab returns={returns} />}

        {/* STATEMENT TAB */}
        {tab === 'statement' && canViewFinancials && statement && (
          <StatementTab
            supplierName={supplier.name}
            statement={statement}
            statementFrom={statementFrom}
            statementTo={statementTo}
            onFromChange={setStatementFrom}
            onToChange={setStatementTo}
            onClearFilters={() => {
              setStatementFrom('');
              setStatementTo('');
            }}
            canExport={canExportStatement}
            onExportCsv={exportStatementCsv}
            onPrint={() => window.print()}
          />
        )}

        {/* SCORECARD TAB */}
        {tab === 'scorecard' && canViewPurchases && <ScorecardTab scorecard={scorecard} />}

        {/* PRICE HISTORY TAB */}
        {tab === 'price_history' && canViewPurchases && <PriceHistoryTab priceHistory={priceHistory} />}

        {/* SUPPLIED ITEMS TAB */}
        {tab === 'items' && canViewPurchases && (
          <SupplierItemsTab supplierId={supplier.id} canUpdate={canUpdate} />
        )}

        {/* DOCUMENTS & CERTIFICATES TAB */}
        {tab === 'documents' && canViewPurchases && (
          <SupplierDocumentsTab supplierId={supplier.id} canUpdate={canUpdate} />
        )}

        {/* RATING HISTORY TAB */}
        {tab === 'ratings' && canViewPurchases && (
          <SupplierRatingsTab
            supplier={supplier}
            canUpdate={canUpdate}
            canViewFinancials={canViewFinancials}
          />
        )}
      </div>

      {/* RECORD PAYMENT MODAL */}
      {isPaymentModalOpen && canPay && (
        <RecordPaymentModal
          supplier={supplier}
          paymentData={paymentData}
          paymentError={paymentError}
          onChange={setPaymentData}
          onClose={() => setIsPaymentModalOpen(false)}
          onSubmit={handleRecordPayment}
        />
      )}

      {/* EDIT SUPPLIER MODAL */}
      {isEditModalOpen && canUpdate && (
        <EditSupplierModal
          editFormData={editFormData}
          onChange={setEditFormData}
          onClose={() => setIsEditModalOpen(false)}
          onSubmit={handleUpdateSupplier}
          operationalFields={operationalFields}
          operationalFieldValues={operationalFieldValues}
          onOperationalFieldValuesChange={setOperationalFieldValues}
        />
      )}
    </div>
  );
};
