import {
  useEffect,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, Loader2, X } from "lucide-react";
import { tokens } from "../lib/tokens";

type ButtonVariant =
  | "primary"
  | "amber"
  | "secondary"
  | "ghost"
  | "danger"
  | "dark";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  icon?: ReactNode;
};

const buttonStyles: Record<ButtonVariant, React.CSSProperties> = {
  primary: { background: tokens.primary, color: "#fff" },
  amber: { background: tokens.amber, color: tokens.ink },
  secondary: {
    background: tokens.surface,
    color: tokens.ink,
    border: `1px solid ${tokens.border}`,
  },
  ghost: { background: "transparent", color: tokens.muted },
  danger: { background: tokens.danger, color: "#fff" },
  dark: { background: tokens.ink, color: "#fff" },
};

const buttonSizes = {
  sm: "px-3 py-1.5 text-xs",
  md: "px-4 py-2 text-sm",
  lg: "px-5 py-3 text-sm",
};

export function Button({
  variant = "primary",
  size = "md",
  loading,
  icon,
  children,
  style,
  disabled,
  className = "",
  ...props
}: ButtonProps) {
  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-50 ${buttonSizes[size]} ${className}`}
      style={{ ...buttonStyles[variant], ...style }}
    >
      {loading ? <Loader2 size={14} className="animate-spin" /> : icon}
      {children}
    </button>
  );
}

export function Field({
  label,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-semibold" style={{ color: tokens.muted }}>
        {label}
        {required ? <span style={{ color: tokens.danger }}> *</span> : null}
      </span>
      {children}
      {hint && !error ? (
        <span className="text-[11px]" style={{ color: tokens.muted }}>
          {hint}
        </span>
      ) : null}
      {error ? (
        <span className="text-[11px] font-medium" style={{ color: tokens.danger }}>
          {error}
        </span>
      ) : null}
    </label>
  );
}

const inputStyle: React.CSSProperties = {
  border: `1px solid ${tokens.border}`,
  background: tokens.surface,
  color: tokens.ink,
  borderRadius: 12,
  padding: "9px 12px",
  fontSize: 14,
  outline: "none",
  width: "100%",
};

export function TextInput({
  style,
  className = "",
  ...props
}: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`focus:ring-2 focus:ring-brand/20 ${className}`}
      style={{ ...inputStyle, ...style }}
    />
  );
}

export function Select({
  style,
  className = "",
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      {...props}
      className={className}
      style={{ ...inputStyle, ...style }}
    >
      {children}
    </select>
  );
}

export function Textarea({
  style,
  className = "",
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={className}
      style={{ ...inputStyle, minHeight: 80, resize: "vertical", ...style }}
    />
  );
}

type PillTone = "filled" | "open" | "muted" | "danger" | "blue" | "admin";

const pillTones: Record<PillTone, React.CSSProperties> = {
  filled: {
    background: tokens.primaryTint,
    color: tokens.primary,
    border: `1px solid ${tokens.primary}33`,
  },
  open: {
    background: tokens.amberTint,
    color: tokens.amberInk,
    border: `1px solid ${tokens.amberBorder}`,
  },
  muted: {
    background: tokens.staffed,
    color: tokens.muted,
    border: `1px solid ${tokens.border}`,
  },
  danger: {
    background: tokens.dangerTint,
    color: tokens.danger,
    border: `1px solid ${tokens.danger}33`,
  },
  blue: {
    background: tokens.blueTint,
    color: tokens.blue,
    border: `1px solid ${tokens.blue}33`,
  },
  admin: {
    background: tokens.ink,
    color: "#fff",
    border: `1px solid ${tokens.ink}`,
  },
};

export function Pill({
  tone = "muted",
  children,
  className = "",
}: {
  tone?: PillTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${className}`}
      style={pillTones[tone]}
    >
      {children}
    </span>
  );
}

export function Progress({
  percent,
  color = tokens.primary,
}: {
  percent: number;
  color?: string;
}) {
  return (
    <div
      className="h-1.5 w-full overflow-hidden rounded-full"
      style={{ background: tokens.staffed }}
    >
      <div
        className="h-full rounded-full transition-all"
        style={{ width: `${Math.max(0, Math.min(100, percent))}%`, background: color }}
      />
    </div>
  );
}

