import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, CalendarPlus } from 'lucide-react';
import {
  ArrowRightLeft,
  Briefcase,
  CheckSquare,
  Download,
  Edit3,
  Eye,
  FileText,
  LayoutGrid,
  List,
  PauseCircle,
  Printer,
  Square,
  UserX,
} from 'lucide-react';
import { STATUS_LABELS, type Employee } from '../../../types/hr/employeesPage';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { fmtCurrency } from './helpers';
import type { OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';

interface EmployeeDirectoryTabProps {
  employees: Employee[];
  canManageEmployees: boolean;
  onEditEmployee: (emp: Employee) => void;
  onOpenHistory: (empId: string) => void;
  onViewProfile?: (emp: Employee) => void;
  onQuickAction?: (emp: Employee, action: 'TRANSFER' | 'ROLE' | 'SUSPEND' | 'TERMINATE' | 'PRINT_CARD' | 'PRINT_FILE') => void;
  onBulkUpdateShift?: (employeeIds: string[], shiftName: string) => void;
  onBulkExport?: (employeeIds: string[]) => void;
  operationalFields: OperationalFieldDefinition[];
  operationalValuesByRecord: Record<string, Record<string, string>>;
  onSaveOperationalFields: (employeeId: string, values: Record<string, string>) => void;
}

const EMPLOYMENT_TYPE_LABELS: Record<string, string> = {
  FULL_TIME: 'دائم',
  PERMANENT: 'دائم',
  FIXED_TERM: 'محدد المدة',
  PART_TIME: 'دوام جزئي',
  CONTRACT: 'عقد',
  TEMPORARY: 'مؤقت',
  SEASONAL: 'موسمي',
  TRAINING: 'تدريب',
};

export const EmployeeDirectoryTab: React.FC<EmployeeDirectoryTabProps> = ({
  employees,
  canManageEmployees,
  onEditEmployee,
  onOpenHistory,
  onViewProfile,
  onQuickAction,
  onBulkUpdateShift,
  onBulkExport,
}) => {
  const navigate = useNavigate();
  const branchNames = React.useMemo(() => {
    try { return new Map(new BranchAccessService().getSelectableBranches().map((b) => [b.id, b.name])); }
    catch { return new Map<string, string>(); }
  }, []);
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkShift, setBulkShift] = useState('صباحية');

  const allSelected = employees.length > 0 && selectedIds.length === employees.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(employees.map((e) => e.id));
    }
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-3">
      {/* Toolbar: View mode + Bulk actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-bold text-muted">
          إجمالي المعروض: <span className="text-ink">{employees.length}</span> موظف
          {selectedIds.length > 0 && (
            <span className="mr-2 px-2 py-0.5 rounded-full bg-warning/15 text-warning">
              محدد: {selectedIds.length}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 bg-warning/10 border border-warning/30 rounded-xl px-3 py-1.5">
              {canManageEmployees && onBulkUpdateShift && (
                <div className="flex items-center gap-1.5">
                  <select
                    value={bulkShift}
                    onChange={(e) => setBulkShift(e.target.value)}
                    className="bg-surface border border-line rounded-lg px-2 py-1 text-xs font-bold text-ink"
                  >
                    <option value="صباحية">صباحية</option>
                    <option value="مسائية">مسائية</option>
                    <option value="ليلية">ليلية</option>
                    <option value="متغيرة">متغيرة</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      onBulkUpdateShift(selectedIds, bulkShift);
                      setSelectedIds([]);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-warning text-white text-xs font-bold hover:opacity-90"
                  >
                    تحديث الوردية
                  </button>
                </div>
              )}
              {onBulkExport && (
                <button
                  type="button"
                  onClick={() => onBulkExport(selectedIds)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface border border-line text-ink text-xs font-bold hover:bg-surface-muted"
                >
                  <Download className="w-3.5 h-3.5" />
                  تصدير المحددين
                </button>
              )}
            </div>
          )}

          <div className="flex items-center bg-surface-muted border border-line rounded-xl p-1">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                viewMode === 'table' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              جدول
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold transition ${
                viewMode === 'cards' ? 'bg-surface text-ink shadow-sm' : 'text-muted hover:text-ink'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              بطاقات
            </button>
          </div>
        </div>
      </div>

      {viewMode === 'table' ? (
        <div className="bg-surface border border-line rounded-xl overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-surface-muted border-b border-line text-muted font-bold">
              <tr>
                <th className="p-3 w-9">
                  <button type="button" onClick={toggleSelectAll} className="text-ink">
                    {allSelected ? <CheckSquare className="w-4 h-4 text-warning" /> : <Square className="w-4 h-4" />}
                  </button>
                </th>
                <th className="p-3 whitespace-nowrap">رقم الموظف</th>
                <th className="p-3 whitespace-nowrap">الصورة</th>
                <th className="p-3 whitespace-nowrap">الاسم</th>
                <th className="p-3 whitespace-nowrap">المصنع</th>
                <th className="p-3 whitespace-nowrap">الفرع</th>
                <th className="p-3 whitespace-nowrap">الإدارة</th>
                <th className="p-3 whitespace-nowrap">القسم</th>
                <th className="p-3 whitespace-nowrap">الوظيفة</th>
                <th className="p-3 whitespace-nowrap">المدير المباشر</th>
                <th className="p-3 whitespace-nowrap">نوع التعيين</th>
                <th className="p-3 whitespace-nowrap">تاريخ التعيين</th>
                {canManageEmployees && <th className="p-3 whitespace-nowrap">الراتب</th>}
                <th className="p-3 whitespace-nowrap">الحالة</th>
                <th className="p-3 whitespace-nowrap">الوردية</th>
                <th className="p-3 whitespace-nowrap">رقم الهاتف</th>
                <th className="p-3 whitespace-nowrap text-center">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {employees.map((emp) => {
                const st = STATUS_LABELS[emp.status];
                const isSelected = selectedIds.includes(emp.id);
                const initials = emp.name.split(' ').slice(0, 2).map((w) => w[0]).join('');
                return (
                  <tr key={emp.id} className={`hover:bg-surface-muted/60 transition ${isSelected ? 'bg-warning/5' : ''}`}>
                    <td className="p-3">
                      <button type="button" onClick={() => toggleSelectOne(emp.id)}>
                        {isSelected ? <CheckSquare className="w-4 h-4 text-warning" /> : <Square className="w-4 h-4 text-muted" />}
                      </button>
                    </td>
                    <td className="p-3 font-mono font-bold text-ink whitespace-nowrap">{emp.code || '—'}</td>
                    <td className="p-3">
                      {emp.photoUrl ? (
                        <img src={emp.photoUrl} alt={emp.name} className="w-8 h-8 rounded-full object-cover border border-line" />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-warning/15 text-warning font-bold flex items-center justify-center text-[11px]">
                          {initials}
                        </div>
                      )}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onViewProfile ? onViewProfile(emp) : onOpenHistory(emp.id)}
                        className="font-extrabold text-ink hover:text-warning transition text-right"
                      >
                        {emp.name}
                      </button>
                    </td>
                    <td className="p-3 whitespace-nowrap text-muted font-bold">{emp.location}</td>
                    <td className="p-3 whitespace-nowrap text-muted">{(emp.branchId && branchNames.get(emp.branchId)) || '—'}</td>
                    <td className="p-3 whitespace-nowrap text-muted">{emp.departmentName || '—'}</td>
                    <td className="p-3 whitespace-nowrap text-muted">{emp.sectionName || '—'}</td>
                    <td className="p-3 whitespace-nowrap font-bold text-ink">{emp.role}</td>
                    <td className="p-3 whitespace-nowrap text-muted">{emp.managerName || '—'}</td>
                    <td className="p-3 whitespace-nowrap text-muted">
                      {EMPLOYMENT_TYPE_LABELS[emp.contractType || emp.employmentType || 'FULL_TIME'] || 'دائم'}
                    </td>
                    <td className="p-3 whitespace-nowrap font-mono text-muted">{emp.joinedDate}</td>
                    {canManageEmployees && <td className="p-3 whitespace-nowrap font-mono text-ink">{fmtCurrency(emp.baseSalary)}<span className="block text-[10px] text-muted">{emp.salaryType === 'MONTHLY' ? 'شهري' : 'يومي'}</span></td>}
                    <td className="p-3 whitespace-nowrap">
                      <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${st.color}`}>
                        {st.label}
                      </span>
                    </td>
                    <td className="p-3 whitespace-nowrap text-muted">{emp.shiftName || 'صباحية'}</td>
                    <td className="p-3 whitespace-nowrap font-mono text-muted">{emp.phone}</td>
                    <td className="p-3 whitespace-nowrap">
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          title="عرض الملف الكامل"
                          onClick={() => onViewProfile ? onViewProfile(emp) : onOpenHistory(emp.id)}
                          className="p-1.5 rounded-lg bg-surface-muted hover:bg-warning/15 text-ink hover:text-warning transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        {canManageEmployees && (
                          <>
                            <button
                              type="button"
                              title="تعديل"
                              onClick={() => onEditEmployee(emp)}
                              className="p-1.5 rounded-lg bg-surface-muted hover:bg-primary/15 text-ink hover:text-primary transition"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="تسجيل حضور"
                              onClick={() => navigate(`/employees/attendance?employee=${encodeURIComponent(emp.name)}`)}
                              className="p-1.5 rounded-lg bg-surface-muted hover:bg-success/15 text-ink hover:text-success transition"
                            >
                              <Clock className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="تسجيل إجازة"
                              onClick={() => navigate(`/employees/leave?employeeId=${encodeURIComponent(emp.id)}`)}
                              className="p-1.5 rounded-lg bg-surface-muted hover:bg-accent/15 text-ink hover:text-primary transition"
                            >
                              <CalendarPlus className="w-3.5 h-3.5" />
                            </button>
                            {onQuickAction && (
                              <>
                                <button
                                  type="button"
                                  title="نقل"
                                  onClick={() => onQuickAction(emp, 'TRANSFER')}
                                  className="p-1.5 rounded-lg bg-surface-muted hover:bg-warning/15 text-ink hover:text-warning transition"
                                >
                                  <ArrowRightLeft className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="تغيير وظيفة"
                                  onClick={() => onQuickAction(emp, 'ROLE')}
                                  className="p-1.5 rounded-lg bg-surface-muted hover:bg-warning/15 text-ink hover:text-warning transition"
                                >
                                  <Briefcase className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="إيقاف مؤقت"
                                  onClick={() => onQuickAction(emp, 'SUSPEND')}
                                  className="p-1.5 rounded-lg bg-surface-muted hover:bg-danger/15 text-ink hover:text-danger transition"
                                >
                                  <PauseCircle className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  title="إنهاء خدمة"
                                  onClick={() => onQuickAction(emp, 'TERMINATE')}
                                  className="p-1.5 rounded-lg bg-surface-muted hover:bg-danger/15 text-ink hover:text-danger transition"
                                >
                                  <UserX className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </>
                        )}
                        {onQuickAction && (
                          <>
                            <button
                              type="button"
                              title="طباعة البطاقة"
                              onClick={() => onQuickAction(emp, 'PRINT_CARD')}
                              className="p-1.5 rounded-lg bg-surface-muted hover:bg-surface text-ink transition"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="طباعة الملف"
                              onClick={() => onQuickAction(emp, 'PRINT_FILE')}
                              className="p-1.5 rounded-lg bg-surface-muted hover:bg-surface text-ink transition"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {employees.map((emp) => {
            const st = STATUS_LABELS[emp.status];
            return (
              <div
                key={emp.id}
                className="bg-surface border border-line hover:border-line-strong/80 rounded-xl p-5 transition flex flex-col justify-between group relative overflow-hidden"
              >
                <div className="absolute top-0 right-0 left-0 h-1 bg-gradient-to-l from-warning via-warning to-transparent opacity-60" />
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-[11px] px-2.5 py-1 rounded-lg bg-warning/15 text-warning font-bold">
                      {emp.code} · {emp.location}
                    </span>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${st.color}`}>
                      {st.label}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onViewProfile ? onViewProfile(emp) : onOpenHistory(emp.id)}
                    className="font-extrabold text-ink group-hover:text-warning transition mb-1 text-base text-right block"
                  >
                    {emp.name}
                  </button>
                  <div className="text-xs text-muted font-bold mb-3">{emp.role} · {emp.departmentName || 'بدون إدارة'}</div>
                  <div className="text-xs text-muted space-y-1 border-t border-line pt-2.5">
                    <div>الهاتف: {emp.phone}</div>
                    <div>الوردية: {emp.shiftName || 'صباحية'}</div>
                    <div>تاريخ التعيين: {emp.joinedDate}</div>
                  </div>
                </div>
                <div className="mt-4 pt-3 border-t border-line flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onViewProfile ? onViewProfile(emp) : onOpenHistory(emp.id)}
                    className="flex-1 py-2 rounded-lg bg-surface-muted hover:bg-warning/15 text-ink hover:text-warning text-xs font-bold transition"
                  >
                    عرض الملف
                  </button>
                  {canManageEmployees && (
                    <button
                      type="button"
                      onClick={() => onEditEmployee(emp)}
                      className="flex-1 py-2 rounded-lg bg-surface-muted hover:bg-primary/15 text-ink hover:text-primary text-xs font-bold transition"
                    >
                      تعديل
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
