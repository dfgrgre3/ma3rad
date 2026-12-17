import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { productionCloseDomain } from '../../../../services/domains/lan/routedDomains';
import { AlertTriangle, CheckCircle2, ListChecks, Lock, Printer, RotateCcw, Settings2, XCircle } from 'lucide-react';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import {
  AVAILABLE_CLOSING_CHECKS,
  type CloseCandidateRow, type CloseChecklist, type CloseReadiness,
} from '../../../../services/domains/manufacturing/ManufacturingService/closing';
import type { TabProps } from './OverviewTab';
import { AuthService } from '../../../../services/domains/auth/AuthService';

export const CloseReviewTab: React.FC<TabProps> = ({ reload, toast, siteId }) => {
  const service = useMemo(() => productionCloseDomain.create(), []);
  const can = usePermission();
  const canClose = can('manufacturing.manage') || can('manufacturing.orders.execute');
  const canReopen = can('manufacturing.manage');
  const canConfigure = can('manufacturing.manage');
  const [rows, setRows] = useState<CloseCandidateRow[]>([]);
  const [filter, setFilter] = useState<'open' | 'closed' | 'all'>('open');
  const [active, setActive] = useState<CloseReadiness | null>(null);
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [attestations, setAttestations] = useState<string[]>([]);
  const [savedReports, setSavedReports] = useState<Array<{ id: string; contentHash: string; createdAt: string }>>([]);
  const currentUserId = AuthService.getCurrentUser()?.id ?? '';
  const [checklists, setChecklists] = useState<CloseChecklist[]>([]);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [checklistForm, setChecklistForm] = useState<{ id: string; name: string; plantType: string; items: Record<string, { on: boolean; required: boolean }> }>({
    id: '', name: '', plantType: '', items: {},
  });

  const refresh = useCallback(() => {
    try { setRows(service.getCloseCandidates(siteId || undefined)); } catch (e: any) { toast.error(e?.message || 'تعذر تحميل الأوامر'); }
  }, [service, toast, siteId]);
  useEffect(() => { refresh(); }, [refresh]);

  const open = (orderId: string) => {
    try {
      setAttestations([]);
      setActive(service.getCloseReadiness(orderId, []));
      setNote(''); setReason('');
      try { setSavedReports(service.getClosureReports(orderId)); } catch { setSavedReports([]); }
    } catch (e: any) { toast.error(e?.message || 'تعذر فحص الأمر'); }
  };

  /** Re-runs readiness with the current attestation set (checklist items change the gates). */
  const toggleAttestation = (key: string) => {
    if (!active) return;
    const next = attestations.includes(key) ? attestations.filter((k) => k !== key) : [...attestations, key];
    setAttestations(next);
    try { setActive(service.getCloseReadiness(active.orderId, next)); } catch (e: any) { toast.error(e?.message || 'تعذر إعادة الفحص'); }
  };

  const loadChecklists = () => {
    try { setChecklists(service.getCloseChecklists({ includeInactive: true })); } catch (e: any) { toast.error(e?.message || 'تعذر تحميل قوائم التحقق'); }
  };

  const openChecklistEditor = (checklist?: CloseChecklist) => {
    loadChecklists();
    const items: Record<string, { on: boolean; required: boolean }> = {};
    for (const known of AVAILABLE_CLOSING_CHECKS) {
      const existing = checklist?.items.find((item) => item.key === known.key);
      items[known.key] = { on: Boolean(existing), required: Boolean(existing?.required) };
    }
    setChecklistForm({ id: checklist?.id ?? '', name: checklist?.name ?? '', plantType: checklist?.plantType ?? '', items });
    setChecklistOpen(true);
  };

  const saveChecklist = async () => {
    try {
      const items = AVAILABLE_CLOSING_CHECKS
        .filter((known) => checklistForm.items[known.key]?.on)
        .map((known) => ({
          key: known.key, label: known.label, kind: known.kind,
          severity: 'WARN' as const, required: Boolean(checklistForm.items[known.key]?.required),
        }));
      await service.saveCloseChecklist({
        id: checklistForm.id || undefined,
        name: checklistForm.name,
        plantType: checklistForm.plantType.trim() || null,
        items,
      });
      toast.success('تم حفظ قائمة التحقق.');
      loadChecklists();
      if (active) setActive(service.getCloseReadiness(active.orderId, attestations));
    } catch (e: any) { toast.error(e?.message || 'تعذر حفظ قائمة التحقق'); }
  };

  const deactivateChecklist = async (id: string) => {
    try { await service.deactivateCloseChecklist(id); toast.success('تم تعطيل القائمة.'); loadChecklists(); }
    catch (e: any) { toast.error(e?.message || 'تعذر التعطيل'); }
  };

  const printClosureReport = async () => {
    if (!active) return;
    const esc = (v: unknown) => String(v ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
    const win = window.open('', '_blank');
    if (!win) { toast.error('المتصفح منع فتح التقرير.'); return; }
    const cost = active.costSummary;
    const html = `<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>تقرير إغلاق ${esc(active.orderNumber)}</title>
<style>body{font-family:Tahoma;padding:24px}h1{font-size:18px}h2{font-size:13px;margin-top:18px;border-bottom:2px solid #333;padding-bottom:3px}table{width:100%;border-collapse:collapse;font-size:11px}td,th{border:1px solid #888;padding:4px 6px;text-align:right}.ok{color:#1a7f37}.bad{color:#c62828}.muted{color:#666;font-size:10px}</style></head><body>
<h1>تقرير إغلاق أمر إنتاج رسمي</h1>
<p class="muted">الأمر: <b>${esc(active.orderNumber)}</b> · المنتج: ${esc(active.productName)} · الحالة: ${esc(active.orderStatus)} · التاريخ: ${esc(new Date().toISOString().slice(0, 16).replace('T', ' '))}</p>
<p class="muted">قائمة التحقق المطبقة: ${esc(active.checklist?.name ?? 'الافتراضية')} (${esc(active.checklist?.id ?? 'builtin')})</p>
<h2>بوابات الإغلاق</h2><table><thead><tr><th>البند</th><th>النوع</th><th>النتيجة</th><th>التفاصيل</th></tr></thead><tbody>
${active.checks.map((c) => `<tr><td>${esc(c.label)}</td><td>${c.severity === 'BLOCK' ? 'مانع' : 'تنبيه'}</td><td class="${c.ok ? 'ok' : 'bad'}">${c.ok ? 'مستوفى' : 'غير مستوفى'}</td><td>${esc(c.detail)}</td></tr>`).join('')}
</tbody></table>
<h2>ملخص التكلفة</h2><table><tbody>
<tr><td>تكلفة المواد الفعلية / القياسية</td><td>${cost.materialActual} / ${cost.materialStandard}</td><td>الفرق ${cost.materialVariance}</td></tr>
<tr><td>تكلفة العمالة الفعلية / القياسية</td><td>${cost.laborActual} / ${cost.laborStandard}</td><td>الفرق ${cost.laborVariance}</td></tr>
<tr><td>التكلفة الفعلية / القياسية</td><td>${cost.actualCost} / ${cost.standardCost}</td><td>الفرق ${cost.totalVariance}</td></tr>
<tr><td>قيمة WIP المسوّاة</td><td colspan="2">${cost.wipValue}</td></tr>
</tbody></table>
<h2>القرار</h2><p class="muted">${active.isClosed ? `مغلق بواسطة ${esc(active.closure?.closedBy ?? '')} في ${esc(active.closure?.closedAt ?? '')} — ${esc(active.closure?.varianceNote ?? '')}` : 'بانتظار القرار'}</p>
<p class="muted">توقيعات: مدير الإنتاج ____________ · الجودة ____________ · التخطيط ____________</p>
</body></html>`;
    win.document.write(html);
    win.document.close(); win.focus(); win.print();
    try {
      const saved = await service.saveClosureReport(active.orderId, html);
      setSavedReports(service.getClosureReports(active.orderId));
      toast.success(`حُفظ تقرير الإغلاق الرسمي (${saved.contentHash}).`);
    } catch (e: any) { toast.error(e?.message || 'تعذر حفظ التقرير الرسمي.'); }
  };

  const act = async (fn: () => CloseReadiness | Promise<CloseReadiness>, okMessage: string) => {
    try { setActive(await fn()); refresh(); reload(); toast.success(okMessage); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); }
  };

  const visible = rows.filter((r) => filter === 'all' || (filter === 'closed' ? r.isClosed : !r.isClosed));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted">لا يُغلق أمر الإنتاج إلا بعد فحص البوابات المفتوحة (عمليات، جودة، إعادة تشغيل، توقفات، نقص مواد) وتبرير فروقات الناتج والاستهلاك.</p>
        <div className="flex gap-1.5">
          {canConfigure && (
            <button onClick={() => openChecklistEditor()} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold text-ink-secondary hover:border-primary hover:text-primary">
              <Settings2 className="h-3.5 w-3.5" /> قوائم التحقق
            </button>
          )}
          {([['open', 'بانتظار الإغلاق'], ['closed', 'مغلقة'], ['all', 'الكل']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={`rounded px-3 py-1.5 text-xs font-bold ${filter === k ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>{l}</button>
          ))}
        </div>
      </div>

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr><th className="px-3 py-2">الأمر</th><th className="px-3 py-2">المنتج</th><th className="px-3 py-2">المخطط</th><th className="px-3 py-2">المنتَج</th><th className="px-3 py-2">اكتمل في</th><th className="px-3 py-2">الحالة</th><th className="px-3 py-2"></th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visible.length === 0 ? <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">لا توجد أوامر.</td></tr> : visible.map((r) => (
              <tr key={r.orderId} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2 font-mono font-bold text-primary">{r.orderNumber}</td>
                <td className="px-3 py-2 font-bold">{r.productName}</td>
                <td className="px-3 py-2">{r.quantity}</td>
                <td className={`px-3 py-2 ${r.producedQty < r.quantity ? 'text-warning font-bold' : ''}`}>{r.producedQty}</td>
                <td className="px-3 py-2 font-mono">{r.completedAt?.slice(0, 10) || '—'}</td>
                <td className="px-3 py-2">{r.isClosed ? <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">مغلق</span> : <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">بانتظار المراجعة</span>}</td>
                <td className="px-3 py-2"><button onClick={() => open(r.orderId)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">مراجعة</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {active && (
        <Modal open onClose={() => setActive(null)} title={`مراجعة إغلاق ${active.orderNumber} — ${active.productName}`} size="xl">
          <div className="space-y-3">
            {active.isClosed && (
              <div className="rounded border border-success/30 bg-success-soft px-3 py-2 text-xs font-bold text-success">
                <Lock className="ml-1 inline h-3.5 w-3.5" />الأمر مغلق منذ {active.closure?.closedAt?.slice(0, 10)}{active.closure?.varianceNote ? ` — ${active.closure.varianceNote}` : ''}
              </div>
            )}
            {active.closure?.status === 'REOPENED' && (
              <div className="rounded border border-warning/30 bg-warning-soft px-3 py-2 text-xs font-bold text-warning">أُعيد فتحه: {active.closure.reopenReason}</div>
            )}

            <ul className="space-y-1">
              {active.checks.map((c) => (
                <li key={c.key} className="flex items-center gap-2 rounded border border-line px-2 py-1.5 text-xs">
                  {c.ok ? <CheckCircle2 className="h-4 w-4 text-success" /> : c.severity === 'BLOCK' ? <XCircle className="h-4 w-4 text-danger" /> : <AlertTriangle className="h-4 w-4 text-warning" />}
                  <span className="font-bold">{c.label}</span>
                  <span className="text-muted">{c.detail}</span>
                  <span className={`mr-auto rounded px-1.5 py-0.5 text-[10px] font-bold ${c.severity === 'BLOCK' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{c.severity === 'BLOCK' ? 'مانع' : 'تنبيه'}</span>
                </li>
              ))}
            </ul>

            {active.variances.length > 0 && (
              <div className="overflow-x-auto rounded border border-line">
                <table className="w-full text-right text-xs">
                  <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-2 py-1.5">الخامة</th><th className="px-2 py-1.5">المتوقع</th><th className="px-2 py-1.5">الصافي المستهلك</th><th className="px-2 py-1.5">الانحراف</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {active.variances.map((v) => (
                      <tr key={v.productId}><td className="px-2 py-1.5 font-bold">{v.productName}</td><td className="px-2 py-1.5">{v.expectedQty}</td><td className="px-2 py-1.5">{v.netConsumedQty}</td><td className={`px-2 py-1.5 font-mono ${Math.abs(v.variancePct) > 5 ? 'font-bold text-warning' : ''}`}>{v.variancePct}%</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="rounded border border-line bg-surface-muted/40 p-2">
              <div className="mb-1 flex items-center justify-between">
                <p className="text-[11px] font-black text-ink">ملخص التكلفة والفروق (فعلي مقابل قياسي)</p>
                <span className="text-[10px] text-muted">القائمة: {active.checklist?.name ?? 'الافتراضية'}</span>
              </div>
              <div className="grid grid-cols-2 gap-1 text-[11px] sm:grid-cols-4">
                {([
                  ['مواد فعلية', active.costSummary.materialActual], ['مواد قياسية', active.costSummary.materialStandard],
                  ['فرق المواد', active.costSummary.materialVariance], ['فرق العمالة', active.costSummary.laborVariance],
                  ['تكلفة فعلية', active.costSummary.actualCost], ['تكلفة قياسية', active.costSummary.standardCost],
                  ['إجمالي الفرق', active.costSummary.totalVariance], ['WIP المسوّاة', active.costSummary.wipValue],
                ] as Array<[string, number]>).map(([label, value]) => (
                  <div key={label} className="rounded border border-line bg-surface px-1.5 py-1">
                    <span className="block text-[9px] text-muted">{label}</span>
                    <b className={value > 0 && label.startsWith('فرق') ? 'text-danger' : ''}>{value.toLocaleString()}</b>
                  </div>
                ))}
              </div>
            </div>

            {(active.checklist?.items ?? []).some((item) => item.kind === 'ATTEST') && (
              <div className="rounded border border-line p-2 text-xs">
                <p className="mb-1 font-bold text-ink-secondary">قائمة تحقق الإغلاق — بنود تتطلب تأكيدًا صريحًا:</p>
                <ul className="space-y-1">
                  {active.checklist!.items.filter((item) => item.kind === 'ATTEST').map((item) => (
                    <li key={item.key}>
                      <label className="flex items-center gap-2">
                        <input type="checkbox" checked={attestations.includes(item.key)} onChange={() => toggleAttestation(item.key)} />
                        <span className="font-bold">{item.label}</span>
                        <span className="text-[10px] text-muted">{item.required ? 'إلزامي' : 'اختياري'}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {!active.isClosed && canClose && (
              <div className="space-y-2">
                {active.needsVarianceNote && (
                  <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="مبرر الفروقات (إلزامي لوجود تنبيهات)" className="w-full rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <button disabled={!active.canClose} onClick={() => act(() => service.closeOrder(active.orderId, { varianceNote: note, attestations }), 'تم إغلاق الأمر')} className="inline-flex items-center gap-1 rounded bg-success px-4 py-1.5 text-xs font-bold text-white disabled:opacity-40"><Lock className="h-3.5 w-3.5" />اعتماد الإغلاق</button>
                  <button type="button" onClick={() => void printClosureReport()} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold text-ink-secondary hover:border-primary hover:text-primary"><Printer className="h-3.5 w-3.5" />تقرير الإغلاق الرسمي</button>
                </div>
                {savedReports.length > 0 && (
                  <p className="text-[10px] text-muted">
                    تقارير محفوظة: {savedReports.slice(0, 5).map((report) => `${report.createdAt.slice(0, 16).replace('T', ' ')} (${report.contentHash.slice(0, 6)})`).join(' · ')}
                  </p>
                )}
                {!active.canClose && <p className="text-[11px] text-danger">عالج الموانع أولًا لتفعيل الإغلاق.</p>}
              </div>
            )}
            {active.isClosed && canReopen && (
              <div className="space-y-2 rounded border border-warning/30 bg-warning-soft/30 p-2">
                {active.closure?.reopenRequestedAt ? (
                  <>
                    <p className="text-[11px] font-bold text-warning">
                      طلب إعادة فتح معلق منذ {active.closure.reopenRequestedAt.slice(0, 16).replace('T', ' ')} — السبب: {active.closure.reopenRequestReason}
                    </p>
                    <div className="flex gap-2">
                      <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="ملاحظة الاعتماد (اختياري)" className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                      <button
                        disabled={active.closure.reopenRequestedBy === currentUserId}
                        title={active.closure.reopenRequestedBy === currentUserId ? 'يلزم مستخدم آخر (فصل واجبات)' : undefined}
                        onClick={() => act(() => service.approveReopenOrder(active.orderId, reason), 'تمت إعادة فتح الأمر')}
                        className="inline-flex items-center gap-1 rounded bg-warning px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />اعتماد إعادة الفتح
                      </button>
                    </div>
                    {active.closure.reopenRequestedBy === currentUserId && <p className="text-[10px] font-bold text-danger">لا يمكنك اعتماد طلب قدّمته بنفسك — يلزم مدير آخر.</p>}
                  </>
                ) : (
                  <div className="flex gap-2">
                    <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="سبب إعادة الفتح (طلب)" className="flex-1 rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
                    <button onClick={() => act(() => service.requestReopenOrder(active.orderId, reason), 'تم إرسال طلب إعادة الفتح للاعتماد')} className="inline-flex items-center gap-1 rounded border border-warning px-3 py-1.5 text-xs font-bold text-warning"><RotateCcw className="h-3.5 w-3.5" />طلب إعادة فتح</button>
                  </div>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}

      {checklistOpen && (
        <Modal open onClose={() => setChecklistOpen(false)} title="قوائم تحقق الإغلاق (قابلة للتهيئة)" size="xl">
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">اسم القائمة *</span>
                <input value={checklistForm.name} onChange={(e) => setChecklistForm({ ...checklistForm, name: e.target.value })} className="w-full rounded border border-line px-2 py-1.5 text-xs" placeholder="مثال: قائمة إغلاق مصنع الأدوية" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-ink-secondary">نوع المصنع (اختياري)</span>
                <input value={checklistForm.plantType} onChange={(e) => setChecklistForm({ ...checklistForm, plantType: e.target.value })} className="w-full rounded border border-line px-2 py-1.5 text-xs" placeholder="مثال: تصنيع — تُطابق sites.plant_type" />
              </label>
            </div>
            <div className="rounded border border-line p-2">
              <p className="mb-1 text-xs font-bold text-ink-secondary">بنود القائمة:</p>
              <ul className="grid gap-1 sm:grid-cols-2">
                {AVAILABLE_CLOSING_CHECKS.map((known) => {
                  const row = checklistForm.items[known.key] ?? { on: false, required: false };
                  return (
                    <li key={known.key} className="flex items-center gap-2 rounded border border-line px-2 py-1 text-[11px]">
                      <input type="checkbox" checked={row.on} onChange={(e) => setChecklistForm({ ...checklistForm, items: { ...checklistForm.items, [known.key]: { ...row, on: e.target.checked } } })} />
                      <span className="font-bold">{known.label}</span>
                      <span className="rounded bg-surface-sunken px-1 text-[9px] text-muted">{known.kind === 'AUTO' ? 'آلي' : 'تأكيد يدوي'}</span>
                      <label className="mr-auto flex items-center gap-1 text-[10px] text-muted">
                        <input type="checkbox" disabled={!row.on} checked={row.required} onChange={(e) => setChecklistForm({ ...checklistForm, items: { ...checklistForm.items, [known.key]: { ...row, required: e.target.checked } } })} />
                        إلزامي (مانع)
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setChecklistOpen(false)} className="rounded border border-line px-3 py-1.5 text-xs font-bold text-ink-secondary">إغلاق</button>
              <button onClick={saveChecklist} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><ListChecks className="h-3.5 w-3.5" />{checklistForm.id ? 'حفظ التعديل' : 'إنشاء القائمة'}</button>
            </div>
            <div className="border-t border-line pt-2">
              <p className="mb-1 text-xs font-bold text-ink-secondary">القوائم الحالية ({checklists.length}):</p>
              {checklists.length === 0 ? <p className="text-[11px] text-muted">لا توجد قوائم مخصصة — تُستخدم القائمة الافتراضية المدمجة.</p> : (
                <ul className="space-y-1">
                  {checklists.map((checklist) => (
                    <li key={checklist.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1 text-[11px]">
                      <span className="font-bold">{checklist.name}</span>
                      <span className="text-muted">{checklist.plantType || 'كل المصانع'} · {checklist.items.length} بندًا</span>
                      <span className={`rounded-full px-1.5 text-[9px] font-bold ${checklist.isActive ? 'bg-success-soft text-success' : 'bg-surface-sunken text-muted'}`}>{checklist.isActive ? 'نشطة' : 'معطلة'}</span>
                      <span className="mr-auto flex gap-1">
                        <button onClick={() => openChecklistEditor(checklist)} className="rounded bg-accent-soft px-1.5 py-0.5 font-bold text-primary">تعديل</button>
                        {checklist.isActive && <button onClick={() => deactivateChecklist(checklist.id)} className="rounded bg-danger-soft px-1.5 py-0.5 font-bold text-danger">تعطيل</button>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
