import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { FacilityManagementService } from '../../../services/domains/operations/FacilityManagementService';
import { createRoutedFacilityManagementService } from '../../../services/domains/operations/facilityLanOps';
import { type TabKey, type LocationRow, type AssetRow, type WorkOrderRow, type ContractRow, type SafetyRow, type FormField, locationTypes, formatNumber } from './facilityHelpers';

export function useFacilityManagementBase() {
  const service = useMemo(() => createRoutedFacilityManagementService(), []);
  const user = AuthService.getCurrentUser();
  const canManage = PermissionService.can(user, 'operations.update');
  const [activeTab, setActiveTab] = useState<TabKey>('locations');
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [workOrders, setWorkOrders] = useState<WorkOrderRow[]>([]);
  const [contracts, setContracts] = useState<ContractRow[]>([]);
  const [safetyRecords, setSafetyRecords] = useState<SafetyRow[]>([]);
  const [branches, setBranches] = useState<ReturnType<FacilityManagementService['getBranches']>>([]);
  const [users, setUsers] = useState<ReturnType<FacilityManagementService['getUsers']>>([]);
  const [employees, setEmployees] = useState<ReturnType<FacilityManagementService['getEmployees']>>([]);
  const [fixedAssets, setFixedAssets] = useState<ReturnType<FacilityManagementService['getFixedAssets']>>([]);
  const [expenses, setExpenses] = useState<ReturnType<FacilityManagementService['getExpenses']>>([]);
  const [stockIssues, setStockIssues] = useState<ReturnType<FacilityManagementService['getStockIssueTransactions']>>([]);
  const [maintenanceSchedules, setMaintenanceSchedules] = useState<ReturnType<FacilityManagementService['getMaintenanceSchedules']>>([]);
  const [productionLines, setProductionLines] = useState<ReturnType<FacilityManagementService['getProductionLines']>>([]);
  const [machineDetailId, setMachineDetailId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Edit state per tab
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Record<string, string>>({});

  // Work order detail / lifecycle state
  const [woDetailId, setWoDetailId] = useState<string | null>(null);
  const [woAttachments, setWoAttachments] = useState<ReturnType<FacilityManagementService['getWorkOrderAttachments']>>([]);
  const [woHistory, setWoHistory] = useState<ReturnType<FacilityManagementService['getWorkOrderHistory']>>([]);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setBranches(service.getBranches());
      setUsers(service.getUsers());
      setEmployees(service.getEmployees());
      setFixedAssets(service.getFixedAssets());
      setExpenses(service.getExpenses());
      setStockIssues(service.getStockIssueTransactions());
      setMaintenanceSchedules(service.getMaintenanceSchedules());
      setProductionLines(service.getProductionLines());
      service.runFacilityReminders();
      setLocations(service.getLocations());
      setAssets(service.getAssets());
      setWorkOrders(service.getWorkOrders());
      setContracts(service.getContracts());
      setSafetyRecords(service.getSafetyRecords());
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر تحميل بيانات إدارة المنشأة.');
    } finally {
      setLoading(false);
    }
  }, [service]);

  useEffect(() => { load(); }, [load]);

  const openCount = workOrders.filter((item) => ['OPEN', 'APPROVED', 'IN_PROGRESS'].includes(item.status)).length;
  const overdueContracts = contracts.filter((item) => item.endsAt && item.endsAt <= new Date().toISOString().slice(0, 10) && item.status === 'ACTIVE').length;
  const dueSafety = safetyRecords.filter((item) => item.result !== 'CLOSED' && item.result !== 'PASS').length;
  const maintenanceSpend = workOrders.reduce((sum, item) => sum + Number(item.laborCost || 0) + Number(item.partsCost || 0) + Number(item.serviceCost || 0), 0);

  const locationOptions = locations.filter((item) => !item.archivedAt).map((item) => ({ value: item.id, label: `${item.name} · ${item.branchName}` }));
  const assetOptions = assets.filter((item) => !item.archivedAt).map((item) => ({ value: item.id, label: item.name }));
  const userOptions = users.map((item) => ({ value: item.id, label: item.fullName }));
  const employeeOptions = employees.map((item) => ({ value: item.id, label: item.hasUserAccount ? item.fullName : `${item.fullName} (بدون حساب نظام)` }));
  const fixedAssetOptions = fixedAssets.map((item) => ({ value: item.id, label: `${item.code} · ${item.name}` }));
  const expenseOptions = expenses.map((item) => ({ value: item.id, label: `${item.date} · ${item.description} · ${formatNumber(item.amount)} ج` }));
  const stockIssueOptions = stockIssues.map((item) => ({ value: item.id, label: `${item.transactionNumber} · ${item.productName} · ${item.warehouseName} · ${formatNumber(item.quantityM2)}` }));
  const lineOptions = productionLines.map((item) => ({ value: item.id, label: `${item.code ? `${item.code} · ` : ''}${item.name}` }));
  const fields: Record<TabKey, FormField[]> = {
    locations: [
      { key: 'branchId', label: 'الفرع', type: 'select', required: true, options: branches.map((item) => ({ value: item.id, label: item.name })) },
      { key: 'parentId', label: 'الموقع الأعلى', type: 'select', options: [{ value: '', label: 'موقع رئيسي' }, ...locations.filter((item) => !item.archivedAt).map((item) => ({ value: item.id, label: item.name }))] },
      { key: 'locationType', label: 'نوع الموقع', type: 'select', required: true, options: locationTypes },
      { key: 'name', label: 'اسم الموقع', required: true }, { key: 'code', label: 'رمز الموقع' },
      { key: 'managerUserId', label: 'المسؤول', type: 'select', options: [{ value: '', label: 'غير محدد' }, ...userOptions] },
      { key: 'address', label: 'العنوان', type: 'textarea' },
    ],
    assets: [
      { key: 'locationId', label: 'الموقع', type: 'select', required: true, options: locationOptions },
      { key: 'name', label: 'اسم الأصل', required: true }, { key: 'code', label: 'رقم الأصل', required: true },
      { key: 'fixedAssetId', label: 'الأصل الثابت المرتبط', type: 'select', options: [{ value: '', label: 'غير مرتبط' }, ...fixedAssetOptions] },
      { key: 'category', label: 'الفئة', placeholder: 'تكييف، كهرباء، مولد...' }, { key: 'serialNumber', label: 'الرقم التسلسلي' },
      { key: 'responsibleUserId', label: 'المسؤول عنه (موظف)', type: 'select', options: [{ value: '', label: 'غير محدد' }, ...employeeOptions] },
      { key: 'warrantyExpiresAt', label: 'انتهاء الضمان', type: 'date' }, { key: 'notes', label: 'ملاحظات', type: 'textarea' },
    ],
    machines: [
      { key: 'locationId', label: 'الموقع / المصنع', type: 'select', required: true, options: locationOptions },
      { key: 'productionLineId', label: 'خط الإنتاج', type: 'select', options: [{ value: '', label: 'غير مرتبط' }, ...lineOptions] },
      { key: 'name', label: 'اسم الماكينة', required: true }, { key: 'code', label: 'كود الماكينة', required: true },
      { key: 'manufacturer', label: 'الشركة المصنعة' }, { key: 'model', label: 'الموديل' },
      { key: 'serialNumber', label: 'الرقم التسلسلي' },
      { key: 'purchaseDate', label: 'تاريخ الشراء', type: 'date' }, { key: 'supplier', label: 'المورد' },
      { key: 'purchasePrice', label: 'سعر الشراء', type: 'number' },
      { key: 'capacityNote', label: 'الطاقة الإنتاجية (وصف)', placeholder: 'مثال: 100 قطعة/ساعة' },
      { key: 'allowedHours', label: 'ساعات العمل المسموحة/يوم', type: 'number' },
      { key: 'energyConsumption', label: 'استهلاك الطاقة (ك.و.س)', type: 'number' },
      { key: 'controllerRef', label: 'حساس / وحدة تحكم (المعرّف)' },
      { key: 'responsibleEmployeeId', label: 'مسؤول التشغيل (موظف)', type: 'select', options: [{ value: '', label: 'غير محدد' }, ...employeeOptions] },
      { key: 'warrantyExpiresAt', label: 'انتهاء الضمان', type: 'date' }, { key: 'notes', label: 'ملاحظات', type: 'textarea' },
    ],
    maintenance: [
      { key: 'locationId', label: 'الموقع', type: 'select', required: true, options: locationOptions },
      { key: 'assetId', label: 'الأصل', type: 'select', options: [{ value: '', label: 'بدون أصل محدد' }, ...assetOptions] },
      { key: 'requestType', label: 'نوع الصيانة', type: 'select', required: true, options: [['PREVENTIVE', 'وقائية'], ['CORRECTIVE', 'تصحيحية'], ['PREDICTIVE', 'تنبؤية']].map(([value, label]) => ({ value, label })) },
      { key: 'priority', label: 'الأولوية', type: 'select', options: [['LOW', 'منخفضة'], ['NORMAL', 'عادية'], ['HIGH', 'عالية'], ['URGENT', 'عاجلة']].map(([value, label]) => ({ value, label })) },
      { key: 'title', label: 'عنوان الطلب', required: true }, { key: 'description', label: 'وصف العطل أو الإجراء', type: 'textarea' },
      { key: 'assignedTo', label: 'الفني المسؤول (موظف)', type: 'select', options: [{ value: '', label: 'غير محدد' }, ...employeeOptions] },
      { key: 'vendorName', label: 'مقدم الخدمة' }, { key: 'scheduledDate', label: 'موعد التنفيذ', type: 'date' },
      { key: 'nextMaintenanceDate', label: 'موعد الصيانة الوقائية التالية', type: 'date' },
      { key: 'repeatIntervalDays', label: 'تكرار الصيانة بالأيام (للوقائية)', type: 'number', placeholder: 'مثال: 30' },
      { key: 'laborCost', label: 'تكلفة العمالة', type: 'number' }, { key: 'partsCost', label: 'تكلفة قطع الغيار', type: 'number' },
      { key: 'serviceCost', label: 'تكلفة الخدمات', type: 'number' },
      { key: 'expenseId', label: 'مصروف مسجل مرتبط', type: 'select', options: [{ value: '', label: 'بدون ربط' }, ...expenseOptions] },
      { key: 'inventoryTransactionId', label: 'حركة صرف مخزني', type: 'select', options: [{ value: '', label: 'بدون ربط' }, ...stockIssueOptions] },
    ],
    contracts: [
      { key: 'locationId', label: 'الموقع', type: 'select', required: true, options: locationOptions },
      { key: 'contractType', label: 'نوع العقد', type: 'select', required: true, options: [['LEASE', 'إيجار'], ['MAINTENANCE', 'صيانة'], ['CLEANING', 'نظافة'], ['SECURITY', 'حراسة'], ['UTILITY', 'خدمات المرافق'], ['OTHER', 'أخرى']].map(([value, label]) => ({ value, label })) },
      { key: 'title', label: 'موضوع العقد', required: true }, { key: 'vendorName', label: 'المورد أو مقدم الخدمة', required: true },
      { key: 'startsAt', label: 'بداية العقد', type: 'date' }, { key: 'endsAt', label: 'نهاية العقد', type: 'date' },
      { key: 'nextPaymentDate', label: 'موعد الدفعة التالية', type: 'date' }, { key: 'paymentAmount', label: 'قيمة الدفعة', type: 'number' },
      { key: 'paymentCycle', label: 'دورية الدفع', type: 'select', options: [['ONE_TIME', 'مرة واحدة'], ['MONTHLY', 'شهري'], ['QUARTERLY', 'ربع سنوي'], ['YEARLY', 'سنوي']].map(([value, label]) => ({ value, label })) },
      { key: 'expenseReference', label: 'مرجع المصروف' },
    ],
    safety: [
      { key: 'locationId', label: 'الموقع', type: 'select', required: true, options: locationOptions },
      { key: 'assetId', label: 'الأصل', type: 'select', options: [{ value: '', label: 'بدون أصل محدد' }, ...assetOptions] },
      { key: 'recordType', label: 'نوع السجل', type: 'select', required: true, options: [['INSPECTION', 'تفتيش'], ['INCIDENT', 'حادث'], ['RISK', 'تقييم مخاطر']].map(([value, label]) => ({ value, label })) },
      { key: 'title', label: 'عنوان السجل', required: true }, { key: 'checklistName', label: 'قائمة التفتيش' },
      { key: 'result', label: 'النتيجة', type: 'select', options: [['OPEN', 'مفتوح'], ['PASS', 'مطابق'], ['OBSERVATION', 'ملاحظة'], ['FAIL', 'غير مطابق']].map(([value, label]) => ({ value, label })) },
      { key: 'riskLevel', label: 'مستوى الخطورة', type: 'select', options: [{ value: '', label: 'غير محدد' }, ...[['LOW', 'منخفض'], ['MEDIUM', 'متوسط'], ['HIGH', 'مرتفع'], ['CRITICAL', 'حرج']].map(([value, label]) => ({ value, label }))] },
      { key: 'observations', label: 'الملاحظات أو وصف الحادث', type: 'textarea' },
      { key: 'correctiveAction', label: 'الإجراء التصحيحي', type: 'textarea' }, { key: 'dueDate', label: 'موعد الإغلاق', type: 'date' },
    ],
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (activeTab === 'locations') await service.createLocation(form as never);
      if (activeTab === 'assets') await service.createAsset(form as never);
      if (activeTab === 'machines') await service.createAsset({
        locationId: form.locationId,
        code: form.code,
        name: form.name,
        category: 'MACHINE',
        isMachine: true,
        productionLineId: form.productionLineId || undefined,
        serialNumber: form.serialNumber || undefined,
        manufacturer: form.manufacturer || undefined,
        model: form.model || undefined,
        capacityNote: form.capacityNote || undefined,
        allowedHours: form.allowedHours ? Number(form.allowedHours) : undefined,
        energyConsumption: form.energyConsumption ? Number(form.energyConsumption) : undefined,
        controllerRef: form.controllerRef || undefined,
        purchaseDate: form.purchaseDate || undefined,
        supplier: form.supplier || undefined,
        purchasePrice: form.purchasePrice ? Number(form.purchasePrice) : undefined,
        responsibleEmployeeId: form.responsibleEmployeeId || undefined,
        warrantyExpiresAt: form.warrantyExpiresAt || undefined,
        notes: form.notes || undefined,
      });
      if (activeTab === 'maintenance') await service.createWorkOrder(form as never);
      if (activeTab === 'contracts') await service.createContract(form as never);
      if (activeTab === 'safety') await service.createSafetyRecord(form as never);
      setModalOpen(false);
      setForm({});
      setNotice('تم حفظ السجل.');
      load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'تعذر حفظ السجل.');
    } finally {
      setSaving(false);
    }
  };

  return {
    activeTab,
    assetOptions,
    assets,
    branches,
    canManage,
    contracts,
    dueSafety,
    editForm,
    editingId,
    employeeOptions,
    employees,
    error,
    expenseOptions,
    expenses,
    fields,
    fixedAssetOptions,
    fixedAssets,
    form,
    lineOptions,
    load,
    loading,
    locationOptions,
    locations,
    machineDetailId,
    maintenanceSchedules,
    maintenanceSpend,
    modalOpen,
    notice,
    openCount,
    overdueContracts,
    productionLines,
    safetyRecords,
    saving,
    search,
    service,
    setActiveTab,
    setAssets,
    setBranches,
    setContracts,
    setEditForm,
    setEditingId,
    setEmployees,
    setError,
    setExpenses,
    setFixedAssets,
    setForm,
    setLoading,
    setLocations,
    setMachineDetailId,
    setMaintenanceSchedules,
    setModalOpen,
    setNotice,
    setProductionLines,
    setSafetyRecords,
    setSaving,
    setSearch,
    setStockIssues,
    setUsers,
    setWoAttachments,
    setWoDetailId,
    setWoHistory,
    setWorkOrders,
    stockIssueOptions,
    stockIssues,
    submit,
    user,
    userOptions,
    users,
    woAttachments,
    woDetailId,
    woHistory,
    workOrders,
  };
}
