import { moduleLazy } from '../modules/moduleLazy';

export const InventoryValuationPage = moduleLazy('inventory', () => import('../pages/inventory/inventory-valuation/InventoryValuationPage').then(m => ({ default: m.InventoryValuationPage })));

export const InventoryAdjustmentsPage = moduleLazy('inventory', () => import('../pages/inventory/inventory-adjustments/InventoryAdjustmentsPage').then(m => ({ default: m.InventoryAdjustmentsPage })));

export const StockReservationsPage = moduleLazy('inventory', () => import('../pages/inventory/stock-reservations/StockReservationsPage').then(m => ({ default: m.StockReservationsPage })));

export const ReorderPlanningPage = moduleLazy('inventory', () => import('../pages/inventory/reorder-planning/ReorderPlanningPage').then(m => ({ default: m.ReorderPlanningPage })));

export const WarehouseLocationsPage = moduleLazy('inventory', () => import('../pages/inventory/warehouse-locations/WarehouseLocationsPage').then(m => ({ default: m.WarehouseLocationsPage })));

export const DamageQuarantinePage = moduleLazy('inventory', () => import('../pages/inventory/damage-quarantine/DamageQuarantinePage').then(m => ({ default: m.DamageQuarantinePage })));

export const InventoryReconciliationPage = moduleLazy('inventory', () => import('../pages/inventory/inventory-reconciliation/InventoryReconciliationPage').then(m => ({ default: m.InventoryReconciliationPage })));

// Operations, Branches & Warehouses
export const BranchesPage = moduleLazy('operations', () => import('../pages/operations/branches/BranchesPage').then(m => ({ default: m.BranchesPage })));

export const FactoriesPage = moduleLazy('operations', () => import('../pages/operations/factories/FactoriesPage').then(m => ({ default: m.FactoriesPage })));

export const FactoryCommandCenterPage = moduleLazy('operations', () => import('../pages/operations/factories/FactoryCommandCenterPage').then(m => ({ default: m.FactoryCommandCenterPage })));

export const PlantProfilePage = moduleLazy('operations', () => import('../pages/operations/factories/PlantProfilePage').then(m => ({ default: m.PlantProfilePage })));

export const WarehousesPage = moduleLazy('operations', () => import('../pages/operations/warehouses/WarehousesPage').then(m => ({ default: m.WarehousesPage })));

export const FleetDashboardPage = moduleLazy('operations', () => import('../pages/operations/fleet-dashboard/FleetDashboardPage').then(m => ({ default: m.FleetDashboardPage })));

export const FacilityManagementPage = moduleLazy('operations', () => import('../pages/operations/facility-management/FacilityManagementPage').then(m => ({ default: m.FacilityManagementPage })));

export const DeliveriesPage = moduleLazy('operations', () => import('../pages/operations/deliveries/DeliveriesPage').then(m => ({ default: m.DeliveriesPage })));

export const DeliveryDetailPage = moduleLazy('operations', () => import('../pages/operations/deliveries/DeliveryDetailPage').then(m => ({ default: m.DeliveryDetailPage })));

export const DriversPage = moduleLazy('operations', () => import('../pages/operations/drivers/DriversPage').then(m => ({ default: m.DriversPage })));

export const VehiclesPage = moduleLazy('operations', () => import('../pages/operations/vehicles/VehiclesPage').then(m => ({ default: m.VehiclesPage })));

export const EmployeesPage = moduleLazy('hr', () => import('../pages/operations/employees/EmployeesPage').then(m => ({ default: m.EmployeesPage })));

export const AttendancePage = moduleLazy('hr', () => import('../pages/operations/attendance/AttendancePage').then(m => ({ default: m.AttendancePage })));

export const PayrollPage = moduleLazy('hr', () => import('../pages/operations/payroll/PayrollPage').then(m => ({ default: m.PayrollPage })));

export const CommissionsPage = moduleLazy('hr', () => import('../pages/hr/commissions/CommissionsPage').then(m => ({ default: m.CommissionsPage })));

export const LeavePage = moduleLazy('hr', () => import('../pages/hr/leave/LeavePage').then(m => ({ default: m.LeavePage })));

export const PermissionsMissionsPage = moduleLazy('hr', () => import('../pages/hr/permissions-missions/PermissionsMissionsPage').then(m => ({ default: m.PermissionsMissionsPage })));

export const OvertimePage = moduleLazy('hr', () => import('../pages/hr/overtime/OvertimePage').then(m => ({ default: m.OvertimePage })));

export const EmployeeContractsPage = moduleLazy('hr', () => import('../pages/hr/employee-contracts/EmployeeContractsPage').then(m => ({ default: m.EmployeeContractsPage })));

export const EmployeeDocumentsPage = moduleLazy('hr', () => import('../pages/hr/employee-documents/EmployeeDocumentsPage').then(m => ({ default: m.EmployeeDocumentsPage })));

