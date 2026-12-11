import React from 'react';
import type { LeavePageContext } from '../useLeavePage';
import { typeLabels, typeColors } from '../leaveHelpers';

interface Props {
  ctx: LeavePageContext;
}

export const LeavePoliciesTab: React.FC<Props> = ({ ctx }) => {
  const { activeTab, annualPolicyDraft, annualPolicyState, canApprove, employees, policies, policyDraft, saveAnnualPolicy, savePolicy, selectAnnualPolicyTarget, setAnnualPolicyDraft, setPolicyDraft } = ctx;
  return (
    <>
        {/* TAB: Policies */}
        {activeTab === 'policies' && canApprove && (
          <div className="space-y-4">
            <div className="bg-surface rounded-2xl border border-accent-border p-5">
              <h2 className="font-black text-ink mb-1">سياسة الاستحقاق والترحيل التلقائي</h2>
              <p className="text-xs text-muted mb-4">
                تُضاف أيام الاستحقاق شهريًا في نهاية الشهر، ويُرحل الرصيد المتبقي تلقائيًا وفق الحد المحدد.
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <label className="text-xs text-ink-secondary">نطاق السياسة
                  <select className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                    value={annualPolicyDraft.employeeId}
                    onChange={(event) => selectAnnualPolicyTarget(event.target.value)}>
                    <option value="">الافتراضي للفرع</option>
                    {employees.map((employee) => (
                      <option key={employee.id} value={employee.id}>تخصيص: {employee.name}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-ink-secondary">الاستحقاق السنوي (أيام)
                  <input type="number" min="0" max="366" step="0.5"
                    disabled={annualPolicyDraft.inheritBranchPolicy}
                    className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm disabled:bg-surface-sunken"
                    value={annualPolicyDraft.annualEntitlementDays}
                    onChange={(event) => setAnnualPolicyDraft({ ...annualPolicyDraft, annualEntitlementDays: event.target.value })} />
                </label>
                <label className="text-xs text-ink-secondary">حد الترحيل (أيام)
                  <input type="number" min="0" max="366" step="0.5"
                    disabled={annualPolicyDraft.inheritBranchPolicy}
                    className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm disabled:bg-surface-sunken"
                    value={annualPolicyDraft.carryoverLimitDays}
                    onChange={(event) => setAnnualPolicyDraft({ ...annualPolicyDraft, carryoverLimitDays: event.target.value })} />
                </label>
                <label className="text-xs text-ink-secondary">سريان من شهر
                  <input type="month" className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                    value={annualPolicyDraft.effectiveFrom}
                    onChange={(event) => setAnnualPolicyDraft({ ...annualPolicyDraft, effectiveFrom: event.target.value })} />
                </label>
                <label className="flex items-center gap-2 self-end rounded-lg border border-line p-2 text-xs text-ink">
                  <input type="checkbox" disabled={annualPolicyDraft.inheritBranchPolicy}
                    checked={annualPolicyDraft.prorateOnService}
                    onChange={(event) => setAnnualPolicyDraft({ ...annualPolicyDraft, prorateOnService: event.target.checked })} />
                  احتساب نسبي حسب مدة الخدمة
                </label>
              </div>
              {annualPolicyDraft.employeeId && (
                <label className="flex items-center gap-2 text-sm text-ink mt-3">
                  <input type="checkbox" checked={annualPolicyDraft.inheritBranchPolicy}
                    onChange={(event) => setAnnualPolicyDraft({ ...annualPolicyDraft, inheritBranchPolicy: event.target.checked })} />
                  استخدام سياسة الفرع بدل التخصيص الفردي
                </label>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 mt-4">
                <p className="text-xs text-muted">
                  السياسة الحالية: {annualPolicyState.effectivePolicy
                    ? `${annualPolicyState.effectivePolicy.annualEntitlementDays} يوم سنويًا · ترحيل حتى ${annualPolicyState.effectivePolicy.carryoverLimitDays} يوم`
                    : 'لا يوجد استحقاق تلقائي'}
                </p>
                <button
                  disabled={!annualPolicyDraft.effectiveFrom || (!annualPolicyDraft.inheritBranchPolicy
                    && (!annualPolicyDraft.annualEntitlementDays || !annualPolicyDraft.carryoverLimitDays))}
                  className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                  onClick={saveAnnualPolicy}>
                  حفظ السياسة
                </button>
              </div>
            </div>

            <div className="bg-surface rounded-2xl border border-line p-5">
              <h2 className="font-black text-ink mb-4">الحد الأقصى السنوي لأنواع الإجازات</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {policies.map((policy) => (
                  <div key={policy.leaveType} className="flex items-end gap-2">
                    <label className="flex-1 text-xs text-ink-secondary">
                      <span className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-bold mb-1 ${typeColors[policy.leaveType]}`}>{typeLabels[policy.leaveType]}</span>
                      <span className="block text-muted text-[11px] mb-1">(اتركه فارغًا لغير محدود)</span>
                      <input type="number" min="0" step="0.5" className="w-full rounded-lg border border-line px-2 py-2 text-sm"
                        value={policyDraft[policy.leaveType]} onChange={(event) => setPolicyDraft({
                          ...policyDraft, [policy.leaveType]: event.target.value,
                        })} />
                    </label>
                    <button className="rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white" onClick={() => savePolicy(policy.leaveType)}>حفظ</button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
    </>
  );
};
