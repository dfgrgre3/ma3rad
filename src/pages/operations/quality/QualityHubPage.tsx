import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, Plus, Search, ShieldAlert } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import {
  QualityHubService,
  type CapaItem,
  type InspectionResult,
  type InspectionStage,
  type QualityInspection,
} from '../../../services/domains/operations/QualityHubService';

const STAGE_LABEL: Record<InspectionStage, string> = {
  IQC: 'فحص واردات الموردين (IQC)',
  IN_PROCESS: 'فحص أثناء الإنتاج',
  FINAL: 'فحص المنتج النهائي',
  DELIVERY: 'فحص التسليم للعميل',
};

const RESULT_META: Record<InspectionResult, { label: string; cls: string }> = {
  PASS: { label: 'مقبول', cls: 'bg-success-soft text-success' },
  FAIL: { label: 'مرفوض', cls: 'bg-danger-soft text-danger' },
  CONDITIONAL: { label: 'مقبول بشروط', cls: 'bg-warning-soft text-warning' },
};

export const QualityHubPage: React.FC = () => {
  const service = useMemo(() => new QualityHubService(), []);
  const [tab, setTab] = useState<'inspections' | 'capa'>('inspections');
  const [search, setSearch] = useState('');
  const [inspections, setInspections] = useState<QualityInspection[]>([]);
  const [capas, setCapas] = useState<CapaItem[]>([]);

  useEffect(() => {
    try {
      setInspections(service.getInspections());
      setCapas(service.getCapas());
    } catch {
      setInspections([]);
      setCapas([]);
    }
  }, [service]);

  const [inspForm, setInspForm] = useState({
    stage: 'IQC' as InspectionStage,
    itemName: '',
    reference: '',
    result: 'PASS' as InspectionResult,
    notes: '',
  });

  const [capaForm, setCapaForm] = useState({
    issue: '',
    action: '',
    owner: '',
  });

  const addInspection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inspForm.itemName.trim()) return;
    const created = service.addInspection({
      stage: inspForm.stage,
      itemName: inspForm.itemName.trim(),
      reference: inspForm.reference.trim() || '—',
      result: inspForm.result,
      notes: inspForm.notes.trim() || '—',
    });
    setInspections((prev) => [created, ...prev]);
    setInspForm({ stage: 'IQC', itemName: '', reference: '', result: 'PASS', notes: '' });
  };

  const addCapa = (e: React.FormEvent) => {
    e.preventDefault();
    if (!capaForm.issue.trim() || !capaForm.action.trim()) return;
    const created = service.addCapa({
      issue: capaForm.issue.trim(),
      action: capaForm.action.trim(),
      owner: capaForm.owner.trim() || '—',
    });
    setCapas((prev) => [created, ...prev]);
    setCapaForm({ issue: '', action: '', owner: '' });
  };

  const passCount = inspections.filter((i) => i.result === 'PASS').length;
  const failCount = inspections.filter((i) => i.result === 'FAIL').length;
  const openCapas = capas.filter((c) => c.status === 'OPEN').length;

  const filteredInsp = useMemo(
    () =>
      inspections.filter(
        (i) =>
          !search.trim() ||
          i.code.toLowerCase().includes(search.toLowerCase()) ||
          i.itemName.toLowerCase().includes(search.toLowerCase())
      ),
    [inspections, search]
  );

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<ClipboardCheck className="h-5 w-5" />}
        eyebrow="الجودة والاعتماد"
        title="مركز الجودة المستقل (Quality Hub)"
        description="فحص واردات الموردين (IQC)، فحص الإنتاج والتسليم، ومعالجة عدم المطابقة والإجراءات التصحيحية (CAPA)."
      />

      {/* KPIs */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">إجمالي الفحوصات</div>
          <div className="mt-1 text-2xl font-black text-ink">{inspections.length}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>حالات القبول</span>
            <CheckCircle2 className="h-4 w-4 text-success" />
          </div>
          <div className="mt-1 text-2xl font-black text-success">{passCount}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">حالات الرفض</div>
          <div className="mt-1 text-2xl font-black text-danger">{failCount}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>إجراءات CAPA مفتوحة</span>
            <ShieldAlert className="h-4 w-4 text-warning" />
          </div>
          <div className="mt-1 text-2xl font-black text-warning">{openCapas}</div>
        </div>
      </section>

      {/* Tabs & Search */}
      <section className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setTab('inspections')}
            className={`rounded-[2px] px-3 py-1.5 text-xs font-bold ${
              tab === 'inspections' ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'
            }`}
          >
            نقاط الفحص ({inspections.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('capa')}
            className={`rounded-[2px] px-3 py-1.5 text-xs font-bold ${
              tab === 'capa' ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'
            }`}
          >
            عدم المطابقة CAPA ({capas.length})
          </button>
        </div>

        <div className="relative">
          <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث..."
            className="min-h-8 rounded-[2px] border border-line bg-surface-muted pr-8 pl-3 text-xs focus:border-primary focus:outline-none"
          />
        </div>
      </section>

      {tab === 'inspections' ? (
        <>
          <form onSubmit={addInspection} className="grid grid-cols-1 gap-2 rounded-[2px] border border-line bg-surface p-3 sm:grid-cols-6">
            <select
              value={inspForm.stage}
              onChange={(e) => setInspForm((f) => ({ ...f, stage: e.target.value as InspectionStage }))}
              className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs"
            >
              {Object.entries(STAGE_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="الصنف / المنتج"
              value={inspForm.itemName}
              onChange={(e) => setInspForm((f) => ({ ...f, itemName: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              placeholder="المرجع (أمر شراء / تشغيل)"
              value={inspForm.reference}
              onChange={(e) => setInspForm((f) => ({ ...f, reference: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <select
              value={inspForm.result}
              onChange={(e) => setInspForm((f) => ({ ...f, result: e.target.value as InspectionResult }))}
              className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs"
            >
              <option value="PASS">مقبول</option>
              <option value="CONDITIONAL">مقبول بشروط</option>
              <option value="FAIL">مرفوض</option>
            </select>
            <input
              type="text"
              placeholder="ملاحظات"
              value={inspForm.notes}
              onChange={(e) => setInspForm((f) => ({ ...f, notes: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              تسجيل فحص
            </button>
          </form>

          <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                <tr>
                  <th className="px-3 py-2 font-bold">الكود</th>
                  <th className="px-3 py-2 font-bold">نقطة الفحص</th>
                  <th className="px-3 py-2 font-bold">الصنف</th>
                  <th className="px-3 py-2 font-bold">المرجع</th>
                  <th className="px-3 py-2 font-bold">النتيجة</th>
                  <th className="px-3 py-2 font-bold">التاريخ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filteredInsp.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-muted">
                      لا توجد سجلات فحص جودة.
                    </td>
                  </tr>
                ) : (
                  filteredInsp.map((i) => {
                    const rm = RESULT_META[i.result];
                    return (
                      <tr key={i.id} className="hover:bg-surface-muted/40">
                        <td className="px-3 py-2.5 font-mono font-bold text-primary">{i.code}</td>
                        <td className="px-3 py-2.5">{STAGE_LABEL[i.stage]}</td>
                        <td className="px-3 py-2.5 font-bold">{i.itemName}</td>
                        <td className="px-3 py-2.5 font-mono text-muted">{i.reference}</td>
                        <td className="px-3 py-2.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${rm.cls}`}>
                            {rm.label}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-muted">{i.date}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </section>
        </>
      ) : (
        <>
          <form onSubmit={addCapa} className="grid grid-cols-1 gap-2 rounded-[2px] border border-line bg-surface p-3 sm:grid-cols-4">
            <input
              type="text"
              required
              placeholder="وصف عدم المطابقة"
              value={capaForm.issue}
              onChange={(e) => setCapaForm((f) => ({ ...f, issue: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              required
              placeholder="الإجراء التصحيحي / الوقائي"
              value={capaForm.action}
              onChange={(e) => setCapaForm((f) => ({ ...f, action: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <input
              type="text"
              placeholder="المسؤول"
              value={capaForm.owner}
              onChange={(e) => setCapaForm((f) => ({ ...f, owner: e.target.value }))}
              className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
            >
              <Plus className="h-3.5 w-3.5" />
              فتح CAPA
            </button>
          </form>

          <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                <tr>
                  <th className="px-3 py-2 font-bold">الكود</th>
                  <th className="px-3 py-2 font-bold">عدم المطابقة</th>
                  <th className="px-3 py-2 font-bold">الإجراء التصحيحي</th>
                  <th className="px-3 py-2 font-bold">المسؤول</th>
                  <th className="px-3 py-2 font-bold">الحالة</th>
                  <th className="px-3 py-2 font-bold">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {capas.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-muted">
                      لا توجد حالات عدم مطابقة مسجلة.
                    </td>
                  </tr>
                ) : (
                  capas.map((c) => (
                    <tr key={c.id} className="hover:bg-surface-muted/40">
                      <td className="px-3 py-2.5 font-mono font-bold text-primary">{c.code}</td>
                      <td className="px-3 py-2.5 font-bold">{c.issue}</td>
                      <td className="px-3 py-2.5">{c.action}</td>
                      <td className="px-3 py-2.5">{c.owner}</td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            c.status === 'CLOSED'
                              ? 'bg-success-soft text-success'
                              : 'bg-warning-soft text-warning'
                          }`}
                        >
                          {c.status === 'CLOSED' ? 'مغلق' : 'مفتوح'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        {c.status === 'OPEN' && (
                          <button
                            type="button"
                            onClick={() => {
                              service.closeCapa(c.id);
                              setCapas((prev) =>
                                prev.map((x) => (x.id === c.id ? { ...x, status: 'CLOSED' } : x))
                              );
                            }}
                            className="rounded bg-success-soft px-2 py-1 text-[10px] font-bold text-success"
                          >
                            إغلاق
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
};
export default QualityHubPage;
