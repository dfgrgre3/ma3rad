import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { branchDomain } from '../../../services/domains/lan/routedDomains';
import { createRoutedCompanyService } from '../../../services/domains/organization/companyLanOps';
import {
  Building2, GitBranch, Briefcase, Wallet, MoveRight, Activity, RefreshCw,
  Factory, Users, ListTree, ShieldCheck,
} from 'lucide-react';
import {
  EmployeeOrganizationService,
  type DepartmentApprovalStep,
  type DepartmentManagerHistoryEntry,
  type DepartmentNode,
  type EmployeeCostCenter,
  type EmployeeDepartment,
  type EmployeeJobGrade,
  type EmployeeJobTitle,
  type EmployeeLifecycleEvent,
  type EmployeeOnboardingTask,
  type EmployeeCustodyItem,
  type EmployeeProbationReview,
  type EmployeeTransfer,
  type DepartmentEmployeeRow,
} from '../../../services/domains/hr/EmployeeOrganizationService';
import { CompanyService } from '../../../services/domains/organization/CompanyService';
import { BranchService } from '../../../services/domains/organization/BranchService';
import { EmployeeService, type Employee } from '../../../services/domains/hr/EmployeeService';
import { createRoutedEmployeeService, createRoutedEmployeeOrganizationService } from '../../../services/domains/hr/hrLanOps';
import type { Company } from '../../../types';
import type { Branch } from '../../../types';
import { resolveActivitySubTabs } from '../../../config/activityElementSpec';
import { PageHeader } from '../../../components/ui/PageHeader';
import { fmt } from '../../operations/payroll/payrollDisplay';
import { useTabPermissions } from '../../../hooks/domains/auth/useTabPermissions';
import { useToast } from '../../../components/ui/Toast';

type Tab =
  | 'companies' | 'departments' | 'titles' | 'costCenters' | 'managers'
  | 'transfers' | 'lifecycle' | 'onboarding' | 'custody' | 'probation';

const ORG_PERMISSIONS = ['hr.organization.view', 'ui.employees.employees.manage', 'employees.payroll.manage'] as const;

const TAB_PERMISSIONS: Record<Tab, readonly string[]> = {
  companies: ['ui.companies.list.view', 'branches.view', 'employees.view', ...ORG_PERMISSIONS],
  departments: ORG_PERMISSIONS,
  titles: ORG_PERMISSIONS,
  costCenters: ORG_PERMISSIONS,
  managers: ORG_PERMISSIONS,
  transfers: ['employees.payroll.manage', 'employees.manage', 'ui.employees.employees.manage', 'hr.organization.view'],
  lifecycle: ['employees.payroll.manage', 'employees.manage', 'ui.employees.employees.manage', 'hr.organization.view'],
  onboarding: ['employees.payroll.manage', 'employees.manage', 'ui.employees.employees.manage', 'hr.organization.view'],
  custody: ['employees.payroll.manage', 'employees.manage', 'ui.employees.employees.manage', 'hr.organization.view'],
  probation: ['employees.payroll.manage', 'employees.manage', 'ui.employees.employees.manage', 'hr.organization.view'],
};

const ALL_TABS: Tab[] = [
  'companies', 'departments', 'titles', 'costCenters', 'managers',
  'transfers', 'lifecycle', 'onboarding', 'custody', 'probation',
];

const service = new EmployeeOrganizationService();
const routedOrg = createRoutedEmployeeOrganizationService();
const companyService = new CompanyService();
const routedCompanyService = createRoutedCompanyService();
const branchService = branchDomain.create();

const inputCls = 'w-full rounded-lg border border-line px-3 py-2 text-sm';
const cardCls = 'bg-surface border border-line rounded-xl p-4 space-y-3';
const btnCls = 'w-full rounded-lg bg-success px-4 py-2.5 text-xs font-bold text-white';
const labelCls = 'block text-[11px] font-bold text-muted mb-1';

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <label className={labelCls}>{label}</label>
    {children}
  </div>
);

