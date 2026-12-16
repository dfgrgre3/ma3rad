import React from 'react';
import { CircleAlert, CircleCheck, Pizza, Sandwich, UtensilsCrossed } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useProductBuilder } from './productBuilder/useProductBuilder';
import { ProductBuilderBasicTab } from './productBuilder/ProductBuilderBasicTab';
import { ProductBuilderSizesTab } from './productBuilder/ProductBuilderSizesTab';
import { ProductBuilderRecipeTab } from './productBuilder/ProductBuilderRecipeTab';
import { ProductBuilderModifiersTab } from './productBuilder/ProductBuilderModifiersTab';
import { ProductBuilderPrepTab } from './productBuilder/ProductBuilderPrepTab';
import { ProductBuilderStockTab } from './productBuilder/ProductBuilderStockTab';
import { ProductBuilderBranchesTab } from './productBuilder/ProductBuilderBranchesTab';
import { TABS, type Props } from './productBuilderDraft';

export const RestaurantProductBuilderModal: React.FC<Props> = (props) => {
  const ctx = useProductBuilder(props);
  const { busy, draft, saveError, setDraft, setTab, submit, tab, tabIndex, tabIssue } = ctx;

  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      title={props.item ? 'تعديل منتج المطعم' : 'إضافة منتج جديد'}
      description="إعداد المنتج والمنيو والوصفة والإضافات من شاشة واحدة"
      size="xl"
      busy={busy}
      closeOnBackdrop={!busy}
      footer={(
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <Button variant="secondary" disabled={busy || tabIndex === 0} onClick={() => setTab(TABS[Math.max(0, tabIndex - 1)].id)}>السابق</Button>
            <Button variant="secondary" disabled={busy} onClick={() => setTab('branches')}>معاينة</Button>
          </div>
          <span className="text-xs text-muted">التبويب {tabIndex + 1} من {TABS.length}</span>
          <div className="flex gap-2">
            <Button variant="secondary" loading={busy} onClick={() => void submit('DRAFT')}>حفظ مسودة</Button>
            {tabIndex < TABS.length - 1
              ? <Button variant="primary" onClick={() => setTab(TABS[tabIndex + 1].id)}>التالي</Button>
              : <Button variant="primary" loading={busy} onClick={() => void submit('PUBLISHED')}>حفظ ونشر</Button>}
          </div>
        </div>
      )}
    >
      <div className="space-y-4" dir="rtl">
        {saveError && <p role="alert" className="rounded-lg border border-danger bg-danger-soft p-3 text-sm text-danger">{saveError}</p>}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([
            ['SANDWICH', 'ساندويتش', <Sandwich size={17} />],
            ['MEAL', 'وجبة', <UtensilsCrossed size={17} />],
            ['PIZZA', 'بيتزا', <Pizza size={17} />],
            ['COMBO', 'كومبو', <UtensilsCrossed size={17} />],
          ] as const).map(([value, label, icon]) => (
            <button key={value} type="button" onClick={() => setDraft((current) => ({ ...current, kind: value }))}
              className={`rounded-xl border p-3 text-center ${draft.kind === value ? 'border-[var(--cerami-primary)] bg-[var(--cerami-primary)] text-white' : 'hover:bg-surface-muted'}`}>
              <span className="mx-auto mb-1 flex justify-center">{icon}</span>{label}
            </button>
          ))}
        </div>
        <nav className="flex flex-wrap gap-1 border-y py-2" aria-label="تبويبات إعداد المنتج">
          {TABS.map((entry, index) => (
              <button key={entry.id} type="button" onClick={() => setTab(entry.id)}
              className={`rounded-full border px-3 py-1 text-xs ${tab === entry.id ? 'border-ink bg-ink text-white' : 'hover:bg-surface-muted'}`}>
                {tabIssue(entry.id) ? <CircleAlert size={13} className="me-1 inline text-warning" aria-label="غير مكتمل" /> : <CircleCheck size={13} className="me-1 inline text-success" aria-label="مكتمل" />}
                {index + 1}. {entry.label}
            </button>
          ))}
        </nav>

        {tab === 'basic' && <ProductBuilderBasicTab ctx={ctx} />}

        {tab === 'sizes' && <ProductBuilderSizesTab ctx={ctx} />}

        {tab === 'recipe' && <ProductBuilderRecipeTab ctx={ctx} />}

        {tab === 'modifiers' && <ProductBuilderModifiersTab ctx={ctx} />}

        {tab === 'prep' && <ProductBuilderPrepTab ctx={ctx} />}

        {tab === 'stock' && <ProductBuilderStockTab ctx={ctx} />}

        {tab === 'branches' && <ProductBuilderBranchesTab ctx={ctx} />}
      </div>
    </Modal>
  );
};

