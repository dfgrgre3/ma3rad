import React, { useEffect, useMemo, useState } from 'react';

type MenuItem = {
  id: string;
  name: string;
  description?: string | null;
  price: number;
  modifierGroups?: Array<{
    id: string;
    name: string;
    isRequired: boolean;
    minSelect: number;
    maxSelect: number;
    modifiers: Array<{ id: string; name: string; price: number }>;
  }>;
};
type Category = { id: string; name: string; items: MenuItem[] };
type Menu = {
  restaurantName: string;
  tableLabel?: string;
  categories: Category[];
  modes?: Array<'TAKEAWAY' | 'DELIVERY'>;
  zones?: Array<{ name: string; fee: number; minOrder: number; etaMinutes: number }>;
  open?: boolean;
  hours?: string;
};
type CartLine = {
  menuItemId: string;
  name: string;
  quantity: number;
  price: number;
  modifierIds: string[];
  modifierNames: string[];
};

const money = (value: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(value) + ' ج.م';

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options?.headers ?? {}) },
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'تعذر تنفيذ العملية.');
  return body as T;
}

interface Props {
  mode: 'WAITER' | 'KIOSK' | 'PAY' | 'QR' | 'ONLINE';
  token?: string;
}

export const PublicRestaurantExperience: React.FC<Props> = ({ mode, token }) => {
  const [menu, setMenu] = useState<Menu | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [tableId, setTableId] = useState('');
  const [tables, setTables] = useState<Array<{ id: string; number: number; occupied: boolean }>>([]);
  const [guestName, setGuestName] = useState('');
  const [guestCount, setGuestCount] = useState(1);
  const [orderNumber, setOrderNumber] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const [onlineMode, setOnlineMode] = useState<'TAKEAWAY' | 'DELIVERY'>('TAKEAWAY');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [zone, setZone] = useState('');
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [selectedModifiers, setSelectedModifiers] = useState<Record<string, string[]>>({});
  const [cartOpen, setCartOpen] = useState(false);
  const [paymentProvider, setPaymentProvider] = useState<'CARD' | 'WALLET' | 'CASH'>('CARD');
  const [trackingRef, setTrackingRef] = useState('');

  useEffect(() => {
    let alive = true;
    setError('');
    const load = async () => {
      try {
        if (mode === 'WAITER') {
          const [context, loadedMenu] = await Promise.all([
            api<{ restaurantName: string; tables: Array<{ id: string; number: number; occupied: boolean }> }>('/api/w/context'),
            api<Menu>('/api/w/menu'),
          ]);
          if (alive) {
            setTables(context.tables);
            setMenu(loadedMenu);
            setCategoryId(loadedMenu.categories[0]?.id ?? '');
          }
        } else if (mode === 'KIOSK') {
          const loadedMenu = await api<Menu>('/api/k/menu');
          if (alive) {
            setMenu(loadedMenu);
            setCategoryId(loadedMenu.categories[0]?.id ?? '');
          }
        } else if (mode === 'ONLINE') {
          const loadedMenu = await api<Menu>('/api/o/menu');
          if (alive) {
            setMenu(loadedMenu);
            setCategoryId(loadedMenu.categories[0]?.id ?? '');
            setOnlineMode(loadedMenu.modes?.[0] ?? 'TAKEAWAY');
          }
        } else if (mode === 'QR' && token) {
          const loadedMenu = await api<Menu>(`/api/m/${token}/menu`);
          if (alive) {
            setMenu(loadedMenu);
            setCategoryId(loadedMenu.categories[0]?.id ?? '');
          }
        }
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : 'تعذر تحميل المنيو.');
      }
    };
    void load();
    return () => { alive = false; };
  }, [mode, token]);

  const activeCategory = useMemo(
    () => menu?.categories.find((category) => category.id === categoryId) ?? menu?.categories[0],
    [categoryId, menu]
  );
  const cartCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const cartTotal = cart.reduce((sum, line) => sum + line.price * line.quantity, 0);

  const addItem = (item: MenuItem) => {
    if (item.modifierGroups?.length) {
      setSelectedItem(item);
      setSelectedModifiers({});
      return;
    }
    addSimpleItem(item);
  };

  const addSimpleItem = (item: MenuItem, modifierIds: string[] = [], modifierNames: string[] = [], modifierTotal = 0) => {
    setCart((current) => {
      const existing = current.find((line) => line.menuItemId === item.id);
      if (existing && modifierIds.length === 0) {
        return current.map((line) => line.menuItemId === item.id ? { ...line, quantity: line.quantity + 1 } : line);
      }
      return [...current, {
        menuItemId: item.id,
        name: item.name,
        quantity: 1,
        price: item.price + modifierTotal,
        modifierIds,
        modifierNames,
      }];
    });
  };

  const confirmModifiers = () => {
    if (!selectedItem) return;
    for (const group of selectedItem.modifierGroups ?? []) {
      const selected = selectedModifiers[group.id] ?? [];
      if (group.isRequired && selected.length < Math.max(1, group.minSelect)) {
        setError(`اختر إحدى إضافات «${group.name}» أولاً.`);
        return;
      }
      if (group.maxSelect > 0 && selected.length > group.maxSelect) {
        setError(`حد أقصى ${group.maxSelect} من «${group.name}».`);
        return;
      }
    }
    const modifierIds: string[] = [];
    const modifierNames: string[] = [];
    let modifierTotal = 0;
    for (const group of selectedItem.modifierGroups ?? []) {
      for (const modifierId of selectedModifiers[group.id] ?? []) {
        const modifier = group.modifiers.find((entry) => entry.id === modifierId);
        if (!modifier) continue;
        modifierIds.push(modifier.id);
        modifierNames.push(modifier.name);
        modifierTotal += modifier.price;
      }
    }
    addSimpleItem(selectedItem, modifierIds, modifierNames, modifierTotal);
    setSelectedItem(null);
    setSelectedModifiers({});
  };

  const changeCartQuantity = (index: number, delta: number) => {
    setCart((current) => current.flatMap((line, lineIndex) => {
      if (lineIndex !== index) return [line];
      const quantity = line.quantity + delta;
      return quantity > 0 ? [{ ...line, quantity }] : [];
    }));
  };

  const submit = async () => {
    if (!cart.length) return;
    setBusy(true);
    setError('');
    try {
      const items = cart.map((line) => ({
        menuItemId: line.menuItemId,
        quantity: line.quantity,
        modifierIds: line.modifierIds,
      }));
      let result: { orderNumber: string };
      if (mode === 'WAITER') {
        if (!tableId) throw new Error('اختر طاولة أولاً.');
        result = await api('/api/w/orders', { method: 'POST', body: JSON.stringify({ tableId, items, guestName, guestCount }) });
      } else if (mode === 'KIOSK') {
        result = await api('/api/k/orders', { method: 'POST', body: JSON.stringify({ items, guestName }) });
      } else if (mode === 'QR' && token) {
        result = await api(`/api/m/${token}/orders`, { method: 'POST', body: JSON.stringify({ items, guestName, guestCount }) });
      } else if (mode === 'ONLINE') {
        const created = await api<{ orderNumber?: string; ref: string }>('/api/o/orders', {
          method: 'POST',
          body: JSON.stringify({ items, mode: onlineMode, customerName: guestName, phone, address: onlineMode === 'DELIVERY' ? address : undefined, zone: onlineMode === 'DELIVERY' ? zone : undefined }),
        });
        result = { orderNumber: created.ref || created.orderNumber || '' };
      } else {
        throw new Error('تعذر تحديد نوع التجربة.');
      }
      setOrderStatus(`تم إنشاء الطلب ${result.orderNumber}`);
      setTrackingRef(result.orderNumber);
      setCartOpen(false);
      setCart([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال الطلب.');
    } finally {
      setBusy(false);
    }
  };

  const checkPayment = async (value = orderNumber) => {
    if (!token || !value.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ status: 'PENDING' | 'PAID'; amount: number }>(
        `/api/m/${token}/orders/${encodeURIComponent(value.trim())}/pay`
      );
      setOrderStatus(result.status === 'PAID' ? `مدفوع — ${money(result.amount)}` : `قيد الدفع — ${money(result.amount)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر التحقق من الدفع.');
    } finally {
      setBusy(false);
    }
  };

  const requestPayment = async () => {
    if (!token || !orderNumber.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await api<{ amount: number }>(
        `/api/m/${token}/orders/${encodeURIComponent(orderNumber.trim())}/pay`,
        { method: 'POST', body: JSON.stringify({ provider: paymentProvider }) }
      );
      setOrderStatus(`تم إرسال طلب الدفع — ${money(result.amount)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرسال طلب الدفع.');
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'PAY') {
    return (
      <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900" dir="rtl">
        <section className="mx-auto max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-xl">
          <h1 className="text-xl font-black">الدفع الذاتي للطاولة</h1>
          <label className="mt-5 block text-sm font-bold">رقم الطلب</label>
          <input className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3" dir="ltr" value={orderNumber} onChange={(event) => setOrderNumber(event.target.value)} />
          <label className="mt-4 block text-sm font-bold">طريقة الدفع</label>
          <select
            className="mt-2 w-full rounded-xl border border-slate-300 px-3 py-3"
            value={paymentProvider}
            onChange={(event) => setPaymentProvider(event.target.value as 'CARD' | 'WALLET' | 'CASH')}
          >
            <option value="CARD">بطاقة</option>
            <option value="WALLET">محفظة إلكترونية</option>
            <option value="CASH">نقداً عند الطاولة</option>
          </select>
          {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
          {orderStatus && <p className="mt-3 rounded-xl bg-teal-50 p-3 text-sm font-bold text-teal-800">{orderStatus}</p>}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" className="rounded-xl border border-slate-300 px-3 py-3 text-sm font-bold" disabled={busy} onClick={() => void checkPayment()}>التحقق من الحالة</button>
            <button type="button" className="rounded-xl bg-teal-700 px-3 py-3 text-sm font-bold text-white" disabled={busy} onClick={() => void requestPayment()}>
              {paymentProvider === 'CARD' ? 'الدفع بالبطاقة' : paymentProvider === 'WALLET' ? 'الدفع بالمحفظة' : 'طلب الدفع نقداً'}
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (!menu && !error) {
    return (
      <main className="min-h-screen bg-slate-50 p-8 text-center" dir="rtl">
        <div className="mx-auto mt-20 h-8 w-8 animate-spin rounded-full border-4 border-teal-200 border-t-teal-700" />
        <p className="mt-4 text-sm font-bold text-slate-600">جارٍ تحميل المنيو...</p>
      </main>
    );
  }

  if (error && !menu) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-center" dir="rtl">
        <section className="w-full max-w-md rounded-3xl border border-red-200 bg-white p-6 shadow-lg">
          <h1 className="text-lg font-black text-red-700">تعذر فتح التجربة</h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">{error}</p>
          <button type="button" className="mt-5 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold" onClick={() => window.location.reload()}>
            إعادة المحاولة
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 pb-24 text-slate-900" dir="rtl">
      <header className="sticky top-0 z-10 bg-teal-700 px-4 py-4 text-white shadow">
        <h1 className="text-lg font-black">{menu?.restaurantName ?? 'المطعم'} — {mode === 'WAITER' ? 'تطبيق النادل' : mode === 'KIOSK' ? 'كشك الطلب الذاتي' : mode === 'QR' ? menu?.tableLabel : 'الطلب أونلاين'}</h1>
      </header>

      <div className="mx-auto max-w-5xl p-3">
        {mode === 'ONLINE' && menu?.open === false && (
          <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
            المطعم مغلق الآن — مواعيد العمل: {menu.hours || 'غير محددة'}
          </div>
        )}

        {mode === 'WAITER' && (
          <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
            {tables.map((table) => (
              <button key={table.id} type="button" onClick={() => setTableId(table.id)} className={`min-w-24 rounded-xl border px-3 py-2 text-sm ${tableId === table.id ? 'border-teal-700 bg-teal-700 text-white' : 'border-slate-300 bg-white'}`}>
                طاولة {table.number}
              </button>
            ))}
          </div>
        )}

        {(mode === 'WAITER' || mode === 'QR') && (
          <div className="mb-3 grid grid-cols-2 gap-2">
            <input className="rounded-xl border border-slate-300 bg-white px-3 py-2" placeholder="اسم الضيف" value={guestName} onChange={(event) => setGuestName(event.target.value)} />
            <input className="rounded-xl border border-slate-300 bg-white px-3 py-2" type="number" min={1} value={guestCount} onChange={(event) => setGuestCount(Number(event.target.value) || 1)} />
          </div>
        )}

        {mode === 'ONLINE' && (
          <div className="mb-3 grid gap-2 rounded-xl border border-slate-200 bg-white p-3">
            <div className="grid grid-cols-2 gap-2">
              {(['TAKEAWAY', 'DELIVERY'] as const).map((value) => (
                <button key={value} type="button" onClick={() => setOnlineMode(value)} className={`rounded-xl px-3 py-2 text-sm font-bold ${onlineMode === value ? 'bg-teal-700 text-white' : 'border border-slate-300'}`}>
                  {value === 'TAKEAWAY' ? 'استلام' : 'توصيل'}
                </button>
              ))}
            </div>
            <input className="rounded-xl border border-slate-300 px-3 py-2" placeholder="الاسم" value={guestName} onChange={(event) => setGuestName(event.target.value)} />
            <input className="rounded-xl border border-slate-300 px-3 py-2" placeholder="رقم الهاتف" value={phone} onChange={(event) => setPhone(event.target.value)} />
            {onlineMode === 'DELIVERY' && (
              <>
                <input className="rounded-xl border border-slate-300 px-3 py-2" placeholder="عنوان التوصيل" value={address} onChange={(event) => setAddress(event.target.value)} />
                {menu?.zones?.length ? (
                  <select className="rounded-xl border border-slate-300 px-3 py-2" value={zone} onChange={(event) => setZone(event.target.value)}>
                    <option value="">اختر منطقة التوصيل</option>
                    {menu.zones.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
                  </select>
                ) : null}
              </>
            )}
          </div>
        )}

        {menu && (
          <>
            <div className="mb-3 flex gap-2 overflow-x-auto">
              {menu.categories.map((category) => (
                <button key={category.id} type="button" onClick={() => setCategoryId(category.id)} className={`whitespace-nowrap rounded-full px-4 py-2 text-sm ${categoryId === category.id ? 'bg-teal-700 text-white' : 'border border-slate-300 bg-white'}`}>
                  {category.name}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {activeCategory?.items.map((item) => (
                <button key={item.id} type="button" onClick={() => addItem(item)} className="rounded-2xl border border-slate-200 bg-white p-3 text-right shadow-sm">
                  <b className="block text-sm">{item.name}</b>
                  {item.description && <span className="mt-1 block line-clamp-2 text-xs text-slate-500">{item.description}</span>}
                  <span className="mt-2 block font-black text-teal-700">{money(item.price)}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {orderStatus && <p className="mt-3 rounded-xl bg-teal-50 p-3 text-sm font-bold text-teal-800">{orderStatus}</p>}
        {trackingRef && (mode === 'QR' || mode === 'ONLINE') && (
          <button
            type="button"
            className="mt-3 w-full rounded-xl border border-teal-200 bg-white px-4 py-3 text-sm font-bold text-teal-800"
            onClick={() => {
              if (mode === 'QR') {
                void checkPayment(trackingRef);
              } else {
                void (async () => {
                  try {
                    const status = await api<{ stage: string; total: number }>(`/api/o/orders/${encodeURIComponent(trackingRef)}`);
                    setOrderStatus(`حالة الطلب: ${status.stage} — ${money(status.total)}`);
                  } catch (err) {
                    setError(err instanceof Error ? err.message : 'تعذر تتبع الطلب.');
                  }
                })();
              }
            }}
          >
            تتبع الطلب {trackingRef}
          </button>
        )}
      </div>

      <div className="fixed bottom-0 left-0 right-0 z-20 flex items-center justify-between bg-slate-900 px-4 py-3 text-white">
        <span className="text-sm">{cartCount} صنف — {money(cartTotal)}</span>
        <div className="flex gap-2">
          <button type="button" className="rounded-xl border border-slate-600 px-4 py-3 text-sm font-bold disabled:opacity-50" disabled={!cartCount} onClick={() => setCartOpen(true)}>السلة</button>
          <button type="button" className="rounded-xl bg-teal-600 px-5 py-3 text-sm font-black disabled:opacity-50" disabled={busy || !cartCount || (mode === 'ONLINE' && menu?.open === false)} onClick={() => void submit()}>
            إرسال الطلب
          </button>
        </div>
      </div>

      {selectedItem && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/50 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label={`تخصيص ${selectedItem.name}`}>
          <section className="max-h-[85vh] w-full max-w-md overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-black">{selectedItem.name}</h2>
                <p className="mt-1 text-sm font-bold text-teal-700">{money(selectedItem.price)}</p>
              </div>
              <button type="button" className="rounded-full border border-slate-300 px-3 py-1 text-sm" onClick={() => setSelectedItem(null)}>إغلاق</button>
            </div>
            {(selectedItem.modifierGroups ?? []).map((group) => (
              <fieldset key={group.id} className="mt-4 rounded-2xl border border-slate-200 p-3">
                <legend className="px-2 text-sm font-black">
                  {group.name}
                  {group.isRequired && <span className="mr-1 text-red-600">*</span>}
                </legend>
                <div className="grid gap-2">
                  {group.modifiers.map((modifier) => {
                    const checked = (selectedModifiers[group.id] ?? []).includes(modifier.id);
                    return (
                      <label key={modifier.id} className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-sm ${checked ? 'border-teal-700 bg-teal-50' : 'border-slate-200'}`}>
                        <span>
                          <input
                            className="ml-2"
                            type={group.maxSelect === 1 ? 'radio' : 'checkbox'}
                            name={group.id}
                            checked={checked}
                            onChange={() => {
                              setSelectedModifiers((current) => {
                                const previous = current[group.id] ?? [];
                                if (group.maxSelect === 1) return { ...current, [group.id]: [modifier.id] };
                                const next = previous.includes(modifier.id)
                                  ? previous.filter((id) => id !== modifier.id)
                                  : [...previous, modifier.id];
                                return { ...current, [group.id]: next };
                              });
                            }}
                          />
                          {modifier.name}
                        </span>
                        {modifier.price > 0 && <b className="text-teal-700">{money(modifier.price)}</b>}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
            {error && <p className="mt-3 rounded-xl bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <button type="button" className="mt-4 w-full rounded-xl bg-teal-700 px-4 py-3 text-sm font-black text-white" onClick={confirmModifiers}>
              إضافة للسلة
            </button>
          </section>
        </div>
      )}

      {cartOpen && (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-slate-950/50" role="dialog" aria-modal="true" aria-label="سلة الطلب">
          <section className="max-h-[85vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-black">سلة الطلب</h2>
              <button type="button" className="rounded-full border border-slate-300 px-3 py-1 text-sm" onClick={() => setCartOpen(false)}>إغلاق</button>
            </div>
            {cart.map((line, index) => (
              <div key={`${line.menuItemId}-${index}`} className="mt-3 rounded-2xl border border-slate-200 p-3">
                <div className="flex justify-between gap-3">
                  <div>
                    <b className="text-sm">{line.name}</b>
                    {line.modifierNames.length > 0 && <p className="mt-1 text-xs text-slate-500">{line.modifierNames.join('، ')}</p>}
                  </div>
                  <b className="text-sm text-teal-700">{money(line.price * line.quantity)}</b>
                </div>
                <div className="mt-3 flex items-center gap-3">
                  <button type="button" className="h-8 w-8 rounded-full border border-slate-300" onClick={() => changeCartQuantity(index, -1)}>−</button>
                  <b>{line.quantity}</b>
                  <button type="button" className="h-8 w-8 rounded-full border border-slate-300" onClick={() => changeCartQuantity(index, 1)}>+</button>
                </div>
              </div>
            ))}
            <div className="mt-4 flex items-center justify-between border-t border-slate-200 pt-4">
              <b>الإجمالي</b>
              <b className="text-lg text-teal-700">{money(cartTotal)}</b>
            </div>
            <button type="button" className="mt-4 w-full rounded-xl bg-teal-700 px-4 py-3 text-sm font-black text-white disabled:opacity-50" disabled={busy || (mode === 'ONLINE' && menu?.open === false)} onClick={() => void submit()}>
              تأكيد وإرسال الطلب
            </button>
          </section>
        </div>
      )}
    </main>
  );
};
