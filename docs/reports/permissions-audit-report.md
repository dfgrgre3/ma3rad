# تدقيق توحيد الصلاحيات — المرحلة 0

تاريخ التوليد: 2026-12-14T13:53:33.297Z

## الملخص

| المقياس | القيمة |
|---|---|
| totalPathsCompared | 298 |
| declaredRoutes | 289 |
| pageViewEntries | 243 |
| routePermissionRules | 227 |
| navItems | 247 |
| granularPermissions | 5701 |
| sectionPermissions | 897 |
| pagesWithTabs | 143 |
| tabbedPagesGuarded | 62 |
| tabbedPagesUnguarded | 81 |
| pathsGuardVsRulesDiverge | 9 |
| pathsNoGuardPermission | 0 |
| pathsNoRouteRule | 3 |
| pathsUncoveredByAnything | 0 |

## المسارات المتضاربة (حارس المسار ≠ قواعد المسار/التبويبات)

- `/hr/attendance-devices` — الحارس: `ui.hr.hr_attendance_devices.view` (legacy: employees.payroll.view) | القاعدة: all=["employees.attendance.manage"] any=[]
- `/reports/designer` — الحارس: `ui.reports.hub.view` (legacy: reports.view) | القاعدة: all=["reports.custom.view"] any=[]
- `/restaurant/alerts` — الحارس: `ui.restaurant.alerts_center.view` (legacy: restaurant.view) | القاعدة: all=[] any=["restaurant.leaks.view","restaurant.reports.view","restaurant.manage"]
- `/restaurant/gift-cards` — الحارس: `ui.restaurant.dashboard.view` (legacy: restaurant.view) | القاعدة: all=[] any=["restaurant.coupons.manage","restaurant.coupons.view","restaurant.manage"]
- `/restaurant/maintenance` — الحارس: `ui.restaurant.restaurant_maintenance.view` (legacy: restaurant.view) | القاعدة: all=[] any=["restaurant.tasks.manage","restaurant.manage"]
- `/restaurant/online-orders` — الحارس: `ui.restaurant.dashboard.view` (legacy: restaurant.view) | القاعدة: all=[] any=["restaurant.delivery.manage"]
- `/restaurant/staff` — الحارس: `ui.restaurant.dashboard.view` (legacy: restaurant.view) | القاعدة: all=[] any=["restaurant.staff.view","restaurant.staff.manage"]
- `/restaurant/supplier-contracts` — الحارس: `ui.restaurant.restaurant_supplier_contracts.view` (legacy: suppliers.view) | القاعدة: all=[] any=["restaurant.purchasing.view","restaurant.manage"]
- `/restaurant/tasks` — الحارس: `ui.restaurant.dashboard.view` (legacy: restaurant.view) | القاعدة: all=[] any=["restaurant.tasks.view","restaurant.tasks.submit","restaurant.tasks.manage"]

## مسارات بلا صلاحية حارس (PAGE_VIEW_PERMISSIONS)


## مسارات بلا قاعدة مسار/تبويب (ROUTE_PERMISSIONS + القوائم)

- `/custom` NO_ROUTE_RULE, NOT_IN_NAV, NOT_A_DECLARED_ROUTE
- `/custom/*` GUARD_VIA_PATTERN_ONLY, NO_ROUTE_RULE, NOT_IN_NAV
- `/professional/time-billing` NO_ROUTE_RULE, NOT_IN_NAV

## صفحات التبويبات

صفحات تحوي تبويبات: 143 — مفلترة بالصلاحيات: 62 — بلا فحص: 81

### تبويبات بلا أي فحص صلاحيات

