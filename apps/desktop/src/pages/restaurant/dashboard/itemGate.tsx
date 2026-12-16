import React, { createContext, useContext } from 'react';

/** Ids of individual dashboard cards/charts hidden by the active layout. */
export const HiddenItemsContext = createContext<ReadonlySet<string>>(new Set());

/** Renders its children unless the card/chart `id` is hidden in the active layout. */
export const ItemGate: React.FC<{ id: string; wide?: boolean; children: React.ReactNode }> = ({ id, wide, children }) => {
  const hidden = useContext(HiddenItemsContext);
  if (hidden.has(id)) return null;
  return wide ? <div className="lg:col-span-2">{children}</div> : <>{children}</>;
};
