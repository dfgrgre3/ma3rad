import React from 'react';
import { Field, ModalActions, ModalShell } from '../PartnersPage/PartnerUi';
import { formatMoney, formatNumber } from '../PartnersPage/partnersModel';
import type { PartnersPageVm } from '../../../../hooks/pages/customers/partners/usePartnersPage';
import { usePartnersActivityCopy } from '../../../../config/partnersActivityCopy';

export const PartnerProfitsModal: React.FC<{ vm: PartnersPageVm }> = ({ vm }) => {
  const {
    partners, profitTotal, transactionDraft, setTransactionDraft,
    profitNotes, setProfitNotes, allocations, setProfitAmount,
    fillAutomaticShares, saveProfitDistribution, saving, setModal,
  } = vm;
  const p = usePartnersActivityCopy();

  return (
    <ModalShell title={`توزيع أرباح على ${p.partnerPlural}`} onClose={() => setModal(null)}>
      <form onSubmit={saveProfitDistribution} className="space-y-3">
        <p className="text-xs text-muted">يتم اقتراح التوزيع حسب نسب الملكية، ويمكن تعديل حصة أي شريك يدويًا. يجب أن يطابق مجموع الحصص إجمالي المبلغ.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="إجمالي الأرباح المراد توزيعها" required><input type="number" min="0.01" step="0.01" required value={profitTotal} onChange={(event) => fillAutomaticShares(event.target.value)} /></Field>
          <Field label="تاريخ التوزيع" required><input type="date" required value={transactionDraft.transactionDate} onChange={(event) => setTransactionDraft({ ...transactionDraft, transactionDate: event.target.value })} /></Field>
        </div>
        <Field label="ملاحظات الدفعة (اختياري)"><input value={profitNotes} onChange={(event) => setProfitNotes(event.target.value)} placeholder="مثال: أرباح الربع الأول" /></Field>
        <div className="max-h-64 space-y-2 overflow-y-auto">
          {partners.filter((partner) => partner.isActive).map((partner) => (
            <div key={partner.id} className="grid grid-cols-[minmax(0,1fr)_100px] items-center gap-3 rounded-lg border border-line p-2 ">
              <div><p className="text-sm font-bold text-ink ">{partner.name}</p><p className="text-xs text-muted">{formatNumber.format(partner.ownershipPercent)}%</p></div>
              <input aria-label={`حصة أرباح ${partner.name}`} type="number" min="0" step="0.01" value={allocations.find((allocation) => allocation.partnerId === partner.id)?.amount ?? 0} onChange={(event) => setProfitAmount(partner.id, event.target.value)} />
            </div>
          ))}
        </div>
        <p className={`text-sm font-bold ${Math.abs(allocations.reduce((sum, allocation) => sum + allocation.amount, 0) - Number(profitTotal || 0)) > 0.005 ? 'text-danger' : 'text-success'}`}>
          مجموع الحصص: {formatMoney(allocations.reduce((sum, allocation) => sum + allocation.amount, 0))}
        </p>
        <p className="text-xs text-warning ">سيُرفض التوزيع إذا تجاوز رصيد الأرباح المحتجزة في الحسابات.</p>
        <ModalActions onCancel={() => setModal(null)} saving={saving} submitLabel="اعتماد التوزيع" />
      </form>
    </ModalShell>
  );
};