- `src/pages/admin/admin/AdminSettingsTab.tsx`
- `src/pages/customers/partners/components/PartnersListPanel.tsx`
- `src/pages/customers/partners/PartnersPage.tsx`
- `src/pages/daily/today-purchases/PurchasesTabsBar.tsx`
- `src/pages/finance/fiscal-closing/FiscalClosingPage/PeriodDetailPanel.tsx`
- `src/pages/finance/fiscal-closing/FiscalClosingPage.tsx`
- `src/pages/finance/payables/PayablesPage.tsx`
- `src/pages/finance/treasury/TreasuryPage.tsx`
- `src/pages/hr/advances-loans/AdvancesLoansPage.tsx`
- `src/pages/hr/attendance-devices/AttendanceDevicesPage.tsx`
- `src/pages/hr/benefits/HrBenefitsPage.tsx`
- `src/pages/hr/clearance/EmployeeClearancePage.tsx`
- `src/pages/hr/complaints/HrComplaintsPage.tsx`
- `src/pages/hr/discipline/HrDisciplinePage.tsx`
- `src/pages/hr/hse/HrHsePage.tsx`
- `src/pages/hr/incentives/HrIncentivesPage.tsx`
- `src/pages/hr/leave/components/LeaveBalancesPanel.tsx`
- `src/pages/hr/leave/components/LeaveCalendarTab.tsx`
- `src/pages/hr/leave/components/LeavePoliciesTab.tsx`
- `src/pages/hr/leave/components/LeaveRequestsTab.tsx`
- `src/pages/hr/leave/components/LeaveTabsBar.tsx`
- `src/pages/hr/leave/components/LeaveTypesPanel.tsx`
- `src/pages/hr/organization/HrOrganizationPage.tsx`
- `src/pages/hr/overtime/OvertimePage.tsx`
- `src/pages/hr/performance/PerformancePage.tsx`
- `src/pages/hr/permissions-missions/PermissionsMissionsPage.tsx`
- `src/pages/hr/self-service/HrSelfServicePage.tsx`
- `src/pages/hr/shifts/ShiftManagementPage.tsx`
- `src/pages/hr/social-insurance/PayrollSocialInsurancePage.tsx`
- `src/pages/hr/training/TrainingPage.tsx`
- `src/pages/hr/workforce-planning/WorkforcePlanningPage.tsx`
- `src/pages/intercompany/IntercompanyPage.tsx`
- `src/pages/inventory/stock-transfers/components/StockTransfersTabs.tsx`
- `src/pages/manufacturing/batch-assembly/BatchAssemblyPage.tsx`
- `src/pages/operations/employees/EmployeeFilters.tsx`
- `src/pages/operations/employees/EmployeeFormModal.tsx`
- `src/pages/operations/employees/EmployeeTabs.tsx`
- `src/pages/operations/facility-management/components/FacilityActiveBody.tsx`
- `src/pages/operations/facility-management/components/FacilityFormModal.tsx`
- `src/pages/operations/facility-management/components/FacilityLinkedCosts.tsx`
- `src/pages/operations/facility-management/components/FacilityMachineModal.tsx`
- `src/pages/operations/facility-management/components/FacilityMainPanel.tsx`
- `src/pages/operations/facility-management/components/FacilityScheduleCards.tsx`
- `src/pages/operations/facility-management/components/MachinesBodySection.tsx`
- `src/pages/operations/facility-management/FacilityManagementPage.tsx`
- `src/pages/operations/facility-management/useFacilityManagementPart2.tsx`
- `src/pages/operations/facility-management/useFacilityManagementPart3.tsx`
- `src/pages/operations/logistics/LogisticsHubPage.tsx`
- `src/pages/operations/maintenance/MaintenanceHubPage.tsx`
- `src/pages/operations/maintenance/tabs/LegacyTab.tsx`
- `src/pages/operations/quality/QualityHubPage.tsx`
- `src/pages/operations/shifts/OperationsShiftsPage.tsx`
- `src/pages/platform/components/adminControl/AdminOverviewTab.tsx`
- `src/pages/platform/components/fullControl/FullControlPageHeaderTabs.tsx`
- `src/pages/platform/PlatformFullControlPage.tsx`
- `src/pages/platform/PlatformLicensesPage/LicenseDetailsDrawer.tsx`
- `src/pages/platform/PlatformPlansPage/PlanDetailModal.tsx`
- `src/pages/platform/PlatformSecurityCenterPage/TabsBar.tsx`
- `src/pages/platform/PlatformTenantsPage/TenantDetailContent.tsx`
- `src/pages/platform/PlatformTenantsPage/useRemoteControl.ts`
- `src/pages/platform/PlatformUsersControlPage.tsx`
- `src/pages/purchasing/supplier-detail/SupplierHeader.tsx`
- `src/pages/restaurant/customers/RestaurantCustomersPage.tsx`
- `src/pages/restaurant/intelligence/RestaurantIntelligencePage.tsx`
- `src/pages/restaurant/menu/RestaurantMenuPage.tsx`
- `src/pages/restaurant/menu/RestaurantProductBuilderModal.tsx`
- `src/pages/restaurant/pos/components/PosPendingModal.tsx`
- `src/pages/restaurant/pos/components/PosTableManager.tsx`
- `src/pages/restaurant/reports/RestaurantReportsPage.tsx`
- `src/pages/restaurant/reservations/RestaurantReservationsPage.tsx`
- `src/pages/restaurant/supplier-contracts/RestaurantSupplierContractsPage.tsx`
- `src/pages/sales/reservations/ReservationsToolbar_part01.tsx`
- `src/pages/sales/reservations/ReservationsToolbar_part02.tsx`
- `src/pages/settings/app-configuration/components/AppConfigFieldsTab.tsx`
- `src/pages/settings/app-configuration/components/AppConfigHeader.tsx`
- `src/pages/settings/app-configuration/components/AppConfigHistoryTab.tsx`
- `src/pages/settings/app-configuration/components/AppConfigOverviewTab.tsx`
- `src/pages/settings/app-configuration/components/AppConfigPagesTab.tsx`
- `src/pages/settings/app-configuration/components/AppConfigPoliciesTab.tsx`
- `src/pages/settings/app-configuration/components/AppConfigSectionsTab.tsx`
- `src/pages/settings/app-configuration/components/AppConfigTextsTab.tsx`

