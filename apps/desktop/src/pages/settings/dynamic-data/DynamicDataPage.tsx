import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { dynamicDataDomain } from '../../../services/domains/lan/routedDomains';
import { DataTable } from '../../../components/ui/DataTable';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Link } from 'react-router-dom';
import * as XLSX from 'xlsx';
import { ArrowDownAZ, Download, FilePlus2, Pencil, RotateCcw, Search, Trash2 } from 'lucide-react';
import { DynamicDataService, DynamicEntity, DynamicField, DynamicRecord } from '../../../services/infrastructure/data/DynamicDataService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';

export const DynamicDataPage: React.FC = () => {
  const service=useMemo(()=>dynamicDataDomain.create(),[]);
  const canManage=usePermission()('settings.dynamic_data.manage');
  const canExport=usePermission()('settings.dynamic_data.export')||canManage;
  const [entities,setEntities]=useState<DynamicEntity[]>([]); const [entityId,setEntityId]=useState('');
  const [records,setRecords]=useState<DynamicRecord[]>([]); const [batches,setBatches]=useState<Array<{id:string;sourceName:string;status:string;importedCount:number;createdAt:string}>>([]);
  const [totalRecords,setTotalRecords]=useState(0);
  const [loadedPage,setLoadedPage]=useState(1);
  const [search,setSearch]=useState(''); const [sortKey,setSortKey]=useState(''); const [sortDesc,setSortDesc]=useState(false);
  const [filterKey,setFilterKey]=useState(''); const [filterValue,setFilterValue]=useState('');
  const [message,setMessage]=useState(''); const [editing,setEditing]=useState<string|null>(null); const [draft,setDraft]=useState<Record<string,unknown>>({});
  const [newField,setNewField]=useState({label:'',type:'text' as DynamicField['type'],required:false}); const [newRelation,setNewRelation]=useState({name:'',sourceField:'',targetEntityId:'',targetField:''});
  const selected=entities.find(e=>e.id===entityId);
  const refresh=useCallback(()=>{try{const list=service.listEntities();setEntities(list);if(entityId&&!list.some(e=>e.id===entityId))setEntityId('');}catch(e:any){setMessage(e.message);}},[service,entityId]);
  const loadRecords=useCallback((pageNumber=1,append=false)=>{try{const result=service.listRecords(entityId,search,pageNumber,200);setTotalRecords(result.total);setRecords(old=>append?[...old,...result.rows]:result.rows);setLoadedPage(pageNumber);}catch(e:any){setMessage(e.message);}},[service,entityId,search]);
  useEffect(()=>{refresh();},[refresh]);
  useEffect(()=>{setLoadedPage(1);if(!entityId){setRecords([]);setTotalRecords(0);setBatches([]);return;}loadRecords();try{setBatches(service.getBatches(entityId));}catch(e:any){setMessage(e.message);}},[entityId,search,loadRecords,service]);
  const loadMore=()=>{if(records.length>=totalRecords)return;loadRecords(loadedPage+1,true);};

  const sorted=useMemo(()=>{const list=records.filter(r=>!filterKey||String(r.values[filterKey]??'').toLocaleLowerCase().includes(filterValue.toLocaleLowerCase()));if(sortKey)list.sort((a,b)=>{const av=a.values[sortKey],bv=b.values[sortKey];const cmp=String(av??'').localeCompare(String(bv??''),undefined,{numeric:true,sensitivity:'base'});return sortDesc?-cmp:cmp;});return list;},[records,sortKey,sortDesc,filterKey,filterValue]);
  const exportRows=()=>{if(!selected||!canExport)return;try{const all=service.listAllRecords(entityId);const rows=all.map(r=>Object.fromEntries(selected.fields.map(f=>[f.label,r.values[f.key]??''])));const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,XLSX.utils.json_to_sheet(rows),selected.name.slice(0,31));XLSX.writeFile(wb,`${selected.name}.xlsx`);}catch(e:any){setMessage(e?.message||'تعذر تصدير السجلات.');}};
  const beginEdit=(record:DynamicRecord)=>{if(!canManage)return;setEditing(record.id);setDraft({...record.values});};
  const saveEdit=async()=>{if(!canManage||!editing)return;try{if(editing==='__new__')await service.createRecord(entityId,draft);else await service.updateRecord(editing,draft);setMessage('تم حفظ السجل.');setEditing(null);setDraft({});loadRecords();refresh();}catch(e:any){setMessage(e.message);}};
  const deleteRecord=async(record:DynamicRecord)=>{if(!canManage)return;if(!window.confirm('حذف هذا السجل؟ لا يمكن التراجع عن حذف سجل مفرد.'))return;try{await service.deleteRecord(record.id);loadRecords();setMessage('تم حذف السجل.');}catch(e:any){setMessage(e.message);}};
  const addField=async()=>{if(!canManage||!selected||!newField.label.trim())return;try{await service.addField(selected.id,{...newField,required:newField.required});refresh();setNewField({label:'',type:'text',required:false});setMessage('تمت إضافة الحقل.');}catch(e:any){setMessage(e.message);}};
  const addRelation=async()=>{if(!canManage||!selected||!newRelation.name.trim()||!newRelation.sourceField||!newRelation.targetEntityId)return;try{const next=[...selected.relations,{...newRelation}];await service.updateEntityRelations(selected.id,next);refresh();setNewRelation({name:'',sourceField:'',targetEntityId:'',targetField:''});setMessage('تم حفظ تعريف العلاقة.');}catch(e:any){setMessage(e.message);}};
  const rollback=async(batchId:string)=>{if(!canManage)return;if(!window.confirm('سيتم حذف كل السجلات التي أضافتها هذه الدفعة. متابعة؟'))return;try{const count=await service.rollbackBatch(batchId);setMessage(`تم التراجع عن الدفعة وحذف ${count} سجل.`);loadRecords();setBatches(service.getBatches(entityId));refresh();}catch(e:any){setMessage(e.message);}};

  return <div className="w-full space-y-5 p-4 md:p-8">
    {/* Sub Navigation Bar */}
    <div className="flex items-center gap-2 border-b border-line pb-3">
      <Link
        to="/data-import"
        className="px-4 py-2 rounded-xl text-xs font-black text-ink-secondary hover:bg-surface-sunken transition"
      >
        مركز استيراد الملفات (جداول البيانات وCSV)
      </Link>
      <Link
        to="/data-import/types"
        className="px-4 py-2 rounded-xl text-xs font-black bg-primary text-white shadow-sm"
      >
        إدارة أنواع البيانات المرنة والسجلات
      </Link>
    </div>

    <PageHeader title="إدارة أنواع البيانات المرنة" description="تعريفات الأنواع والحقول تبقى محفوظة لإعادة استخدامها بعد كل استيراد." actions={<Link to="/data-import" className="rounded-xl bg-primary hover:bg-primary px-4 py-2.5 text-sm font-black text-white transition">استيراد ملف جديد</Link>} />
    {message&&<div className="rounded-xl bg-accent-soft p-3 text-sm font-bold text-primary">{message}</div>}
    <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="rounded-2xl border border-line bg-surface p-4"><div className="mb-3 flex items-center justify-between"><h2 className="font-black">أنواع البيانات</h2><button onClick={refresh} className="text-xs font-bold text-primary">تحديث</button></div><div className="space-y-2">{entities.map(e=><button key={e.id} onClick={()=>setEntityId(e.id)} className={`w-full rounded-xl p-3 text-right ${entityId===e.id?'bg-accent-soft text-primary':'bg-surface-muted text-ink'}`}><span className="block text-sm font-black">{e.name}</span><span className="mt-1 block text-xs">{e.fields.length} حقل · {e.recordCount||0} سجل</span></button>)}{!entities.length&&<p className="rounded-xl bg-surface-muted p-3 text-xs text-muted">لا توجد أنواع مرنة بعد. ارفع ملفًا غير مطابق للأنواع المعروفة.</p>}</div></aside>
      <main className="min-w-0 space-y-5">
        {!selected?<div className="rounded-2xl border border-dashed border-line-strong bg-surface p-12 text-center text-sm text-muted">اختر نوع بيانات لعرض سجلاته وحقوله وعلاقاته.</div>:<>
          <section className="rounded-2xl border border-line bg-surface p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl font-black">{selected.name}</h2><p className="mt-1 text-xs text-muted">أُنشئ {new Date(selected.createdAt).toLocaleString()}</p></div><button onClick={exportRows} disabled={!canExport} className="inline-flex items-center gap-2 rounded-xl border border-line px-3 py-2 text-xs font-black disabled:opacity-40"><Download className="h-4 w-4"/>تصدير جدول بيانات</button></div>
            <div className="mt-4 grid gap-4 md:grid-cols-2"><div><h3 className="mb-2 text-sm font-black">الحقول</h3><div className="flex flex-wrap gap-2">{selected.fields.map(f=><span key={f.key} className="rounded-lg bg-surface-sunken px-2.5 py-1.5 text-xs"><b>{f.label}</b><span className="mr-1 text-muted">{f.type}</span>{f.relationCandidate&&<span className="mr-1 text-primary">مرشح علاقة: {f.relationCandidate}</span>}</span>)}</div><div className="mt-3 flex flex-wrap gap-2"><input value={newField.label} onChange={e=>setNewField({...newField,label:e.target.value})} placeholder="اسم الحقل الجديد" className="min-w-36 flex-1 rounded-lg border border-line px-2.5 py-2 text-xs"/><select value={newField.type} onChange={e=>setNewField({...newField,type:e.target.value as DynamicField['type']})} className="rounded-lg border border-line px-2 py-2 text-xs"><option value="text">نص</option><option value="number">رقم</option><option value="boolean">نعم/لا</option><option value="date">تاريخ</option><option value="json">بيانات مركبة</option></select><label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={newField.required} onChange={e=>setNewField({...newField,required:e.target.checked})}/>إلزامي</label><button onClick={addField} disabled={!canManage} className="rounded-lg bg-primary px-3 py-2 text-xs font-black text-white"><FilePlus2 className="inline h-4 w-4"/> إضافة</button></div></div>
              <div><h3 className="mb-2 text-sm font-black">العلاقات المعرفة</h3><div className="space-y-1">{selected.relations.map((r,i)=><p key={i} className="rounded-lg bg-accent-soft p-2 text-xs">{String(r.name)}: {String(r.sourceField)} ← {entities.find(e=>e.id===r.targetEntityId)?.name||'نوع محذوف'}.{String(r.targetField||'id')}</p>)}</div><div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2"><input value={newRelation.name} onChange={e=>setNewRelation({...newRelation,name:e.target.value})} placeholder="اسم العلاقة" className="rounded-lg border border-line px-2 py-2 text-xs"/><select value={newRelation.sourceField} onChange={e=>setNewRelation({...newRelation,sourceField:e.target.value})} className="rounded-lg border border-line px-2 py-2 text-xs"><option value="">الحقل المحلي</option>{selected.fields.map(f=><option key={f.key} value={f.key}>{f.label}</option>)}</select><select value={newRelation.targetEntityId} onChange={e=>setNewRelation({...newRelation,targetEntityId:e.target.value,targetField:''})} className="rounded-lg border border-line px-2 py-2 text-xs"><option value="">النوع المرتبط</option>{entities.filter(e=>e.id!==selected.id).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select><select value={newRelation.targetField} onChange={e=>setNewRelation({...newRelation,targetField:e.target.value})} className="rounded-lg border border-line px-2 py-2 text-xs"><option value="">الحقل المرتبط (المعرف الافتراضي)</option>{(entities.find(e=>e.id===newRelation.targetEntityId)?.fields||[]).map(f=><option key={f.key} value={f.key}>{f.label}</option>)}</select></div><button onClick={addRelation} disabled={!canManage} className="mt-2 rounded-lg bg-accent-soft px-3 py-2 text-xs font-black text-primary">حفظ علاقة</button></div>
            </div>
          </section>
          <section className="overflow-hidden rounded-2xl border border-line bg-surface">
            <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
              <label className="flex min-w-52 flex-1 items-center gap-2 rounded-lg border border-line px-3">
                <Search className="h-4 w-4 text-muted"/>
                <input value={search} onChange={e=>setSearch(e.target.value)} placeholder="بحث في كل الحقول..." className="w-full py-2 text-sm outline-none"/>
              </label>
              <select value={filterKey} onChange={e=>setFilterKey(e.target.value)} className="rounded-lg border border-line px-2 py-2 text-xs"><option value="">كل الحقول</option>{selected.fields.map(f=><option key={f.key} value={f.key}>{f.label}</option>)}</select>
              <input value={filterValue} onChange={e=>setFilterValue(e.target.value)} placeholder="قيمة التصفية" className="w-32 rounded-lg border border-line px-2 py-2 text-xs"/>
              <select value={sortKey} onChange={e=>setSortKey(e.target.value)} className="rounded-lg border border-line px-2 py-2 text-xs"><option value="">الترتيب الافتراضي</option>{selected.fields.map(f=><option key={f.key} value={f.key}>{f.label}</option>)}</select>
              <button onClick={()=>setSortDesc(x=>!x)} className="rounded-lg border border-line p-2" title="عكس اتجاه الترتيب"><ArrowDownAZ className="h-4 w-4"/></button>
              <button onClick={()=>{setEditing('__new__');setDraft({});}} disabled={!canManage || editing!==null} className="rounded-lg bg-success px-3 py-2 text-xs font-black text-white disabled:opacity-40">إضافة سجل</button>
              <span className="text-xs text-muted">{sorted.length} ظاهر · تم تحميل {records.length} من {totalRecords} سجل</span>
            </div>
            <div className="overflow-auto">
              <DataTable
              ariaLabel="البيانات الديناميكية"
              rows={(editing === '__new__' ? [{ __new: true, id: '__new__' } as any, ...sorted] : sorted) as any[]}
              rowKey={(record: any) => String(record.id)}
                            tableClassName="text-xs"
              rowClassName={(record: any) => record.__new ? 'border-b border-success-border bg-success-soft' : ''}
              columns={[
                {
                  key: 'actions', header: 'إجراءات',
                  render: (record: any) => editing === record.id || record.__new ? (
                    <span className="whitespace-nowrap">
                      <button onClick={saveEdit} className="ml-2 font-black text-success">حفظ</button>
                      <button onClick={() => setEditing(null)} className="font-bold text-muted">إلغاء</button>
                    </span>
                  ) : (
                    <span className="whitespace-nowrap">
                      <button onClick={() => beginEdit(record)} disabled={!canManage} className="ml-2 text-primary" title="تعديل"><Pencil className="h-4 w-4" /></button>
                      <button onClick={() => deleteRecord(record)} disabled={!canManage} className="text-danger" title="حذف"><Trash2 className="h-4 w-4" /></button>
                    </span>
                  ),
                },
                ...selected.fields.map((f: any) => ({
                  key: f.key,
                  header: f.label,
                  headerClassName: 'max-w-52',
                  className: 'max-w-52 min-w-32 truncate p-2',
                  render: (record: any) => {
                    if (record.__new || editing === record.id) {
                      return (
                        <input
                          type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'}
                          value={String(draft[f.key] ?? '')}
                          onChange={(e) => setDraft({ ...draft, [f.key]: f.type === 'number' ? Number(e.target.value) : e.target.value })}
                          className="w-full rounded border px-2 py-1.5"
                        />
                      );
                    }
                    return <span>{typeof record.values[f.key] === 'object' ? JSON.stringify(record.values[f.key]) : String(record.values[f.key] ?? '')}</span>;
                  },
                })),
              ]}
            />
              {!records.length&&editing!=='__new__'&&<p className="p-8 text-center text-sm text-muted">لا توجد سجلات مطابقة.</p>}
            </div>
            {records.length<totalRecords&&<div className="border-t border-line p-3 text-center"><button type="button" onClick={loadMore} className="rounded-lg bg-accent-soft px-4 py-2 text-xs font-black text-primary hover:bg-accent-soft">تحميل المزيد ({records.length} من {totalRecords})</button></div>}
          </section>
          <section className="rounded-2xl border border-line bg-surface p-4"><h3 className="mb-3 flex items-center gap-2 text-sm font-black"><RotateCcw className="h-4 w-4"/>سجل الاستيراد والتراجع</h3>{batches.map(b=><div key={b.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-xs"><span>{b.sourceName} · {b.importedCount} سجل · {b.status} · {new Date(b.createdAt).toLocaleString()}</span>{b.status!=='ROLLED_BACK'&&<button onClick={()=>rollback(b.id)} disabled={!canManage} className="font-black text-danger">تراجع عن الدفعة</button>}</div>)}</section>
        </>}
      </main>
    </div>
  </div>;
};
