import React from 'react';
import { AlertTriangle, Clock, Copy, Heart, Minus, Plus, RotateCcw, Send, UtensilsCrossed } from 'lucide-react';
import type { RestaurantMenuItem, RestaurantModifierGroup, TemperatureCode } from '../../../../services/domains/restaurant/types';
import { Modal } from '../../../../components/ui/Modal';
import { Button } from '../../../../components/ui/Button';
import { FormField } from '../../../../components/ui/FormField';
import { fmt } from '../posShared';
import { TEMPERATURE_LABELS } from '../../../../services/domains/restaurant/modifierRules';
import { QUICK_NOTES, allergenList } from '../posCatalog';

const REMOVE_OPTIONS = ['سكر', 'كريمة', 'ثلج', 'لبن', 'بصل', 'طماطم', 'صوص'];

interface PosItemModalProps {
  /** Fallback preparation time (minutes) when the menu item has none. */
  defaultPrepMinutes?: number;
  open: boolean;
  item: RestaurantMenuItem | null;
  groups: RestaurantModifierGroup[];
  selectedMods: Record<string, string[]>;
  onToggleMod: (group: RestaurantModifierGroup, modId: string) => void;
  onDecrementMod?: (group: RestaurantModifierGroup, modId: string) => void;
  selectedSizeId: string;
  onSize: (sizeId: string) => void;
  quantity: number;
  onQuantity: (v: number) => void;
  seatNo: number | '';
  onSeatNo: (v: number | '') => void;
  notes: string;
  onNotes: (v: string) => void;
  exclusions: string[];
  onExclusions: (v: string[]) => void;
  discount: number;
  onDiscount: (v: number) => void;
  price: string;
  onPrice: (v: string) => void;
  canEditPrice: boolean;
  canDiscount: boolean;
  previewUnitPrice: number;
  previewTotal: number;
  isEdit: boolean;
  onClose: () => void;
  onConfirm: (sendToKitchen: boolean, keepOpen?: boolean) => void;
  selectedTemp: TemperatureCode | '';
  onTemp: (code: TemperatureCode) => void;
  blockedReason: (group: RestaurantModifierGroup, modId: string) => string | null;
  onReset: () => void;
  onSaveFavorite: () => void;
  processing: boolean;
}

