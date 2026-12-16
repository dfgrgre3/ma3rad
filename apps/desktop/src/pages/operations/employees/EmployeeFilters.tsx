import React, { useState } from 'react';
import { Filter, Search, SlidersHorizontal, X } from 'lucide-react';
import { STATUS_LABELS, type EmployeeTab } from '../../../types/hr/employeesPage';

interface EmployeeFiltersProps {
  activeTab: EmployeeTab;
  searchQuery: string;
  selectedLocation: string;
  locations: string[];
  onSearchQueryChange: (value: string) => void;
  onSelectedLocationChange: (value: string) => void;
  // Extended filters
  departments?: string[];
  sections?: string[];
  jobTitles?: string[];
  shifts?: string[];
  selectedDepartment?: string;
  selectedSection?: string;
  selectedJobTitle?: string;
  selectedStatus?: string;
  selectedContractType?: string;
  selectedShift?: string;
  hireDateFrom?: string;
  hireDateTo?: string;
  onDepartmentChange?: (value: string) => void;
  onSectionChange?: (value: string) => void;
  onJobTitleChange?: (value: string) => void;
  onStatusChange?: (value: string) => void;
  onContractTypeChange?: (value: string) => void;
  onShiftChange?: (value: string) => void;
  onHireDateFromChange?: (value: string) => void;
  onHireDateToChange?: (value: string) => void;
  onResetFilters?: () => void;
}

export const EmployeeFilters: React.FC<EmployeeFiltersProps> = ({
  activeTab,
  searchQuery,
  selectedLocation,
  locations,
  onSearchQueryChange,
  onSelectedLocationChange,
  departments = [],
  sections = [],
  jobTitles = [],
  shifts = ['صباحية', 'مسائية', 'ليلية', 'متغيرة'],
  selectedDepartment = 'ALL',
  selectedSection = 'ALL',
  selectedJobTitle = 'ALL',
  selectedStatus = 'ALL',
  selectedContractType = 'ALL',
  selectedShift = 'ALL',
  hireDateFrom = '',
  hireDateTo = '',
  onDepartmentChange,
  onSectionChange,
  onJobTitleChange,
  onStatusChange,
  onContractTypeChange,
  onShiftChange,
  onHireDateFromChange,
  onHireDateToChange,
  onResetFilters,
}) => {
  const [showAdvanced, setShowAdvanced] = useState(false);

  if (activeTab === 'analytics') return null;

  const hasActiveAdvanced =
    selectedDepartment !== 'ALL' ||
    selectedSection !== 'ALL' ||
    selectedJobTitle !== 'ALL' ||
    selectedStatus !== 'ALL' ||
    selectedContractType !== 'ALL' ||
    selectedShift !== 'ALL' ||
    Boolean(hireDateFrom) ||
    Boolean(hireDateTo);

  return (
    <div className="p-4 bg-surface-muted border-b border-line space-y-3">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
          <input
            type="text"
            placeholder="بحث بالاسم، رقم الموظف، الرقم القومي، رقم الهاتف، أو الوظيفة..."
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            className="w-full pl-4 pr-10 py-2.5 bg-surface border border-line rounded-xl text-sm text-ink placeholder-muted focus:outline-none focus:border-warning/50 transition"
          />
        </div>

        <div className="flex items-center gap-2 bg-surface px-3 py-1.5 rounded-xl border border-line">
          <Filter className="w-4 h-4 text-muted" />
          <span className="text-xs text-muted font-bold ml-1">المصنع / الموقع:</span>
          <select
            value={selectedLocation}
            onChange={(e) => onSelectedLocationChange(e.target.value)}
            className="bg-transparent text-xs text-ink font-bold focus:outline-none cursor-pointer"
          >
            <option value="ALL" className="bg-surface text-ink">الكل</option>
            {locations.map((loc) => (
              <option key={loc} value={loc} className="bg-surface text-ink">{loc}</option>
            ))}
          </select>
        </div>

        {activeTab === 'directory' && (
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-bold transition ${
              showAdvanced || hasActiveAdvanced
                ? 'bg-warning/15 border-warning/40 text-warning'
                : 'bg-surface border-line text-ink hover:bg-surface-muted'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
            تصفية متقدمة
            {hasActiveAdvanced && <span className="w-2 h-2 rounded-full bg-warning" />}
          </button>
        )}
      </div>

      {activeTab === 'directory' && showAdvanced && (
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2.5 pt-2 border-t border-line/70">
          <select
            value={selectedDepartment}
            onChange={(e) => onDepartmentChange?.(e.target.value)}
            className="bg-surface border border-line rounded-lg px-2.5 py-2 text-xs font-bold text-ink"
          >
            <option value="ALL">كل الإدارات</option>
            {departments.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>

          <select
            value={selectedSection}
            onChange={(e) => onSectionChange?.(e.target.value)}
            className="bg-surface border border-line rounded-lg px-2.5 py-2 text-xs font-bold text-ink"
          >
            <option value="ALL">كل الأقسام</option>
            {sections.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>

          <select
            value={selectedJobTitle}
            onChange={(e) => onJobTitleChange?.(e.target.value)}
            className="bg-surface border border-line rounded-lg px-2.5 py-2 text-xs font-bold text-ink"
          >
            <option value="ALL">كل الوظائف</option>
            {jobTitles.map((j) => (
              <option key={j} value={j}>{j}</option>
            ))}
          </select>

          <select
            value={selectedStatus}
            onChange={(e) => onStatusChange?.(e.target.value)}
            className="bg-surface border border-line rounded-lg px-2.5 py-2 text-xs font-bold text-ink"
          >
            <option value="ALL">كل الحالات</option>
            {Object.entries(STATUS_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>

          <select
            value={selectedContractType}
            onChange={(e) => onContractTypeChange?.(e.target.value)}
            className="bg-surface border border-line rounded-lg px-2.5 py-2 text-xs font-bold text-ink"
          >
            <option value="ALL">كل أنواع التعاقد</option>
            <option value="PERMANENT">دائم</option>
            <option value="FIXED_TERM">محدد المدة</option>
            <option value="FULL_TIME">دوام كامل</option>
            <option value="PART_TIME">دوام جزئي</option>
            <option value="CONTRACT">عقد</option>
            <option value="TEMPORARY">مؤقت</option>
          </select>

          <select
            value={selectedShift}
            onChange={(e) => onShiftChange?.(e.target.value)}
            className="bg-surface border border-line rounded-lg px-2.5 py-2 text-xs font-bold text-ink"
          >
            <option value="ALL">كل الورديات</option>
            {shifts.map((sh) => (
              <option key={sh} value={sh}>{sh}</option>
            ))}
          </select>

          <input
            type="date"
            value={hireDateFrom}
            onChange={(e) => onHireDateFromChange?.(e.target.value)}
            title="تاريخ التعيين من"
            className="bg-surface border border-line rounded-lg px-2 py-2 text-xs font-bold text-ink"
          />

          <div className="flex items-center gap-1">
            <input
              type="date"
              value={hireDateTo}
              onChange={(e) => onHireDateToChange?.(e.target.value)}
              title="تاريخ التعيين إلى"
              className="w-full bg-surface border border-line rounded-lg px-2 py-2 text-xs font-bold text-ink"
            />
            {hasActiveAdvanced && onResetFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                title="مسح التصفية"
                className="p-2 rounded-lg bg-danger/10 text-danger hover:bg-danger/20 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
