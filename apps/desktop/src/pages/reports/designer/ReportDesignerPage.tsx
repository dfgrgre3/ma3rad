import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { reportDesignerDomain } from '../../../services/domains/lan/routedDomains';
import { Download, FileBarChart2, Play, Plus, Save, Trash2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  ReportDesignerService, type Aggregate, type FilterOp, type ReportDefinition, type ReportDesign,
  type ReportResult, type Schedule, type SourceCatalogEntry,
} from '../../../services/domains/reports/ReportDesignerService';

const AGG_LABEL: Record<Aggregate, string> = { SUM: 'مجموع', COUNT: 'عدد', AVG: 'متوسط', MIN: 'أصغر', MAX: 'أكبر' };
const OPS: Record<'text' | 'number' | 'date', Array<[FilterOp, string]>> = {
  text: [['=', 'يساوي'], ['!=', 'لا يساوي'], ['CONTAINS', 'يحتوي'], ['IN', 'ضمن (فاصلة)']],
  number: [['=', '='], ['!=', '≠'], ['>', '>'], ['>=', '≥'], ['<', '<'], ['<=', '≤']],
  date: [['=', 'يساوي'], ['>=', 'من'], ['<=', 'إلى']],
};
const STATUS: Record<ReportDesign['status'], { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة', cls: 'bg-surface-muted text-muted' },
  PUBLISHED: { label: 'منشور', cls: 'bg-success-soft text-success' },
  SUSPENDED: { label: 'موقوف', cls: 'bg-warning-soft text-warning' },
};
const emptyDef = (source: string): ReportDefinition => ({ source, dimensions: [], measures: [], filters: [], limit: 1000 });

