import React, { useId } from 'react';

export const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => {
  const fieldId = useId();
  const childId = React.isValidElement(children) && typeof (children as any).props?.id === 'string'
    ? (children as any).props.id
    : fieldId;

  const enhancedChild = React.isValidElement(children)
    ? React.cloneElement(children as React.ReactElement<any>, { id: childId })
    : children;

  return (
    <div>
      <label htmlFor={childId} className="mb-1 block text-xs font-bold text-ink ">{label}</label>
      {enhancedChild}
    </div>
  );
};
