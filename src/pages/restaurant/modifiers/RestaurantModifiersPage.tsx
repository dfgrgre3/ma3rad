import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Layers, ToggleLeft, ToggleRight, Link2, FlaskConical } from 'lucide-react';
import { blockedReason, ruleViolations } from '../../../services/domains/restaurant/modifierRules';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import type { RestaurantMenuItem, RestaurantModifierGroup } from '../../../services/domains/restaurant/types';
import { ConfirmModal } from '../shared/ConfirmModal';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { createRoutedRestaurantMenuService } from '../../../services/domains/restaurant/restaurantMenuLanOps';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

interface GroupForm { id?: string; name: string; isRequired: boolean; selection: 'SINGLE' | 'MULTI'; minSelect: number; maxSelect: number; freeSelectCount: number; sortOrder: number; serviceModes: string[] }
interface ModForm { id?: string; name: string; price: number; sortOrder: number; maxQuantity: number | ''; childGroupId: string }
const emptyGroup: GroupForm = { name: '', isRequired: false, selection: 'SINGLE', minSelect: 0, maxSelect: 1, freeSelectCount: 0, sortOrder: 0, serviceModes: [] };
const emptyMod: ModForm = { name: '', price: 0, sortOrder: 0, maxQuantity: '', childGroupId: '' };
const GROUP_MODE_OPTIONS: Array<[string, string]> = [['DINE_IN', 'صالة'], ['TAKEAWAY', 'سفري'], ['DELIVERY', 'توصيل'], ['COUNTER', 'كاونتر'], ['QR', 'QR']];