export const ReportDesignerPage: React.FC = () => {
  const service = useMemo(() => reportDesignerDomain.create(), []);
  const toast = useToast();
  const can = usePermission();
  const canExport = can('reports.export');
  const [catalog, setCatalog] = useState<SourceCatalogEntry[]>([]);
  const [designs, setDesigns] = useState<ReportDesign[]>([]);
  const [current, setCurrent] = useState<ReportDesign | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [def, setDef] = useState<ReportDefinition>(emptyDef(''));
  const [result, setResult] = useState<ReportResult | null>(null);
  const [runs, setRuns] = useState<Array<{ trigger: string; status: string; rowCount: number; durationMs: number; error: string | null; runAt: string }>>([]);
  const [measure, setMeasure] = useState({ field: '', agg: 'SUM' as Aggregate });
  const [filter, setFilter] = useState({ field: '', op: '=' as FilterOp, value: '' });

  const source = catalog.find((c) => c.key === def.source);
  const fieldOf = (k: string) => source?.fields.find((f) => f.key === k);
  const mine = current ? current.isMine : true;

  const refresh = useCallback(() => {
    try { setDesigns(service.getDesigns()); } catch (e: any) { toast.error(e?.message || 'تعذر تحميل التقارير'); }
  }, [service, toast]);

  useEffect(() => {
    try {
      const cat = service.getCatalog();
      setCatalog(cat);
      const first = cat.find((c) => c.allowed);
      if (first) setDef(emptyDef(first.key));
    } catch (e: any) { toast.error(e?.message || 'تعذر تحميل المصادر'); }
    refresh();
    void Promise.resolve(service.runDueSchedules()).catch(() => { /* scheduler is best-effort */ });
  }, [service, toast, refresh]);

  const open = (d: ReportDesign) => {
    setCurrent(d); setName(d.name); setDescription(d.description || ''); setDef(d.definition); setResult(null);
    try { setRuns(service.getRuns(d.id)); } catch { setRuns([]); }
  };
  const fresh = () => {
    setCurrent(null); setName(''); setDescription(''); setResult(null); setRuns([]);
    const first = catalog.find((c) => c.allowed);
    setDef(emptyDef(first?.key || ''));
  };
  const act = async (fn: () => unknown | Promise<unknown>, ok?: string) => {
    try { await fn(); if (ok) toast.success(ok); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); refresh(); }
  };
  const reloadCurrent = async (id: string) => {
    const list = service.getDesigns();
    setDesigns(list);
    const d = list.find((x) => x.id === id);
    if (d) { setCurrent(d); try { setRuns(service.getRuns(id)); } catch { /* ignore */ } }
  };

  const toggleDim = (k: string) => setDef((d) => ({ ...d, dimensions: d.dimensions.includes(k) ? d.dimensions.filter((x) => x !== k) : [...d.dimensions, k] }));

  const save = () => act(async () => {
    const d = await service.save({ id: current?.id, name, description, definition: def });
    setCurrent(d); await reloadCurrent(d.id);
  }, 'تم الحفظ');

  const download = () => act(() => {
    if (!current) return;
    const blob = new Blob([service.exportCsv(current.id)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `${current.name}.csv`; a.click(); URL.revokeObjectURL(url);
  });

  const sortKeys = [
    ...def.dimensions.map((k) => ({ key: k, label: fieldOf(k)?.label || k })),
    ...def.measures.map((m) => ({ key: `${m.agg.toLowerCase()}_${m.field}`, label: `${fieldOf(m.field)?.label} (${AGG_LABEL[m.agg]})` })),
  ];

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<FileBarChart2 className="h-5 w-5" />}
        eyebrow="التقارير"
        title="مصمم التقارير"
        description="ابنِ تقريرًا من مصادر بيانات معتمدة (أبعاد + مقاييس + شروط) بدون SQL حر. اختبره ثم انشره للآخرين. صلاحية المصدر وفروعك تُطبَّق تلقائيًا."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-2 rounded-[2px] border border-line bg-surface p-2">
          <button onClick={fresh} className="inline-flex w-full items-center justify-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Plus className="h-3.5 w-3.5" />تقرير جديد</button>
          <ul className="space-y-1">
            {designs.length === 0 && <li className="p-2 text-xs text-muted">لا توجد تقارير.</li>}
            {designs.map((d) => (
              <li key={d.id}>
                <button onClick={() => open(d)} className={`w-full rounded border px-2 py-1.5 text-right text-xs ${current?.id === d.id ? 'border-primary bg-accent-soft' : 'border-line'}`}>
                  <div className="font-bold">{d.name}</div>
                  <div className="flex items-center gap-1.5 text-[10px] text-muted">
                    <span className={`rounded-full px-1.5 py-0.5 font-bold ${STATUS[d.status].cls}`}>{STATUS[d.status].label}</span>
                    <span>{d.sourceLabel}</span>{!d.isMine && <span>• {d.ownerName}</span>}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </aside>

        <div className="space-y-3">
          <section className="space-y-3 rounded-[2px] border border-line bg-surface p-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <input value={name} disabled={!mine} onChange={(e) => setName(e.target.value)} placeholder="اسم التقرير" className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
              <input value={description} disabled={!mine} onChange={(e) => setDescription(e.target.value)} placeholder="وصف (اختياري)" className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
              <select value={def.source} disabled={!mine || !!current} onChange={(e) => setDef(emptyDef(e.target.value))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs">
                {catalog.map((c) => <option key={c.key} value={c.key} disabled={!c.allowed}>{c.label}{c.allowed ? '' : ' (بدون صلاحية)'}</option>)}
              </select>
            </div>

            {source && (
              <>
                <div>
                  <h4 className="mb-1 text-xs font-bold">الأبعاد (التجميع حسب)</h4>
                  <div className="flex flex-wrap gap-1.5">
                    {source.fields.map((f) => (
                      <label key={f.key} className={`cursor-pointer rounded border px-2 py-1 text-[11px] ${def.dimensions.includes(f.key) ? 'border-primary bg-accent-soft font-bold' : 'border-line'}`}>
                        <input type="checkbox" className="hidden" disabled={!mine} checked={def.dimensions.includes(f.key)} onChange={() => toggleDim(f.key)} />{f.label}
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <h4 className="mb-1 text-xs font-bold">المقاييس</h4>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {def.measures.map((m, i) => (
                      <span key={i} className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-1 text-[11px] font-bold text-primary">
                        {fieldOf(m.field)?.label} ({AGG_LABEL[m.agg]})
                        {mine && <button onClick={() => setDef((d) => ({ ...d, measures: d.measures.filter((_, x) => x !== i) }))}><Trash2 className="h-3 w-3" /></button>}
                      </span>
                    ))}
                    {mine && (
                      <>
                        <select value={measure.agg} onChange={(e) => setMeasure((m) => ({ ...m, agg: e.target.value as Aggregate }))} className="rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]">{(Object.keys(AGG_LABEL) as Aggregate[]).map((a) => <option key={a} value={a}>{AGG_LABEL[a]}</option>)}</select>
                        <select value={measure.field} onChange={(e) => setMeasure((m) => ({ ...m, field: e.target.value }))} className="rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]">
                          <option value="">الحقل</option>{source.fields.filter((f) => measure.agg === 'COUNT' || f.type === 'number').map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                        </select>
                        <button disabled={!measure.field} onClick={() => { setDef((d) => ({ ...d, measures: [...d.measures, { field: measure.field, agg: measure.agg }] })); setMeasure((m) => ({ ...m, field: '' })); }} className="rounded border border-primary p-1 text-primary disabled:opacity-40"><Plus className="h-3 w-3" /></button>
                      </>
                    )}
                  </div>
                </div>

                <div>
                  <h4 className="mb-1 text-xs font-bold">الشروط</h4>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {def.filters.map((f, i) => (
                      <span key={i} className="inline-flex items-center gap-1 rounded bg-surface-muted px-2 py-1 text-[11px]">
                        {fieldOf(f.field)?.label} {f.op} {Array.isArray(f.value) ? f.value.join(', ') : String(f.value)}
                        {mine && <button onClick={() => setDef((d) => ({ ...d, filters: d.filters.filter((_, x) => x !== i) }))}><Trash2 className="h-3 w-3" /></button>}
                      </span>
                    ))}
                    {mine && (
                      <>
                        <select value={filter.field} onChange={(e) => { const t = fieldOf(e.target.value)?.type || 'text'; setFilter({ field: e.target.value, op: OPS[t][0][0], value: '' }); }} className="rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]"><option value="">الحقل</option>{source.fields.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select>
                        <select value={filter.op} onChange={(e) => setFilter((f) => ({ ...f, op: e.target.value as FilterOp }))} className="rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]">{(OPS[fieldOf(filter.field)?.type || 'text']).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                        <input type={fieldOf(filter.field)?.type === 'date' ? 'date' : 'text'} value={filter.value} onChange={(e) => setFilter((f) => ({ ...f, value: e.target.value }))} placeholder="القيمة" className="w-32 rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]" />
                        <button disabled={!filter.field || filter.value === ''} onClick={() => { setDef((d) => ({ ...d, filters: [...d.filters, { field: filter.field, op: filter.op, value: filter.op === 'IN' ? filter.value.split(',').map((x) => x.trim()).filter(Boolean) : filter.value }] })); setFilter((f) => ({ ...f, value: '' })); }} className="rounded border border-primary p-1 text-primary disabled:opacity-40"><Plus className="h-3 w-3" /></button>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <label>فرز</label>
                  <select disabled={!mine} value={def.sort?.key || ''} onChange={(e) => setDef((d) => ({ ...d, sort: e.target.value ? { key: e.target.value, dir: d.sort?.dir || 'DESC' } : undefined }))} className="rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]"><option value="">بدون</option>{sortKeys.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</select>
                  <select disabled={!mine || !def.sort} value={def.sort?.dir || 'DESC'} onChange={(e) => setDef((d) => d.sort ? { ...d, sort: { ...d.sort, dir: e.target.value as 'ASC' | 'DESC' } } : d)} className="rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]"><option value="DESC">تنازلي</option><option value="ASC">تصاعدي</option></select>
                  <label>الحد</label>
                  <input disabled={!mine} type="number" min="1" max="5000" value={def.limit ?? 1000} onChange={(e) => setDef((d) => ({ ...d, limit: Number(e.target.value) }))} className="w-20 rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]" />
                </div>
              </>
            )}

            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
              {mine && <button onClick={save} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Save className="h-3.5 w-3.5" />حفظ</button>}
              {current && mine && <button onClick={() => act(async () => { setResult(await service.test(current.id)); await reloadCurrent(current.id); }, 'نجح الاختبار')} className="inline-flex items-center gap-1 rounded border border-primary px-3 py-1.5 text-xs font-bold text-primary"><Play className="h-3.5 w-3.5" />اختبار</button>}
              {current && <button onClick={() => act(async () => { setResult(await service.run(current.id)); await reloadCurrent(current.id); })} className="rounded border border-line px-3 py-1.5 text-xs font-bold">تشغيل</button>}
              {current && mine && current.status !== 'PUBLISHED' && <button disabled={!current.testedAt} title={current.testedAt ? '' : 'اختبر التقرير أولًا'} onClick={() => act(async () => { await service.publish(current.id); await reloadCurrent(current.id); }, 'تم النشر')} className="rounded bg-success px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">نشر</button>}
              {current && mine && current.status === 'PUBLISHED' && <button onClick={() => act(async () => { await service.suspend(current.id); await reloadCurrent(current.id); }, 'تم الإيقاف')} className="rounded border border-warning px-3 py-1.5 text-xs font-bold text-warning">إيقاف</button>}
              {current && canExport && <button onClick={download} className="inline-flex items-center gap-1 rounded border border-line px-3 py-1.5 text-xs font-bold"><Download className="h-3.5 w-3.5" />CSV</button>}
              {current && mine && current.status === 'PUBLISHED' && (
                <select value={current.schedule} title="مراقبة تشغيل مجدولة: يُنفَّذ التقرير ويُسجَّل نجاحه دون حفظ المخرجات" onChange={(e) => act(async () => { await service.setSchedule(current.id, e.target.value as Schedule); await reloadCurrent(current.id); })} className="rounded border border-line bg-surface-muted px-1.5 py-1 text-[11px]">
                  <option value="NONE">بدون جدولة</option><option value="DAILY">يوميًا</option><option value="WEEKLY">أسبوعيًا</option><option value="MONTHLY">شهريًا</option>
                </select>
              )}
              {current && mine && <button onClick={() => { if (window.confirm('حذف التقرير؟')) act(async () => { await service.remove(current.id); fresh(); refresh(); }, 'تم الحذف'); }} className="mr-auto rounded border border-danger p-1.5 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>}
            </div>
            {current && <p className="text-[11px] text-muted">الحالة: {STATUS[current.status].label}{current.testedAt ? ' • تم اختباره' : ' • لم يُختبر'}{current.schedule !== 'NONE' ? ` • جدولة ${current.schedule}` : ''} • الجدولة تسجل صحة التشغيل فقط ولا تحفظ المخرجات.</p>}
          </section>

          {result && (
            <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
              <div className="border-b border-line px-3 py-1.5 text-[11px] text-muted">{result.rows.length} صف • {result.durationMs}ms{result.truncated ? ' • تم قطع النتائج عند الحد' : ''}</div>
              <table className="w-full text-right text-xs">
                <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr>{result.columns.map((c) => <th key={c.key} className="px-3 py-2">{c.label}</th>)}</tr></thead>
                <tbody className="divide-y divide-line">
                  {result.rows.length === 0 ? <tr><td colSpan={result.columns.length} className="px-3 py-6 text-center text-muted">لا توجد بيانات.</td></tr> : result.rows.map((r, i) => (
                    <tr key={i}>{result.columns.map((c) => <td key={c.key} className={`px-3 py-1.5 ${c.type === 'number' ? 'font-mono' : ''}`}>{r[c.key] ?? '—'}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {runs.length > 0 && (
            <section className="rounded-[2px] border border-line bg-surface p-3">
              <h4 className="mb-1 text-xs font-bold">سجل التشغيل</h4>
              <ul className="space-y-0.5 text-[11px]">
                {runs.map((r, i) => <li key={i} className="flex gap-2"><span className="font-mono text-muted">{r.runAt.slice(0, 16).replace('T', ' ')}</span><span>{r.trigger}</span><span className={r.status === 'OK' ? 'text-success' : 'text-danger'}>{r.status}</span><span>{r.rowCount} صف • {r.durationMs}ms</span>{r.error && <span className="text-danger">{r.error}</span>}</li>)}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

export default ReportDesignerPage;
