import React, { useEffect, useState } from 'react';
import { createRoutedShiftManagement } from '../../../services/domains/hr/hrLanOps';
import { Plus, Copy, CheckCircle, PauseCircle, Edit2, Clock } from 'lucide-react';
import { DatabaseManager } from '../../../database/databaseManager';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';

const db = DatabaseManager.getInstance();
const routedShifts = createRoutedShiftManagement();
const branchAccess = new BranchAccessService();
import {
  getShiftTemplates,
  saveShiftTemplate,
  duplicateShiftTemplate,
  updateShiftTemplateStatus,
  calculateShiftHours,
  type ShiftTemplate,
  type ShiftType,
} from '../../../services/domains/hr/ShiftManagementService';

const SHIFT_TYPE_LABELS: Record<ShiftType, string> = {
  morning: 'صباحية',
  evening: 'مسائية',
  night: 'ليلية',
  admin: 'إدارية',
};

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  draft: { label: 'مسودة', cls: 'bg-warning-soft text-warning' },
  approved: { label: 'معتمد', cls: 'bg-success-soft text-success' },
  inactive: { label: 'موقوف', cls: 'bg-surface-muted text-ink-secondary' },
};

export const ShiftDefinitionsTab: React.FC = () => {
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [editing, setEditing] = useState<Partial<ShiftTemplate> | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    try {
      setTemplates(getShiftTemplates(db, branchAccess));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل الورديات.');
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing?.name || !editing.startTime || !editing.endTime) return;
    try {
      setError(null);
      await routedShifts.saveShiftTemplate({
        ...editing,
        name: editing.name,
        startTime: editing.startTime,
        endTime: editing.endTime,
      });
      setEditing(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر حفظ القالب.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-ink">قوالب الورديات (Shift Templates)</h2>
        <button
          type="button"
          onClick={() =>
            setEditing({
              code: '',
              name: '',
              shiftType: 'morning',
              startTime: '07:00',
              endTime: '15:00',
              crossesMidnight: false,
              breakMinutes: 30,
              graceMinutes: 15,
              earlyCheckinMinutes: 15,
              earlyLeavePenaltyMinutes: 15,
              holidayPolicy: 'paid_off',
              status: 'draft',
            })
          }
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary"
        >
          <Plus className="w-4 h-4" />
          إضافة وردية
        </button>
      </div>

      {error && <div className="p-3 rounded-lg bg-danger-soft text-danger text-sm">{error}</div>}

      {editing && (
        <form onSubmit={handleSave} className="p-4 bg-white rounded-xl border border-line space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">رمز الوردية (A, B, C...)</label>
              <input
                type="text"
                value={editing.code || ''}
                onChange={(e) => setEditing({ ...editing, code: e.target.value })}
                className="w-full px-3 py-2 border border-line rounded-lg text-sm"
                placeholder="A"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">اسم الوردية</label>
              <input
                type="text"
                required
                value={editing.name || ''}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                className="w-full px-3 py-2 border border-line rounded-lg text-sm"
                placeholder="الوردية الصباحية"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">نوع الوردية</label>
              <select
                value={editing.shiftType || 'morning'}
                onChange={(e) => setEditing({ ...editing, shiftType: e.target.value as ShiftType })}
                className="w-full px-3 py-2 border border-line rounded-lg text-sm"
              >
                <option value="morning">صباحية</option>
                <option value="evening">مسائية</option>
                <option value="night">ليلية</option>
                <option value="admin">إدارية</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">سياسة العطلات الرسمية</label>
              <select
                value={editing.holidayPolicy || 'paid_off'}
                onChange={(e) => setEditing({ ...editing, holidayPolicy: e.target.value })}
                className="w-full px-3 py-2 border border-line rounded-lg text-sm"
              >
                <option value="paid_off">إجازة مدفوعة</option>
                <option value="overtime_2x">عمل بإضافي مضاعف</option>
                <option value="comp_day">يوم بدل راحة</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">البداية</label>
              <input
                type="time"
                required
                value={editing.startTime || '07:00'}
                onChange={(e) => setEditing({ ...editing, startTime: e.target.value })}
                className="w-full px-3 py-2 border border-line rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">النهاية</label>
              <input
                type="time"
                required
                value={editing.endTime || '15:00'}
                onChange={(e) => setEditing({ ...editing, endTime: e.target.value })}
                className="w-full px-3 py-2 border border-line rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">الراحة الداخلية (دقيقة)</label>
              <input
                type="number"
                min={0}
                value={editing.breakMinutes ?? 30}
                onChange={(e) => setEditing({ ...editing, breakMinutes: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-line rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-1">فترة السماح للتأخير (دقيقة)</label>
              <input
                type="number"
                min={0}
                value={editing.graceMinutes ?? 15}
                onChange={(e) => setEditing({ ...editing, graceMinutes: Number(e.target.value) })}
                className="w-full px-3 py-2 border border-line rounded-lg text-sm"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-sm text-ink-secondary">
            <label className="inline-flex items-center gap-2">
              <input
                type="checkbox"
                checked={Boolean(editing.crossesMidnight)}
                onChange={(e) => setEditing({ ...editing, crossesMidnight: e.target.checked })}
              />
              تنتهي في اليوم التالي (وردية ليلية)
            </label>
            <span className="inline-flex items-center gap-1 text-primary font-medium">
              <Clock className="w-4 h-4" />
              الساعات المقررة:{' '}
              {calculateShiftHours(
                editing.startTime || '07:00',
                editing.endTime || '15:00',
                Boolean(editing.crossesMidnight),
                editing.breakMinutes ?? 0
              )}{' '}
              ساعة
            </span>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2 rounded-lg border border-line text-sm text-ink-secondary"
            >
              إلغاء
            </button>
            <button type="submit" className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-medium">
              حفظ القالب
            </button>
          </div>
        </form>
      )}

      <div className="bg-white rounded-xl border border-line overflow-x-auto">
        <table className="w-full text-sm text-right">
          <thead className="bg-surface-muted text-ink-secondary border-b border-line">
            <tr>
              <th className="px-4 py-3">الوردية</th>
              <th className="px-4 py-3">البداية</th>
              <th className="px-4 py-3">النهاية</th>
              <th className="px-4 py-3">نوعها</th>
              <th className="px-4 py-3">الساعات المقررة</th>
              <th className="px-4 py-3">الراحة / السماح</th>
              <th className="px-4 py-3">الحالة</th>
              <th className="px-4 py-3">الإجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {templates.map((t) => {
              const st = STATUS_LABELS[t.status] || STATUS_LABELS.approved;
              return (
                <tr key={t.id} className="hover:bg-surface-muted">
                  <td className="px-4 py-3 font-medium text-ink">
                    {t.code ? `${t.code} - ${t.name}` : t.name}
                  </td>
                  <td className="px-4 py-3">{t.startTime}</td>
                  <td className="px-4 py-3">
                    {t.endTime} {t.crossesMidnight && <span className="text-xs text-primary">(+1 يوم)</span>}
                  </td>
                  <td className="px-4 py-3">{SHIFT_TYPE_LABELS[t.shiftType] || t.shiftType}</td>
                  <td className="px-4 py-3">{t.scheduledHours} س</td>
                  <td className="px-4 py-3">
                    {t.breakMinutes} د / {t.graceMinutes} د
                  </td>
                  <td className="px-4 py-3">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${st.cls}`}>{st.label}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        title="تعديل وردية"
                        onClick={() => setEditing(t)}
                        className="p-1.5 rounded hover:bg-surface-muted text-ink-secondary"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="تكرار قالب"
                        onClick={async () => {
                          await routedShifts.duplicateShiftTemplate(t.id);
                          load();
                        }}
                        className="p-1.5 rounded hover:bg-surface-muted text-ink-secondary"
                      >
                        <Copy className="w-4 h-4" />
                      </button>
                      {t.status !== 'approved' && (
                        <button
                          type="button"
                          title="اعتماد"
                          onClick={async () => {
                            await routedShifts.updateShiftTemplateStatus(t.id, 'approved');
                            load();
                          }}
                          className="p-1.5 rounded hover:bg-success-soft text-success"
                        >
                          <CheckCircle className="w-4 h-4" />
                        </button>
                      )}
                      {t.status !== 'inactive' && (
                        <button
                          type="button"
                          title="إيقاف قالب"
                          onClick={async () => {
                            await routedShifts.updateShiftTemplateStatus(t.id, 'inactive');
                            load();
                          }}
                          className="p-1.5 rounded hover:bg-danger-soft text-danger"
                        >
                          <PauseCircle className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {templates.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-muted">
                  لا توجد قوالب ورديات معرفة بعد. اضغط على "إضافة وردية" للبدء.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
