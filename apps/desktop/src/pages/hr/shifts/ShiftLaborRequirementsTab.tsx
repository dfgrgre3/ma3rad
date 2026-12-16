import React, { useEffect, useState } from 'react';
import { createRoutedShiftManagement } from '../../../services/domains/hr/hrLanOps';
import { Plus, Calculator, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { DatabaseManager } from '../../../database/databaseManager';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';

const db = DatabaseManager.getInstance();
const routedShifts = createRoutedShiftManagement();
const branchAccess = new BranchAccessService();
import {
  getShiftTemplates,
  getLaborRequirements,
  saveLaborRequirement,
  calculateLaborShortage,
  type ShiftTemplate,
  type ShiftLaborRequirement,
  type ProductionLaborReadiness,
} from '../../../services/domains/hr/ShiftManagementService';

export const ShiftLaborRequirementsTab: React.FC = () => {
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [requirements, setRequirements] = useState<ShiftLaborRequirement[]>([]);
  const [workCenterId, setWorkCenterId] = useState('line-1');
  const [workCenterName, setWorkCenterName] = useState('خط الإنتاج رقم 1');
  const [shiftId, setShiftId] = useState('');
  const [workDate, setWorkDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [jobRole, setJobRole] = useState('مشغل ماكينة');
  const [requiredCount, setRequiredCount] = useState(3);
  const [readiness, setReadiness] = useState<ProductionLaborReadiness | null>(null);

  const load = () => {
    const t = getShiftTemplates(db, branchAccess).filter((s) => s.status !== 'inactive');
    setTemplates(t);
    if (t.length > 0 && !shiftId) {
      setShiftId(t[0].id);
    }
    setRequirements(getLaborRequirements(db, branchAccess, workCenterId, shiftId || undefined));
  };

  useEffect(() => {
    load();
  }, [workCenterId, shiftId]);

  const handleAddRequirement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftId || !jobRole.trim()) return;
    await routedShifts.saveLaborRequirement({
      workCenterId,
      workCenterName,
      shiftId,
      jobRole,
      requiredCount,
      requiredSkills: [],
    });
    load();
  };

  const handleCalculateShortage = () => {
    if (!shiftId) return;
    setReadiness(calculateLaborShortage(db, branchAccess, workCenterId, shiftId, workDate));
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleAddRequirement} className="p-4 bg-white rounded-xl border border-line grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1">خط الإنتاج</label>
          <input
            type="text"
            value={workCenterName}
            onChange={(e) => {
              setWorkCenterName(e.target.value);
              setWorkCenterId(e.target.value.trim().toLowerCase().replace(/\s+/g, '-') || 'line-1');
            }}
            className="w-full px-3 py-2 border border-line rounded-lg text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1">الوردية</label>
          <select value={shiftId} onChange={(e) => setShiftId(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg text-sm">
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.code ? `${t.code} - ${t.name}` : t.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1">الوظيفة المطلوبة</label>
          <input
            type="text"
            value={jobRole}
            onChange={(e) => setJobRole(e.target.value)}
            className="w-full px-3 py-2 border border-line rounded-lg text-sm"
            placeholder="مشغل ماكينة"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1">العدد المطلوب</label>
          <input
            type="number"
            min={1}
            value={requiredCount}
            onChange={(e) => setRequiredCount(Number(e.target.value))}
            className="w-full px-3 py-2 border border-line rounded-lg text-sm"
          />
        </div>
        <button type="submit" className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary">
          <Plus className="w-4 h-4" />
          تحديد احتياج
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3 bg-white p-3 rounded-xl border border-line">
        <div className="flex items-center gap-3">
          <label className="text-sm text-ink-secondary">تاريخ الفحص:</label>
          <input type="date" value={workDate} onChange={(e) => setWorkDate(e.target.value)} className="px-3 py-1.5 border border-line rounded-lg text-sm" />
        </div>
        <button
          type="button"
          onClick={handleCalculateShortage}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-success text-white text-sm font-medium hover:bg-success"
        >
          <Calculator className="w-4 h-4" />
          حساب العجز واقتراح بدلاء
        </button>
      </div>

      {readiness && (
        <div className={`p-4 rounded-xl border ${readiness.ready ? 'bg-success-soft border-success-border' : 'bg-warning-soft border-warning-border'}`}>
          <div className="flex items-center gap-2 font-semibold text-sm mb-2">
            {readiness.ready ? (
              <>
                <CheckCircle2 className="w-5 h-5 text-success" />
                <span className="text-success">الخط جاهز للتشغيل — جميع احتياجات العمالة مغطاة.</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-5 h-5 text-warning" />
                <span className="text-warning">
                  يوجد عجز في العمالة بمقدار {readiness.totalShortage} عامل (المتاح {readiness.totalAvailable} من أصل {readiness.totalRequired}).
                </span>
              </>
            )}
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-line overflow-x-auto">
        <table className="w-full text-sm text-right">
          <thead className="bg-surface-muted text-ink-secondary border-b border-line">
            <tr>
              <th className="px-4 py-3">الوظيفة</th>
              <th className="px-4 py-3">العدد المطلوب</th>
              <th className="px-4 py-3">العدد المجدول</th>
              <th className="px-4 py-3">المتاح فعلياً</th>
              <th className="px-4 py-3">العجز</th>
              <th className="px-4 py-3">الموظفون البدلاء المؤهلون</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(readiness ? readiness.details : requirements.map((r) => ({
              requirementId: r.id,
              jobRole: r.jobRole,
              requiredCount: r.requiredCount,
              scheduledCount: 0,
              availableCount: 0,
              shortage: r.requiredCount,
              eligibleSubstitutes: [],
            }))).map((row) => (
              <tr key={row.requirementId} className="hover:bg-surface-muted">
                <td className="px-4 py-3 font-medium text-ink">{row.jobRole}</td>
                <td className="px-4 py-3">{row.requiredCount}</td>
                <td className="px-4 py-3">{row.scheduledCount}</td>
                <td className="px-4 py-3">{row.availableCount}</td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${row.shortage > 0 ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>
                    {row.shortage}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs text-ink-secondary">
                  {row.eligibleSubstitutes.length > 0
                    ? row.eligibleSubstitutes.map((s) => s.name).join('، ')
                    : 'لا يوجد بدلاء متاحون'}
                </td>
              </tr>
            ))}
            {requirements.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-muted">
                  لم يتم تحديد احتياجات عمالة لهذا الخط والوردية بعد.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
