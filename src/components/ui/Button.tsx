import React from 'react';
import { Loader2 } from 'lucide-react';
import { CentralFeaturePermissionService, type CentralAction } from '../../services/domains/licensing/CentralFeaturePermissionService';
import { useCentralConfigVersion } from '../../hooks/useCentralConfig';
import { usePlatformControl } from '../../contexts/PlatformControlContext';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'erp-btn--primary',
  secondary: 'erp-btn--secondary',
  ghost: 'erp-btn--ghost',
  danger: 'erp-btn--danger',
  success: 'erp-btn--success',
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: 'erp-btn--sm',
  md: '',
  lg: 'erp-btn--lg',
};

export interface ButtonClassOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
  block?: boolean;
  className?: string;
}

/** Central button class resolver used by every button in the design system. */
export function buttonClass({
  variant = 'secondary',
  size = 'md',
  iconOnly = false,
  block = false,
  className = '',
}: ButtonClassOptions = {}): string {
  return [
    'erp-btn',
    VARIANT_CLASS[variant],
    SIZE_CLASS[size],
    iconOnly ? 'erp-btn--icon' : '',
    block ? 'erp-btn--block' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  iconOnly?: boolean;
  block?: boolean;
  loading?: boolean;
  leadingIcon?: React.ReactNode;
  /** Optional named button key for central platform control (btn:<path>:<key>). */
  controlKey?: string;
  /** Optional central action category ('view' | 'create' | 'edit' | 'delete' | 'export'). */
  controlAction?: CentralAction;
  /** Optional permission code checked against CentralFeaturePermissionService. */
  controlPermission?: string;
  /** Whether to hide (default) or disable the button when blocked by central config. */
  controlMode?: 'hide' | 'disable';
}

const ControlledButton = React.forwardRef<HTMLButtonElement, ButtonProps>(function ControlledButton(
  props,
  ref,
) {
  useCentralConfigVersion();
  return <BaseButton ref={ref} {...props} />;
});

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(props, ref) {
  if (props.controlKey || props.controlAction || props.controlPermission) {
    return <ControlledButton ref={ref} {...props} />;
  }
  return <BaseButton ref={ref} {...props} />;
});

const BaseButton = React.forwardRef<HTMLButtonElement, ButtonProps>(function BaseButton(
  {
    variant = 'secondary',
    size = 'md',
    iconOnly = false,
    block = false,
    loading = false,
    leadingIcon,
    controlKey,
    controlAction,
    controlPermission,
    controlMode = 'hide',
    className,
    children,
    disabled,
    type = 'button',
    ...rest
  },
  ref,
) {
  const hasControl = Boolean(controlKey || controlAction || controlPermission);
  const currentPath =
    CentralFeaturePermissionService.getCurrentPath() ||
    (typeof window !== 'undefined' ? window.location.pathname : '');
  const isAllowed = !hasControl || CentralFeaturePermissionService.isButtonAllowed(
    currentPath,
    controlKey,
    controlAction,
    controlPermission,
  );

  const { getButtonOverride } = usePlatformControl();
  const isPlatformRoute = currentPath.startsWith('/platform');
  const textLabel = typeof children === 'string' ? children : undefined;
  const btnOverride = !isPlatformRoute
    ? getButtonOverride(currentPath, controlKey || rest.id || textLabel)
    : null;

  if ((!isAllowed && controlMode === 'hide') || (btnOverride && btnOverride.visible === false)) {
    return null;
  }

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading || !isAllowed || Boolean(btnOverride?.disabled)}
      aria-busy={loading || undefined}
      className={buttonClass({ variant, size, iconOnly, block, className })}
      {...rest}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        leadingIcon
      )}
      {btnOverride?.customText ? btnOverride.customText : children}
    </button>
  );
});

export default Button;
