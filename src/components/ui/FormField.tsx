import React from 'react';
import { CentralFeaturePermissionService } from '../../services/domains/licensing/CentralFeaturePermissionService';
import { usePlatformControl } from '../../contexts/PlatformControlContext';

export interface FormFieldProps {
  id?: string;
  label: string;
  required?: boolean;
  hint?: string;
  visuallyHidden?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const FormField: React.FC<FormFieldProps> = ({
  id,
  label,
  required,
  hint,
  visuallyHidden = false,
  className = '',
  children,
}) => {
  const childElement = React.isValidElement(children)
    ? children as React.ReactElement<{
        id?: string;
        required?: boolean;
        disabled?: boolean;
        readOnly?: boolean;
        placeholder?: string;
        'aria-describedby'?: string;
        'aria-required'?: boolean | 'true' | 'false';
      }>
    : null;
  const controlId = id || childElement?.props.id || `field-${label.replace(/\s+/g, '-').toLowerCase()}`;

  const currentPath =
    CentralFeaturePermissionService.getCurrentPath() ||
    (typeof window !== 'undefined' ? window.location.pathname : '');
  const isPlatformRoute = currentPath.startsWith('/platform');
  const { getInputOverride, getDropdownOverride } = usePlatformControl();
  // The scanner reports this field under its rendered id (controlId); fall back to the label for older saved overrides.
  const inputOverride = !isPlatformRoute ? (getInputOverride(currentPath, controlId) ?? getInputOverride(currentPath, label)) : null;
  const dropdownOverride = !isPlatformRoute ? (getDropdownOverride(currentPath, controlId) ?? getDropdownOverride(currentPath, label)) : null;

  if ((inputOverride && inputOverride.visible === false) || (dropdownOverride && dropdownOverride.visible === false)) {
    return null;
  }

  const isRequired = Boolean(inputOverride?.required) || (required ?? Boolean(
    childElement?.props.required ||
    childElement?.props['aria-required'] === true ||
    childElement?.props['aria-required'] === 'true'
  ));
  const isDisabled = Boolean(childElement?.props.disabled || inputOverride?.disabled || dropdownOverride?.disabled);
  const isReadOnly = Boolean(childElement?.props.readOnly || inputOverride?.readOnly);
  const effectivePlaceholder = inputOverride?.customPlaceholder || childElement?.props.placeholder;

  const fieldChildren = React.isValidElement(children)
    ? (() => {
        const element = childElement!;
        const describedBy = new Set((element.props['aria-describedby'] || '').split(/\s+/).filter(Boolean));
        if (hint) describedBy.add(`${controlId}-hint`);

        return React.cloneElement(element, {
          id: controlId,
          ...({ 'data-control-id': controlId } as Record<string, string>),
          ...(isDisabled ? { disabled: true } : {}),
          ...(isReadOnly ? { readOnly: true } : {}),
          ...(effectivePlaceholder !== undefined ? { placeholder: effectivePlaceholder } : {}),
          ...(describedBy.size ? { 'aria-describedby': Array.from(describedBy).join(' ') } : {}),
          ...(isRequired || required === false
            ? { required: isRequired, 'aria-required': isRequired }
            : {}),
        });
      })()
    : children;

  return (
    <div className={`ui-form-field ${className}`}>
      <label htmlFor={controlId} className={visuallyHidden ? 'sr-only' : undefined}>
        {label} {isRequired && <span aria-hidden="true" className="text-rose-500">*</span>}
      </label>
      {fieldChildren}
      {hint && <p id={`${controlId}-hint`} className="mt-1 text-[10.5px] text-[var(--cerami-muted)]">{hint}</p>}
    </div>
  );
};

export default FormField;