export const HrOrganizationPage: React.FC = () => {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('companies');
  const canTab = useTabPermissions<Tab>(TAB_PERMISSIONS);
  const anyTabAllowed = ALL_TABS.some(canTab);

  // ── shared org data ──────────────────────────────────────────────
  const [departments, setDepartments] = useState<EmployeeDepartment[]>([]);
  const [jobTitles, setJobTitles] = useState<EmployeeJobTitle[]>([]);
  const [jobGrades, setJobGrades] = useState<EmployeeJobGrade[]>([]);
  const [costCenters, setCostCenters] = useState<EmployeeCostCenter[]>([]);
  const [transfers, setTransfers] = useState<EmployeeTransfer[]>([]);
  const [orgTree, setOrgTree] = useState<DepartmentNode[]>([]);
  const [vacancies, setVacancies] = useState<Array<{ departmentId: string; departmentName: string; required: number; actual: number; vacant: number }>>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [managerDirectory, setManagerDirectory] = useState<ReturnType<EmployeeOrganizationService['getManagerDirectory']>>([]);
  const [managerHistory, setManagerHistory] = useState<DepartmentManagerHistoryEntry[]>([]);
  const [approvalChains, setApprovalChains] = useState<Record<string, DepartmentApprovalStep[]>>({});

  // ── companies & plants ───────────────────────────────────────────
  const [companies, setCompanies] = useState<Company[]>([]);
  const [plants, setPlants] = useState<Branch[]>([]);
  const [expandedCompanyId, setExpandedCompanyId] = useState<string | null>(null);
  const [companyDetailsId, setCompanyDetailsId] = useState<string | null>(null);
  const [companyForm, setCompanyForm] = useState({
    code: '', name: '', englishName: '', legalName: '', taxNumber: '', commercialRecord: '',
    address: '', country: '', city: '', phone: '', email: '', parentCompanyId: '',
    timeZone: '', workingDaysPerMonth: '26',
  });
  const [plantForm, setPlantForm] = useState({
    name: '', code: '', companyId: '', address: '', phone: '', taxNumber: '', city: '',
    managerEmployeeId: '', workSchedule: '', timeZone: '',
  });
  const [editingPlantId, setEditingPlantId] = useState<string | null>(null);

  // ── departments ──────────────────────────────────────────────────
  const [departmentForm, setDepartmentForm] = useState({
    name: '', code: '', description: '', parentId: '', branchId: '', managerEmployeeId: '',
    alternateManagerEmployeeId: '', managerEffectiveDate: '', requiredHeadcount: '0', costCenterId: '',
  });
  const [editingDepartmentId, setEditingDepartmentId] = useState<string | null>(null);
  const [departmentEmployees, setDepartmentEmployees] = useState<Record<string, DepartmentEmployeeRow[]>>({});
  const [showDepartmentCost, setShowDepartmentCost] = useState<string | null>(null);

  // ── job titles & grades ──────────────────────────────────────────
  const [gradeForm, setGradeForm] = useState({ name: '', level: '1', minSalary: '0', maxSalary: '0', description: '' });
  const [jobTitleForm, setJobTitleForm] = useState({
    code: '', title: '', titleEn: '', departmentId: '', gradeId: '', managerEmployeeId: '',
    description: '', skills: '', qualifications: '', experienceYears: '',
    minSalary: '', maxSalary: '', requiredHeadcount: '', permissionLevel: '',
  });
  const [editingJobTitleId, setEditingJobTitleId] = useState<string | null>(null);

  // ── cost centers ─────────────────────────────────────────────────
  const [costCenterForm, setCostCenterForm] = useState({ code: '', name: '', departmentId: '', description: '' });
  const [editingCostCenterId, setEditingCostCenterId] = useState<string | null>(null);

  // ── managers ─────────────────────────────────────────────────────
  const [managerForms, setManagerForms] = useState<Record<string, {
    managerEmployeeId: string; alternateManagerEmployeeId: string; managerEffectiveDate: string;
    approvalChain: string[];
  }>>({});
  const [directManagerForm, setDirectManagerForm] = useState({ employeeId: '', managerEmployeeId: '' });

  // ── employee lifecycle tabs ──────────────────────────────────────
  const [lifecycleEmployeeId, setLifecycleEmployeeId] = useState('');
  const [lifecycleEvents, setLifecycleEvents] = useState<EmployeeLifecycleEvent[]>([]);
  const [procedureEmployeeId, setProcedureEmployeeId] = useState('');
  const [onboardingTasks, setOnboardingTasks] = useState<EmployeeOnboardingTask[]>([]);
  const [custodyItems, setCustodyItems] = useState<EmployeeCustodyItem[]>([]);
  const [probationReviews, setProbationReviews] = useState<EmployeeProbationReview[]>([]);
  const [custodyForm, setCustodyForm] = useState({ itemName: '', itemType: 'EQUIPMENT', serialNumber: '', notes: '' });
  const [probationForm, setProbationForm] = useState({ reviewDate: new Date().toISOString().slice(0, 10), score: '0', rating: 'SATISFACTORY', recommendation: 'CONTINUE', notes: '' });
  const [transferForm, setTransferForm] = useState({ employeeId: '', toDepartmentId: '', toJobTitle: '', transferDate: new Date().toISOString().slice(0, 10), reason: '' });
  const [lifecycleForm, setLifecycleForm] = useState({ eventType: 'PROMOTION', eventDate: new Date().toISOString().slice(0, 10), fromValue: '', toValue: '', notes: '' });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (fn: () => unknown) => {
    try { await fn(); } catch (e: any) { setError(e?.message || 'تعذر تنفيذ العملية.'); }
  }, []);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    try {
      setDepartments(service.getDepartments());
      setJobTitles(service.getJobTitles());
      setJobGrades(service.getJobGrades());
      setCostCenters(service.getCostCenters());
      setTransfers(service.getTransfers());
      setOrgTree(service.getOrgTree());
      setVacancies(service.getVacancies());
      setManagerDirectory(service.getManagerDirectory());
      setManagerHistory(service.getManagerHistory());
      try { setEmployees(EmployeeService.getAll()); } catch { setEmployees([]); }
      try {
        setCompanies(companyService.getAllCompanies());
        setPlants(branchService.getAllBranches());
      } catch { /* companies/branches permissions may differ */ }
      const chains: Record<string, DepartmentApprovalStep[]> = {};
      for (const dept of service.getDepartments()) {
        try { chains[dept.id] = service.getApprovalChain(dept.id); } catch { chains[dept.id] = []; }
      }
      setApprovalChains(chains);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل بيانات الهيكل التنظيمي.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (anyTabAllowed) load(); }, [load, anyTabAllowed]);

  const employeeOptions = useMemo(
    () => employees.map((e) => ({ id: e.id, name: e.name || e.id })),
    [employees]
  );
  const managerFormFor = (departmentId: string) => managerForms[departmentId] || {
    managerEmployeeId: '', alternateManagerEmployeeId: '', managerEffectiveDate: '', approvalChain: [] as string[],
  };
  const setManagerForm = (departmentId: string, patch: Partial<ReturnType<typeof managerFormFor>>) =>
    setManagerForms((prev) => ({ ...prev, [departmentId]: { ...managerFormFor(departmentId), ...patch } }));

  // ── companies & plants actions ───────────────────────────────────
  const createCompany = () => run(async () => {
    await routedCompanyService.createCompany({
      code: companyForm.code, name: companyForm.name,
      englishName: companyForm.englishName || undefined,
      legalName: companyForm.legalName || undefined,
      taxNumber: companyForm.taxNumber || undefined,
      commercialRecord: companyForm.commercialRecord || undefined,
      address: companyForm.address || undefined,
      country: companyForm.country || undefined,
      city: companyForm.city || undefined,
      phone: companyForm.phone || undefined,
      email: companyForm.email || undefined,
      parentCompanyId: companyForm.parentCompanyId || undefined,
      timeZone: companyForm.timeZone || undefined,
      workingDaysPerMonth: Number(companyForm.workingDaysPerMonth) || undefined,
    });
    setCompanyForm({ code: '', name: '', englishName: '', legalName: '', taxNumber: '', commercialRecord: '', address: '', country: '', city: '', phone: '', email: '', parentCompanyId: '', timeZone: '', workingDaysPerMonth: '26' });
    load();
  });

  const updateCompany = (company: Company) => run(async () => {
    await routedCompanyService.updateCompany(company.id, {
      name: company.name,
      isActive: company.isActive,
    });
    load();
  });

  const deactivateCompany = (company: Company) => run(async () => {
    await routedCompanyService.deactivateCompany(company.id);
    load();
  });

  const createPlant = () => run(async () => {
    await branchService.createBranch({
      name: plantForm.name, code: plantForm.code || undefined,
      companyId: plantForm.companyId || undefined,
      address: plantForm.address || undefined,
      phone: plantForm.phone || undefined,
      taxNumber: plantForm.taxNumber || undefined,
      city: plantForm.city || undefined,
      managerEmployeeId: plantForm.managerEmployeeId || null,
      workSchedule: plantForm.workSchedule || undefined,
      timeZone: plantForm.timeZone || undefined,
    });
    setPlantForm({ name: '', code: '', companyId: '', address: '', phone: '', taxNumber: '', city: '', managerEmployeeId: '', workSchedule: '', timeZone: '' });
    load();
  });

  const savePlant = (plant: Branch) => run(async () => {
    await branchService.updateBranch(plant.id, {
      name: plant.name, code: plant.code,
      address: plant.address || undefined, phone: plant.phone || undefined,
      taxNumber: plant.taxNumber || undefined, city: plant.city || undefined,
      managerEmployeeId: plant.managerEmployeeId || null,
      workSchedule: plant.workSchedule || undefined,
      timeZone: plant.timeZone || undefined,
    });
    setEditingPlantId(null);
    load();
  });

  const togglePlantActive = (plant: Branch) => run(async () => {
    await branchService.setBranchActive(plant.id, !plant.isActive);
    load();
  });

  // ── departments actions ──────────────────────────────────────────
  const resetDepartmentForm = () => setDepartmentForm({
    name: '', code: '', description: '', parentId: '', branchId: '', managerEmployeeId: '',
    alternateManagerEmployeeId: '', managerEffectiveDate: '', requiredHeadcount: '0', costCenterId: '',
  });

  const createDepartment = () => run(async () => {
    const created = await routedOrg.createDepartment({
      name: departmentForm.name, code: departmentForm.code || undefined,
      description: departmentForm.description || undefined,
      branchId: departmentForm.branchId || undefined,
    });
    await routedOrg.updateDepartmentStructure(created.id, {
      parentId: departmentForm.parentId || null,
      branchId: departmentForm.branchId || undefined,
      managerEmployeeId: departmentForm.managerEmployeeId || null,
      alternateManagerEmployeeId: departmentForm.alternateManagerEmployeeId || null,
      managerEffectiveDate: departmentForm.managerEffectiveDate || null,
      requiredHeadcount: Number(departmentForm.requiredHeadcount) || 0,
      costCenterId: departmentForm.costCenterId || null,
    });
    resetDepartmentForm();
    load();
  });

  const startEditDepartment = (dept: EmployeeDepartment) => {
    setEditingDepartmentId(dept.id);
    setDepartmentForm({
      name: dept.name, code: dept.code || '', description: dept.description || '',
      parentId: dept.parentId || '', branchId: dept.branchId || '',
      managerEmployeeId: dept.managerEmployeeId || '',
      alternateManagerEmployeeId: dept.alternateManagerEmployeeId || '',
      managerEffectiveDate: dept.managerEffectiveDate || '',
      requiredHeadcount: String(dept.requiredHeadcount ?? 0),
      costCenterId: dept.costCenterId || '',
    });
  };

  const saveDepartment = () => run(async () => {
    if (!editingDepartmentId) return;
    await routedOrg.updateDepartment(editingDepartmentId, {
      name: departmentForm.name, code: departmentForm.code || undefined,
      description: departmentForm.description || undefined,
    });
    await routedOrg.updateDepartmentStructure(editingDepartmentId, {
      parentId: departmentForm.parentId || null,
      branchId: departmentForm.branchId || null,
      managerEmployeeId: departmentForm.managerEmployeeId || null,
      alternateManagerEmployeeId: departmentForm.alternateManagerEmployeeId || null,
      managerEffectiveDate: departmentForm.managerEffectiveDate || null,
      requiredHeadcount: Number(departmentForm.requiredHeadcount) || 0,
      costCenterId: departmentForm.costCenterId || null,
    });
    setEditingDepartmentId(null);
    resetDepartmentForm();
    load();
  });

  const toggleDepartmentEmployees = (deptId: string) => run(() => {
    setDepartmentEmployees((prev) => {
      if (prev[deptId]) {
        const next = { ...prev };
        delete next[deptId];
        return next;
      }
      return { ...prev, [deptId]: service.getDepartmentEmployees(deptId) };
    });
  });

  // ── job titles & grades actions ─────────────────────────────────
  const resetJobTitleForm = () => {
    setJobTitleForm({
      code: '', title: '', titleEn: '', departmentId: '', gradeId: '', managerEmployeeId: '',
      description: '', skills: '', qualifications: '', experienceYears: '',
      minSalary: '', maxSalary: '', requiredHeadcount: '', permissionLevel: '',
    });
    setEditingJobTitleId(null);
  };

  const jobTitlePayload = () => ({
    code: jobTitleForm.code || null,
    title: jobTitleForm.title,
    titleEn: jobTitleForm.titleEn || null,
    departmentId: jobTitleForm.departmentId || null,
    gradeId: jobTitleForm.gradeId || null,
    managerEmployeeId: jobTitleForm.managerEmployeeId || null,
    description: jobTitleForm.description || null,
    skills: jobTitleForm.skills || null,
    qualifications: jobTitleForm.qualifications || null,
    experienceYears: jobTitleForm.experienceYears === '' ? null : Number(jobTitleForm.experienceYears),
    minSalary: jobTitleForm.minSalary === '' ? null : Number(jobTitleForm.minSalary),
    maxSalary: jobTitleForm.maxSalary === '' ? null : Number(jobTitleForm.maxSalary),
    requiredHeadcount: jobTitleForm.requiredHeadcount === '' ? null : Number(jobTitleForm.requiredHeadcount),
    permissionLevel: jobTitleForm.permissionLevel || null,
  });

  const saveJobTitle = () => run(async () => {
    const payload = jobTitlePayload();
    if (editingJobTitleId) {
      await routedOrg.updateJobTitleDetails(editingJobTitleId, payload);
    } else {
      await routedOrg.createJobTitle(payload);
    }
    resetJobTitleForm();
    load();
  });

  const startEditJobTitle = (jt: EmployeeJobTitle) => {
    setEditingJobTitleId(jt.id);
    setJobTitleForm({
      code: jt.code || '', title: jt.title, titleEn: jt.titleEn || '',
      departmentId: jt.departmentId || '', gradeId: jt.gradeId || '',
      managerEmployeeId: jt.managerEmployeeId || '',
      description: jt.description || '', skills: jt.skills || '',
      qualifications: jt.qualifications || '',
      experienceYears: jt.experienceYears == null ? '' : String(jt.experienceYears),
      minSalary: jt.minSalary == null ? '' : String(jt.minSalary),
      maxSalary: jt.maxSalary == null ? '' : String(jt.maxSalary),
      requiredHeadcount: jt.requiredHeadcount ? String(jt.requiredHeadcount) : '',
      permissionLevel: jt.permissionLevel || '',
    });
  };

  const copyJobTitle = (jt: EmployeeJobTitle) => {
    setEditingJobTitleId(null);
    setJobTitleForm({
      code: jt.code ? `${jt.code}-COPY` : '', title: `${jt.title} (نسخة)`, titleEn: jt.titleEn || '',
      departmentId: jt.departmentId || '', gradeId: jt.gradeId || '',
      managerEmployeeId: jt.managerEmployeeId || '',
      description: jt.description || '', skills: jt.skills || '',
      qualifications: jt.qualifications || '',
      experienceYears: jt.experienceYears == null ? '' : String(jt.experienceYears),
      minSalary: jt.minSalary == null ? '' : String(jt.minSalary),
      maxSalary: jt.maxSalary == null ? '' : String(jt.maxSalary),
      requiredHeadcount: jt.requiredHeadcount ? String(jt.requiredHeadcount) : '',
      permissionLevel: jt.permissionLevel || '',
    });
  };

  const createGrade = () => run(async () => {
    await routedOrg.createJobGrade({
      name: gradeForm.name, level: Number(gradeForm.level) || 1,
      minSalary: Number(gradeForm.minSalary) || 0, maxSalary: Number(gradeForm.maxSalary) || 0,
      description: gradeForm.description,
    });
    setGradeForm({ name: '', level: '1', minSalary: '0', maxSalary: '0', description: '' });
    load();
  });

  // ── cost centers actions ─────────────────────────────────────────
  const resetCostCenterForm = () => {
    setCostCenterForm({ code: '', name: '', departmentId: '', description: '' });
    setEditingCostCenterId(null);
  };

  const saveCostCenter = () => run(async () => {
    if (editingCostCenterId) {
      await routedOrg.updateCostCenter(editingCostCenterId, {
        code: costCenterForm.code, name: costCenterForm.name,
        departmentId: costCenterForm.departmentId || null,
        description: costCenterForm.description || null,
      });
    } else {
      await routedOrg.createCostCenter({
        code: costCenterForm.code, name: costCenterForm.name,
        departmentId: costCenterForm.departmentId || null,
        description: costCenterForm.description || null,
      });
    }
    resetCostCenterForm();
    load();
  });

  const startEditCostCenter = (cc: EmployeeCostCenter) => {
    setEditingCostCenterId(cc.id);
    setCostCenterForm({ code: cc.code, name: cc.name, departmentId: cc.departmentId || '', description: cc.description || '' });
  };

  // ── managers actions ─────────────────────────────────────────────
  const saveDepartmentManager = (departmentId: string) => run(async () => {
    const form = managerFormFor(departmentId);
    const dept = departments.find((d) => d.id === departmentId);
    if (!dept) return;
    await routedOrg.updateDepartmentStructure(departmentId, {
      parentId: dept.parentId || null,
      managerEmployeeId: form.managerEmployeeId || null,
      alternateManagerEmployeeId: form.alternateManagerEmployeeId || null,
      managerEffectiveDate: form.managerEffectiveDate || null,
      requiredHeadcount: dept.requiredHeadcount ?? 0,
      costCenterId: dept.costCenterId || null,
    });
    load();
  });

  const saveApprovalChain = (departmentId: string) => run(async () => {
    await routedOrg.setApprovalChain(departmentId, managerFormFor(departmentId).approvalChain);
    load();
  });

  const setDirectManager = () => run(async () => {
    if (!directManagerForm.employeeId) return;
    await createRoutedEmployeeService().update(directManagerForm.employeeId, {
      managerEmployeeId: directManagerForm.managerEmployeeId || null,
    });
    setDirectManagerForm({ employeeId: '', managerEmployeeId: '' });
    load();
  });

  // ── lifecycle tab actions (unchanged behavior) ───────────────────
  const createTransfer = () => run(async () => {
    await routedOrg.transferEmployee({
      employeeId: transferForm.employeeId,
      toDepartmentId: transferForm.toDepartmentId || null,
      toJobTitle: transferForm.toJobTitle || null,
      transferDate: transferForm.transferDate,
      reason: transferForm.reason,
    });
    setTransferForm({ employeeId: '', toDepartmentId: '', toJobTitle: '', transferDate: new Date().toISOString().slice(0, 10), reason: '' });
    load();
  });

  const loadLifecycle = () => {
    if (!lifecycleEmployeeId.trim()) return;
    try {
      setLifecycleEvents(service.getLifecycleEvents(lifecycleEmployeeId.trim()));
      setError(null);
    } catch (e: any) { setError(e?.message || 'تعذر تحميل أحداث دورة الحياة.'); }
  };

  const addLifecycle = () => run(async () => {
    if (!lifecycleEmployeeId.trim()) return;
    await routedOrg.addLifecycleEvent({
      employeeId: lifecycleEmployeeId.trim(),
      eventType: lifecycleForm.eventType,
      eventDate: lifecycleForm.eventDate,
      fromValue: lifecycleForm.fromValue,
      toValue: lifecycleForm.toValue,
      notes: lifecycleForm.notes,
    });
    setLifecycleForm({ eventType: 'PROMOTION', eventDate: new Date().toISOString().slice(0, 10), fromValue: '', toValue: '', notes: '' });
    loadLifecycle();
  });

  const loadProcedures = () => {
    if (!procedureEmployeeId.trim()) return;
    try {
      setOnboardingTasks(service.getOnboardingTasks(procedureEmployeeId.trim()));
      setCustodyItems(service.getCustodyItems(procedureEmployeeId.trim()));
      setProbationReviews(service.getProbationReviews(procedureEmployeeId.trim()));
      setError(null);
    } catch (e: any) { setError(e?.message || 'تعذر تحميل الإجراءات.'); }
  };

  const createOnboarding = () => run(async () => {
    if (!procedureEmployeeId.trim()) return;
    await routedOrg.createOnboardingChecklist(procedureEmployeeId.trim());
    loadProcedures();
  });

  const addCustody = () => run(async () => {
    if (!procedureEmployeeId.trim() || !custodyForm.itemName.trim()) return;
    await routedOrg.assignCustodyItem({
      employeeId: procedureEmployeeId.trim(),
      itemName: custodyForm.itemName,
      itemType: custodyForm.itemType,
      serialNumber: custodyForm.serialNumber,
      notes: custodyForm.notes,
    });
    setCustodyForm({ itemName: '', itemType: 'EQUIPMENT', serialNumber: '', notes: '' });
    loadProcedures();
  });

  const addProbation = () => run(async () => {
    if (!procedureEmployeeId.trim()) return;
    await routedOrg.createProbationReview({
      employeeId: procedureEmployeeId.trim(),
      reviewDate: probationForm.reviewDate,
      score: Number(probationForm.score) || 0,
      rating: probationForm.rating,
      recommendation: probationForm.recommendation,
      notes: probationForm.notes,
    });
    setProbationForm({ reviewDate: new Date().toISOString().slice(0, 10), score: '0', rating: 'SATISFACTORY', recommendation: 'CONTINUE', notes: '' });
    loadProcedures();
  });

  const requestOffboarding = () => run(async () => {
    if (!procedureEmployeeId.trim()) return;
    await routedOrg.requestOffboardingApproval({ employeeId: procedureEmployeeId.trim(), reason: 'طلب إخلاء طرف' });
    toast.success('تم إنشاء طلب اعتماد إخلاء الطرف.');
  });

  const finalizeOffboarding = () => run(async () => {
    if (!procedureEmployeeId.trim()) return;
    await routedOrg.finalizeOffboarding(procedureEmployeeId.trim(), new Date().toISOString().slice(0, 10), 'إنهاء خدمة');
    loadProcedures();
  });

  // ── render helpers ───────────────────────────────────────────────
  const renderTree = (nodes: DepartmentNode[], level = 0): React.ReactNode => (
    <div className={level ? 'mr-6 border-r border-line pr-4' : ''}>
      {nodes.map((node) => (
        <div key={node.id} className="mb-3">
          <div className="rounded-xl border border-line bg-surface p-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-bold text-ink">{node.name}</div>
                <div className="text-[10px] text-muted">
                  المدير: {node.managerName || '—'} • المطلوب: {node.requiredHeadcount} • الفعلي: {node.actualHeadcount}
                  {node.requiredHeadcount > 0 && node.actualHeadcount < node.requiredHeadcount && (
                    <span className="mr-2 font-bold text-danger">شاغر: {node.requiredHeadcount - node.actualHeadcount}</span>
                  )}
                </div>
              </div>
              <GitBranch className="h-4 w-4 text-muted" />
            </div>
          </div>
          {node.children.length > 0 && renderTree(node.children, level + 1)}
        </div>
      ))}
    </div>
  );

  const deptName = (id: string | null | undefined) => departments.find((d) => d.id === id)?.name || '—';
  const companyName = (id: string | null | undefined) => companies.find((c) => c.id === id)?.name || '—';
  const empName = (id: string | null | undefined) => employees.find((e) => e.id === id)?.name || id || '—';
  const plantName = (id: string | null | undefined) => plants.find((p) => p.id === id)?.name || '—';

  const tabs: Array<{ id: Tab; label: string; icon: React.ReactNode }> = [
    { id: 'companies', label: 'الشركات والمصانع', icon: <Factory className="h-4 w-4" /> },
    { id: 'departments', label: 'الإدارات والأقسام', icon: <GitBranch className="h-4 w-4" /> },
    { id: 'titles', label: 'الوظائف والمسميات الوظيفية', icon: <Briefcase className="h-4 w-4" /> },
    { id: 'costCenters', label: 'مراكز التكلفة', icon: <Wallet className="h-4 w-4" /> },
    { id: 'managers', label: 'خريطة المديرين والتبعية', icon: <Users className="h-4 w-4" /> },
    { id: 'transfers', label: 'الانتقالات', icon: <MoveRight className="h-4 w-4" /> },
    { id: 'lifecycle', label: 'دورة الحياة', icon: <Activity className="h-4 w-4" /> },
    { id: 'onboarding', label: 'التأهيل والتسليم', icon: <Building2 className="h-4 w-4" /> },
    { id: 'custody', label: 'العهد', icon: <Wallet className="h-4 w-4" /> },
    { id: 'probation', label: 'تقييم الاختبار', icon: <Activity className="h-4 w-4" /> },
  ];
  const visibleTabs = resolveActivitySubTabs(tabs.filter((t) => canTab(t.id)), '/hr/organization');
  const activeTab: Tab = canTab(tab) ? tab : (visibleTabs[0]?.id ?? tab);

  const departmentSelect = (value: string, onChange: (v: string) => void, allowEmpty = true) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      {allowEmpty && <option value="">— بدون —</option>}
      {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
    </select>
  );
  const employeeSelect = (value: string, onChange: (v: string) => void, allowEmpty = true) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      {allowEmpty && <option value="">— بدون —</option>}
      {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
    </select>
  );
  const companySelect = (value: string, onChange: (v: string) => void, allowEmpty = true) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      {allowEmpty && <option value="">— بدون —</option>}
      {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  );
  const plantSelect = (value: string, onChange: (v: string) => void, allowEmpty = true) => (
    <select value={value} onChange={(e) => onChange(e.target.value)} className={inputCls}>
      {allowEmpty && <option value="">— بدون —</option>}
      {plants.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <div className="bg-surface border-b border-line px-6 pt-4">
        <PageHeader
          icon={<Building2 className="h-5 w-5" />}
          title="الهيكل التنظيمي للشركة والمصنع"
          description="شركات، مصانع، إدارات، وظائف، مراكز تكلفة وخريطة المديرين — مع سجل تاريخي بتاريخ السريان"
          actions={
            <button onClick={load} className="flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold text-ink">
              <RefreshCw className="h-3.5 w-3.5" /> تحديث
            </button>
          }
        />
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-4">
        {error && <div className="px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold">{error}</div>}
        <div className="flex flex-wrap gap-2">
          {visibleTabs.map((item) => (
            <button key={item.id} onClick={() => setTab(item.id)} className={`flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-bold ${activeTab === item.id ? 'bg-success text-white' : 'border border-line bg-surface text-ink'}`}>
              {item.icon} {item.label}
            </button>
          ))}
        </div>

        {loading ? <div className="py-16 flex justify-center"><RefreshCw className="w-6 h-6 animate-spin text-success" /></div> : (
          <>
            {/* ══ الشركات والمصانع ══ */}
            {activeTab === 'companies' && canTab('companies') && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="space-y-3">
                  <div className={cardCls}>
                    <h3 className="text-sm font-black flex items-center gap-2"><Building2 className="h-4 w-4" /> الشركات</h3>
                    {companies.map((company) => {
                      const companyPlants = plants.filter((p) => p.companyId === company.id);
                      const details = companyDetailsId === company.id ? company : null;
                      return (
                        <div key={company.id} className="rounded-lg border border-line px-3 py-2 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <button onClick={() => setExpandedCompanyId(expandedCompanyId === company.id ? null : company.id)} className="font-bold text-ink text-right">
                              {company.name} <span className="text-muted">({company.code})</span>
                              {!company.isActive && <span className="mr-1 text-danger font-bold">• معطلة</span>}
                            </button>
                            <div className="flex gap-2">
                              <button onClick={() => setCompanyDetailsId(companyDetailsId === company.id ? null : company.id)} className="text-primary font-bold">التفاصيل</button>
                              {company.isActive
                                ? <button onClick={() => deactivateCompany(company)} className="text-danger font-bold">تعطيل</button>
                                : <button onClick={() => updateCompany({ ...company, isActive: true })} className="text-success font-bold">تفعيل</button>}
                            </div>
                          </div>
                          <div className="text-muted">
                            {company.country || '—'} • {company.city || '—'} • {company.phone || '—'} • ضريبي: {company.taxNumber || '—'}
                          </div>
                          {company.parentCompanyId && <div className="text-muted">التابعة لـ: {companyName(company.parentCompanyId)}</div>}
                          {expandedCompanyId === company.id && (
                            <div className="pt-1 border-t border-line space-y-1">
                              <div className="font-bold text-[11px] text-muted">المصانع التابعة ({companyPlants.length})</div>
                              {companyPlants.map((plant) => (
                                <div key={plant.id} className="flex items-center justify-between rounded border border-line px-2 py-1">
                                  <span>{plant.name} <span className="text-muted">({plant.code})</span>{!plant.isActive && <span className="text-danger"> • متوقف</span>}</span>
                                  <span className="text-muted">{plant.managerEmployeeName || '—'}</span>
                                </div>
                              ))}
                              {!companyPlants.length && <div className="text-muted">لا توجد مصانع تابعة.</div>}
                            </div>
                          )}
                          {details && (
                            <div className="pt-1 border-t border-line grid grid-cols-2 gap-1 text-[11px] text-muted">
                              <span>الاسم الإنجليزي: {details.englishName || '—'}</span>
                              <span>السجل التجاري: {details.commercialRecord || '—'}</span>
                              <span>البريد: {details.email || '—'}</span>
                              <span>العنوان: {details.address || '—'}</span>
                              <span>العملة: {details.currency || '—'}</span>
                              <span>التوقيت: {details.timeZone || '—'} • أيام العمل/الشهر: {details.workingDaysPerMonth ?? '—'}</span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {!companies.length && <div className="text-xs text-muted">لا توجد شركات.</div>}
                  </div>

                  <div className={cardCls}>
                    <h3 className="text-sm font-black">إضافة شركة</h3>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="كود الشركة"><input value={companyForm.code} onChange={(e) => setCompanyForm((p) => ({ ...p, code: e.target.value }))} placeholder="مثال: HQ" className={inputCls} /></Field>
                      <Field label="اسم الشركة"><input value={companyForm.name} onChange={(e) => setCompanyForm((p) => ({ ...p, name: e.target.value }))} className={inputCls} /></Field>
                      <Field label="الاسم الإنجليزي"><input value={companyForm.englishName} onChange={(e) => setCompanyForm((p) => ({ ...p, englishName: e.target.value }))} className={inputCls} /></Field>
                      <Field label="الاسم القانوني"><input value={companyForm.legalName} onChange={(e) => setCompanyForm((p) => ({ ...p, legalName: e.target.value }))} className={inputCls} /></Field>
                      <Field label="الرقم الضريبي"><input value={companyForm.taxNumber} onChange={(e) => setCompanyForm((p) => ({ ...p, taxNumber: e.target.value }))} className={inputCls} /></Field>
                      <Field label="السجل التجاري"><input value={companyForm.commercialRecord} onChange={(e) => setCompanyForm((p) => ({ ...p, commercialRecord: e.target.value }))} className={inputCls} /></Field>
                      <Field label="الدولة"><input value={companyForm.country} onChange={(e) => setCompanyForm((p) => ({ ...p, country: e.target.value }))} className={inputCls} /></Field>
                      <Field label="المحافظة / المدينة"><input value={companyForm.city} onChange={(e) => setCompanyForm((p) => ({ ...p, city: e.target.value }))} className={inputCls} /></Field>
                      <Field label="الهاتف"><input value={companyForm.phone} onChange={(e) => setCompanyForm((p) => ({ ...p, phone: e.target.value }))} className={inputCls} /></Field>
                      <Field label="البريد الإلكتروني"><input value={companyForm.email} onChange={(e) => setCompanyForm((p) => ({ ...p, email: e.target.value }))} className={inputCls} /></Field>
                      <Field label="الشركة الأم"><select value={companyForm.parentCompanyId} onChange={(e) => setCompanyForm((p) => ({ ...p, parentCompanyId: e.target.value }))} className={inputCls}><option value="">— بدون —</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                      <Field label="المنطقة الزمنية"><input value={companyForm.timeZone} onChange={(e) => setCompanyForm((p) => ({ ...p, timeZone: e.target.value }))} placeholder="Africa/Cairo" className={inputCls} /></Field>
                      <Field label="أيام العمل / الشهر"><input type="number" value={companyForm.workingDaysPerMonth} onChange={(e) => setCompanyForm((p) => ({ ...p, workingDaysPerMonth: e.target.value }))} className={inputCls} /></Field>
                    </div>
                    <Field label="العنوان"><input value={companyForm.address} onChange={(e) => setCompanyForm((p) => ({ ...p, address: e.target.value }))} className={inputCls} /></Field>
                    <button onClick={createCompany} className={btnCls}>إضافة شركة</button>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className={cardCls}>
                    <h3 className="text-sm font-black flex items-center gap-2"><Factory className="h-4 w-4" /> المصانع</h3>
                    {plants.map((plant) => (
                      <div key={plant.id} className="rounded-lg border border-line px-3 py-2 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold">{plant.name} <span className="text-muted">({plant.code})</span>{!plant.isActive && <span className="text-danger"> • متوقف</span>}</span>
                          <div className="flex gap-2">
                            <button onClick={() => setEditingPlantId(editingPlantId === plant.id ? null : plant.id)} className="text-primary font-bold">تعديل</button>
                            <button onClick={() => togglePlantActive(plant)} className={plant.isActive ? 'text-danger font-bold' : 'text-success font-bold'}>{plant.isActive ? 'تعطيل' : 'تفعيل'}</button>
                          </div>
                        </div>
                        <div className="text-muted">
                          {companyName(plant.companyId)} • {plant.city || '—'} • مدير: {plant.managerEmployeeName || '—'} • {plant.timeZone || ''} {plant.workSchedule ? `• ${plant.workSchedule}` : ''}
                        </div>
                        {editingPlantId === plant.id && (
                          <div className="pt-2 border-t border-line grid grid-cols-2 gap-2">
                            <Field label="اسم المصنع"><input value={plant.name} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, name: e.target.value } : p))} className={inputCls} /></Field>
                            <Field label="كود المصنع"><input value={plant.code || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, code: e.target.value } : p))} className={inputCls} /></Field>
                            <Field label="الشركة"><select value={plant.companyId || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, companyId: e.target.value } : p))} className={inputCls}>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                            <Field label="مدير المصنع (موظف)">{employeeSelect(plant.managerEmployeeId || '', (v) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, managerEmployeeId: v || null } : p)))}</Field>
                            <Field label="المحافظة / المدينة"><input value={plant.city || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, city: e.target.value } : p))} className={inputCls} /></Field>
                            <Field label="الهاتف"><input value={plant.phone || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, phone: e.target.value } : p))} className={inputCls} /></Field>
                            <Field label="المنطقة الزمنية"><input value={plant.timeZone || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, timeZone: e.target.value } : p))} className={inputCls} /></Field>
                            <Field label="نظام العمل"><input value={plant.workSchedule || ''} onChange={(e) => setPlants((prev) => prev.map((p) => p.id === plant.id ? { ...p, workSchedule: e.target.value } : p))} placeholder="مثال: 3 ورديات × 8 ساعات" className={inputCls} /></Field>
                            <div className="col-span-2"><button onClick={() => savePlant(plant)} className={btnCls}>حفظ المصنع</button></div>
                          </div>
                        )}
                      </div>
                    ))}
                    {!plants.length && <div className="text-xs text-muted">لا توجد مصانع.</div>}
                  </div>

                  <div className={cardCls}>
                    <h3 className="text-sm font-black">إضافة مصنع</h3>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="اسم المصنع"><input value={plantForm.name} onChange={(e) => setPlantForm((p) => ({ ...p, name: e.target.value }))} className={inputCls} /></Field>
                      <Field label="الكود"><input value={plantForm.code} onChange={(e) => setPlantForm((p) => ({ ...p, code: e.target.value }))} className={inputCls} /></Field>
                      <Field label="الشركة التابعة"><select value={plantForm.companyId} onChange={(e) => setPlantForm((p) => ({ ...p, companyId: e.target.value }))} className={inputCls}><option value="">— اختر —</option>{companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
                      <Field label="مدير المصنع (موظف)">{employeeSelect(plantForm.managerEmployeeId, (v) => setPlantForm((p) => ({ ...p, managerEmployeeId: v })))}</Field>
                      <Field label="المحافظة / المدينة"><input value={plantForm.city} onChange={(e) => setPlantForm((p) => ({ ...p, city: e.target.value }))} className={inputCls} /></Field>
                      <Field label="الهاتف"><input value={plantForm.phone} onChange={(e) => setPlantForm((p) => ({ ...p, phone: e.target.value }))} className={inputCls} /></Field>
                      <Field label="الرقم الضريبي"><input value={plantForm.taxNumber} onChange={(e) => setPlantForm((p) => ({ ...p, taxNumber: e.target.value }))} className={inputCls} /></Field>
                      <Field label="المنطقة الزمنية"><input value={plantForm.timeZone} onChange={(e) => setPlantForm((p) => ({ ...p, timeZone: e.target.value }))} className={inputCls} /></Field>
                      <Field label="نظام العمل / التوقيت"><input value={plantForm.workSchedule} onChange={(e) => setPlantForm((p) => ({ ...p, workSchedule: e.target.value }))} placeholder="مثال: 3 ورديات × 8 ساعات" className={inputCls} /></Field>
                    </div>
                    <Field label="العنوان"><input value={plantForm.address} onChange={(e) => setPlantForm((p) => ({ ...p, address: e.target.value }))} className={inputCls} /></Field>
                    <button onClick={createPlant} className={btnCls}>إضافة مصنع</button>
                  </div>
                </div>
              </div>
            )}

            {/* ══ الإدارات والأقسام ══ */}
            {activeTab === 'departments' && canTab('departments') && (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <div className={cardCls}>
                  <h3 className="text-sm font-black">الهيكل والشواغر</h3>
                  {orgTree.length ? renderTree(orgTree) : <div className="text-xs text-muted">لا توجد إدارات.</div>}
                  <div className="pt-2 border-t border-line">
                    <div className="text-[11px] font-bold text-muted mb-1">الشواغر (المخطط vs الحالي)</div>
                    {vacancies.map((row) => (
                      <div key={row.departmentId} className="flex items-center justify-between rounded-lg border border-line px-3 py-1.5 text-xs mb-1">
                        <span className="font-bold">{row.departmentName}</span>
                        <span>مخطط {row.required} • فعلي {row.actual} • <b className={row.vacant > 0 ? 'text-danger' : 'text-success'}>{row.vacant > 0 ? `شاغر ${row.vacant}` : 'مكتمل'}</b></span>
                      </div>
                    ))}
                    {!vacancies.length && <div className="text-xs text-muted">لا توجد بيانات.</div>}
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="text-sm font-black">الإدارات والأقسام</h3>
                  <div className="space-y-2 max-h-[480px] overflow-auto">
                    {departments.map((dept) => (
                      <div key={dept.id} className="rounded-lg border border-line px-3 py-2 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-bold">{dept.name}</span>
                            {dept.code && <span className="text-muted"> ({dept.code})</span>}
                            <span className="text-muted"> • {plantName(dept.branchId)}</span>
                          </div>
                          <div className="flex gap-2 shrink-0">
                            <button onClick={() => toggleDepartmentEmployees(dept.id)} className="text-primary font-bold">الموظفون</button>
                            <button onClick={() => setShowDepartmentCost(showDepartmentCost === dept.id ? null : dept.id)} className="text-warning font-bold">التكلفة</button>
                            <button onClick={() => startEditDepartment(dept)} className="text-primary font-bold">تعديل</button>
                            <button onClick={async () => { try { await routedOrg.deactivateDepartment(dept.id); load(); } catch (e: any) { setError(e?.message); } }} className="text-danger font-bold">تعطيل</button>
                          </div>
                        </div>
                        <div className="text-muted">
                          التبعية: {deptName(dept.parentId)} • المدير: {dept.managerName || '—'} • القسم الفرعي: {dept.parentId ? 'فرعي' : 'رئيسي'}
                        </div>
                        <div className="text-muted">
                          مركز التكلفة: {dept.costCenterName ? `${dept.costCenterCode} - ${dept.costCenterName}` : '—'} •
                          مخطط {dept.requiredHeadcount ?? 0} • فعلي {dept.currentHeadcount ?? 0}
                          {showDepartmentCost === dept.id && (
                            <span className="mr-2 font-bold text-ink">الميزانية المعتمدة: {fmt(dept.approvedBudget ?? 0)}</span>
                          )}
                        </div>
                        {departmentEmployees[dept.id] && (
                          <div className="pt-1 border-t border-line space-y-0.5">
                            {departmentEmployees[dept.id].map((emp) => (
                              <div key={emp.id} className="flex justify-between text-[11px]">
                                <span>{emp.name}</span>
                                <span className="text-muted">{emp.jobTitle || emp.role || '—'} • مديره: {emp.managerName || '—'}</span>
                              </div>
                            ))}
                            {!departmentEmployees[dept.id].length && <div className="text-[11px] text-muted">لا يوجد موظفون.</div>}
                          </div>
                        )}
                      </div>
                    ))}
                    {!departments.length && <div className="text-xs text-muted">لا توجد إدارات.</div>}
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="text-sm font-black">{editingDepartmentId ? 'تعديل إدارة / قسم' : 'إضافة إدارة / قسم / قسم فرعي'}</h3>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="الاسم"><input value={departmentForm.name} onChange={(e) => setDepartmentForm((p) => ({ ...p, name: e.target.value }))} className={inputCls} /></Field>
                    <Field label="الكود"><input value={departmentForm.code} onChange={(e) => setDepartmentForm((p) => ({ ...p, code: e.target.value }))} className={inputCls} /></Field>
                    <Field label="القسم / الإدارة الأم (نقل التبعية)">{departmentSelect(departmentForm.parentId, (v) => setDepartmentForm((p) => ({ ...p, parentId: v })))}</Field>
                    <Field label="المصنع التابع">{plantSelect(departmentForm.branchId, (v) => setDepartmentForm((p) => ({ ...p, branchId: v })))}</Field>
                    <Field label="العدد المخطط"><input type="number" value={departmentForm.requiredHeadcount} onChange={(e) => setDepartmentForm((p) => ({ ...p, requiredHeadcount: e.target.value }))} className={inputCls} /></Field>
                    <Field label="المدير المباشر">{employeeSelect(departmentForm.managerEmployeeId, (v) => setDepartmentForm((p) => ({ ...p, managerEmployeeId: v })))}</Field>
                    <Field label="المدير البديل">{employeeSelect(departmentForm.alternateManagerEmployeeId, (v) => setDepartmentForm((p) => ({ ...p, alternateManagerEmployeeId: v })))}</Field>
                    <Field label="تاريخ سريان التعيين"><input type="date" value={departmentForm.managerEffectiveDate} onChange={(e) => setDepartmentForm((p) => ({ ...p, managerEffectiveDate: e.target.value }))} className={inputCls} /></Field>
                    <Field label="مركز التكلفة">
                      <select value={departmentForm.costCenterId} onChange={(e) => setDepartmentForm((p) => ({ ...p, costCenterId: e.target.value }))} className={inputCls}>
                        <option value="">— بدون —</option>
                        {costCenters.map((cc) => <option key={cc.id} value={cc.id}>{cc.code} - {cc.name}</option>)}
                      </select>
                    </Field>
                  </div>
                  <Field label="الوصف"><textarea value={departmentForm.description} onChange={(e) => setDepartmentForm((p) => ({ ...p, description: e.target.value }))} rows={2} className={inputCls} /></Field>
                  <div className="flex gap-2">
                    <button onClick={editingDepartmentId ? saveDepartment : createDepartment} className={btnCls}>{editingDepartmentId ? 'حفظ التعديلات' : 'إضافة'}</button>
                    {editingDepartmentId && <button onClick={() => { setEditingDepartmentId(null); resetDepartmentForm(); }} className="flex-1 rounded-lg border border-line px-4 py-2.5 text-xs font-bold text-ink">إلغاء</button>}
                  </div>
                </div>
              </div>
            )}

            {/* ══ الوظائف والمسميات الوظيفية ══ */}
            {activeTab === 'titles' && canTab('titles') && (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
                <div className={cardCls}>
                  <h3 className="text-sm font-black">الوظائف والمسميات الوظيفية</h3>
                  <div className="space-y-2 max-h-[560px] overflow-auto">
                    {jobTitles.map((jt) => (
                      <div key={jt.id} className="rounded-lg border border-line px-3 py-2 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <span className="font-bold">{jt.title}</span>
                            {jt.code && <span className="text-muted"> ({jt.code})</span>}
                            {jt.titleEn && <span className="text-muted"> — {jt.titleEn}</span>}
                          </div>
                          <div className="flex gap-2 shrink-0">
                            <button onClick={() => copyJobTitle(jt)} className="text-primary font-bold">نسخ</button>
                            <button onClick={() => startEditJobTitle(jt)} className="text-primary font-bold">تعديل</button>
                            <button onClick={async () => { try { await routedOrg.deactivateJobTitle(jt.id); load(); } catch (e: any) { setError(e?.message); } }} className="text-danger font-bold">إيقاف</button>
                          </div>
                        </div>
                        <div className="text-muted">
                          {deptName(jt.departmentId)} • {jt.gradeName || 'بدون درجة'} • مدير مباشر: {jt.managerName || '—'}
                        </div>
                        <div className="text-muted">
                          مطلوب {jt.requiredHeadcount ?? 0} • فعلي {(jt.employeeCount ?? 0)}
                          {jt.minSalary != null && ` • ${fmt(jt.minSalary)} - ${fmt(jt.maxSalary ?? 0)}`}
                          {jt.permissionLevel && ` • صلاحية: ${jt.permissionLevel}`}
                        </div>
                        {jt.description && <div className="text-muted">{jt.description}</div>}
                      </div>
                    ))}
                    {!jobTitles.length && <div className="text-xs text-muted">لا توجد وظائف.</div>}
                  </div>
                </div>

                <div className={`${cardCls} xl:col-span-2`}>
                  <h3 className="text-sm font-black">{editingJobTitleId ? 'تعديل الوظيفة' : 'إضافة وظيفة'}</h3>
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
                    <Field label="كود الوظيفة"><input value={jobTitleForm.code} onChange={(e) => setJobTitleForm((p) => ({ ...p, code: e.target.value }))} className={inputCls} /></Field>
                    <Field label="المسمى بالعربي"><input value={jobTitleForm.title} onChange={(e) => setJobTitleForm((p) => ({ ...p, title: e.target.value }))} className={inputCls} /></Field>
                    <Field label="المسمى بالإنجليزي"><input value={jobTitleForm.titleEn} onChange={(e) => setJobTitleForm((p) => ({ ...p, titleEn: e.target.value }))} className={inputCls} /></Field>
                    <Field label="الإدارة / القسم">{departmentSelect(jobTitleForm.departmentId, (v) => setJobTitleForm((p) => ({ ...p, departmentId: v })))}</Field>
                    <Field label="الدرجة الوظيفية">
                      <select value={jobTitleForm.gradeId} onChange={(e) => setJobTitleForm((p) => ({ ...p, gradeId: e.target.value }))} className={inputCls}>
                        <option value="">— بدون —</option>
                        {jobGrades.map((g) => <option key={g.id} value={g.id}>{g.name} (مستوى {g.level})</option>)}
                      </select>
                    </Field>
                    <Field label="المدير المباشر">{employeeSelect(jobTitleForm.managerEmployeeId, (v) => setJobTitleForm((p) => ({ ...p, managerEmployeeId: v })))}</Field>
                    <Field label="الخبرة المطلوبة (سنوات)"><input type="number" value={jobTitleForm.experienceYears} onChange={(e) => setJobTitleForm((p) => ({ ...p, experienceYears: e.target.value }))} className={inputCls} /></Field>
                    <Field label="الراتب الأساسي من"><input type="number" value={jobTitleForm.minSalary} onChange={(e) => setJobTitleForm((p) => ({ ...p, minSalary: e.target.value }))} className={inputCls} /></Field>
                    <Field label="الراتب الأساسي إلى"><input type="number" value={jobTitleForm.maxSalary} onChange={(e) => setJobTitleForm((p) => ({ ...p, maxSalary: e.target.value }))} className={inputCls} /></Field>
                    <Field label="عدد الوظائف المطلوبة"><input type="number" value={jobTitleForm.requiredHeadcount} onChange={(e) => setJobTitleForm((p) => ({ ...p, requiredHeadcount: e.target.value }))} className={inputCls} /></Field>
                    <Field label="مستوى الصلاحية التشغيلية"><input value={jobTitleForm.permissionLevel} onChange={(e) => setJobTitleForm((p) => ({ ...p, permissionLevel: e.target.value }))} placeholder="مثال: مشرف خط" className={inputCls} /></Field>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                    <Field label="الوصف الوظيفي"><textarea value={jobTitleForm.description} onChange={(e) => setJobTitleForm((p) => ({ ...p, description: e.target.value }))} rows={2} className={inputCls} /></Field>
                    <Field label="المهارات المطلوبة"><input value={jobTitleForm.skills} onChange={(e) => setJobTitleForm((p) => ({ ...p, skills: e.target.value }))} placeholder="افصل بينها بفاصلة" className={inputCls} /></Field>
                    <Field label="المؤهلات"><input value={jobTitleForm.qualifications} onChange={(e) => setJobTitleForm((p) => ({ ...p, qualifications: e.target.value }))} className={inputCls} /></Field>
                  </div>
                  <div className="flex gap-2">
                    <button onClick={saveJobTitle} className={btnCls}>{editingJobTitleId ? 'حفظ التعديلات' : 'إضافة وظيفة'}</button>
                    {editingJobTitleId && <button onClick={resetJobTitleForm} className="flex-1 rounded-lg border border-line px-4 py-2.5 text-xs font-bold text-ink">إلغاء</button>}
                  </div>

                  <div className="pt-3 border-t border-line">
                    <h4 className="text-xs font-black mb-2">الدرجات الوظيفية</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        {jobGrades.map((grade) => (
                          <div key={grade.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-1.5 text-xs">
                            <span className="font-bold">{grade.name} (مستوى {grade.level})</span>
                            <span>{fmt(grade.minSalary)} - {fmt(grade.maxSalary)}</span>
                          </div>
                        ))}
                        {!jobGrades.length && <div className="text-xs text-muted">لا توجد درجات.</div>}
                      </div>
                      <div className="space-y-2">
                        <input value={gradeForm.name} onChange={(e) => setGradeForm((p) => ({ ...p, name: e.target.value }))} placeholder="اسم الدرجة" className={inputCls} />
                        <div className="grid grid-cols-3 gap-2">
                          <input type="number" value={gradeForm.level} onChange={(e) => setGradeForm((p) => ({ ...p, level: e.target.value }))} placeholder="المستوى" className={inputCls} />
                          <input type="number" value={gradeForm.minSalary} onChange={(e) => setGradeForm((p) => ({ ...p, minSalary: e.target.value }))} placeholder="الحد الأدنى" className={inputCls} />
                          <input type="number" value={gradeForm.maxSalary} onChange={(e) => setGradeForm((p) => ({ ...p, maxSalary: e.target.value }))} placeholder="الحد الأعلى" className={inputCls} />
                        </div>
                        <input value={gradeForm.description} onChange={(e) => setGradeForm((p) => ({ ...p, description: e.target.value }))} placeholder="الوصف" className={inputCls} />
                        <button onClick={createGrade} className={btnCls}>إضافة درجة</button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ══ مراكز التكلفة ══ */}
            {activeTab === 'costCenters' && canTab('costCenters') && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="text-sm font-black">مراكز التكلفة</h3>
                  {costCenters.map((cc) => (
                    <div key={cc.id} className="rounded-lg border border-line px-3 py-2 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">{cc.code} - {cc.name}</span>
                        <div className="flex gap-2">
                          <button onClick={() => startEditCostCenter(cc)} className="text-primary font-bold">تعديل</button>
                          <button onClick={async () => { try { await routedOrg.deactivateCostCenter(cc.id); load(); } catch (e: any) { setError(e?.message); } }} className="text-danger font-bold">تعطيل</button>
                        </div>
                      </div>
                      <div className="text-muted">
                        الإدارة/القسم: {cc.departmentName || '—'} • {plantName(cc.branchId)}
                        {cc.managerName && ` • المدير: ${cc.managerName}`}
                      </div>
                      {cc.description && <div className="text-muted">{cc.description}</div>}
                    </div>
                  ))}
                  {!costCenters.length && <div className="text-xs text-muted">لا توجد مراكز تكلفة.</div>}
                </div>
                <div className={cardCls}>
                  <h3 className="text-sm font-black">{editingCostCenterId ? 'تعديل مركز تكلفة' : 'إضافة مركز تكلفة'}</h3>
                  <Field label="الرمز (CC-001)"><input value={costCenterForm.code} onChange={(e) => setCostCenterForm((p) => ({ ...p, code: e.target.value }))} className={inputCls} /></Field>
                  <Field label="الاسم"><input value={costCenterForm.name} onChange={(e) => setCostCenterForm((p) => ({ ...p, name: e.target.value }))} className={inputCls} /></Field>
                  <Field label="الإدارة / القسم / خط الإنتاج">{departmentSelect(costCenterForm.departmentId, (v) => setCostCenterForm((p) => ({ ...p, departmentId: v })))}</Field>
                  <Field label="الوصف"><input value={costCenterForm.description} onChange={(e) => setCostCenterForm((p) => ({ ...p, description: e.target.value }))} className={inputCls} /></Field>
                  <div className="flex gap-2">
                    <button onClick={saveCostCenter} className={btnCls}>{editingCostCenterId ? 'حفظ' : 'إضافة'}</button>
                    {editingCostCenterId && <button onClick={resetCostCenterForm} className="flex-1 rounded-lg border border-line px-4 py-2.5 text-xs font-bold text-ink">إلغاء</button>}
                  </div>
                </div>
              </div>
            )}

            {/* ══ خريطة المديرين والتبعية ══ */}
            {activeTab === 'managers' && canTab('managers') && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  <div className={cardCls}>
                    <h3 className="text-sm font-black flex items-center gap-2"><ListTree className="h-4 w-4" /> معاينة الهيكل</h3>
                    {orgTree.length ? renderTree(orgTree) : <div className="text-xs text-muted">لا توجد إدارات.</div>}
                  </div>
                  <div className={cardCls}>
                    <h3 className="text-sm font-black">المدير المباشر للموظفين</h3>
                    <div className="grid grid-cols-2 gap-2">
                      <Field label="الموظف">
                        <select value={directManagerForm.employeeId} onChange={(e) => setDirectManagerForm((p) => ({ ...p, employeeId: e.target.value }))} className={inputCls}>
                          <option value="">— اختر —</option>
                          {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                        </select>
                      </Field>
                      <Field label="المدير المباشر">{employeeSelect(directManagerForm.managerEmployeeId, (v) => setDirectManagerForm((p) => ({ ...p, managerEmployeeId: v })))}</Field>
                    </div>
                    <button onClick={setDirectManager} className={btnCls}>تعيين / تغيير المدير المباشر</button>
                    <div className="pt-2 border-t border-line max-h-56 overflow-auto space-y-1">
                      {employees.filter((e) => e.managerEmployeeId).map((e) => (
                        <div key={e.id} className="flex justify-between text-[11px] rounded border border-line px-2 py-1">
                          <span className="font-bold">{e.name}</span>
                          <span className="text-muted">مديره: {empName(e.managerEmployeeId)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="text-sm font-black">المديرون والتبعيات</h3>
                  <div className="space-y-3">
                    {managerDirectory.map((entry) => {
                      const form = managerFormFor(entry.departmentId);
                      const chain = approvalChains[entry.departmentId] || [];
                      return (
                        <div key={entry.departmentId} className="rounded-lg border border-line p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <div className="font-bold text-sm">{entry.departmentName}</div>
                            <div className="text-[11px] text-muted">
                              المدير: {entry.managerName || '—'}
                              {entry.managerEffectiveDate && ` • منذ ${entry.managerEffectiveDate}`}
                              {entry.alternateManagerName && ` • بديل: ${entry.alternateManagerName}`}
                            </div>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end">
                            <Field label="تعيين / تغيير مدير">{employeeSelect(form.managerEmployeeId || entry.managerEmployeeId || '', (v) => setManagerForm(entry.departmentId, { managerEmployeeId: v }))}</Field>
                            <Field label="المدير البديل">{employeeSelect(form.alternateManagerEmployeeId || entry.alternateManagerEmployeeId || '', (v) => setManagerForm(entry.departmentId, { alternateManagerEmployeeId: v }))}</Field>
                            <Field label="تاريخ السريان"><input type="date" value={form.managerEffectiveDate} onChange={(e) => setManagerForm(entry.departmentId, { managerEffectiveDate: e.target.value })} className={inputCls} /></Field>
                            <button onClick={() => saveDepartmentManager(entry.departmentId)} className="rounded-lg bg-success px-3 py-2 text-xs font-bold text-white">حفظ المدير</button>
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 items-end">
                            <Field label="تسلسل الموافقات (اختر المعتمدين بالترتيب)">
                              <select
                                multiple
                                value={form.approvalChain.length ? form.approvalChain : chain.map((s) => s.approverEmployeeId)}
                                onChange={(e) => setManagerForm(entry.departmentId, { approvalChain: Array.from(e.target.selectedOptions).map((o) => o.value) })}
                                className={`${inputCls} h-20`}
                              >
                                {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                              </select>
                            </Field>
                            <button onClick={() => saveApprovalChain(entry.departmentId)} className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold text-ink self-end">تحديد تسلسل الموافقات</button>
                          </div>
                          {chain.length > 0 && (
                            <div className="text-[11px] text-muted flex items-center gap-1 flex-wrap">
                              <ShieldCheck className="h-3.5 w-3.5" /> التسلسل:{' '}
                              {chain.map((step, i) => (
                                <span key={step.id} className="rounded bg-surface-muted px-2 py-0.5">
                                  {i + 1}. {step.approverName || step.approverEmployeeId}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                    {!managerDirectory.length && <div className="text-xs text-muted">لا توجد إدارات.</div>}
                  </div>
                </div>

                <div className={cardCls}>
                  <h3 className="text-sm font-black">السجل التاريخي للمديرين</h3>
                  <div className="space-y-1 max-h-64 overflow-auto">
                    {managerHistory.map((entry) => (
                      <div key={entry.id} className="flex justify-between rounded border border-line px-3 py-1.5 text-[11px]">
                        <span className="font-bold">{entry.departmentName || entry.departmentId}</span>
                        <span className="text-muted">
                          {entry.effectiveDate} • {entry.managerName || '—'}
                          {entry.alternateManagerName && ` • بديل: ${entry.alternateManagerName}`}
                        </span>
                      </div>
                    ))}
                    {!managerHistory.length && <div className="text-xs text-muted">لا يوجد سجل.</div>}
                  </div>
                </div>
              </div>
            )}

            {/* ══ الانتقالات ══ */}
            {activeTab === 'transfers' && canTab('transfers') && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="text-sm font-black">الانتقالات</h3>
                  {transfers.map((tr) => (
                    <div key={tr.id} className="rounded-lg border border-line px-3 py-2 text-xs">
                      <div className="font-bold">{tr.employeeId}</div>
                      <div className="text-muted">{tr.transferDate} • {tr.fromDepartmentId || '—'} → {tr.toDepartmentId || '—'}</div>
                    </div>
                  ))}
                  {!transfers.length && <div className="text-xs text-muted">لا توجد انتقالات.</div>}
                </div>
                <div className={cardCls}>
                  <h3 className="text-sm font-black">نقل موظف</h3>
                  <Field label="الموظف">
                    <select value={transferForm.employeeId} onChange={(e) => setTransferForm((p) => ({ ...p, employeeId: e.target.value }))} className={inputCls}>
                      <option value="">— اختر —</option>
                      {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                  </Field>
                  <Field label="القسم الجديد">{departmentSelect(transferForm.toDepartmentId, (v) => setTransferForm((p) => ({ ...p, toDepartmentId: v })))}</Field>
                  <Field label="المسمى الجديد (اختياري)"><input value={transferForm.toJobTitle} onChange={(e) => setTransferForm((p) => ({ ...p, toJobTitle: e.target.value }))} className={inputCls} /></Field>
                  <Field label="تاريخ النقل"><input type="date" value={transferForm.transferDate} onChange={(e) => setTransferForm((p) => ({ ...p, transferDate: e.target.value }))} className={inputCls} /></Field>
                  <Field label="السبب"><textarea value={transferForm.reason} onChange={(e) => setTransferForm((p) => ({ ...p, reason: e.target.value }))} rows={2} className={inputCls} /></Field>
                  <button onClick={createTransfer} className={btnCls}>تنفيذ النقل</button>
                </div>
              </div>
            )}

            {/* ══ دورة الحياة ══ */}
            {activeTab === 'lifecycle' && canTab('lifecycle') && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="text-sm font-black">أحداث دورة الحياة</h3>
                  <div className="flex gap-2">
                    <select value={lifecycleEmployeeId} onChange={(e) => setLifecycleEmployeeId(e.target.value)} className={`${inputCls} flex-1`}>
                      <option value="">— اختر الموظف —</option>
                      {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                    <button onClick={loadLifecycle} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">تحميل</button>
                  </div>
                  {lifecycleEvents.map((ev) => (
                    <div key={ev.id} className="rounded-lg border border-line px-3 py-2 text-xs">
                      <div className="font-bold">{ev.eventType} • {ev.eventDate}</div>
                      <div className="text-muted">{ev.fromValue || '—'} → {ev.toValue || '—'}</div>
                      {ev.notes && <div className="text-muted">{ev.notes}</div>}
                    </div>
                  ))}
                </div>
                <div className={cardCls}>
                  <h3 className="text-sm font-black">إضافة حدث</h3>
                  <select value={lifecycleForm.eventType} onChange={(e) => setLifecycleForm((p) => ({ ...p, eventType: e.target.value }))} className={inputCls}>
                    {['HIRE', 'ONBOARDING', 'PROBATION_REVIEW', 'PROMOTION', 'TRANSFER', 'SALARY_CHANGE', 'TERMINATION', 'OFFBOARDING', 'FINAL_SETTLEMENT'].map((type) => <option key={type} value={type}>{type}</option>)}
                  </select>
                  <input type="date" value={lifecycleForm.eventDate} onChange={(e) => setLifecycleForm((p) => ({ ...p, eventDate: e.target.value }))} className={inputCls} />
                  <input value={lifecycleForm.fromValue} onChange={(e) => setLifecycleForm((p) => ({ ...p, fromValue: e.target.value }))} placeholder="من (اختياري)" className={inputCls} />
                  <input value={lifecycleForm.toValue} onChange={(e) => setLifecycleForm((p) => ({ ...p, toValue: e.target.value }))} placeholder="إلى (اختياري)" className={inputCls} />
                  <textarea value={lifecycleForm.notes} onChange={(e) => setLifecycleForm((p) => ({ ...p, notes: e.target.value }))} placeholder="ملاحظات" className={inputCls} rows={2} />
                  <button onClick={addLifecycle} className={btnCls}>إضافة حدث</button>
                </div>
              </div>
            )}

            {/* ══ التأهيل والتسليم ══ */}
            {activeTab === 'onboarding' && canTab('onboarding') && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="text-sm font-black">التأهيل (Onboarding)</h3>
                  <div className="flex gap-2">
                    <select value={procedureEmployeeId} onChange={(e) => setProcedureEmployeeId(e.target.value)} className={`${inputCls} flex-1`}>
                      <option value="">— اختر الموظف —</option>
                      {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                    <button onClick={loadProcedures} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">تحميل</button>
                    <button onClick={createOnboarding} className="rounded-lg bg-success px-3 py-2 text-xs font-bold text-white">إنشاء قائمة</button>
                  </div>
                  {onboardingTasks.map((task) => (
                    <div key={task.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-xs">
                      <span className={task.status === 'COMPLETED' ? 'line-through text-muted' : 'font-bold'}>{task.taskName}</span>
                      {task.status !== 'COMPLETED' && (
                        <button onClick={async () => { try { await routedOrg.completeOnboardingTask(task.id); loadProcedures(); } catch (e: any) { setError(e?.message); } }} className="text-success font-bold">إكمال</button>
                      )}
                    </div>
                  ))}
                </div>
                <div className={cardCls}>
                  <h3 className="text-sm font-black">إخلاء طرف (Offboarding)</h3>
                  <p className="text-xs text-muted">إنشاء طلب اعتماد إخلاء طرف (يتطلب موافقة).</p>
                  <button onClick={requestOffboarding} className="w-full rounded-lg bg-danger px-4 py-2.5 text-xs font-bold text-white">طلب إخلاء طرف</button>
                  <button onClick={finalizeOffboarding} className="w-full rounded-lg border border-danger-border px-4 py-2.5 text-xs font-bold text-danger">إنهاء الخدمة</button>
                </div>
              </div>
            )}

            {/* ══ العهد ══ */}
            {activeTab === 'custody' && canTab('custody') && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="text-sm font-black">العهد</h3>
                  <div className="flex gap-2">
                    <select value={procedureEmployeeId} onChange={(e) => setProcedureEmployeeId(e.target.value)} className={`${inputCls} flex-1`}>
                      <option value="">— اختر الموظف —</option>
                      {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                    <button onClick={loadProcedures} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">تحميل</button>
                  </div>
                  {custodyItems.map((item) => (
                    <div key={item.id} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-xs">
                      <span className="font-bold">{item.itemName} ({item.status})</span>
                      {item.status === 'ASSIGNED' && (
                        <button onClick={async () => { try { await routedOrg.returnCustodyItem(item.id, 'RETURNED'); loadProcedures(); } catch (e: any) { setError(e?.message); } }} className="text-success font-bold">إرجاع</button>
                      )}
                    </div>
                  ))}
                </div>
                <div className={cardCls}>
                  <h3 className="text-sm font-black">إسناد عهدة</h3>
                  <input value={custodyForm.itemName} onChange={(e) => setCustodyForm((p) => ({ ...p, itemName: e.target.value }))} placeholder="اسم العنصر" className={inputCls} />
                  <input value={custodyForm.itemType} onChange={(e) => setCustodyForm((p) => ({ ...p, itemType: e.target.value }))} placeholder="النوع" className={inputCls} />
                  <input value={custodyForm.serialNumber} onChange={(e) => setCustodyForm((p) => ({ ...p, serialNumber: e.target.value }))} placeholder="الرقم التسلسلي" className={inputCls} />
                  <textarea value={custodyForm.notes} onChange={(e) => setCustodyForm((p) => ({ ...p, notes: e.target.value }))} placeholder="ملاحظات" className={inputCls} rows={2} />
                  <button onClick={addCustody} className={btnCls}>إسناد</button>
                </div>
              </div>
            )}

            {/* ══ تقييم الاختبار ══ */}
            {activeTab === 'probation' && canTab('probation') && (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className={cardCls}>
                  <h3 className="text-sm font-black">تقييم فترة الاختبار</h3>
                  <div className="flex gap-2">
                    <select value={procedureEmployeeId} onChange={(e) => setProcedureEmployeeId(e.target.value)} className={`${inputCls} flex-1`}>
                      <option value="">— اختر الموظف —</option>
                      {employeeOptions.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                    </select>
                    <button onClick={loadProcedures} className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">تحميل</button>
                  </div>
                  {probationReviews.map((review) => (
                    <div key={review.id} className="rounded-lg border border-line px-3 py-2 text-xs">
                      <div className="font-bold">{review.reviewDate} • {review.rating} • {review.score}</div>
                      <div className="text-muted">{review.recommendation}</div>
                    </div>
                  ))}
                </div>
                <div className={cardCls}>
                  <h3 className="text-sm font-black">إضافة تقييم</h3>
                  <input type="date" value={probationForm.reviewDate} onChange={(e) => setProbationForm((p) => ({ ...p, reviewDate: e.target.value }))} className={inputCls} />
                  <input type="number" value={probationForm.score} onChange={(e) => setProbationForm((p) => ({ ...p, score: e.target.value }))} placeholder="الدرجة" className={inputCls} />
                  <select value={probationForm.rating} onChange={(e) => setProbationForm((p) => ({ ...p, rating: e.target.value }))} className={inputCls}>
                    {['EXCELLENT', 'GOOD', 'SATISFACTORY', 'NEEDS_IMPROVEMENT', 'UNSATISFACTORY'].map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <select value={probationForm.recommendation} onChange={(e) => setProbationForm((p) => ({ ...p, recommendation: e.target.value }))} className={inputCls}>
                    {['CONTINUE', 'EXTEND_PROBATION', 'CONFIRM', 'TERMINATE'].map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <textarea value={probationForm.notes} onChange={(e) => setProbationForm((p) => ({ ...p, notes: e.target.value }))} placeholder="ملاحظات" className={inputCls} rows={2} />
                  <button onClick={addProbation} className={btnCls}>إضافة تقييم</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