export const PosItemModal: React.FC<PosItemModalProps> = (props) => {
  const { item } = props;
  if (!item) return null;
  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      title={props.isEdit ? `تعديل: ${item.productName}` : item.productName}
      size="lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="text-sm font-black text-[var(--cerami-primary)]">
            الإجمالي: {fmt(props.previewTotal)}
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" leadingIcon={<RotateCcw size={14} />} onClick={props.onReset}>إعادة ضبط</Button>
            {!props.isEdit && (
              <Button variant="secondary" leadingIcon={<Heart size={14} />} onClick={props.onSaveFavorite}>حفظ كمفضلة</Button>
            )}
            {!props.isEdit && (
              <Button variant="secondary" leadingIcon={<Copy size={14} />} loading={props.processing} onClick={() => props.onConfirm(false, true)}>
                إضافة وتكرار
              </Button>
            )}
            <Button variant="secondary" onClick={props.onClose}>إلغاء</Button>
            {!props.isEdit && (
              <Button
                variant="secondary"
                leadingIcon={<Send size={15} />}
                loading={props.processing}
                onClick={() => props.onConfirm(true)}
              >
                إضافة وإرسال للمطبخ
              </Button>
            )}
            <Button variant="primary" loading={props.processing} onClick={() => props.onConfirm(false)}>
              {props.isEdit ? 'حفظ التعديل' : 'إضافة إلى الطلب'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
        <div className="overflow-hidden rounded-xl border border-line bg-[var(--cerami-surface-2,#f5f5f5)]">
          {item.imagePath ? (
            <img src={item.imagePath} alt={item.productName} className="h-32 w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
          ) : (
            <div className="flex h-32 items-center justify-center text-[var(--cerami-muted)]">
              <UtensilsCrossed size={30} strokeWidth={1.2} />
            </div>
          )}
        </div>
        <div className="space-y-3">
          {item.description && <p className="text-xs text-[var(--cerami-muted)]">{item.description}</p>}
          {allergenList(item).length > 0 && (
            <div role="alert" className="rounded-lg border border-warning bg-warning-soft px-3 py-2 text-xs text-ink">
              <div className="flex items-center gap-1.5 font-black"><AlertTriangle size={13} /> يحتوي على: {allergenList(item).join('، ')}</div>
              <div className="mt-1 text-[11px]">استبعاد مكوّن من الطلب لا يضمن خلو الطعام من مسبب الحساسية؛ قد يحدث تلوث تبادلي في المطبخ — أبلغ المطبخ إن كان العميل يعاني من حساسية.</div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full bg-[var(--cerami-surface-2,#f1f1f1)] px-2 py-0.5 font-bold">السعر: {fmt(item.unitPrice)}</span>
            {item.categoryName && <span className="rounded-full bg-[var(--cerami-surface-2,#f1f1f1)] px-2 py-0.5 font-bold">{item.categoryName}</span>}
            {item.stationName && <span className="rounded-full bg-[var(--cerami-surface-2,#f1f1f1)] px-2 py-0.5 font-bold">المطبخ: {item.stationName}</span>}
            {!!(item.prepMinutes || props.defaultPrepMinutes) && <span className="flex items-center gap-1 rounded-full bg-[var(--cerami-surface-2,#f1f1f1)] px-2 py-0.5 font-bold"><Clock size={11} /> تحضير ~{item.prepMinutes || props.defaultPrepMinutes} د</span>}
            <span className="rounded-full bg-primary/10 px-2 py-0.5 font-black text-primary">السعر النهائي: {fmt(props.previewUnitPrice)}</span>
            {item.modifierGroupIds.length === 0 && <span className="rounded-full bg-[var(--cerami-surface-2,#f1f1f1)] px-2 py-0.5 font-bold">بدون تخصيص</span>}
          </div>
          <div className="grid grid-cols-3 gap-2">
            <FormField label="الكمية" required>
              <div className="flex items-center gap-1">
                <button type="button" className="rounded-lg border border-line p-1.5" onClick={() => props.onQuantity(Math.max(0.001, props.quantity - 1))}><Minus size={13} /></button>
                <input
                  type="number" min={0.001} step={1}
                  className="w-full rounded-lg border border-line px-2 py-1.5 text-center text-sm font-bold"
                  value={props.quantity}
                  onChange={(e) => props.onQuantity(Math.max(0.001, Number(e.target.value) || 1))}
                />
                <button type="button" className="rounded-lg border border-line p-1.5" onClick={() => props.onQuantity(props.quantity + 1)}><Plus size={13} /></button>
              </div>
            </FormField>
            <FormField label="مقعد">
              <input
                type="number" min={1}
                className="w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                value={props.seatNo}
                onChange={(e) => props.onSeatNo(e.target.value === '' ? '' : Number(e.target.value))}
                placeholder="—"
              />
            </FormField>
            <FormField label="ملاحظة">
              <input
                className="w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                value={props.notes}
                onChange={(e) => props.onNotes(e.target.value)}
                placeholder="بدون سكر…"
              />
            </FormField>
          </div>
          {props.canEditPrice && (
            <FormField label="سعر خاص للوحدة (اختياري)">
              <input
                type="number" min={0} step="0.01"
                className="w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                value={props.price}
                onChange={(e) => props.onPrice(e.target.value)}
                placeholder={String(item.unitPrice)}
              />
            </FormField>
          )}
          {props.canDiscount && (
            <FormField label="خصم الصنف">
              <input
                type="number" min={0} step="0.01"
                className="w-full rounded-lg border border-line px-2 py-1.5 text-sm"
                value={props.discount || ''}
                onChange={(e) => props.onDiscount(Math.max(0, Number(e.target.value) || 0))}
                placeholder="0"
              />
            </FormField>
          )}
        </div>
      </div>

      {item.sizes.length > 0 && (
        <div className="mt-4">
          <div className="mb-1.5 text-sm font-bold">الحجم <span className="text-danger">*</span></div>
          <div className="flex flex-wrap gap-1.5">
            {item.sizes.map((z) => (
              <button
                key={z.id}
                type="button"
                disabled={!z.isAvailable}
                aria-pressed={props.selectedSizeId === z.id}
                onClick={() => props.onSize(z.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-40 ${props.selectedSizeId === z.id ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink hover:border-primary'}`}
              >
                {z.name}{z.volumeMl ? ` (${z.volumeMl} مل)` : ''} — {fmt(z.price)}{!z.isAvailable ? ' · غير متاح' : ''}
              </button>
            ))}
          </div>
        </div>
      )}

      {(item.temperatureOptions ?? []).length > 0 && (
        <div className="mt-4">
          <div className="mb-1.5 text-sm font-bold">درجة الحرارة <span className="text-danger">*</span></div>
          <div className="flex flex-wrap gap-1.5">
            {(item.temperatureOptions as TemperatureCode[]).map((code) => (
              <button key={code} type="button" aria-pressed={props.selectedTemp === code} onClick={() => props.onTemp(code)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${props.selectedTemp === code ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink hover:border-primary'}`}>
                {TEMPERATURE_LABELS[code]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Quick "remove ingredient" chips: toggle "بدون X" inside the preparation note */}
      {(item.exclusions ?? []).length > 0 ? (
        <div className="mt-4">
          <div className="mb-1.5 text-sm font-bold">استبعاد مكوّنات <span className="text-xs font-normal text-[var(--cerami-muted)]">(مجاناً — تظهر في تذكرة المطبخ)</span></div>
          <div className="flex flex-wrap gap-1.5">
            {(item.exclusions ?? []).map((ex) => {
              const active = props.exclusions.includes(ex.name);
              return (
                <button key={ex.name} type="button" aria-pressed={active}
                  onClick={() => props.onExclusions(active ? props.exclusions.filter((n) => n !== ex.name) : [...props.exclusions, ex.name])}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${active ? 'border-danger bg-danger text-white' : 'border-line bg-surface text-ink hover:border-danger'}`}>
                  بدون {ex.name}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
      <div className="mt-4">
        <div className="mb-1.5 text-sm font-bold">إزالة مكونات</div>
        <div className="flex flex-wrap gap-1.5">
          {REMOVE_OPTIONS.map((opt) => {
            const tag = `بدون ${opt}`;
            const parts = props.notes.split('،').map((s) => s.trim()).filter(Boolean);
            const active = parts.includes(tag);
            return (
              <button
                key={opt}
                type="button"
                aria-pressed={active}
                onClick={() => props.onNotes((active ? parts.filter((p) => p !== tag) : [...parts, tag]).join('، '))}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${active ? 'border-danger bg-danger text-white' : 'border-line bg-surface text-ink hover:border-danger'}`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      </div>
      )}

      <div className="mt-4">
        <div className="mb-1.5 text-sm font-bold">ملاحظات جاهزة</div>
        <div className="flex flex-wrap gap-1.5">
          {QUICK_NOTES.map((n) => {
            const parts = props.notes.split('،').map((x) => x.trim()).filter(Boolean);
            const active = parts.includes(n);
            return (
              <button key={n} type="button" aria-pressed={active}
                onClick={() => props.onNotes((active ? parts.filter((p) => p !== n) : [...parts, n]).join('، '))}
                className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${active ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink hover:border-primary'}`}>
                {n}
              </button>
            );
          })}
        </div>
      </div>

      {/* Modifier groups: size / temperature / milk / sugar / extras… */}
      {props.groups.length > 0 && (
        <div className="mt-4 space-y-3">
          {props.groups.map((g) => {
            const minSelect = g.isRequired ? Math.max(1, g.minSelect) : g.minSelect;
            return (
              <div key={g.id}>
                <div className="mb-1.5 text-sm font-bold">
                  {g.name}
                  {g.isRequired && <span className="text-danger"> *</span>}
                  <span className="ms-2 text-[11px] font-normal text-[var(--cerami-muted)]">
                    (اختر {minSelect}{g.maxSelect > 0 ? `–${g.maxSelect}` : '+'})
                    {(g.freeSelectCount ?? 0) > 0 && ` — أول ${g.freeSelectCount} مجانًا`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {g.modifiers.filter((m) => m.isActive).map((m) => {
                    const count = (props.selectedMods[g.id] ?? []).filter((id) => id === m.id).length;
                    const selected = count > 0;
                    const blocked = props.blockedReason(g, m.id);
                    const repeatable = !!m.maxQuantity && m.maxQuantity > 1;
                    if (repeatable) {
                      return (
                        <span key={m.id} className={`inline-flex items-center gap-1 rounded-lg border px-1.5 py-1 text-xs font-bold transition ${blocked ? 'cursor-not-allowed border-line bg-surface-sunken text-[var(--cerami-muted)] opacity-60' : selected ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink'}`}>
                          <button type="button" aria-label={`تقليل ${m.name}`} disabled={!selected} onClick={() => props.onDecrementMod?.(g, m.id)} className="rounded px-1 disabled:opacity-40">−</button>
                          <button type="button" onClick={() => props.onToggleMod(g, m.id)} aria-pressed={selected} aria-disabled={!!blocked} title={blocked ?? undefined} className="px-1">
                            {m.name}{m.priceMinor > 0 ? ` (+${fmt(m.priceMinor / 100)})` : ''}{count > 0 ? ` ×${count}` : ''}{m.isDefault ? ' ★' : ''}
                          </button>
                          <button type="button" aria-label={`زيادة ${m.name}`} disabled={!!blocked || (m.maxQuantity != null && count >= m.maxQuantity)} onClick={() => props.onToggleMod(g, m.id)} className="rounded px-1 disabled:opacity-40">+</button>
                          {blocked && <span className="block w-full text-[9px] font-normal">{blocked}</span>}
                        </span>
                      );
                    }
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => props.onToggleMod(g, m.id)}
                        aria-pressed={selected}
                        aria-disabled={!!blocked}
                        title={blocked ?? (m.isDefault ? 'إضافة افتراضية' : undefined)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${blocked ? 'cursor-not-allowed border-line bg-surface-sunken text-[var(--cerami-muted)] opacity-60' : selected ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink hover:border-primary'}`}
                      >
                        {m.name}{m.priceMinor > 0 ? ` (+${fmt(m.priceMinor / 100)})` : ''}{m.isDefault ? ' ★' : ''}
                        {blocked && <span className="ms-1 block text-[9px] font-normal">{blocked}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {props.groups.length === 0 && (
        <p className="mt-3 text-xs text-[var(--cerami-muted)]">هذا الصنف بدون خيارات تخصيص.</p>
      )}
    </Modal>
  );
};
