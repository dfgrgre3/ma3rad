import type { RoutedRestaurantMenuService } from '../../../services/domains/restaurant/restaurantMenuLanOps';
import React, { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import type { RestaurantMenuItem } from '../../../services/domains/restaurant/types';

interface Props {
  open: boolean;
  onClose: () => void;
  service: RoutedRestaurantMenuService;
  items: RestaurantMenuItem[];
}

export const PriceListsModal: React.FC<Props> = ({ open, onClose, service, items }) => {
  const toast = useToast();
  const [lists, setLists] = useState<ReturnType<RestaurantMenuService['listPriceLists']>>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [listItems, setListItems] = useState<Record<string, number>>({});
  const [newName, setNewName] = useState('');
  const [newChannel, setNewChannel] = useState<'ALL' | 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY'>('ALL');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');

  const reloadLists = () => {
    try {
      const next = service.listPriceLists();
      setLists(next);
      if (next.length > 0 && !next.some((l) => l.id === selectedId)) {
        setSelectedId(next[0].id);
      }
    } catch (e: any) {
      toast.error('تعذر تحميل قوائم الأسعار', e?.message);
    }
  };

  useEffect(() => {
    if (open) reloadLists();
  }, [open]);

  useEffect(() => {
    if (!open || !selectedId) {
      setListItems({});
      return;
    }
    try {
      const rows = service.listPriceListItems(selectedId);
      const map: Record<string, number> = {};
      for (const r of rows) map[r.productId] = r.price;
      setListItems(map);
    } catch {
      setListItems({});
    }
  }, [open, selectedId, service]);

  const handleCreate = async () => {
    if (!newName.trim()) {
      toast.error('أدخل اسم قائمة الأسعار');
      return;
    }
    try {
      const created = await service.createPriceList({
        name: newName.trim(),
        channel: newChannel,
        startsAt: startsAt || null,
        endsAt: endsAt || null,
      });
      setNewName('');
      setStartsAt('');
      setEndsAt('');
      reloadLists();
      setSelectedId(created.id);
      toast.success('تم إنشاء قائمة الأسعار');
    } catch (e: any) {
      toast.error('تعذر إنشاء القائمة', e?.message);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await service.deletePriceList(id);
      reloadLists();
      toast.success('تم حذف القائمة');
    } catch (e: any) {
      toast.error('تعذر الحذف', e?.message);
    }
  };

  const handleSavePrice = async (productId: string, priceStr: string) => {
    if (!selectedId) return;
    const num = Number(priceStr);
    if (!Number.isFinite(num) || num < 0) return;
    try {
      await service.upsertPriceListItem(selectedId, productId, num);
      setListItems((prev) => ({ ...prev, [productId]: num }));
      toast.success('تم حفظ السعر');
    } catch (e: any) {
      toast.error('تعذر حفظ السعر', e?.message);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="إدارة قوائم الأسعار" size="xl">
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-2 rounded-lg border p-3 md:grid-cols-5">
          <FormField label="اسم القائمة">
            <input
              className="w-full rounded border px-2 py-1 text-sm"
              placeholder="ساعات السعادة / توصيل..."
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </FormField>
          <FormField label="القناة">
            <select
              className="w-full rounded border px-2 py-1 text-sm"
              value={newChannel}
              onChange={(e) => setNewChannel(e.target.value as any)}
            >
              <option value="ALL">الكل</option>
              <option value="DINE_IN">صالة</option>
              <option value="TAKEAWAY">سفري</option>
              <option value="DELIVERY">توصيل</option>
            </select>
          </FormField>
          <FormField label="من (اختياري)">
            <input
              type="datetime-local"
              className="w-full rounded border px-2 py-1 text-sm"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
          </FormField>
          <FormField label="إلى (اختياري)">
            <input
              type="datetime-local"
              className="w-full rounded border px-2 py-1 text-sm"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </FormField>
          <div className="flex items-end">
            <Button size="sm" leadingIcon={<Plus size={14} />} onClick={handleCreate}>
              إضافة قائمة
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lists.map((l) => (
            <div
              key={l.id}
              className={`flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm cursor-pointer ${
                selectedId === l.id ? 'border-primary bg-primary/10 font-semibold' : ''
              }`}
              onClick={() => setSelectedId(l.id)}
            >
              <span>{l.name} ({l.channel})</span>
              <button
                type="button"
                className="text-danger hover:text-danger/70"
                onClick={(e) => { e.stopPropagation(); handleDelete(l.id); }}
                title="حذف"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {lists.length === 0 && (
            <span className="text-xs text-muted">لا توجد قوائم أسعار بعد.</span>
          )}
        </div>

        {selectedId && (
          <div className="max-h-72 overflow-y-auto rounded-lg border">
            <table className="w-full text-right text-sm">
              <thead className="bg-surface-muted text-xs text-muted">
                <tr>
                  <th className="p-2">الصنف</th>
                  <th className="p-2">السعر الأساسي</th>
                  <th className="p-2">سعر القائمة</th>
                </tr>
              </thead>
              <tbody>
                {items.map((it) => (
                  <tr key={it.id} className="border-t">
                    <td className="p-2">{it.productName}</td>
                    <td className="p-2 text-muted">{it.unitPrice}</td>
                    <td className="p-2">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        className="w-28 rounded border px-2 py-1 text-sm"
                        defaultValue={listItems[it.productId] ?? ''}
                        placeholder={String(it.unitPrice)}
                        onBlur={(e) => {
                          if (e.target.value !== '') handleSavePrice(it.productId, e.target.value);
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
};
