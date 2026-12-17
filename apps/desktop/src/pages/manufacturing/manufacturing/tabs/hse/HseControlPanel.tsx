import React, { useMemo, useState } from 'react';
import { AlertTriangle, HardHat, Siren, Users } from 'lucide-react';
import type { TabProps } from '../OverviewTab';

const inputCls = 'rounded border border-line bg-surface-muted px-2 py-1.5 text-xs';
type Section = 'kpis' | 'risks' | 'jsa' | 'loto' | 'ppe' | 'contractors' | 'visitors' | 'emergency' | 'environment' | 'violations' | 'investigation';

export const HseControlPanel: React.FC<TabProps & { canManage: boolean }> = ({ service, data, toast, canManage, siteId, reload }) => {
  const [section, setSection] = useState<Section>('kpis');
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [riskForm, setRiskForm] = useState({ area: '', workCenterId: '', productionLineId: '', hazard: '', category: 'MECHANICAL', likelihood: '3', severity: '3', controls: '' });
  const [selectedRiskId, setSelectedRiskId] = useState('');
  const [jsaForm, setJsaForm] = useState({ jobTitle: '', steps: '', ppe: '', tools: '' });
  const [lotoForm, setLotoForm] = useState({ workCenterId: '', equipment: '', isolationType: 'ELECTRICAL', lockNumber: '', tagNumber: '' });
  const [permitReq, setPermitReq] = useState({ workCenterId: '', permitType: '', riskLevel: 'HIGH' });
  const [ppeForm, setPpeForm] = useState({ code: '', name: '', size: '', stockQty: '', minStock: '', unitCost: '' });
  const [ppeIssue, setPpeIssue] = useState({ ppeId: '', employeeId: '', quantity: '1' });
  const [contractorForm, setContractorForm] = useState({ name: '', contactName: '', phone: '', licenseRef: '', validTo: '', safetyScore: '' });
  const [visitorForm, setVisitorForm] = useState({ visitorName: '', company: '', hostEmployeeId: '', purpose: '', area: '', ppeProvided: false, inductionDone: false });
  const [emergencyForm, setEmergencyForm] = useState({ planName: '', planType: 'EVACUATION', area: '', lastDrillAt: '', nextDrillAt: '' });
  const [envForm, setEnvForm] = useState({ readingType: 'EMISSIONS', area: '', value: '', unit: '', limitValue: '', readingAt: new Date().toISOString().slice(0, 16), source: '' });
  const [violationForm, setViolationForm] = useState({ violationDate: new Date().toISOString().slice(0, 10), area: '', workCenterId: '', description: '', severity: 'MEDIUM', fineAmount: '' });
  const [investigation, setInvestigation] = useState({ incidentId: '', rootCause: '', whys: '', injuryClass: '', lostDays: '' });

  const reads = useMemo(() => {
    void refresh;
    const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
    return {
      kpis: safe(() => service.getHseKpis(siteId || undefined), null),
      risks: safe(() => service.getRiskRegister({ siteId: siteId || undefined }), []),
      jsa: selectedRiskId ? safe(() => service.getJsa(selectedRiskId), []) : [],
      loto: safe(() => service.getLockoutTags(), []),
      ppe: safe(() => service.getPpeItems(), []),
      ppeAlerts: safe(() => service.getPpeAlerts(30), { lowStock: [], expiring: [], expired: [], employeeExpiring: [] }),
      contractors: safe(() => service.getContractors(), []),
      visitors: safe(() => service.getVisitors(true), []),
      plans: safe(() => service.getEmergencyPlans(), []),
      fireTests: safe(() => service.getFireSystemTests(), []),
      environment: safe(() => service.getEnvironmentalReadings(), []),
      violations: safe(() => service.getViolations(), []),
    };
  }, [service, refresh, siteId, selectedRiskId]);

  const run = async (fn: () => Promise<unknown> | unknown, message: string) => {
    setBusy(true);
    try { await fn(); toast.success(message); setRefresh((n) => n + 1); reload(); }
    catch (error: unknown) { toast.error(error instanceof Error ? error.message : 'تعذر تنفيذ العملية'); }
    finally { setBusy(false); }
  };

  const nav: Array<[Section, string]> = [
    ['kpis', 'مؤشرات HSE'], ['risks', 'سجل المخاطر'], ['jsa', 'تحليل JSA'], ['loto', 'LOTO والتصاريح'],
    ['ppe', 'معدات الوقاية'], ['contractors', 'المقاولون'], ['visitors', 'الزوار'], ['emergency', 'الطوارئ والحريق'],
    ['environment', 'البيئة'], ['violations', 'المخالفات'], ['investigation', 'تحقيق الحوادث'],
  ];

  return (
    <div className="space-y-3 rounded-xl border border-line bg-surface p-3 text-xs">
      <div className="flex flex-wrap gap-1.5">
        {nav.map(([key, label]) => (
          <button key={key} onClick={() => setSection(key)} className={`rounded px-2.5 py-1.5 font-bold ${section === key ? 'bg-primary text-white' : 'border border-line text-ink-secondary hover:bg-surface-muted'}`}>{label}</button>
        ))}
      </div>

      {section === 'kpis' && reads.kpis && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
          <Metric label="LTIFR" value={reads.kpis.ltifr} tone="danger" />
          <Metric label="TRIR" value={reads.kpis.trir} tone="danger" />
          <Metric label="Severity Rate" value={reads.kpis.severityRate} />
          <Metric label="Near-miss ratio" value={reads.kpis.nearMissRatio} />
          <Metric label="حوادث مفتوحة" value={reads.kpis.openIncidents} tone="warning" />
          <Metric label="Near miss" value={reads.kpis.nearMiss} />
          <Metric label="تصاريح نشطة" value={reads.kpis.activePermits} tone="success" />
          <Metric label="تصاريح منتهية" value={reads.kpis.expiredPermits} tone="danger" />
          <Metric label="مخاطر عالية" value={reads.kpis.highRisks} tone="danger" />
          <Metric label="تدريب ينتهي" value={reads.kpis.trainingsExpiring} tone="warning" />
          <Metric label="مخالفات مفتوحة" value={reads.kpis.openViolations} tone="warning" />
          <Metric label="ساعات عمل" value={Math.round(reads.kpis.hoursWorked)} />
        </div>
      )}

      {section === 'risks' && (
        <div className="space-y-2">
          {reads.risks.map((r: any) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <AlertTriangle className={`h-3.5 w-3.5 ${r.riskScore >= 15 ? 'text-danger' : r.riskScore >= 8 ? 'text-warning' : 'text-success'}`} />
              <span className="font-bold">{r.hazard}</span><span className="text-muted">{r.area}</span>
              <span>{r.workCenterName || r.lineName || '—'}</span>
              <span className="rounded bg-surface-muted px-1.5 text-[10px]">{r.category}</span>
              <span>احتمال {r.likelihood} × شدة {r.severity}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.riskScore >= 15 ? 'bg-danger-soft text-danger' : r.riskScore >= 8 ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>الخطر {r.riskScore}</span>
              {r.residualScore != null && <span className="text-muted">متبقٍ {r.residualScore}</span>}
              <button onClick={() => setSelectedRiskId(r.id)} className="mr-auto rounded border border-line px-2 py-0.5 text-[10px] font-bold">JSA</button>
            </div>
          ))}
          {canManage && (
            <div className="flex flex-wrap items-center gap-1">
              <input value={riskForm.area} onChange={(e) => setRiskForm({ ...riskForm, area: e.target.value })} placeholder="المنطقة" className={`${inputCls} w-28`} />
              <select value={riskForm.workCenterId} onChange={(e) => setRiskForm({ ...riskForm, workCenterId: e.target.value })} className={inputCls}><option value="">مركز العمل</option>{data.workCenters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
              <select value={riskForm.productionLineId} onChange={(e) => setRiskForm({ ...riskForm, productionLineId: e.target.value })} className={inputCls}><option value="">الخط</option>{data.productionLines.map((l: any) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
              <input value={riskForm.hazard} onChange={(e) => setRiskForm({ ...riskForm, hazard: e.target.value })} placeholder="الخطر" className={`${inputCls} flex-1`} />
              <select value={riskForm.category} onChange={(e) => setRiskForm({ ...riskForm, category: e.target.value })} className={inputCls}>{['MECHANICAL', 'ELECTRICAL', 'CHEMICAL', 'FIRE', 'ERGONOMIC', 'ENVIRONMENTAL', 'OTHER'].map((c) => <option key={c} value={c}>{c}</option>)}</select>
              <input type="number" min="1" max="5" value={riskForm.likelihood} onChange={(e) => setRiskForm({ ...riskForm, likelihood: e.target.value })} className={`${inputCls} w-16`} title="الاحتمالية 1-5" />
              <input type="number" min="1" max="5" value={riskForm.severity} onChange={(e) => setRiskForm({ ...riskForm, severity: e.target.value })} className={`${inputCls} w-16`} title="الشدة 1-5" />
              <input value={riskForm.controls} onChange={(e) => setRiskForm({ ...riskForm, controls: e.target.value })} placeholder="الضوابط" className={`${inputCls} flex-1`} />
              <button onClick={() => run(() => service.saveRisk({
                area: riskForm.area, workCenterId: riskForm.workCenterId || undefined, productionLineId: riskForm.productionLineId || undefined,
                hazard: riskForm.hazard, category: riskForm.category, likelihood: Number(riskForm.likelihood), severity: Number(riskForm.severity),
                controls: riskForm.controls || undefined,
              }), 'تم حفظ الخطر.')} disabled={busy || !riskForm.area.trim() || !riskForm.hazard.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ</button>
            </div>
          )}
        </div>
      )}

      {section === 'jsa' && (
        <div className="space-y-2">
          <select value={selectedRiskId} onChange={(e) => setSelectedRiskId(e.target.value)} className={inputCls}><option value="">اختر سجل خطر</option>{reads.risks.map((r: any) => <option key={r.id} value={r.id}>{r.hazard} · {r.area}</option>)}</select>
          {reads.jsa.map((j: any) => (
            <div key={j.id} className="rounded border border-line p-2">
              <div className="font-bold">{j.jobTitle}</div>
              <ol className="list-inside list-decimal">{j.steps.map((s: any, i: number) => <li key={i}>{s.step}{s.hazard ? ` — خطر: ${s.hazard}` : ''}{s.control ? ` — ضبط: ${s.control}` : ''}</li>)}</ol>
              {j.ppe && <div className="text-muted">PPE: {j.ppe}</div>}
            </div>
          ))}
          {canManage && selectedRiskId && (
            <div className="space-y-1">
              <input value={jsaForm.jobTitle} onChange={(e) => setJsaForm({ ...jsaForm, jobTitle: e.target.value })} placeholder="عنوان العمل" className={`${inputCls} w-full`} />
              <textarea value={jsaForm.steps} onChange={(e) => setJsaForm({ ...jsaForm, steps: e.target.value })} rows={3} placeholder="كل سطر: الخطوة | الخطر | الضبط" className={`${inputCls} w-full`} />
              <div className="flex gap-1">
                <input value={jsaForm.ppe} onChange={(e) => setJsaForm({ ...jsaForm, ppe: e.target.value })} placeholder="PPE" className={`${inputCls} flex-1`} />
                <input value={jsaForm.tools} onChange={(e) => setJsaForm({ ...jsaForm, tools: e.target.value })} placeholder="الأدوات" className={`${inputCls} flex-1`} />
                <button onClick={() => run(() => service.saveJsa({
                  riskId: selectedRiskId, jobTitle: jsaForm.jobTitle,
                  steps: jsaForm.steps.split('\n').map((line) => { const [step, hazard, control] = line.split('|').map((p) => p.trim()); return { step, hazard, control }; }).filter((s) => s.step),
                  ppe: jsaForm.ppe || undefined, tools: jsaForm.tools || undefined,
                }), 'تم حفظ JSA.')} disabled={busy || !jsaForm.jobTitle.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ JSA</button>
              </div>
            </div>
          )}
        </div>
      )}

      {section === 'loto' && (
        <div className="space-y-2">
          <div className="rounded border border-line p-2">
            <h4 className="mb-1 font-bold">متطلب التصريح لمركز العمل</h4>
            <div className="flex flex-wrap items-center gap-1">
              <select value={permitReq.workCenterId} onChange={(e) => setPermitReq({ ...permitReq, workCenterId: e.target.value })} className={inputCls}><option value="">مركز العمل</option>{data.workCenters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
              <select value={permitReq.permitType} onChange={(e) => setPermitReq({ ...permitReq, permitType: e.target.value })} className={inputCls}><option value="">بدون تصريح</option>{['HOT_WORK', 'CONFINED_SPACE', 'HEIGHT', 'ELECTRICAL', 'EXCAVATION', 'OTHER'].map((t) => <option key={t} value={t}>{t}</option>)}</select>
              <select value={permitReq.riskLevel} onChange={(e) => setPermitReq({ ...permitReq, riskLevel: e.target.value })} className={inputCls}>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((l) => <option key={l} value={l}>{l}</option>)}</select>
              {canManage && <button onClick={() => run(() => service.setWorkCenterPermitRequirement(permitReq.workCenterId, permitReq.permitType || null, permitReq.riskLevel as any), 'تم تحديد متطلب التصريح.')} disabled={busy || !permitReq.workCenterId} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ</button>}
            </div>
          </div>
          {reads.loto.map((l: any) => (
            <div key={l.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-bold">{l.workCenterName || l.workCenterId}</span><span>{l.equipment}</span>
              <span className="rounded bg-surface-muted px-1.5 text-[10px]">{l.isolationType}</span>
              {l.lockNumber && <span>قفل {l.lockNumber}</span>}{l.tagNumber && <span>لافتة {l.tagNumber}</span>}
              <span className={l.status === 'APPLIED' ? 'font-bold text-warning' : 'text-muted'}>{l.status}</span>
              {canManage && l.status === 'APPLIED' && <button onClick={() => run(() => service.removeLockoutTag(l.id), 'تم إزالة العزل.')} className="mr-auto rounded border border-line px-2 py-0.5 text-[10px] font-bold">إزالة</button>}
            </div>
          ))}
          {canManage && (
            <div className="flex flex-wrap items-center gap-1">
              <select value={lotoForm.workCenterId} onChange={(e) => setLotoForm({ ...lotoForm, workCenterId: e.target.value })} className={inputCls}><option value="">مركز العمل</option>{data.workCenters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
              <input value={lotoForm.equipment} onChange={(e) => setLotoForm({ ...lotoForm, equipment: e.target.value })} placeholder="المعدة/نقطة العزل" className={`${inputCls} flex-1`} />
              <select value={lotoForm.isolationType} onChange={(e) => setLotoForm({ ...lotoForm, isolationType: e.target.value })} className={inputCls}>{['ELECTRICAL', 'MECHANICAL', 'PNEUMATIC', 'HYDRAULIC', 'THERMAL'].map((t) => <option key={t} value={t}>{t}</option>)}</select>
              <input value={lotoForm.lockNumber} onChange={(e) => setLotoForm({ ...lotoForm, lockNumber: e.target.value })} placeholder="رقم القفل" className={`${inputCls} w-20`} />
              <input value={lotoForm.tagNumber} onChange={(e) => setLotoForm({ ...lotoForm, tagNumber: e.target.value })} placeholder="رقم اللافتة" className={`${inputCls} w-20`} />
              <button onClick={() => run(() => service.applyLockoutTag({ workCenterId: lotoForm.workCenterId, equipment: lotoForm.equipment, isolationType: lotoForm.isolationType, lockNumber: lotoForm.lockNumber || undefined, tagNumber: lotoForm.tagNumber || undefined }), 'تم تطبيق العزل.')} disabled={busy || !lotoForm.workCenterId || !lotoForm.equipment.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">تطبيق LOTO</button>
            </div>
          )}
        </div>
      )}

      {section === 'ppe' && (
        <div className="space-y-2">
          {(reads.ppeAlerts.lowStock.length > 0 || reads.ppeAlerts.expired.length > 0) && (
            <div className="rounded border border-warning/40 bg-warning-soft/20 px-2 py-1 text-warning">
              {reads.ppeAlerts.lowStock.length} صنف PPE عند الحد الأدنى · {reads.ppeAlerts.expired.length} منتهي الصلاحية · {reads.ppeAlerts.employeeExpiring.length} صرف ينتهي قريبًا
            </div>
          )}
          {reads.ppe.map((p: any) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <HardHat className="h-3.5 w-3.5" /><span className="font-mono text-[10px]">{p.code}</span><span className="font-bold">{p.name}</span>
              {p.size && <span>{p.size}</span>}<span>رصيد {p.stockQty} {p.unit}</span><span className="text-muted">حد {p.minStock}</span>
              {p.expiryDate && <span>صلاحية {p.expiryDate}</span>}
            </div>
          ))}
          {canManage && (
            <>
              <div className="flex flex-wrap gap-1">
                <input value={ppeForm.code} onChange={(e) => setPpeForm({ ...ppeForm, code: e.target.value })} placeholder="الكود" className={`${inputCls} w-24`} />
                <input value={ppeForm.name} onChange={(e) => setPpeForm({ ...ppeForm, name: e.target.value })} placeholder="الاسم" className={`${inputCls} flex-1`} />
                <input value={ppeForm.size} onChange={(e) => setPpeForm({ ...ppeForm, size: e.target.value })} placeholder="المقاس" className={`${inputCls} w-16`} />
                <input type="number" value={ppeForm.stockQty} onChange={(e) => setPpeForm({ ...ppeForm, stockQty: e.target.value })} placeholder="الرصيد" className={`${inputCls} w-20`} />
                <input type="number" value={ppeForm.minStock} onChange={(e) => setPpeForm({ ...ppeForm, minStock: e.target.value })} placeholder="الحد" className={`${inputCls} w-20`} />
                <button onClick={() => run(() => service.savePpeItem({ code: ppeForm.code, name: ppeForm.name, size: ppeForm.size || undefined, stockQty: Number(ppeForm.stockQty) || 0, minStock: Number(ppeForm.minStock) || 0 }), 'تم حفظ صنف الوقاية.')} disabled={busy || !ppeForm.code.trim() || !ppeForm.name.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
              </div>
              <div className="flex flex-wrap gap-1">
                <select value={ppeIssue.ppeId} onChange={(e) => setPpeIssue({ ...ppeIssue, ppeId: e.target.value })} className={inputCls}><option value="">صنف PPE</option>{reads.ppe.map((p: any) => <option key={p.id} value={p.id}>{p.name} ({p.stockQty})</option>)}</select>
                <select value={ppeIssue.employeeId} onChange={(e) => setPpeIssue({ ...ppeIssue, employeeId: e.target.value })} className={inputCls}><option value="">الموظف</option>{data.employees.map((e: any) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
                <input type="number" min="1" value={ppeIssue.quantity} onChange={(e) => setPpeIssue({ ...ppeIssue, quantity: e.target.value })} className={`${inputCls} w-20`} />
                <button onClick={() => run(() => service.issuePpe({ ppeId: ppeIssue.ppeId, employeeId: ppeIssue.employeeId, quantity: Number(ppeIssue.quantity) || 1 }), 'تم صرف معدات الوقاية.')} disabled={busy || !ppeIssue.ppeId || !ppeIssue.employeeId} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">صرف</button>
              </div>
            </>
          )}
        </div>
      )}

      {section === 'contractors' && (
        <div className="space-y-2">
          {reads.contractors.map((c: any) => (
            <div key={c.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <Users className="h-3.5 w-3.5" /><span className="font-bold">{c.name}</span>{c.contactName && <span className="text-muted">{c.contactName}</span>}
              {c.licenseRef && <span className="font-mono text-[10px]">{c.licenseRef}</span>}
              {c.safetyScore != null && <span className={c.safetyScore < 60 ? 'font-bold text-danger' : 'font-bold text-success'}>سلامة {c.safetyScore}</span>}
              <span>{c.status}</span>{c.validTo && <span className="text-muted">حتى {c.validTo}</span>}
            </div>
          ))}
          {canManage && (
            <div className="flex flex-wrap gap-1">
              <input value={contractorForm.name} onChange={(e) => setContractorForm({ ...contractorForm, name: e.target.value })} placeholder="اسم المقاول" className={`${inputCls} flex-1`} />
              <input value={contractorForm.contactName} onChange={(e) => setContractorForm({ ...contractorForm, contactName: e.target.value })} placeholder="جهة الاتصال" className={`${inputCls} w-28`} />
              <input value={contractorForm.licenseRef} onChange={(e) => setContractorForm({ ...contractorForm, licenseRef: e.target.value })} placeholder="رخصة/تأمين" className={`${inputCls} w-28`} />
              <input type="date" value={contractorForm.validTo} onChange={(e) => setContractorForm({ ...contractorForm, validTo: e.target.value })} className={inputCls} />
              <input type="number" min="0" max="100" value={contractorForm.safetyScore} onChange={(e) => setContractorForm({ ...contractorForm, safetyScore: e.target.value })} placeholder="تقييم السلامة" className={`${inputCls} w-24`} />
              <button onClick={() => run(() => service.saveContractor({ name: contractorForm.name, contactName: contractorForm.contactName || undefined, licenseRef: contractorForm.licenseRef || undefined, validTo: contractorForm.validTo || undefined, safetyScore: contractorForm.safetyScore === '' ? undefined : Number(contractorForm.safetyScore) }), 'تم حفظ المقاول.')} disabled={busy || !contractorForm.name.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">إضافة</button>
            </div>
          )}
        </div>
      )}

      {section === 'visitors' && (
        <div className="space-y-2">
          {reads.visitors.map((v: any) => (
            <div key={v.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-bold">{v.visitorName}</span>{v.company && <span className="text-muted">{v.company}</span>}
              <span>{v.area || '—'}</span><span className="text-muted">{String(v.entryAt).slice(0, 16).replace('T', ' ')}</span>
              {v.ppeProvided && <span className="rounded bg-success-soft px-1.5 text-[10px] text-success">PPE</span>}
              {v.inductionDone && <span className="rounded bg-info-soft px-1.5 text-[10px] text-info">إرشاد</span>}
              {canManage && <button onClick={() => run(() => service.checkOutVisitor(v.id), 'تم تسجيل خروج الزائر.')} className="mr-auto rounded border border-line px-2 py-0.5 text-[10px] font-bold">خروج</button>}
            </div>
          ))}
          {canManage && (
            <div className="flex flex-wrap items-center gap-1">
              <input value={visitorForm.visitorName} onChange={(e) => setVisitorForm({ ...visitorForm, visitorName: e.target.value })} placeholder="اسم الزائر" className={`${inputCls} w-32`} />
              <input value={visitorForm.company} onChange={(e) => setVisitorForm({ ...visitorForm, company: e.target.value })} placeholder="الشركة" className={`${inputCls} w-28`} />
              <select value={visitorForm.hostEmployeeId} onChange={(e) => setVisitorForm({ ...visitorForm, hostEmployeeId: e.target.value })} className={inputCls}><option value="">المضيف</option>{data.employees.map((e: any) => <option key={e.id} value={e.id}>{e.name}</option>)}</select>
              <input value={visitorForm.purpose} onChange={(e) => setVisitorForm({ ...visitorForm, purpose: e.target.value })} placeholder="الغرض" className={`${inputCls} flex-1`} />
              <label className="flex items-center gap-1"><input type="checkbox" checked={visitorForm.ppeProvided} onChange={(e) => setVisitorForm({ ...visitorForm, ppeProvided: e.target.checked })} />PPE</label>
              <label className="flex items-center gap-1"><input type="checkbox" checked={visitorForm.inductionDone} onChange={(e) => setVisitorForm({ ...visitorForm, inductionDone: e.target.checked })} />إرشاد</label>
              <button onClick={() => run(() => service.checkInVisitor({ visitorName: visitorForm.visitorName, company: visitorForm.company || undefined, hostEmployeeId: visitorForm.hostEmployeeId || undefined, purpose: visitorForm.purpose || undefined, ppeProvided: visitorForm.ppeProvided, inductionDone: visitorForm.inductionDone }), 'تم تسجيل دخول الزائر.')} disabled={busy || !visitorForm.visitorName.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">تسجيل دخول</button>
            </div>
          )}
        </div>
      )}

      {section === 'emergency' && (
        <div className="space-y-2">
          {reads.plans.map((p: any) => (
            <div key={p.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <Siren className="h-3.5 w-3.5 text-danger" /><span className="font-bold">{p.planName}</span>
              <span className="rounded bg-surface-muted px-1.5 text-[10px]">{p.planType}</span>
              <span>آخر تمرين {p.lastDrillAt || '—'}</span><span className={p.nextDrillAt && p.nextDrillAt < new Date().toISOString().slice(0, 10) ? 'font-bold text-danger' : 'text-muted'}>القادم {p.nextDrillAt || '—'}</span>
            </div>
          ))}
          {reads.fireTests.slice(0, 8).map((t: any) => (
            <div key={t.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-bold">{t.systemType}</span><span>{t.testedAt}</span>
              <span className={t.result === 'PASS' ? 'text-success' : 'text-danger'}>{t.result}</span>
              {t.nextDueAt && <span className="text-muted">القادم {t.nextDueAt}</span>}
            </div>
          ))}
          {canManage && (
            <>
              <div className="flex flex-wrap gap-1">
                <input value={emergencyForm.planName} onChange={(e) => setEmergencyForm({ ...emergencyForm, planName: e.target.value })} placeholder="اسم خطة الطوارئ" className={`${inputCls} flex-1`} />
                <select value={emergencyForm.planType} onChange={(e) => setEmergencyForm({ ...emergencyForm, planType: e.target.value })} className={inputCls}>{['EVACUATION', 'FIRE', 'CHEMICAL', 'EARTHQUAKE', 'MEDICAL', 'OTHER'].map((t) => <option key={t} value={t}>{t}</option>)}</select>
                <input value={emergencyForm.area} onChange={(e) => setEmergencyForm({ ...emergencyForm, area: e.target.value })} placeholder="المنطقة" className={`${inputCls} w-28`} />
                <input type="date" value={emergencyForm.lastDrillAt} onChange={(e) => setEmergencyForm({ ...emergencyForm, lastDrillAt: e.target.value })} className={inputCls} />
                <input type="date" value={emergencyForm.nextDrillAt} onChange={(e) => setEmergencyForm({ ...emergencyForm, nextDrillAt: e.target.value })} className={inputCls} />
                <button onClick={() => run(() => service.saveEmergencyPlan({ planName: emergencyForm.planName, planType: emergencyForm.planType, area: emergencyForm.area || undefined, lastDrillAt: emergencyForm.lastDrillAt || undefined, nextDrillAt: emergencyForm.nextDrillAt || undefined }), 'تم حفظ خطة الطوارئ.')} disabled={busy || !emergencyForm.planName.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ</button>
              </div>
              <div className="flex flex-wrap gap-1">
                <select id="hse-fire-type" className={inputCls}>{['ALARM', 'SPRINKLER', 'EXTINGUISHER', 'HYDRANT', 'SMOKE_DETECTOR'].map((t) => <option key={t} value={t}>{t}</option>)}</select>
                <input id="hse-fire-date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} className={inputCls} />
                <input id="hse-fire-next" type="date" className={inputCls} />
                <button onClick={() => {
                  const type = (document.getElementById('hse-fire-type') as HTMLSelectElement)?.value || 'ALARM';
                  const testedAt = (document.getElementById('hse-fire-date') as HTMLInputElement)?.value;
                  const nextDueAt = (document.getElementById('hse-fire-next') as HTMLInputElement)?.value;
                  if (testedAt) run(() => service.saveFireSystemTest({ systemType: type, testedAt, nextDueAt: nextDueAt || undefined, result: 'PASS' }), 'تم تسجيل اختبار نظام الحريق.');
                }} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">اختبار حريق</button>
              </div>
            </>
          )}
        </div>
      )}

      {section === 'environment' && (
        <div className="space-y-2">
          {reads.environment.map((e: any) => (
            <div key={e.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="rounded bg-surface-muted px-1.5 text-[10px]">{e.readingType}</span><span>{e.area || '—'}</span>
              <span className="font-bold">{e.value} {e.unit || ''}</span>
              {e.limitValue != null && <span className="text-muted">حد {e.limitValue}</span>}
              <span className={e.status === 'EXCEEDED' ? 'font-bold text-danger' : 'text-success'}>{e.status}</span>
              <span className="text-muted">{String(e.readingAt).slice(0, 16).replace('T', ' ')}</span>
            </div>
          ))}
          {canManage && (
            <div className="flex flex-wrap gap-1">
              <select value={envForm.readingType} onChange={(e) => setEnvForm({ ...envForm, readingType: e.target.value })} className={inputCls}>{['EMISSIONS', 'WASTE', 'WATER', 'ENERGY'].map((t) => <option key={t} value={t}>{t}</option>)}</select>
              <input value={envForm.area} onChange={(e) => setEnvForm({ ...envForm, area: e.target.value })} placeholder="المنطقة/المصدر" className={`${inputCls} w-32`} />
              <input type="number" value={envForm.value} onChange={(e) => setEnvForm({ ...envForm, value: e.target.value })} placeholder="القيمة" className={`${inputCls} w-20`} />
              <input value={envForm.unit} onChange={(e) => setEnvForm({ ...envForm, unit: e.target.value })} placeholder="الوحدة" className={`${inputCls} w-16`} />
              <input type="number" value={envForm.limitValue} onChange={(e) => setEnvForm({ ...envForm, limitValue: e.target.value })} placeholder="الحد" className={`${inputCls} w-20`} />
              <input type="datetime-local" value={envForm.readingAt} onChange={(e) => setEnvForm({ ...envForm, readingAt: e.target.value })} className={inputCls} />
              <button onClick={() => run(() => service.saveEnvironmentalReading({ readingType: envForm.readingType, area: envForm.area || undefined, value: Number(envForm.value) || 0, unit: envForm.unit || undefined, limitValue: envForm.limitValue === '' ? undefined : Number(envForm.limitValue), readingAt: new Date(envForm.readingAt).toISOString() }), 'تم تسجيل القراءة البيئية.')} disabled={busy || envForm.value === ''} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">تسجيل</button>
            </div>
          )}
        </div>
      )}

      {section === 'violations' && (
        <div className="space-y-2">
          {reads.violations.map((v: any) => (
            <div key={v.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1">
              <span className="font-mono text-[10px]">{v.violationDate}</span><span className="font-bold">{v.description}</span>
              <span>{v.workCenterName || v.employeeName || v.contractorName || '—'}</span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${v.severity === 'HIGH' || v.severity === 'CRITICAL' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{v.severity}</span>
              {v.fineAmount > 0 && <span>غرامة {v.fineAmount}</span>}
              <span>{v.status}</span>
            </div>
          ))}
          {canManage && (
            <div className="flex flex-wrap gap-1">
              <input type="date" value={violationForm.violationDate} onChange={(e) => setViolationForm({ ...violationForm, violationDate: e.target.value })} className={inputCls} />
              <select value={violationForm.workCenterId} onChange={(e) => setViolationForm({ ...violationForm, workCenterId: e.target.value })} className={inputCls}><option value="">مركز العمل</option>{data.workCenters.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
              <input value={violationForm.description} onChange={(e) => setViolationForm({ ...violationForm, description: e.target.value })} placeholder="وصف المخالفة" className={`${inputCls} flex-1`} />
              <select value={violationForm.severity} onChange={(e) => setViolationForm({ ...violationForm, severity: e.target.value })} className={inputCls}>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((s) => <option key={s} value={s}>{s}</option>)}</select>
              <input type="number" value={violationForm.fineAmount} onChange={(e) => setViolationForm({ ...violationForm, fineAmount: e.target.value })} placeholder="غرامة" className={`${inputCls} w-20`} />
              <button onClick={() => run(() => service.saveViolation({ violationDate: violationForm.violationDate, workCenterId: violationForm.workCenterId || undefined, description: violationForm.description, severity: violationForm.severity, fineAmount: Number(violationForm.fineAmount) || 0 }), 'تم تسجيل المخالفة.')} disabled={busy || !violationForm.description.trim()} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">تسجيل</button>
            </div>
          )}
        </div>
      )}

      {section === 'investigation' && (
        <div className="space-y-2">
          <select value={investigation.incidentId} onChange={(e) => setInvestigation({ ...investigation, incidentId: e.target.value })} className={inputCls}>
            <option value="">اختر حادثًا</option>
            {data.hseIncidents.map((i) => <option key={i.id} value={i.id}>{i.incidentDate} · {i.incidentType} · {i.description.slice(0, 40)}</option>)}
          </select>
          {investigation.incidentId && (() => {
            const incident = data.hseIncidents.find((i) => i.id === investigation.incidentId) as any;
            return (
              <div className="space-y-1 rounded border border-line p-2">
                <div className="flex flex-wrap gap-2"><span className="font-bold">{incident?.description}</span><span>{incident?.severity}</span><span>{incident?.status}</span>{incident?.approval_status && <span>اعتماد: {incident.approval_status}</span>}</div>
                {canManage && (
                  <>
                    <input value={investigation.rootCause} onChange={(e) => setInvestigation({ ...investigation, rootCause: e.target.value })} placeholder="السبب الجذري" className={`${inputCls} w-full`} />
                    <textarea value={investigation.whys} onChange={(e) => setInvestigation({ ...investigation, whys: e.target.value })} rows={2} placeholder="5 Whys مفصولة بـ ;" className={`${inputCls} w-full`} />
                    <div className="flex flex-wrap gap-1">
                      <select value={investigation.injuryClass} onChange={(e) => setInvestigation({ ...investigation, injuryClass: e.target.value })} className={inputCls}>{['', 'FIRST_AID', 'MTI', 'LTI', 'FATALITY', 'NEAR_MISS'].map((c) => <option key={c} value={c}>{c || 'تصنيف الإصابة'}</option>)}</select>
                      <input type="number" min="0" value={investigation.lostDays} onChange={(e) => setInvestigation({ ...investigation, lostDays: e.target.value })} placeholder="أيام فقد" className={`${inputCls} w-24`} />
                      <button onClick={() => run(() => service.updateIncidentInvestigation(investigation.incidentId, { rootCause: investigation.rootCause || undefined, fiveWhys: investigation.whys ? investigation.whys.split(';').map((w) => w.trim()).filter(Boolean) : undefined, injuryClass: investigation.injuryClass || undefined, lostDays: investigation.lostDays === '' ? undefined : Number(investigation.lostDays) }), 'تم حفظ التحقيق.')} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">حفظ التحقيق</button>
                      <button onClick={() => run(() => service.approveIncidentClosure(investigation.incidentId, 'APPROVED'), 'تم اعتماد إغلاق الحادث.')} className="rounded bg-success px-2 py-1 text-[10px] font-bold text-white">اعتماد الإغلاق</button>
                    </div>
                  </>
                )}
              </div>
            );
          })()}
        </div>
      )}
      {busy && <p className="text-center text-muted">جارٍ التنفيذ…</p>}
    </div>
  );
};

const Metric: React.FC<{ label: string; value: number | string; tone?: 'default' | 'danger' | 'warning' | 'success' }> = ({ label, value, tone = 'default' }) => (
  <div className="rounded bg-surface-muted/60 px-2 py-1">
    <span className="block text-[10px] text-muted">{label}</span>
    <span className={`font-black ${tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : tone === 'success' ? 'text-success' : 'text-ink'}`}>{typeof value === 'number' ? value.toLocaleString() : value}</span>
  </div>
);
