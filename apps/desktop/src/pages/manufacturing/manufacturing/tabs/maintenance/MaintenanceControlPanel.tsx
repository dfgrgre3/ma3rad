import React, { useMemo, useState } from 'react';
import { AlertTriangle, CalendarClock, Link2, Package } from 'lucide-react';
import type { TabProps } from '../OverviewTab';

const inputCls = 'rounded border border-line bg-surface-muted px-2 py-1.5 text-xs';
type Section = 'assets' | 'plans' | 'parts' | 'contracts' | 'reliability' | 'costs' | 'recurring' | 'rcm' | 'conflicts' | 'predictive' | 'approval';

export const MaintenanceControlPanel: React.FC<TabProps & { canMaintenance: boolean }> = ({ service, data, toast, canMaintenance, siteId }) => {
  const [section, setSection] = useState<Section>('assets');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [planForm, setPlanForm] = useState({ name: '', assetId: '', workCenterId: '', frequencyType: 'MONTHLY', intervalValue: '1', runtimeIntervalHours: '', sensorId: '', sensorCondition: 'ALARM', tasks: '', priority: 'NORMAL', nextDueAt: '' });
  const [selectedWoId, setSelectedWoId] = useState('');
  const [partForm, setPartForm] = useState({ partName: '', quantity: '1', unit: '', sparePartId: '' });
  const [contractForm, setContractForm] = useState({ contractNumber: '', supplierName: '', scope: '', startDate: '', endDate: '', contractValue: '' });
  const [conflictFrom, setConflictFrom] = useState(new Date().toISOString().slice(0, 10));
  const [conflictTo, setConflictTo] = useState(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  const [approvalForm, setApprovalForm] = useState({ checkResult: 'PASS', release: true, effectiveness: '80', notes: '' });

  const reads = useMemo(() => {
    void refresh;
    const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
    return {
      assets: safe(() => service.getMachineAssets(siteId || undefined), []),
      plans: safe(() => service.getMaintenancePlans(siteId || undefined), []),
      due: safe(() => service.getDueMaintenancePlans(siteId || undefined), []),
      parts: selectedWoId ? safe(() => service.getMaintenanceParts(selectedWoId), []) : [],
      technicians: selectedWoId ? safe(() => service.getMaintenanceTechnicians(selectedWoId), []) : [],
      contracts: safe(() => service.getMaintenanceContracts(), []),
      reliability: safe(() => service.getMaintenanceReliability(siteId || undefined), []),
      costs: safe(() => service.getMaintenanceCosts(siteId || undefined), []),
      recurring: safe(() => service.getRecurringFailures(siteId || undefined), []),
      rcm: safe(() => service.getRcmPriorities(siteId || undefined), []),
      conflicts: safe(() => service.getMaintenanceScheduleConflicts(conflictFrom, conflictTo, siteId || undefined), []),
      predictive: safe(() => service.getPredictiveMaintenanceInsights(), []),
    };
  }, [service, refresh, siteId, selectedWoId, conflictFrom, conflictTo]);

  const run = async (fn: () => Promise<unknown> | unknown, message: string) => {
    setBusy(true);
    try { await fn(); toast.success(message); setRefresh((n) => n + 1); }
    catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر تنفيذ العملية'); }
    finally { setBusy(false); }
  };

  const nav: Array<[Section, string]> = [
    ['assets', 'سجل الأصول'], ['plans', 'خطط الصيانة'], ['parts', 'قطع الغيار'], ['contracts', 'العقود'],
    ['reliability', 'الموثوقية MTBF/MTTR'], ['costs', 'التكاليف'], ['recurring', 'الأعطال المتكررة'],
    ['rcm', 'أولويات RCM'], ['conflicts', 'تعارض خطة الإنتاج'], ['predictive', 'تنبؤية'], ['approval', 'اعتماد الإنهاء'],
  ];
  const completed = data.maintenance.filter((m) => m.status === 'COMPLETED' && m.approvalStatus !== 'APPROVED');

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-3 text-xs">
      <div className="flex flex-wrap gap-1.5">
        {nav.map(([key, label]) => (
          <button key={key} onClick={() => setSection(key)} className={`rounded px-2.5 py-1.5 font-bold ${section === key ? 'bg-primary text-white' : 'border border-line text-ink-secondary hover:bg-surface-muted'}`}>{label}</button>
        ))}
      </div>

      {section === 'assets' && (
        <div className="space-y-1">
          <p className="text-muted">نفس سجل الأصول المستخدم في صفحة الماكينات (cmms_assets + مراكز العمل).</p>
          <div className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
            {reads.assets.map((a) => (
              <div key={a.assetId} className="rounded border border-line px-2 py-1">
                <div className="flex items-center gap-2"><span className="font-mono text-[10px] text-muted">{a.code}</span><span className="font-bold">{a.name}</span></div>
                <div className="text-[10px] text-muted">{a.workCenterName || '—'} · {a.status} · {a.manufacturer || '—'} {a.model || ''}</div>
                <div className="flex flex-wrap gap-2 text-[10px]">
                  {a.runtimeHours > 0 && <span>تشغيل {a.runtimeHours} س</span>}
                  {a.lifeUsedPercent != null && <span>العمر {a.lifeUsedPercent}%</span>}
                  {a.sensorAlarms ? <span className="text-danger">{a.sensorAlarms} إنذار</span> : null}
                  {a.openPmPlans ? <span>خطط {a.openPmPlans}</span> : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {section === 'plans' && (
        <div className="space-y-2">
          {reads.due.length > 0 && (
            <div className="rounded border border-warning/40 bg-warning-soft/20 p-2">
              <h4 className="mb-1 flex items-center gap-1 font-bold text-warning"><CalendarClock className="h-3.5 w-3.5" />خطط مستحقة الآن ({reads.due.length})</h4>
              {reads.due.map((d, i) => (
                <div key={`${d.planId}-${i}`} className="flex flex-wrap items-center gap-2 border-t border-line py-0.5">
                  <span className="font-bold">{d.planName}</span><span className="text-muted">{d.assetName}</span>
                  <span className="rounded bg-surface-muted px-1.5 text-[10px]">{d.reason}</span>
                  {d.currentValue != null && <span>{d.currentValue} / {d.targetValue ?? '—'}</span>}
                  {canMaintenance && <button onClick={() => run(() => service.generateWorkOrderFromPlan(d.planId), 'تم إنشاء أمر صيانة من الخطة.')} className="mr-auto rounded bg-primary px-2 py-0.5 text-[10px] font-bold text-white">إنشاء أمر</button>}
                </div>
              ))}
            </div>
          )}
          {reads.plans.map((p) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-mono text-[10px]">{p.planNumber}</span><span className="font-bold">{p.name}</span>
              <span className="rounded bg-surface-muted px-1.5 text-[10px]">{p.frequencyType} × {p.intervalValue}</span>
              {p.nextDueAt && <span>استحقاق {p.nextDueAt}</span>}
              {p.nextDueHours != null && <span>عند {p.nextDueHours} ساعة</span>}
              <span className={p.isActive ? 'text-success' : 'text-muted'}>{p.isActive ? 'نشطة' : 'موقوفة'}</span>
              {canMaintenance && p.isActive && <button onClick={() => run(() => service.deactivateMaintenancePlan(p.id), 'تم إيقاف الخطة.')} className="mr-auto rounded border border-danger px-2 py-0.5 text-[10px] font-bold text-danger">إيقاف</button>}
            </div>
          ))}
          {canMaintenance && (
            <div className="flex flex-wrap items-center gap-1">
              <input value={planForm.name} onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })} placeholder="اسم الخطة" className={`${inputCls} flex-1`} />
              <select value={planForm.assetId} onChange={(e) => setPlanForm({ ...planForm, assetId: e.target.value })} className={inputCls}><option value="">بدون أصل</option>{reads.assets.map((a) => <option key={a.assetId} value={a.assetId}>{a.name}</option>)}</select>
              <select value={planForm.workCenterId} onChange={(e) => setPlanForm({ ...planForm, workCenterId: e.target.value })} className={inputCls}><option value="">بدون مركز</option>{data.workCenters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
              <select value={planForm.frequencyType} onChange={(e) => setPlanForm({ ...planForm, frequencyType: e.target.value })} className={inputCls}><option value="DAILY">يومية</option><option value="WEEKLY">أسبوعية</option><option value="MONTHLY">شهرية</option><option value="RUNTIME_HOURS">ساعات تشغيل</option><option value="SENSOR">قراءة حساس</option></select>
              <input type="number" min="1" value={planForm.intervalValue} onChange={(e) => setPlanForm({ ...planForm, intervalValue: e.target.value })} className={`${inputCls} w-16`} title="الفترة" />
              {planForm.frequencyType === 'RUNTIME_HOURS' && <input type="number" min="0" value={planForm.runtimeIntervalHours} onChange={(e) => setPlanForm({ ...planForm, runtimeIntervalHours: e.target.value })} placeholder="ساعات" className={`${inputCls} w-20`} />}
              {planForm.frequencyType === 'SENSOR' && <>
                <input value={planForm.sensorId} onChange={(e) => setPlanForm({ ...planForm, sensorId: e.target.value })} placeholder="معرّف الحساس" className={`${inputCls} w-32`} />
                <input value={planForm.sensorCondition} onChange={(e) => setPlanForm({ ...planForm, sensorCondition: e.target.value })} placeholder="ALARM أو >100" className={`${inputCls} w-28`} />
              </>}
              <input type="date" value={planForm.nextDueAt} onChange={(e) => setPlanForm({ ...planForm, nextDueAt: e.target.value })} className={inputCls} />
              <input value={planForm.tasks} onChange={(e) => setPlanForm({ ...planForm, tasks: e.target.value })} placeholder="المهام مفصولة بـ ;" className={`${inputCls} flex-1`} />
              <button onClick={() => run(() => service.saveMaintenancePlan({
                name: planForm.name, assetId: planForm.assetId || undefined, workCenterId: planForm.workCenterId || undefined,
                frequencyType: planForm.frequencyType as any, intervalValue: Number(planForm.intervalValue) || 1,
                runtimeIntervalHours: planForm.runtimeIntervalHours === '' ? undefined : Number(planForm.runtimeIntervalHours),
                sensorId: planForm.sensorId || undefined, sensorCondition: planForm.sensorCondition || undefined,
                tasks: planForm.tasks ? planForm.tasks.split(';').map((t) => t.trim()).filter(Boolean) : undefined,
                priority: planForm.priority, nextDueAt: planForm.nextDueAt || undefined,
              }), 'تم حفظ خطة الصيانة.')} disabled={busy || !planForm.name.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ</button>
            </div>
          )}
        </div>
      )}

      {section === 'parts' && (
        <div className="space-y-2">
          <select value={selectedWoId} onChange={(e) => setSelectedWoId(e.target.value)} className={inputCls}>
            <option value="">اختر أمر صيانة</option>
            {data.maintenance.map((m) => <option key={m.id} value={m.id}>{m.workOrderNumber || m.id} · {m.equipmentName}</option>)}
          </select>
          {selectedWoId && (
            <>
              {reads.parts.length === 0 ? <p className="text-muted">لا توجد قطع مطلوبة.</p> : reads.parts.map((p) => (
                <div key={p.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
                  <Package className="h-3.5 w-3.5" /><span className="font-bold">{p.partName}</span>
                  <span>مطلوب {p.quantity} {p.unit || ''}</span><span>مصروف {p.issuedQty}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${p.status === 'ISSUED' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>{p.status}</span>
                  {canMaintenance && p.status === 'REQUESTED' && <button onClick={() => run(() => service.issueMaintenancePart(p.id), 'تم صرف القطعة من المخزن.')} className="mr-auto rounded bg-primary px-2 py-0.5 text-[10px] font-bold text-white">صرف</button>}
                </div>
              ))}
              {canMaintenance && (
                <div className="flex flex-wrap items-center gap-1">
                  <input value={partForm.partName} onChange={(e) => setPartForm({ ...partForm, partName: e.target.value })} placeholder="اسم القطعة" className={`${inputCls} flex-1`} />
                  <input type="number" min="0" value={partForm.quantity} onChange={(e) => setPartForm({ ...partForm, quantity: e.target.value })} className={`${inputCls} w-20`} />
                  <input value={partForm.unit} onChange={(e) => setPartForm({ ...partForm, unit: e.target.value })} placeholder="وحدة" className={`${inputCls} w-20`} />
                  <button onClick={() => run(() => service.requestMaintenancePart({ maintenanceId: selectedWoId, partName: partForm.partName, quantity: Number(partForm.quantity) || 1, unit: partForm.unit || undefined }), 'تم تسجيل طلب القطعة.')} disabled={busy || !partForm.partName.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">طلب صرف</button>
                </div>
              )}
              <div className="rounded border border-line p-2">
                <h4 className="mb-1 font-bold">الفنيون المكلفون</h4>
                {reads.technicians.length === 0 ? <p className="text-muted">لا يوجد فنيون.</p> : reads.technicians.map((t) => <div key={t.id} className="border-t border-line py-0.5">{t.employeeName || t.employeeId} {t.role ? `· ${t.role}` : ''} {t.minutes ? `· ${t.minutes} د` : ''}</div>)}
                {canMaintenance && <div className="mt-1 flex gap-1">
                  <input id="maint-tech-name" placeholder="اسم الفني" className={`${inputCls} flex-1`} />
                  <button onClick={() => {
                    const el = document.getElementById('maint-tech-name') as HTMLInputElement | null;
                    if (el?.value.trim()) run(() => service.addMaintenanceTechnician({ maintenanceId: selectedWoId, employeeName: el.value.trim() }), 'تم إضافة الفني.').then(() => { el.value = ''; });
                  }} className="rounded border border-line px-2 py-1 text-[10px] font-bold">إضافة</button>
                </div>}
              </div>
            </>
          )}
        </div>
      )}

      {section === 'contracts' && (
        <div className="space-y-1.5">
          {reads.contracts.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-mono font-bold">{c.contractNumber}</span><span>{c.supplierName || '—'}</span>
              <span>{c.scope || '—'}</span><span>{c.startDate || '—'} ← {c.endDate || '—'}</span>
              <span className="font-bold">{c.contractValue.toLocaleString()}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.status === 'ACTIVE' ? 'bg-success-soft text-success' : 'bg-surface-muted text-muted'}`}>{c.status}</span>
            </div>
          ))}
          {canMaintenance && (
            <div className="flex flex-wrap gap-1">
              <input value={contractForm.contractNumber} onChange={(e) => setContractForm({ ...contractForm, contractNumber: e.target.value })} placeholder="رقم العقد" className={`${inputCls} w-28`} />
              <input value={contractForm.supplierName} onChange={(e) => setContractForm({ ...contractForm, supplierName: e.target.value })} placeholder="المورد" className={`${inputCls} w-32`} />
              <input value={contractForm.scope} onChange={(e) => setContractForm({ ...contractForm, scope: e.target.value })} placeholder="النطاق" className={`${inputCls} flex-1`} />
              <input type="date" value={contractForm.startDate} onChange={(e) => setContractForm({ ...contractForm, startDate: e.target.value })} className={inputCls} />
              <input type="date" value={contractForm.endDate} onChange={(e) => setContractForm({ ...contractForm, endDate: e.target.value })} className={inputCls} />
              <input type="number" min="0" value={contractForm.contractValue} onChange={(e) => setContractForm({ ...contractForm, contractValue: e.target.value })} placeholder="القيمة" className={`${inputCls} w-24`} />
              <button onClick={() => run(() => service.saveMaintenanceContract({
                contractNumber: contractForm.contractNumber, supplierName: contractForm.supplierName || undefined,
                scope: contractForm.scope || undefined, startDate: contractForm.startDate || undefined,
                endDate: contractForm.endDate || undefined, contractValue: Number(contractForm.contractValue) || 0,
              }), 'تم حفظ العقد.')} disabled={busy || !contractForm.contractNumber.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ</button>
            </div>
          )}
        </div>
      )}

      {section === 'reliability' && (
        <table className="w-full text-right text-[11px]"><thead className="bg-surface-muted text-muted"><tr><th>الأصل/المركز</th><th>أعطال</th><th>توقف (د)</th><th>ساعات تشغيل</th><th>MTBF</th><th>MTTR</th><th>Availability</th><th>تكلفة</th></tr></thead>
          <tbody>{reads.reliability.map((r, i) => <tr key={`${r.workCenterId}-${i}`} className="border-t border-line"><td className="font-bold">{r.name}</td><td>{r.breakdowns}</td><td>{r.downtimeMinutes}</td><td>{r.runtimeHours}</td><td>{r.mtbfHours ?? '—'}</td><td>{r.mttrMinutes ?? '—'}</td><td className={r.availabilityPercent != null && r.availabilityPercent < 80 ? 'font-bold text-danger' : ''}>{r.availabilityPercent ?? '—'}%</td><td>{r.maintenanceCost}</td></tr>)}</tbody>
        </table>
      )}

      {section === 'costs' && (
        <table className="w-full text-right text-[11px]"><thead className="bg-surface-muted text-muted"><tr><th>النطاق</th><th>الاسم</th><th>أوامر</th><th>عمالة</th><th>قطع غيار</th><th>الإجمالي</th></tr></thead>
          <tbody>{reads.costs.map((r) => <tr key={`${r.scope}-${r.id}`} className="border-t border-line"><td>{r.scope}</td><td className="font-bold">{r.name}</td><td>{r.orders}</td><td>{r.laborCost}</td><td>{r.partsCost}</td><td className="font-black">{r.totalCost}</td></tr>)}</tbody>
        </table>
      )}

      {section === 'recurring' && (
        <div className="space-y-1">
          {reads.recurring.length === 0 ? <p className="text-muted">لا توجد أعطال متكررة.</p> : reads.recurring.map((r, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <AlertTriangle className="h-3.5 w-3.5 text-warning" /><span className="font-bold">{r.assetName}</span>
              <span>{r.faultType}</span><span className="font-bold text-danger">{r.occurrences} مرة</span>
              <span>{r.totalDowntimeMinutes} دقيقة</span><span className="text-muted">{r.lastOccurredAt?.slice(0, 10)}</span>
            </div>
          ))}
        </div>
      )}

      {section === 'rcm' && (
        <div className="space-y-1">
          <p className="text-muted">الأولوية = أهمية الأصل × تأثير التعطل × احتمالية الحدوث.</p>
          {reads.rcm.map((r) => (
            <div key={r.assetId} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-bold">{r.assetName}</span><span className="rounded bg-surface-muted px-1.5 text-[10px]">{r.criticality}</span>
              <span>أثر {r.consequenceScore}</span><span>احتمال {r.probabilityScore}</span>
              <span className="font-black">{r.rcmScore}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.priority === 'CRITICAL' ? 'bg-danger text-white' : r.priority === 'HIGH' ? 'bg-danger-soft text-danger' : r.priority === 'MEDIUM' ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>{r.priority}</span>
              <span className="text-muted">{r.recommendedStrategy}</span>
            </div>
          ))}
        </div>
      )}

      {section === 'conflicts' && (
        <div className="space-y-2">
          <div className="flex items-center gap-2"><input type="date" value={conflictFrom} onChange={(e) => setConflictFrom(e.target.value)} className={inputCls} /><input type="date" value={conflictTo} onChange={(e) => setConflictTo(e.target.value)} className={inputCls} /></div>
          {reads.conflicts.length === 0 ? <p className="font-bold text-success">لا يوجد تعارض بين الصيانة المجدولة وخطة الإنتاج في الفترة.</p> : reads.conflicts.map((c, i) => (
            <div key={`${c.maintenanceId}-${c.productionOrderId}-${i}`} className="flex flex-wrap items-center gap-2 rounded border border-danger/30 bg-danger-soft/20 px-2 py-1">
              <Link2 className="h-3.5 w-3.5 text-danger" /><span className="font-bold">{c.workCenterName}</span>
              <span>صيانة {c.workOrderNumber || c.maintenanceId} في {c.scheduledDate}</span>
              <span>تتعارض مع الأمر {c.productionOrderNumber} ({c.productName})</span>
              <span className="font-bold text-danger">{c.overlapMinutes} دقيقة</span>
            </div>
          ))}
        </div>
      )}

      {section === 'predictive' && (
        <div className="space-y-1">
          {reads.predictive.length === 0 ? <p className="text-muted">لا توجد بيانات كافية للتنبؤ.</p> : reads.predictive.slice(0, 15).map((p) => (
            <div key={p.assetId} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-bold">{p.code} · {p.name}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${p.riskLevel === 'CRITICAL' ? 'bg-danger text-white' : p.riskLevel === 'HIGH' ? 'bg-danger-soft text-danger' : p.riskLevel === 'MEDIUM' ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>{p.riskLevel}</span>
              <span>خطر {p.score}/100 · ثقة {p.confidence}%</span>
              <span className={p.dataSufficiency ? 'text-success' : 'text-warning'}>{p.dataSufficiency ? 'بيانات كافية' : 'بيانات غير كافية'}</span>
              <span className="text-muted">{p.recommendedAction}</span>
              <span className="rounded bg-surface-muted px-1.5 text-[10px]">لا ينشئ أمر صيانة تلقائيًا</span>
            </div>
          ))}
        </div>
      )}

      {section === 'approval' && (
        <div className="space-y-2">
          {completed.length === 0 ? <p className="text-muted">لا توجد أوامر صيانة مكتملة بانتظار الاعتماد.</p> : completed.map((m) => (
            <div key={m.id} className="space-y-1 rounded border border-line px-2 py-1">
              <div className="flex flex-wrap items-center gap-2"><span className="font-mono text-[10px]">{m.workOrderNumber || m.id}</span><span className="font-bold">{m.equipmentName}</span><span className="text-muted">مكتملة {m.completedDate || '—'}</span><span>تكلفة {m.cost}</span><span>إصلاح {m.repairMinutes ?? '—'} د</span></div>
              <div className="flex flex-wrap items-center gap-1">
                <select value={approvalForm.checkResult} onChange={(e) => setApprovalForm({ ...approvalForm, checkResult: e.target.value })} className={inputCls}><option value="PASS">فحص PASS</option><option value="CONDITIONAL">CONDITIONAL</option><option value="FAIL">FAIL</option></select>
                <label className="flex items-center gap-1"><input type="checkbox" checked={approvalForm.release} onChange={(e) => setApprovalForm({ ...approvalForm, release: e.target.checked })} />إعادة تسليم للإنتاج</label>
                <input type="number" min="0" max="100" value={approvalForm.effectiveness} onChange={(e) => setApprovalForm({ ...approvalForm, effectiveness: e.target.value })} placeholder="أثر الإصلاح %" className={`${inputCls} w-24`} />
                <input value={approvalForm.notes} onChange={(e) => setApprovalForm({ ...approvalForm, notes: e.target.value })} placeholder="ملاحظات" className={`${inputCls} flex-1`} />
                <button onClick={() => run(() => service.approveMaintenanceCompletion(m.id, {
                  releaseToProduction: approvalForm.release, releaseCheckResult: approvalForm.checkResult as any,
                  effectivenessScore: approvalForm.effectiveness === '' ? undefined : Number(approvalForm.effectiveness),
                  notes: approvalForm.notes || undefined,
                }), 'تم اعتماد إنهاء الصيانة.')} disabled={!canMaintenance || busy} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">اعتماد</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {busy && <p className="text-center text-muted">جارٍ التنفيذ…</p>}
    </div>
  );
};
