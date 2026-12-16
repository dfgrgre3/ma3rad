import React from 'react';
import { RotateCcw, Loader2, X, AlertTriangle, FileText, PackageX } from 'lucide-react';
import { formatProductQuantity } from '../../../../utils/products/productUnits';
import { getSellableUnits, getUomLabel, isWholeUnit, pricePerUnit } from '../../../../utils/products/uom';
import { round2 } from '../../../../services/domains/finance/financials';
import { OperationalFieldsForm } from '../../../../components/products/OperationalFieldsForm';
import { salesTpl } from '../../../../config/salesActivityCopy';
import { DataTable } from '../../../../components/ui/DataTable';
import type { ReturnsPageContext } from '../useReturnsPage';
import { fmt, REFUND_METHODS, type RefundMethod, type ReturnLine } from '../returnsHelpers';

import { ReturnModal } from './ReturnModal';

interface Props {
  ctx: ReturnsPageContext;
}

export const ReturnFormModal: React.FC<Props> = ({ ctx }) => {
  const { bankAccounts, entryQuantity, exchangeMode, invoiceId, invoiceInfo, invoices, lineReturnTotals, lines, modalOpen, newItems, newQty, newResults, newReturnLabel, newSearch, operationalFieldValues, operationalFields, pickInvoice, recipeService, refundBankAccountId, refundMethod, refundMethodLongLabel, refundPreview, ret, returnTax, saving, selectedNewProduct, setEntryQuantity, setExchangeMode, setLine, setModalOpen, setNewItems, setNewQty, setNewResults, setNewSearch, setOperationalFieldValues, setRefundBankAccountId, setRefundMethod, setSelectedNewProduct, soldSerials, submit, toggleLineSerial, total, totalIncludingTax } = ctx;
  return (
    <>
      {modalOpen && (
        <ReturnModal onClose={() => setModalOpen(false)} wide>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-black text-ink flex items-center gap-2"><RotateCcw className="w-5 h-5 text-danger" /> {newReturnLabel}</h3>
            <button onClick={() => { setModalOpen(false); setExchangeMode(false); setNewItems([]); }} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
          </div>
          <form onSubmit={submit} className="space-y-3 text-xs">
            <div>
              <label className="font-bold text-ink block mb-1">{ret.originalInvoiceLabel}</label>
              <select required value={invoiceId} onChange={(e) => pickInvoice(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                <option value="">{ret.chooseInvoicePlaceholder}</option>
                {invoices.map((i) => <option key={i.id} value={i.id}>{i.invoiceNumber} — {i.customerName} — {fmt(i.totalAmount)}</option>)}
              </select>
            </div>
            <OperationalFieldsForm fields={operationalFields} values={operationalFieldValues} onChange={setOperationalFieldValues} title={ret.fieldsTitle} />

            {invoiceInfo && (() => {
              const hint = recipeService.getInvoiceRestoreHint(invoiceInfo.id);
              if (!hint) return null;
              return (
                <div className="bg-accent-soft border border-line rounded-xl p-3 text-[11px] text-ink">
                  {salesTpl(ret.restoreHintTemplate, { lines: hint.deductedLines })}
                </div>
              );
            })()}

            {invoiceInfo && lines.length === 0 && (
              <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning flex items-center gap-2"><PackageX className="w-4 h-4" /> {ret.noReturnableWarning}</div>
            )}

            {lines.length > 0 && (
              <div className="border border-line rounded-xl overflow-hidden">
                <DataTable
                                ariaLabel={ret.itemsAria}
                                rows={lines}
                                rowKey={(l) => l.invoiceItemId}
                                dense
                                columns={[
                                  {
                                    key: 'product', header: ret.colProduct,
                                    render: (l) => (
                                      <span className="font-semibold text-ink">
                                        {l.productName}
                                        <div className="text-[9px] text-muted font-normal">{l.size} • {l.grade}</div>
                                        <div className={`text-[9px] font-bold ${l.specialStockId ? 'text-warning' : 'text-primary'}`}>{l.specialStockId ? salesTpl(ret.specialStockTagTemplate, { number: l.specialNumber || l.specialStockId }) : ret.regularStockTag}</div>
                                      </span>
                                    ),
                                  },
                                  { key: 'sold', header: ret.colSold, render: (l) => <span className="font-mono">{formatProductQuantity(l.soldM2, l)}</span> },
                                  { key: 'prev', header: ret.colPrevReturned, render: (l) => <span className="font-mono text-muted">{formatProductQuantity(l.returnedM2, l)}</span> },
                                  { key: 'avail', header: ret.colReturnable, render: (l) => <span className="font-mono font-bold text-success">{formatProductQuantity(l.returnableM2, l)}</span> },
                                  { key: 'price', header: ret.colUnitPrice, render: (l) => <span className="font-mono">{round2(pricePerUnit(l.unitPrice, l.entryUnit, l))} <span className="text-[9px] text-muted">/{getUomLabel(l.entryUnit, l)}</span></span> },
                                  {
                                    key: 'qty', header: ret.colReturnQty,
                                    render: (l, idx) => l.trackSerials ? (
                                      <div className="min-w-[190px]">
                                        {(soldSerials[l.invoiceItemId] || []).length === 0 ? (
                                          <span className="text-[10px] font-bold text-warning">{ret.serialNoneText}</span>
                                        ) : (
                                          <div className="max-h-28 overflow-y-auto rounded-lg border border-line divide-y divide-line">
                                            {(soldSerials[l.invoiceItemId] || []).map((s) => {
                                              const checked = (l.serialNumbers || []).includes(s.serialNumber);
                                              return (
                                                <label key={s.id} className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-mono cursor-pointer hover:bg-surface-muted">
                                                  <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggleLineSerial(idx, s.serialNumber)}
                                                    className="accent-danger"
                                                  />
                                                  <span dir="ltr">{s.serialNumber}</span>
                                                </label>
                                              );
                                            })}
                                          </div>
                                        )}
                                        {(l.serialNumbers || []).length > 0 && (
                                          <div className="text-[9px] text-muted mt-1">
                                            = {formatProductQuantity(l.quantityM2, l)} ({(l.serialNumbers || []).length} {ret.serialUnitSuffix})
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <div>
                                        <div className="flex items-center gap-1">
                                          <input
                                            type="number"
                                            min={0}
                                            max={entryQuantity({ ...l, quantityM2: l.returnableM2 })}
                                            step={isWholeUnit(l.entryUnit, l) ? 1 : 0.01}
                                            value={l.quantityM2 > 0 ? entryQuantity(l) : ''}
                                            onChange={(e) => setEntryQuantity(idx, Number.parseFloat(e.target.value))}
                                            className="w-full px-2 py-1 bg-surface-muted border border-line rounded-lg font-mono"
                                            aria-label={salesTpl(ret.qtyAriaTemplate, { unit: getUomLabel(l.entryUnit, l) })}
                                          />
                                          {getSellableUnits(l).length > 1 && (
                                            <select
                                              value={l.entryUnit}
                                              onChange={(e) => setLine(idx, { entryUnit: e.target.value })}
                                              className="px-1 py-1 bg-surface border border-line rounded-lg text-[10px] font-bold"
                                              aria-label={salesTpl(ret.unitAriaTemplate, { product: l.productName })}
                                            >
                                              {getSellableUnits(l).map((unit) => (
                                                <option key={unit} value={unit}>{getUomLabel(unit, l)}</option>
                                              ))}
                                            </select>
                                          )}
                                        </div>
                                        {l.entryUnit !== (l.baseUnit || 'M2') && l.quantityM2 > 0 && (
                                          <div className="text-[9px] text-muted mt-1 font-normal">
                                            = {formatProductQuantity(l.quantityM2, l)}
                                          </div>
                                        )}
                                      </div>
                                    ),
                                  },
                                  { key: 'reason', header: ret.colReason, render: (l, idx) => <input list="return-reasons" value={l.reason} onChange={(e) => setLine(idx, { reason: e.target.value })} placeholder={ret.reasonPlaceholder} className="w-full px-2 py-1 bg-surface-muted border border-line rounded-lg" /> },
                                  {
                                    key: 'disposition', header: ret.colDisposition,
                                    render: (l, idx) => (
                                      <select value={l.disposition} onChange={(e) => setLine(idx, { disposition: e.target.value as ReturnLine['disposition'] })} className="w-full px-2 py-1 bg-surface-muted border border-line rounded-lg text-[10px] font-bold">
                                        <option value="RESTOCK">{ret.dispRestock}</option>
                                        {l.specialStockId && <option value="SPECIAL_STOCK">{ret.dispSpecial}</option>}
                                        <option value="QUARANTINE">{ret.dispQuarantine}</option>
                                        <option value="DAMAGED">{ret.dispDamaged}</option>
                                      </select>
                                    ),
                                  },
                                  { key: 'total', header: ret.colTotal, render: (l, idx) => <span className="font-bold text-danger">{fmt(lineReturnTotals[idx] || 0)}</span> },
                                ]}
                              />

              </div>
            )}

            <div className="flex items-center gap-2 bg-accent-soft border border-accent-border rounded-xl px-3 py-2">
              <input type="checkbox" id="exchange-mode" checked={exchangeMode} onChange={(e) => { setExchangeMode(e.target.checked); if (!e.target.checked) setNewItems([]); }} />
              <label htmlFor="exchange-mode" className="text-xs font-bold text-primary cursor-pointer">{ret.exchangeLabel}</label>
            </div>

            {exchangeMode && (
              <div className="border border-accent-border rounded-xl p-3 space-y-2 bg-accent-soft/50">
                <div className="flex gap-2">
                  <input value={newSearch} onChange={(e) => setNewSearch(e.target.value)} placeholder={ret.exchangeSearchPlaceholder} className="flex-1 px-3 py-2 bg-surface border border-line rounded-xl text-xs" />
                  <input type="number" min={1} step={1} value={newQty} onChange={(e) => setNewQty(Number.parseFloat(e.target.value) || 1)} className="w-20 px-2 py-2 bg-surface border border-line rounded-xl text-xs" placeholder={ret.exchangeQtyPlaceholder} />
                </div>
                {newResults.length > 0 && (
                  <div className="bg-surface border border-line rounded-xl max-h-40 overflow-y-auto">
                    {newResults.map((p) => (
                      <button key={p.id} type="button" onClick={() => { setSelectedNewProduct(p); setNewSearch(p.name); setNewResults([]); }} className="w-full text-right px-3 py-2 hover:bg-accent-soft text-xs border-b border-line last:border-0">
                        <span className="font-bold">{p.name}</span> <span className="text-muted">— {p.sku} — {fmt(Number(p.sellingPriceM2 || 0))}</span>
                      </button>
                    ))}
                  </div>
                )}
                {selectedNewProduct && (
                  <button type="button" onClick={() => {
                    const qty = newQty > 0 ? newQty : 1;
                    const baseQty = qty; // assuming piece/box? simplify: use as M2 for now
                    setNewItems((prev) => [...prev, { productId: selectedNewProduct.id, productName: selectedNewProduct.name, quantityM2: baseQty, unitPrice: Number(selectedNewProduct.sellingPriceM2 || 0), boxesCount: 0 }]);
                    setSelectedNewProduct(null);
                    setNewSearch('');
                    setNewQty(1);
                  }} className="px-3 py-1.5 bg-primary text-white font-bold rounded-lg text-xs">{ret.exchangeAddLabel}</button>
                )}
                {newItems.length > 0 && (
                  <DataTable
                                    ariaLabel={ret.exchangeTableAria}
                                    rows={newItems.map((n, i) => ({ ...n, _i: i }))}
                                    rowKey={(n) => String(n._i)}
                                    dense
                                    columns={[
                                      { key: 'product', header: ret.exchangeColProduct, render: (n) => <span>{n.productName}</span> },
                                      { key: 'qty', header: ret.exchangeColQty, align: 'center', render: (n) => <span>{n.quantityM2}</span> },
                                      { key: 'price', header: ret.exchangeColPrice, align: 'end', render: (n) => <span className="font-bold">{fmt(n.quantityM2 * n.unitPrice)}</span> },
                                      {
                                        key: 'actions', header: '', align: 'end',
                                        render: (n, i) => <button type="button" onClick={() => setNewItems((prev) => prev.filter((_, j) => j !== i))} className="text-danger hover:text-danger"><X className="w-3 h-3" /></button>,
                                      },
                                    ]}
                                  />

                )}
              </div>
            )}

            {!exchangeMode && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="font-bold text-ink block mb-1">{ret.refundMethodLabel}</label>
                <select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as RefundMethod)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl font-bold">
                  {REFUND_METHODS.map((m) => <option key={m.value} value={m.value}>{refundMethodLongLabel(m.value)}</option>)}
                </select>
              </div>
              {refundMethod === 'BANK_TRANSFER' && (
                <div>
                  <label className="font-bold text-ink block mb-1">{ret.bankAccountLabel}</label>
                  <select required value={refundBankAccountId} onChange={(event) => setRefundBankAccountId(event.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl font-bold">
                    <option value="">{ret.bankAccountPlaceholder}</option>
                    {bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.accountName} — {account.bankName}</option>)}
                  </select>
                  {bankAccounts.length === 0 && <p className="mt-1 text-xs text-danger">{ret.noBankAccounts}</p>}
                </div>
              )}
              <div className="bg-surface-muted border border-line rounded-xl px-3 py-2 text-[10px] text-muted self-end">
                {ret.refundPreviewCash}: <b className="text-warning">{fmt(refundPreview.cash)}</b> • {ret.refundPreviewBalance}: <b className="text-primary">{fmt(refundPreview.balance)}</b>
                <div className="mt-0.5 text-[9px] text-muted">{ret.refundPreviewHint}</div>
              </div>
            </div>
            )}
            <datalist id="return-reasons">
              {ret.returnReasons.map((reason) => <option key={reason} value={reason} />)}
            </datalist>

            <div className="flex items-center justify-between bg-danger-soft border border-danger-border rounded-xl px-4 py-3">
              <span className="text-xs font-bold text-danger flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> {ret.totalBreakdownLabel}</span>
              <span className="text-lg font-black text-danger">{fmt(total)} + {fmt(returnTax)} = {fmt(totalIncludingTax)}</span>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-line">
              <button type="button" onClick={() => { setModalOpen(false); setExchangeMode(false); setNewItems([]); }} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">إلغاء</button>
              <button type="submit" disabled={saving} className="px-5 py-2 bg-danger hover:bg-danger text-white font-bold rounded-xl flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} <FileText className="w-3.5 h-3.5" /> {exchangeMode ? ret.submitExchangeLabel : ret.submitReturnLabel}</button>
            </div>
          </form>
        </ReturnModal>
      )}
    </>
  );
};
