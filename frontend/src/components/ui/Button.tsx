import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../../lib/utils";

type Variant = "primary" | "secondary" | "ghost" | "tertiary";
type Size = "sm" | "md" | "lg";

const sizeClasses: Record<Size, string> = {
  sm: "px-md py-1.5 text-label-md gap-1.5",
  md: "px-lg py-2.5 text-body-sm gap-2",
  lg: "px-xl py-3 text-label-lg gap-2",
};

const variantClasses: Record<Variant, string> = {
  // Primary uses the luminous primary→primary_container gradient with dark on-primary text (§8).
  primary:
    "text-on-primary bg-[linear-gradient(135deg,_var(--primary),_var(--primary-container))] hover:brightness-110",
  secondary: "text-primary border border-primary/40 hover:bg-primary/10",
  ghost: "text-on-surface-variant border border-outline-variant/40 hover:text-on-surface hover:bg-on-surface/5",
  tertiary: "text-primary hover:text-primary/80 !p-0",
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
  iconRight?: ReactNode;
  full?: boolean;
  loading?: boolean;
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  icon,
  iconRight,
  full = false,
  loading = false,
  disabled = false,
  className,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cn(
        "relative inline-flex items-center justify-center overflow-hidden rounded-md font-medium",
        "transition-all duration-200 ease-out disabled:cursor-not-allowed",
        disabled && !loading && "opacity-50",
        sizeClasses[size],
        variantClasses[variant],
        full && "w-full",
        className,
      )}
      {...rest}
    >
      {loading && (
        <span
          className="absolute inset-0"
          style={{
            background: "linear-gradient(90deg, transparent, rgba(255,255,255,0.18), transparent)",
            animation: "button-sweep 1.5s linear infinite",
          }}
        />
      )}
      <span className="relative z-[1] inline-flex items-center gap-[inherit]">
        {icon}
        {children}
        {iconRight}
      </span>
    </button>
  );
}