export const RestaurantModifiersPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantMenuService(), []);
  const [loading, setLoading] = useState(true);
  const [pendingConfirm, setPendingConfirm] = useState<{ title: string; message: string; run: () => void } | null>(null);

  const [groups, setGroups] = useState<RestaurantModifierGroup[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [groupForm, setGroupForm] = useState<GroupForm | null>(null);
  const [modForm, setModForm] = useState<ModForm | null>(null);
  const [busy, setBusy] = useState(false);
  const [menuItems, setMenuItems] = useState<RestaurantMenuItem[]>([]);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkIds, setLinkIds] = useState<string[]>([]);
  const [testSelected, setTestSelected] = useState<string[]>([]);
  const [testSize, setTestSize] = useState('');

  useEffect(() => { setTestSelected([]); setTestSize(''); }, [selectedId]);

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      const g = service.getModifierGroups();
      setGroups(g);
      setMenuItems(service.getMenuItems({ includeHidden: true }));
      if (!selectedId && g.length) setSelectedId(g[0].id);
      if (selectedId && !g.find((x) => x.id === selectedId)) setSelectedId(g[0]?.id ?? '');
    } catch (e: any) {
      toast.error('تعذر تحميل الإضافات', e?.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const selected = groups.find((g) => g.id === selectedId) ?? null;
  const linkedItems = selected ? menuItems.filter((m) => m.modifierGroupIds.includes(selected.id)) : [];

  const saveLinks = async () => {
    if (!selected) return;
    try {
      await service.setGroupMenuItems(selected.id, linkIds);
      toast.success('تم ربط المجموعة بالمنتجات');
      setLinkOpen(false); load();
    } catch (e: any) { toast.error('تعذر الربط', e?.message); }
  };

  const saveGroup = async () => {
    if (!groupForm) return;
    setBusy(true);
    try {
      const { selection, ...rest } = groupForm;
      await service.saveModifierGroup({
        ...rest,
        // single choice = exactly one selectable option; multiple = caller-defined max (0 = unlimited)
        maxSelect: selection === 'SINGLE' ? 1 : rest.maxSelect === 1 ? 0 : rest.maxSelect,
        freeSelectCount: selection === 'SINGLE' ? Math.min(rest.freeSelectCount, 1) : rest.freeSelectCount,
        serviceModes: rest.serviceModes?.length ? (rest.serviceModes as never[]) : null,
      });
      toast.success('تم حفظ المجموعة');
      setGroupForm(null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const saveMod = async () => {
    if (!modForm || !selectedId) return;
    setBusy(true);
    try {
      await service.saveModifier({
        ...modForm, groupId: selectedId,
        maxQuantity: modForm.maxQuantity === '' ? null : Number(modForm.maxQuantity),
        childGroupId: modForm.childGroupId || null,
      });
      toast.success('تم حفظ الإضافة');
      setModForm(null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="الإضافات (Modifiers)" description="مجموعات الإضافات وخياراتها — تُعرض عند اختيار الصنف في نقطة البيع"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="مجموعات الإضافات" fileName="restaurant-modifiers"
              columns={[{ key: 'group', label: 'المجموعة' }, { key: 'rule', label: 'القاعدة' }, { key: 'modifier', label: 'الإضافة' }, { key: 'price', label: 'السعر', type: 'number' }, { key: 'status', label: 'الحالة' }]}
              rows={groups.flatMap((g) => g.modifiers.map((m) => ({
                group: g.name, rule: g.isRequired ? 'إلزامية' : 'اختيارية', modifier: m.name, price: m.priceMinor / 100, status: m.isActive ? 'نشطة' : 'موقوفة',
              })))}
            />
            <Button variant="primary" leadingIcon={<Plus size={16} />} onClick={() => setGroupForm({ ...emptyGroup })}>مجموعة جديدة</Button>
          </div>
        )} />
      <ConfirmModal open={!!pendingConfirm} title={pendingConfirm?.title ?? ''} message={pendingConfirm?.message ?? ''} confirmLabel="حذف"
        onConfirm={() => { const c = pendingConfirm; setPendingConfirm(null); c?.run(); }} onClose={() => setPendingConfirm(null)} />

      {loading ? <LoadingState /> : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="p-3">
            <h3 className="mb-2 px-1 text-sm font-semibold flex items-center gap-2"><Layers size={15} /> المجموعات</h3>
            <div className="space-y-1">
              {groups.map((g) => (
                <button key={g.id} onClick={() => setSelectedId(g.id)}
                  className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm ${selectedId === g.id ? 'bg-[var(--cerami-primary)] text-white' : 'hover:bg-[var(--cerami-surface-2)]'}`}>
                  <span>{g.name}{g.isRequired && <span className="ms-1 text-danger">*</span>}</span>
                  <span className="text-xs opacity-70">{g.modifiers.length}</span>
                </button>
              ))}
              {groups.length === 0 && <p className="p-4 text-center text-sm text-[var(--cerami-muted)]">لا توجد مجموعات</p>}
            </div>
          </Card>

          <Card className="p-4 lg:col-span-2">
            {!selected ? <p className="py-8 text-center text-[var(--cerami-muted)]">اختر مجموعة أو أنشئ واحدة</p> : (
              <>
                <div className="mb-3 flex items-center justify-between">
                  <div>
                    <h3 className="font-bold">{selected.name}</h3>
                    <p className="text-xs text-[var(--cerami-muted)]">
                      {selected.isRequired ? 'إلزامية' : 'اختيارية'} — {selected.maxSelect === 1 ? 'اختيار واحد' : 'اختيار متعدد'} — اختر {selected.minSelect}{selected.maxSelect > 0 ? ` إلى ${selected.maxSelect}` : ' أو أكثر'}
                      {selected.freeSelectCount > 0 ? ` — أول ${selected.freeSelectCount} مجانًا` : ''}
                    </p>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" iconOnly title="تعديل المجموعة" leadingIcon={<Pencil size={14} />}
                      onClick={() => setGroupForm({ id: selected.id, name: selected.name, isRequired: selected.isRequired, selection: selected.maxSelect === 1 ? 'SINGLE' : 'MULTI', minSelect: selected.minSelect, maxSelect: selected.maxSelect, freeSelectCount: selected.freeSelectCount, sortOrder: selected.sortOrder, serviceModes: selected.serviceModes ?? [] })} />
                    <Button size="sm" variant="ghost" iconOnly title="حذف المجموعة" leadingIcon={<Trash2 size={14} className="text-danger" />}
                      onClick={() => setPendingConfirm({ title: 'حذف مجموعة', message: `حذف المجموعة «${selected.name}» وكل إضافاتها؟`, run: async () => { try { await service.deleteModifierGroup(selected.id); setSelectedId(''); load(); } catch (e: any) { toast.error(e?.message); } } })} />
                    <Button size="sm" variant="secondary" leadingIcon={<Link2 size={14} />} onClick={() => { setLinkIds(linkedItems.map((m) => m.id)); setLinkOpen(true); }}>ربط بمنتجات</Button>
                    <Button size="sm" variant="primary" leadingIcon={<Plus size={14} />} onClick={() => setModForm({ ...emptyMod, sortOrder: selected.modifiers.length })}>إضافة</Button>
                  </div>
                </div>
                <p className="mb-3 text-xs text-[var(--cerami-muted)]">
                  المنتجات المرتبطة ({linkedItems.length}): {linkedItems.length ? linkedItems.map((m) => m.productName).join('، ') : 'لا يوجد — اضغط «ربط بمنتجات»'}
                </p>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-[var(--cerami-muted)]">
                      <th className="py-2 text-start font-medium">الإضافة</th>
                      <th className="py-2 text-start font-medium">السعر الإضافي</th>
                      <th className="py-2 text-start font-medium">الحالة</th>
                      <th className="py-2"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {selected.modifiers.map((m) => (
                      <tr key={m.id} className="border-b last:border-0">
                        <td className="py-2 font-medium">{m.name}{m.maxQuantity != null && <span className="ms-1 rounded bg-surface-muted px-1 text-[10px]">×{m.maxQuantity} كحد أقصى</span>}{m.childGroupId && <span className="ms-1 rounded bg-accent-soft px-1 text-[10px] text-accent-text">مجموعة فرعية</span>}</td>
                        <td className="py-2">{m.priceMinor > 0 ? `+${currency.format(m.priceMinor / 100)}` : 'مجاني'}</td>
                        <td className="py-2">
                          <button onClick={async () => { try { await service.saveModifier({ id: m.id, groupId: selected.id, name: m.name, price: m.priceMinor / 100, sortOrder: m.sortOrder, isActive: !m.isActive }); load(); } catch (e: any) { toast.error(e?.message); } }}>
                            {m.isActive ? <ToggleRight size={20} className="text-success" /> : <ToggleLeft size={20} className="text-muted" />}
                          </button>
                        </td>
                        <td className="py-2">
                          <div className="flex gap-1 justify-end">
                            <Button size="sm" variant="ghost" iconOnly leadingIcon={<Pencil size={13} />}
                              onClick={() => setModForm({ id: m.id, name: m.name, price: m.priceMinor / 100, sortOrder: m.sortOrder, maxQuantity: m.maxQuantity ?? '', childGroupId: m.childGroupId ?? '' })} />
                            <Button size="sm" variant="ghost" iconOnly leadingIcon={<Trash2 size={13} className="text-danger" />}
                              onClick={() => setPendingConfirm({ title: 'حذف إضافة', message: `حذف الإضافة «${m.name}»؟`, run: async () => { try { await service.deleteModifier(m.id); load(); } catch (e: any) { toast.error(e?.message); } } })} />
                          </div>
                        </td>
                      </tr>
                    ))}
                    {selected.modifiers.length === 0 && <tr><td colSpan={4} className="py-6 text-center text-[var(--cerami-muted)]">لا توجد إضافات في هذه المجموعة</td></tr>}
                  </tbody>
                </table>

                {/* Combination tester: same rule engine as POS/server, before relying on it live. */}
                <div className="mt-4 rounded-xl border border-dashed p-3">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <span className="flex items-center gap-1 text-sm font-bold"><FlaskConical size={15} /> مختبر التركيبات</span>
                    <select className="rounded-lg border px-2 py-1 text-xs" value={testSize} onChange={(e) => setTestSize(e.target.value)} aria-label="حجم الصنف للاختبار">
                      <option value="">بدون حجم</option>
                      {(linkedItems[0]?.sizes ?? []).map((z) => <option key={z.id} value={z.name}>{z.name}</option>)}
                    </select>
                    <span className="text-[11px] text-muted">نفس محرك القواعد في POS والخادم — جرّب قبل اعتماد المجموعة.</span>
                  </div>
                  {(() => {
                    const byId = new Map(selected.modifiers.map((m) => [m.id, m]));
                    const picked = testSelected.map((id) => byId.get(id)).filter((m): m is NonNullable<typeof m> => !!m);
                    const violations = ruleViolations(picked.map((m) => ({ name: m.name, rules: m.rules })), testSize || null);
                    const minSelect = selected.isRequired ? Math.max(1, selected.minSelect) : selected.minSelect;
                    const countMsg = testSelected.length < minSelect
                      ? `يلزم اختيار ${minSelect} على الأقل (المختار ${testSelected.length})`
                      : selected.maxSelect > 0 && testSelected.length > selected.maxSelect
                        ? `تجاوز الحد الأقصى ${selected.maxSelect}`
                        : null;
                    let taken = 0;
                    const totalMinor = testSelected.reduce((sum, id) => {
                      const m = byId.get(id);
                      if (!m) return sum;
                      const free = taken < (selected.freeSelectCount ?? 0);
                      taken += 1;
                      return sum + (free ? 0 : m.priceMinor);
                    }, 0);
                    return (
                      <>
                        <div className="flex flex-wrap gap-1.5">
                          {selected.modifiers.filter((m) => m.isActive).map((m) => {
                            const count = testSelected.filter((id) => id === m.id).length;
                            const blocked = blockedReason({ name: m.name, rules: m.rules }, picked, testSize || null);
                            return (
                              <button
                                key={m.id} type="button"
                                aria-pressed={count > 0} title={blocked ?? undefined}
                                onClick={() => {
                                  if (count > 0 && !(m.maxQuantity && m.maxQuantity > 1)) { setTestSelected(testSelected.filter((id) => id !== m.id)); return; }
                                  if (blocked) { toast.warning(`«${m.name}» غير متاح`, blocked); return; }
                                  if (m.maxQuantity && count >= m.maxQuantity) { toast.warning('وصلت للحد الأقصى', `«${m.name}» بحد أقصى ${m.maxQuantity} مرة.`); return; }
                                  setTestSelected([...testSelected, m.id]);
                                }}
                                className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${blocked ? 'cursor-not-allowed border-line bg-surface-sunken text-muted opacity-60' : count > 0 ? 'border-primary bg-primary text-white' : 'border-line bg-surface hover:border-primary'}`}
                              >
                                {m.name}{m.priceMinor > 0 ? ` (+${currency.format(m.priceMinor / 100)})` : ' (مجاني)'}{count > 1 ? ` ×${count}` : ''}
                                {blocked && <span className="block text-[9px] font-normal">{blocked}</span>}
                              </button>
                            );
                          })}
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                          <span>المختار: <b>{testSelected.length}</b>{selected.maxSelect > 0 ? ` / ${selected.maxSelect}` : ''}</span>
                          <span>سعر الإضافات: <b>{currency.format(totalMinor / 100)}</b>{selected.freeSelectCount > 0 ? ` (أول ${selected.freeSelectCount} مجانًا)` : ''}</span>
                          {countMsg && <span className="font-bold text-warning">{countMsg}</span>}
                          {violations.map((v) => <span key={v} className="font-bold text-danger">{v}</span>)}
                          {!countMsg && violations.length === 0 && testSelected.length > 0 && <span className="font-bold text-success">تركيبة صالحة ✓</span>}
                          <Button size="sm" variant="ghost" onClick={() => setTestSelected([])}>مسح الاختيار</Button>
                        </div>
                      </>
                    );
                  })()}
                </div>
              </>
            )}
          </Card>
        </div>
      )}

      <Modal open={!!groupForm} onClose={() => setGroupForm(null)} title={groupForm?.id ? 'تعديل مجموعة' : 'مجموعة جديدة'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setGroupForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveGroup}>حفظ</Button></>}>
        {groupForm && (
          <div className="space-y-3">
            <FormField label="اسم المجموعة" required><input className="w-full rounded-lg border px-2 py-1.5" value={groupForm.name} onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })} placeholder="مثال: إضافة جبنة، مستوى الحدة" /></FormField>
            <FormField label="نوع الاختيار">
              <select className="w-full rounded-lg border px-2 py-1.5" value={groupForm.selection}
                onChange={(e) => setGroupForm({ ...groupForm, selection: e.target.value as 'SINGLE' | 'MULTI', maxSelect: e.target.value === 'SINGLE' ? 1 : 0 })}>
                <option value="SINGLE">اختيار واحد</option><option value="MULTI">اختيار متعدد</option>
              </select>
            </FormField>
            <div className="grid grid-cols-3 gap-2">
              <FormField label="إلزامية"><select className="w-full rounded-lg border px-2 py-1.5" value={groupForm.isRequired ? '1' : '0'} onChange={(e) => setGroupForm({ ...groupForm, isRequired: e.target.value === '1' })}><option value="0">اختيارية</option><option value="1">إلزامية</option></select></FormField>
              <FormField label="حد أدنى"><input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={groupForm.minSelect} onChange={(e) => setGroupForm({ ...groupForm, minSelect: Number(e.target.value) })} /></FormField>
              <FormField label="حد أقصى (0=بلا حد)"><input type="number" min={0} disabled={groupForm.selection === 'SINGLE'} className="w-full rounded-lg border px-2 py-1.5 disabled:opacity-50" value={groupForm.selection === 'SINGLE' ? 1 : groupForm.maxSelect} onChange={(e) => setGroupForm({ ...groupForm, maxSelect: Number(e.target.value) })} /></FormField>
            </div>
            <FormField label="عدد الاختيارات المجانية" hint="أول N اختيارات في المجموعة بدون سعر، وما بعدها يُحاسب بسعر الإضافة.">
              <input type="number" min={0} className="w-full rounded-lg border px-2 py-1.5" value={groupForm.freeSelectCount} onChange={(e) => setGroupForm({ ...groupForm, freeSelectCount: Math.max(0, Number(e.target.value)) })} />
            </FormField>
            <FormField label="قنوات الخدمة (فارغ = كل القنوات)">
              <div className="flex flex-wrap gap-2 text-sm">
                {GROUP_MODE_OPTIONS.map(([mode, label]) => (
                  <label key={mode} className="flex items-center gap-1">
                    <input type="checkbox" checked={groupForm.serviceModes.includes(mode)}
                      onChange={(e) => setGroupForm({ ...groupForm, serviceModes: e.target.checked ? [...groupForm.serviceModes, mode] : groupForm.serviceModes.filter((x) => x !== mode) })} />
                    {label}
                  </label>
                ))}
              </div>
            </FormField>
          </div>
        )}
      </Modal>

      <Modal open={linkOpen} onClose={() => setLinkOpen(false)} title={selected ? `ربط «${selected.name}» بمنتجات` : ''} size="md"
        footer={<><Button variant="secondary" onClick={() => setLinkOpen(false)}>إلغاء</Button><Button variant="primary" onClick={saveLinks}>حفظ الربط ({linkIds.length})</Button></>}>
        <div className="max-h-80 space-y-1 overflow-auto">
          {menuItems.length === 0 && <p className="text-sm text-muted">لا توجد أصناف في المنيو.</p>}
          {menuItems.map((m) => (
            <label key={m.id} className="flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-[var(--cerami-surface-2)]">
              <input type="checkbox" checked={linkIds.includes(m.id)}
                onChange={(e) => setLinkIds(e.target.checked ? [...linkIds, m.id] : linkIds.filter((x) => x !== m.id))} />
              {m.productName}{m.categoryName ? <span className="text-xs text-muted"> — {m.categoryName}</span> : null}
            </label>
          ))}
        </div>
      </Modal>

      <Modal open={!!modForm} onClose={() => setModForm(null)} title={modForm?.id ? 'تعديل إضافة' : 'إضافة جديدة'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setModForm(null)}>إلغاء</Button><Button variant="primary" loading={busy} onClick={saveMod}>حفظ</Button></>}>
        {modForm && (
          <div className="space-y-3">
            <FormField label="اسم الإضافة" required><input className="w-full rounded-lg border px-2 py-1.5" value={modForm.name} onChange={(e) => setModForm({ ...modForm, name: e.target.value })} /></FormField>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="السعر الإضافي"><input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={modForm.price} onChange={(e) => setModForm({ ...modForm, price: Number(e.target.value) })} /></FormField>
              <FormField label="الترتيب"><input type="number" className="w-full rounded-lg border px-2 py-1.5" value={modForm.sortOrder} onChange={(e) => setModForm({ ...modForm, sortOrder: Number(e.target.value) })} /></FormField>
              <FormField label="أقصى مرات الاختيار (فارغ = بلا حد)"><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={modForm.maxQuantity} onChange={(e) => setModForm({ ...modForm, maxQuantity: e.target.value === '' ? '' : Number(e.target.value) })} /></FormField>
              <FormField label="مجموعة فرعية مرتبطة">
                <select className="w-full rounded-lg border bg-surface px-2 py-1.5" value={modForm.childGroupId} onChange={(e) => setModForm({ ...modForm, childGroupId: e.target.value })}>
                  <option value="">بدون مجموعة فرعية</option>
                  {groups.filter((g) => g.id !== selectedId).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
                </select>
              </FormField>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