export function Banner({
  tone = "info",
  children,
}: {
  tone?: "info" | "error" | "success" | "warning";
  children: ReactNode;
}) {
  const styles = {
    info: { background: tokens.blueTint, color: tokens.blue, border: `${tokens.blue}22` },
    error: { background: tokens.dangerTint, color: tokens.danger, border: `${tokens.danger}22` },
    success: { background: tokens.primaryTint, color: tokens.primary, border: `${tokens.primary}22` },
    warning: { background: tokens.amberTint, color: tokens.amberInk, border: tokens.amberBorder },
  }[tone];
  return (
    <div
      className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm"
      style={{ background: styles.background, color: styles.color, border: `1px solid ${styles.border}` }}
    >
      <AlertCircle size={16} className="mt-0.5 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm" style={{ color: tokens.muted }}>
      <Loader2 size={18} className="animate-spin" />
      {label}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  icon,
}: {
  title: string;
  body?: string;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      {icon ? (
        <div
          className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl"
          style={{ background: tokens.primaryTint, color: tokens.primary }}
        >
          {icon}
        </div>
      ) : null}
      <div className="font-bold" style={{ color: tokens.ink }}>
        {title}
      </div>
      {body ? (
        <div className="mt-1 max-w-sm text-sm" style={{ color: tokens.muted }}>
          {body}
        </div>
      ) : null}
    </div>
  );
}

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  maxWidth = 480,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  maxWidth?: number;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6"
      style={{ background: "rgba(16,19,38,0.55)" }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="rise flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl"
        style={{ maxWidth }}
      >
        <div
          className="flex items-start justify-between gap-4 px-5 py-4"
          style={{ borderBottom: `1px solid ${tokens.border}` }}
        >
          <div>
            {subtitle ? (
              <div className="text-xs" style={{ color: tokens.muted }}>
                {subtitle}
              </div>
            ) : null}
            <div className="font-bold" style={{ color: tokens.ink }}>
              {title}
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1"
            style={{ color: tokens.muted }}
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-5">{children}</div>
        {footer ? (
          <div
            className="flex flex-wrap items-center justify-end gap-2 px-5 py-4"
            style={{ borderTop: `1px solid ${tokens.border}` }}
          >
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

export function YesNo({
  value,
  onChange,
  yes = "Yes",
  no = "No",
}: {
  value: boolean | null;
  onChange: (value: boolean) => void;
  yes?: string;
  no?: string;
}) {
  return (
    <div className="flex gap-2">
      {[true, false].map((option) => {
        const active = value === option;
        return (
          <button
            key={String(option)}
            type="button"
            onClick={() => onChange(option)}
            className="flex flex-1 items-center justify-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold"
            style={{
              background: active ? tokens.primaryTint : tokens.surface,
              color: active ? tokens.primary : tokens.muted,
              border: `1px solid ${active ? tokens.primary : tokens.border}`,
            }}
          >
            {active ? <Check size={14} /> : null}
            {option ? yes : no}
          </button>
        );
      })}
    </div>
  );
}

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const parts = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "");
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{
        width: size,
        height: size,
        background: tokens.primaryDark,
        fontSize: size * 0.34,
      }}
    >
      {parts.join("") || "?"}
    </div>
  );
}

export function LogoMark({ size = 34 }: { size?: number }) {
  return (
    <div
      className="flex items-center justify-center rounded-xl"
      style={{ width: size, height: size, background: tokens.primaryDark }}
    >
      <div className="relative" style={{ width: size * 0.5, height: size * 0.5 }}>
        <div
          className="absolute rounded-full"
          style={{
            left: size * 0.19,
            top: 0,
            width: size * 0.12,
            height: size * 0.5,
            background: tokens.bg,
          }}
        />
        <div
          className="absolute rounded-full"
          style={{
            left: 0,
            top: size * 0.19,
            width: size * 0.5,
            height: size * 0.12,
            background: tokens.bg,
          }}
        />
      </div>
    </div>
  );
}
