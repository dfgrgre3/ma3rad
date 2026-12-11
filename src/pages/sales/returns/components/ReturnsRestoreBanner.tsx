import React from 'react';
import { salesTpl } from '../../../../config/salesActivityCopy';
import type { ReturnsPageContext } from '../useReturnsPage';

interface Props {
  ctx: ReturnsPageContext;
}

export const ReturnsRestoreBanner: React.FC<Props> = ({ ctx }) => {
  const { lines, navigate, restoreBanner, ret, setRestoreBanner } = ctx;
  return (
    <>
      {restoreBanner && (
        <div role="status" className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-border bg-warning-soft p-3 text-xs text-ink">
          <span>
            {(() => {
              const [pre, post] = salesTpl(ret.restoreBannerTemplate, { invoice: '', lines: restoreBanner.restorableLines }).split('');
              return <>{pre}<b>{restoreBanner.invoiceNumber}</b>{post}</>;
            })()}
          </span>
          <span className="flex gap-2">
            <button onClick={() => navigate(`/restaurant/orders?order=${restoreBanner.orderId}`)} className="rounded-lg bg-primary px-3 py-1.5 font-bold text-white">{salesTpl(ret.restoreBannerOpenTemplate, { number: restoreBanner.orderNumber ?? '' })}</button>
            <button onClick={() => setRestoreBanner(null)} className="rounded-lg border border-line bg-surface px-3 py-1.5 font-bold">{ret.restoreIgnoreLabel}</button>
          </span>
        </div>
      )}
    </>
  );
};