### تبويبات مفلترة

- `src/pages/admin/admin/AdminPage.tsx` — permission-checks
- `src/pages/admin/admin/AdminSettingsTab/useAdminSettings.ts` — permission-checks
- `src/pages/admin/sync/SyncStatusPage.tsx` — permission-checks
- `src/pages/admin/sync-conflicts/SyncConflictsPage.tsx` — permission-checks
- `src/pages/ceramics/showroom/CeramicsPage.tsx` — permission-checks
- `src/pages/common/workspace-hub/WorkspaceHub.tsx` — WorkspaceHub + route-rules-only
- `src/pages/crm/crm-hub/CRMHubPage.tsx` — useRouteAccess + WorkspaceHub + route-rules-only
- `src/pages/customers/customer-detail/CustomerDetailPage.tsx` — permission-checks
- `src/pages/daily/today-purchases/TodayPurchasesPage.tsx` — permission-checks
- `src/pages/dashboard/dashboard/DashboardPage.tsx` — permission-checks
- `src/pages/documents/documents/DocumentsPage.tsx` — permission-checks
- `src/pages/finance/budgets-cost-centers/BudgetsCostCentersPage.tsx` — permission-checks
- `src/pages/finance/fiscal-closing/FiscalClosingPage/useFiscalClosing.ts` — permission-checks
- `src/pages/finance/installments/InstallmentsPage.tsx` — permission-checks
- `src/pages/finance/journal-entries/JournalEntriesPage.tsx` — permission-checks
- `src/pages/finance/receivables-hub/ReceivablesHubPage.tsx` — useRouteAccess + route-rules-only
- `src/pages/hr/leave/useLeavePageBase.tsx` — permission-checks
- `src/pages/inventory/inventory-hub/InventoryHubPage.tsx` — useRouteAccess + WorkspaceHub + route-rules-only
- `src/pages/inventory/packaging/PackagingPage.tsx` — permission-checks
- `src/pages/inventory/receiving/WarehouseReceivingPage.tsx` — permission-checks
- `src/pages/inventory/stock-transfers/StockTransfersPage.tsx` — permission-checks
- `src/pages/manufacturing/manufacturing/ManufacturingTabShell.tsx` — permission-checks
- `src/pages/manufacturing/scheduling/SchedulingBoardPage.tsx` — permission-checks
- `src/pages/operations/attendance/AttendancePage.tsx` — permission-checks
- `src/pages/operations/employees/EmployeesPage.tsx` — permission-checks
- `src/pages/operations/facility-management/useFacilityManagementBase.tsx` — permission-checks
- `src/pages/operations/payroll/PayrollPage.tsx` — permission-checks
- `src/pages/operations/shifts/OperationsShiftsPage/useOperationsShifts.ts` — permission-checks
- `src/pages/platform/PlatformActivitySettingsPage.tsx` — platform-rbac
- `src/pages/platform/PlatformAdminControlPage.tsx` — platform-rbac
- `src/pages/platform/PlatformAppConfigurationPage.tsx` — platform-rbac
- `src/pages/platform/PlatformBillingPage.tsx` — platform-rbac
- `src/pages/platform/PlatformBrandingSettingsPage.tsx` — platform-rbac
- `src/pages/platform/PlatformCustomizationSettingsPage.tsx` — platform-rbac
- `src/pages/platform/PlatformIntegrationsPage.tsx` — platform-rbac
- `src/pages/platform/PlatformOperationsSettingsPage.tsx` — platform-rbac
- `src/pages/platform/PlatformPoliciesPage.tsx` — platform-rbac
- `src/pages/platform/PlatformProductPage.tsx` — platform-rbac
- `src/pages/platform/PlatformSecurityCenterPage.tsx` — platform-rbac
- `src/pages/platform/PlatformSettingsPage.tsx` — platform-rbac
- `src/pages/platform/PlatformStaffPage.tsx` — platform-rbac
- `src/pages/products/product-catalog-hub/ProductCatalogHubPage.tsx` — useRouteAccess + WorkspaceHub + route-rules-only
- `src/pages/products/product-detail/ProductDetailHeader.tsx` — permission-checks
- `src/pages/products/product-detail/ProductDetailPage.tsx` — permission-checks
- `src/pages/products/units/UnitsPage.tsx` — permission-checks
- `src/pages/projects/project-detail/ProjectDetailPage.tsx` — permission-checks
- `src/pages/purchasing/purchasing-hub/PurchasingHubPage.tsx` — useRouteAccess + WorkspaceHub + route-rules-only
- `src/pages/purchasing/supplier-detail/SupplierDetailPage.tsx` — permission-checks
- `src/pages/reports/financial-statements/FinancialStatementsPage.tsx` — permission-checks
- `src/pages/reports/purchase-inventory/PurchaseInventoryReportPage.tsx` — permission-checks
- `src/pages/reports/reports-hub/ReportsHubPage.tsx` — permission-checks
- `src/pages/restaurant/delivery/RestaurantDeliveryPage.tsx` — permission-checks
- `src/pages/restaurant/haccp/RestaurantFoodSafetyRecords.tsx` — permission-checks
- `src/pages/restaurant/maintenance/RestaurantEquipmentPanel.tsx` — permission-checks
- `src/pages/restaurant/orders/RestaurantOrdersPage.tsx` — permission-checks
- `src/pages/restaurant/pos/RestaurantPosPage.tsx` — permission-checks
- `src/pages/restaurant/staff/RestaurantStaffPage.tsx` — permission-checks
- `src/pages/restaurant/stock-control/RestaurantStockControlPage.tsx` — permission-checks
- `src/pages/sales/after-sales/AfterSalesPage.tsx` — permission-checks
- `src/pages/sales/reservations/ReservationsDepositPage.tsx` — permission-checks
- `src/pages/sales/sales-hub/SalesHubPage.tsx` — useRouteAccess + WorkspaceHub + route-rules-only
- `src/pages/settings/configuration-studio/ConfigurationStudioPage.tsx` — permission-checks