export const RecruitmentPage = moduleLazy('hr', () => import('../pages/hr/recruitment/RecruitmentPage').then(m => ({ default: m.RecruitmentPage })));

export const ManufacturingPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/ManufacturingPage').then(m => ({ default: m.ManufacturingPage })));
export const ManufacturingOrdersPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingOrdersPage').then(m => ({ default: m.ManufacturingOrdersPage })));

export const SchedulingBoardPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/scheduling/SchedulingBoardPage').then(m => ({ default: m.SchedulingBoardPage })));

export const SubcontractingPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/subcontracting/SubcontractingPage').then(m => ({ default: m.SubcontractingPage })));
export const InterplantPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/interplant/InterplantPage').then(m => ({ default: m.InterplantPage })));
export const BatchAssemblyPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/batch-assembly/BatchAssemblyPage').then(m => ({ default: m.BatchAssemblyPage })));

export const EngineeringChangePage = moduleLazy('manufacturing', () => import('../pages/manufacturing/engineering/EngineeringChangePage').then(m => ({ default: m.EngineeringChangePage })));
export const ManufacturingFloorPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingFloorPage').then(m => ({ default: m.ManufacturingFloorPage })));
export const ManufacturingShopFloorPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingShopFloorPage').then(m => ({ default: m.ManufacturingShopFloorPage })));
export const ManufacturingLinesMonitorPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingLinesMonitorPage').then(m => ({ default: m.ManufacturingLinesMonitorPage })));
export const FactoryMonitorPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/FactoryMonitorPage').then(m => ({ default: m.FactoryMonitorPage })));
export const ManufacturingSalesCandidatesPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingSalesCandidatesPage').then(m => ({ default: m.ManufacturingSalesCandidatesPage })));
export const ManufacturingDemandForecastPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingDemandForecastPage').then(m => ({ default: m.ManufacturingDemandForecastPage })));
export const ManufacturingMrpPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingMrpPage').then(m => ({ default: m.ManufacturingMrpPage })));
export const ManufacturingSchedulePage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingSchedulePage').then(m => ({ default: m.ManufacturingSchedulePage })));
export const ManufacturingConsumptionPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingConsumptionPage').then(m => ({ default: m.ManufacturingConsumptionPage })));
export const ManufacturingReceiptsPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingReceiptsPage').then(m => ({ default: m.ManufacturingReceiptsPage })));
export const ManufacturingCloseReviewPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingCloseReviewPage').then(m => ({ default: m.ManufacturingCloseReviewPage })));
export const ManufacturingWorkInstructionsPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingWorkInstructionsPage').then(m => ({ default: m.ManufacturingWorkInstructionsPage })));
export const ManufacturingDowntimePage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingDowntimePage').then(m => ({ default: m.ManufacturingDowntimePage })));
export const ManufacturingWorkCentersPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingWorkCentersPage').then(m => ({ default: m.ManufacturingWorkCentersPage })));
export const ManufacturingMachinesPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingMachinesPage').then(m => ({ default: m.ManufacturingMachinesPage })));
export const ManufacturingBomsPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingBomsPage').then(m => ({ default: m.ManufacturingBomsPage })));
export const ManufacturingTraceabilityPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingTraceabilityPage').then(m => ({ default: m.ManufacturingTraceabilityPage })));
export const ManufacturingQualityPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingQualityPage').then(m => ({ default: m.ManufacturingQualityPage })));
export const ManufacturingScrapReworkPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingScrapReworkPage').then(m => ({ default: m.ManufacturingScrapReworkPage })));
export const ManufacturingMaintenancePage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingMaintenancePage').then(m => ({ default: m.ManufacturingMaintenancePage })));
export const ManufacturingHsePage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingHsePage').then(m => ({ default: m.ManufacturingHsePage })));
export const ManufacturingCostingPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/pages/ManufacturingCostingPage').then(m => ({ default: m.ManufacturingCostingPage })));
export const ShopFloorPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/ShopFloorPage').then(m => ({ default: m.ShopFloorPage })));
export const ProductionOrderDetailPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/manufacturing/ProductionOrderDetailPage').then(m => ({ default: m.ProductionOrderDetailPage })));
export const RoutingPage = moduleLazy('manufacturing', () => import('../pages/manufacturing/routing/RoutingPage').then(m => ({ default: m.RoutingPage })));

export const HrDashboardPage = moduleLazy('hr', () => import('../pages/hr/hr-dashboard/HrDashboardPage').then(m => ({ default: m.HrDashboardPage })));

export const HrOrganizationPage = moduleLazy('hr', () => import('../pages/hr/organization/HrOrganizationPage').then(m => ({ default: m.HrOrganizationPage })));

export const PerformancePage = moduleLazy('hr', () => import('../pages/hr/performance/PerformancePage').then(m => ({ default: m.PerformancePage })));

export const TrainingPage = moduleLazy('hr', () => import('../pages/hr/training/TrainingPage').then(m => ({ default: m.TrainingPage })));

