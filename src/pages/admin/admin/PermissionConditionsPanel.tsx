import React, { useCallback, useEffect, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { Save, Trash2 } from 'lucide-react';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import {
  AuthorizationAdminService,
  type PermissionCondition,
} from '../../../services/domains/auth/permissions/authorizationAdminService';

const inputCls =
  'px-3 py-2 bg-surface-muted rounded-xl border border-line text-ink text-xs focus:outline-none focus:ring-2 focus:ring-primary/30';

const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];

interface Props {
  scopeType: 'ROLE' | 'USER';
  scopeId: string;
  permissionCodes: string[];
}

const emptyForm = {
  permissionCode: '',
  allowedStatuses: '',
  blockedStatuses: '',
  days: [] as number[],
  timeFrom: '',
  timeTo: '',
  departmentIds: '',
  onViolation: 'DENY' as 'DENY' | 'REQUIRE_APPROVAL',
  overridePermission: '',
  note: '',
};

const split = (v: string) => v.split(/[,،\s]+/).map((x) => x.trim()).filter(Boolean);

/** شروط السياق: حالة السجل / أيام وساعات العمل أو الوردية / القسم + تجاوز بتفويض. */
export const PermissionConditionsPanel: React.FC<Props> = ({ scopeType, scopeId, permissionCodes }) => {
  const toast = useToast();
  const [rows, setRows] = useState<PermissionCondition[]>([]);
  const [form, setForm] = useState(emptyForm);

  const load = useCallback(() => {
    setRows(scopeId ? AuthorizationAdminService.listConditions(scopeType, scopeId) : []);
  }, [scopeType, scopeId]);

  useEffect(load, [load]);

  const save = async () => {
    try {
      await routeCall('authorizationAdmin.saveCondition', AuthorizationAdminService, 'saveCondition', [{
        permissionCode: form.permissionCode,
        scopeType,
        scopeId,
        allowedStatuses: split(form.allowedStatuses),
        blockedStatuses: split(form.blockedStatuses),
        daysOfWeek: form.days,
        timeFrom: form.timeFrom,
        timeTo: form.timeTo,
        departmentIds: split(form.departmentIds),
        onViolation: form.onViolation,
        overridePermission: form.overridePermission,
        note: form.note,
      }]);
      setForm(emptyForm);
      load();
      toast.success('تم حفظ الشرط.');
    } catch (error: any) {
      toast.error('تعذر حفظ الشرط', error?.message);
    }
  };

  const remove = async (row: PermissionCondition) => {
    try {
      await routeCall('authorizationAdmin.deleteCondition', AuthorizationAdminService, 'deleteCondition', [row.id]);
      load();
      toast.success('تم حذف الشرط.');
    } catch (error: any) {
      toast.error('تعذر الحذف', error?.message);
    }
  };

  const summary = (r: PermissionCondition) => {
    const parts: string[] = [];
    if (r.allowedStatuses.length) parts.push(`حالات مسموحة: ${r.allowedStatuses.join('، ')}`);
    if (r.blockedStatuses.length) parts.push(`حالات محظورة: ${r.blockedStatuses.join('، ')}`);
    if (r.daysOfWeek.length) parts.push(`الأيام: ${r.daysOfWeek.map((d) => DAYS[d]).join('، ')}`);
    if (r.timeFrom) parts.push(`الوقت: ${r.timeFrom} – ${r.timeTo}`);
    if (r.departmentIds.length) parts.push(`أقسام: ${r.departmentIds.join('، ')}`);
    return parts.join(' • ');
  };

  if (!scopeId) return null;

  return (
    <div className="rounded-2xl border border-line bg-surface p-4 lg:col-span-2">
      <h3 className="text-sm font-extrabold text-ink">شروط السياق (حالة السجل / وقت العمل / القسم)</h3>
      <p className="mb-3 text-[11px] text-muted">
        الشرط يصف متى تكون الصلاحية مسموحة. عند المخالفة: رفض أو طلب موافقة، ويُعفى منه من يملك كود التجاوز (Override).
      </p>

      <div className="mb-3 overflow-x-auto">
        <DataTable
          ariaLabel="شروط الصلاحيات"
          rows={rows}
          rowKey={(r: any) => String(r.id)}
          dense
          tableClassName="text-xs"
          columns={[
            { key: 'perm', header: 'الصلاحية', render: (r: any) => <span className="font-mono font-bold">{r.permissionCode}</span> },
            { key: 'cond', header: 'الشرط', render: (r: any) => summary(r) },
            { key: 'v', header: 'عند المخالفة', render: (r: any) => (r.onViolation === 'DENY' ? 'رفض' : 'يتطلب اعتمادًا') },
            { key: 'o', header: 'تجاوز', render: (r: any) => <span className="font-mono">{r.overridePermission || '—'}</span> },
            {
              key: 'x', header: '',
              render: (r: any) => (
                <button onClick={() => remove(r)} className="rounded p-1 text-danger hover:bg-danger-soft" title="حذف">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              ),
            },
          ]}
          emptyTitle="لا شروط معرفة."
        />
      </div>

      <div className="space-y-2 rounded-xl border border-dashed border-line p-3">
        <div className="flex flex-wrap gap-2">
          <input
            value={form.permissionCode}
            onChange={(e) => setForm({ ...form, permissionCode: e.target.value })}
            placeholder="كود الصلاحية (مثل restaurant.invoices.update)"
            list="condition-permission-codes"
            aria-label="كود الصلاحية"
            className={`${inputCls} w-72`}
          />
          <datalist id="condition-permission-codes">
            {permissionCodes.map((c) => <option key={c} value={c} />)}
          </datalist>
          <input value={form.allowedStatuses} onChange={(e) => setForm({ ...form, allowedStatuses: e.target.value })} placeholder="حالات مسموحة (DRAFT, OPEN)" aria-label="حالات مسموحة" className={`${inputCls} w-52`} />
          <input value={form.blockedStatuses} onChange={(e) => setForm({ ...form, blockedStatuses: e.target.value })} placeholder="حالات محظورة (PAID, CLOSED)" aria-label="حالات محظورة" className={`${inputCls} w-52`} />
          <input value={form.departmentIds} onChange={(e) => setForm({ ...form, departmentIds: e.target.value })} placeholder="أقسام مسموحة (معرّفات)" aria-label="الأقسام" className={`${inputCls} w-44`} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {DAYS.map((d, i) => (
            <label key={d} className="flex items-center gap-1 text-[11px] text-ink">
              <input
                type="checkbox"
                checked={form.days.includes(i)}
                onChange={() => setForm({ ...form, days: form.days.includes(i) ? form.days.filter((x) => x !== i) : [...form.days, i] })}
              />
              {d}
            </label>
          ))}
          <input type="time" value={form.timeFrom} onChange={(e) => setForm({ ...form, timeFrom: e.target.value })} aria-label="من الساعة" className={inputCls} />
          <input type="time" value={form.timeTo} onChange={(e) => setForm({ ...form, timeTo: e.target.value })} aria-label="إلى الساعة" className={inputCls} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={form.onViolation} onChange={(e) => setForm({ ...form, onViolation: e.target.value as 'DENY' | 'REQUIRE_APPROVAL' })} className={inputCls} aria-label="عند المخالفة">
            <option value="DENY">رفض</option>
            <option value="REQUIRE_APPROVAL">يتطلب اعتمادًا</option>
          </select>
          <input
            value={form.overridePermission}
            onChange={(e) => setForm({ ...form, overridePermission: e.target.value })}
            placeholder="كود التجاوز (مثل restaurant.invoices.override)"
            list="condition-permission-codes"
            aria-label="كود التجاوز"
            className={`${inputCls} w-72`}
          />
          <input value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="ملاحظة تظهر عند الرفض" aria-label="ملاحظة" className={`${inputCls} w-56`} />
          <button onClick={save} className="flex items-center gap-1 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary">
            <Save className="h-3.5 w-3.5" /> حفظ الشرط
          </button>
        </div>
      </div>
    </div>
  );
};