export const HrDisciplinePage = moduleLazy('hr', () => import('../pages/hr/discipline/HrDisciplinePage').then(m => ({ default: m.HrDisciplinePage })));
export const HrIncentivesPage = moduleLazy('hr', () => import('../pages/hr/incentives/HrIncentivesPage').then(m => ({ default: m.HrIncentivesPage })));
export const HrHsePage = moduleLazy('hr', () => import('../pages/hr/hse/HrHsePage').then(m => ({ default: m.HrHsePage })));
export const HrComplaintsPage = moduleLazy('hr', () => import('../pages/hr/complaints/HrComplaintsPage').then(m => ({ default: m.HrComplaintsPage })));
export const HrMovementsPage = moduleLazy('hr', () => import('../pages/hr/movements/HrMovementsPage').then(m => ({ default: m.HrMovementsPage })));
export const HrReportsPage = moduleLazy('hr', () => import('../pages/hr/reports/HrReportsPage').then(m => ({ default: m.HrReportsPage })));

export const HrBenefitsPage = moduleLazy('hr', () => import('../pages/hr/benefits/HrBenefitsPage').then(m => ({ default: m.HrBenefitsPage })));
export const AdvancesLoansPage = moduleLazy('hr', () => import('../pages/hr/advances-loans/AdvancesLoansPage').then(m => ({ default: m.AdvancesLoansPage })));
export const HrSelfServicePage = moduleLazy('hr', () => import('../pages/hr/self-service/HrSelfServicePage').then(m => ({ default: m.HrSelfServicePage })));
export const WorkforcePlanningPage = moduleLazy('hr', () => import('../pages/hr/workforce-planning/WorkforcePlanningPage').then(m => ({ default: m.WorkforcePlanningPage })));
export const ShiftManagementPage = moduleLazy('hr', () => import('../pages/hr/shifts/ShiftManagementPage').then(m => ({ default: m.ShiftManagementPage })));
export const EmployeeClearancePage = moduleLazy('hr', () => import('../pages/hr/clearance/EmployeeClearancePage').then(m => ({ default: m.EmployeeClearancePage })));
export const EmployeeOnboardingPage = moduleLazy('hr', () => import('../pages/hr/onboarding/EmployeeOnboardingPage').then(m => ({ default: m.EmployeeOnboardingPage })));
export const PayrollSocialInsurancePage = moduleLazy('hr', () => import('../pages/hr/social-insurance/PayrollSocialInsurancePage').then(m => ({ default: m.PayrollSocialInsurancePage })));
export const AttendanceDevicesPage = moduleLazy('hr', () => import('../pages/hr/attendance-devices/AttendanceDevicesPage').then(m => ({ default: m.AttendanceDevicesPage })));
export const PayslipsPage = moduleLazy('hr', () => import('../pages/hr/payslips/PayslipsPage').then(m => ({ default: m.PayslipsPage })));
export const PayrollCalendarPage = moduleLazy('hr', () => import('../pages/hr/payroll-calendar/PayrollCalendarPage').then(m => ({ default: m.PayrollCalendarPage })));

// CRM & Customers
export const CustomersView = moduleLazy('customers', () => import('../components/customers/CustomersView').then(m => ({ default: m.CustomersView })));

export const CRMHubPage = moduleLazy('customers', () => import('../pages/crm/crm-hub/CRMHubPage').then(m => ({ default: m.CRMHubPage })));

export const CustomerDetailPage = moduleLazy('customers', () => import('../pages/customers/customer-detail/CustomerDetailPage').then(m => ({ default: m.CustomerDetailPage })));

export const PartnersPage = moduleLazy('finance', () => import('../pages/customers/partners/PartnersPage').then(m => ({ default: m.PartnersPage })));

export const CustomerImportedProductsPage = moduleLazy('customers', () => import('../pages/customers/customer-imported-products/CustomerImportedProductsPage').then(m => ({ default: m.CustomerImportedProductsPage })));

export const ReadyDeliveriesPage = moduleLazy('customers', () => import('../pages/customers/ready-deliveries/ReadyDeliveriesPage').then(m => ({ default: m.ReadyDeliveriesPage })));

export const CrmDashboardPage = moduleLazy('customers', () => import('../pages/crm/crm-dashboard/CrmDashboardPage').then(m => ({ default: m.CrmDashboardPage })));

export const LeadsPage = moduleLazy('customers', () => import('../pages/crm/leads/LeadsPage').then(m => ({ default: m.LeadsPage })));

export const PipelinePage = moduleLazy('customers', () => import('../pages/crm/pipeline/PipelinePage').then(m => ({ default: m.PipelinePage })));

export const CrmActivitiesPage = moduleLazy('customers', () => import('../pages/crm/crm-activities/CrmActivitiesPage').then(m => ({ default: m.CrmActivitiesPage })));

export const CampaignsPage = moduleLazy('customers', () => import('../pages/crm/campaigns/CampaignsPage').then(m => ({ default: m.CampaignsPage })));
