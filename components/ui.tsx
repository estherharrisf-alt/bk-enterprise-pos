"use client";

/**
 * Shared UI primitives. Every screen uses these so colours, spacing, focus
 * and touch-target sizes stay consistent with the mock-up.
 */
import { twMerge } from "tailwind-merge";
import Link from "next/link";
import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { AlertTriangle, CheckCircle2, Loader2, X, XCircle } from "lucide-react";

/** Join class names; later Tailwind classes win over earlier ones that set the same property. */
export function cx(...parts: (string | false | null | undefined)[]) {
  return twMerge(parts.filter(Boolean).join(" "));
}

/* ───────── buttons ───────── */

type Variant =
  "gold" | "outline" | "ghost" | "ink" | "white" | "danger" | "outline-accent" | "paper";
type Size = "sm" | "md" | "lg" | "xl";

const VARIANT: Record<Variant, string> = {
  gold: "bg-gold text-ink font-bold hover:bg-gold-hover disabled:bg-line-strong disabled:text-faint",
  outline:
    "font-medium border border-line-strong text-fg hover:border-fg-2 hover:bg-raised disabled:text-faint",
  "outline-accent":
    "border border-accent text-accent font-semibold hover:bg-gold-tint disabled:border-line disabled:text-faint",
  ghost: "font-medium text-fg-2 hover:bg-raised disabled:text-faint",
  ink: "bg-ink text-gold font-bold hover:bg-ink-2 disabled:bg-paper-border disabled:text-ink-muted",
  white: "bg-paper text-ink font-bold hover:bg-paper-2 disabled:bg-line disabled:text-faint",
  danger: "bg-bad-bg text-bad border border-bad/50 font-semibold hover:bg-bad/20",
  paper:
    "font-medium border border-paper-border bg-paper text-ink-2 hover:bg-paper-2 disabled:text-ink-muted",
};
const SIZE: Record<Size, string> = {
  sm: "min-h-11 px-3 text-[13px] rounded-lg",
  md: "min-h-11 px-4 text-sm rounded-[10px]",
  lg: "min-h-[52px] px-5 text-[15px] rounded-[10px]",
  xl: "min-h-[60px] px-6 text-[17px] rounded-xl",
};

function buttonClass(variant: Variant = "outline", size: Size = "md", extra?: string) {
  return cx(
    "inline-flex items-center justify-center gap-2 transition-[color,background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.98] disabled:cursor-not-allowed disabled:active:scale-100 select-none",
    VARIANT[variant],
    SIZE[size],
    extra,
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  busy?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "outline",
    size = "md",
    busy,
    className,
    children,
    disabled,
    type = "button",
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass(variant, size, className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export function LinkButton({
  href,
  variant = "outline",
  size = "md",
  className,
  children,
}: {
  href: string;
  variant?: Variant;
  size?: Size;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cx(buttonClass(variant, size, className), "no-underline hover:no-underline")}
    >
      {children}
    </Link>
  );
}

/* ───────── form fields ───────── */

const inputBase =
  "w-full min-h-11 px-4 rounded-[10px] border text-base outline-none transition-colors placeholder:text-faint";
const inputDark = "bg-panel border-line-strong text-fg focus:border-accent";
const inputPaper =
  "bg-paper border-paper-border text-ink-2 focus:border-ink-2 placeholder:text-ink-muted";

export function Field({
  label,
  hint,
  error,
  children,
  className,
  tone = "dark",
  htmlFor,
}: {
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  children: ReactNode;
  className?: string;
  tone?: "dark" | "paper";
  htmlFor?: string;
}) {
  return (
    <div className={cx("flex flex-col gap-1.5", className)}>
      <label
        htmlFor={htmlFor}
        className={cx("text-[13px]", tone === "dark" ? "text-fg-2" : "text-ink-muted")}
      >
        {label}
      </label>
      {children}
      {hint && !error && (
        <p className={cx("text-xs", tone === "dark" ? "text-faint" : "text-ink-muted")}>{hint}</p>
      )}
      {error && (
        <p
          role="alert"
          className={cx("text-xs font-medium", tone === "dark" ? "text-bad" : "text-bad-ink")}
        >
          {error}
        </p>
      )}
    </div>
  );
}

export const TextInput = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement> & { tone?: "dark" | "paper"; invalid?: boolean }
>(function TextInput({ className, tone = "dark", invalid, ...rest }, ref) {
  return (
    <input
      ref={ref}
      aria-invalid={invalid || undefined}
      className={cx(
        inputBase,
        tone === "dark" ? inputDark : inputPaper,
        invalid && "border-bad",
        className,
      )}
      {...rest}
    />
  );
});

export function Select({
  className,
  tone = "dark",
  children,
  ...rest
}: SelectHTMLAttributes<HTMLSelectElement> & { tone?: "dark" | "paper" }) {
  return (
    <select
      className={cx(inputBase, "pr-8", tone === "dark" ? inputDark : inputPaper, className)}
      {...rest}
    >
      {children}
    </select>
  );
}

export function TextArea({
  className,
  tone = "dark",
  ...rest
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { tone?: "dark" | "paper" }) {
  return (
    <textarea
      className={cx(
        "w-full px-4 py-3 rounded-[10px] border text-[15px] outline-none resize-y",
        tone === "dark" ? inputDark : inputPaper,
        className,
      )}
      {...rest}
    />
  );
}

/* ───────── pills & tiles ───────── */

type Tone = "ok" | "warn" | "bad" | "neutral" | "gold";

const PILL_DARK: Record<Tone, string> = {
  ok: "bg-ok-bg text-ok",
  warn: "bg-warn-bg text-warn",
  bad: "bg-bad-bg text-bad",
  neutral: "bg-raised text-muted",
  gold: "bg-gold-tint text-accent",
};
const PILL_PAPER: Record<Tone, string> = {
  ok: "bg-ok-paper text-ok-ink",
  warn: "bg-warn-pill text-warn-ink",
  bad: "bg-bad-paper text-bad-ink",
  neutral: "bg-paper-2 text-ink-muted",
  gold: "bg-highlight text-ink-2",
};

export function Pill({
  tone = "neutral",
  paper,
  children,
  className,
}: {
  tone?: Tone;
  paper?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold",
        (paper ? PILL_PAPER : PILL_DARK)[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Panel({
  children,
  className,
  as: As = "section",
  ...rest
}: { children: ReactNode; className?: string; as?: "section" | "div" | "article" } & Record<
  string,
  unknown
>) {
  return (
    <As
      className={cx("rounded-2xl border border-line-soft bg-panel p-5 shadow-card", className)}
      {...rest}
    >
      {children}
    </As>
  );
}

export function PanelTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <h2 className="m-0 text-base font-semibold">{children}</h2>
      {action}
    </div>
  );
}

export function PageHeader({
  title,
  eyebrow,
  subtitle,
  actions,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1.5">
        {eyebrow && (
          <span className="text-xs uppercase tracking-[0.18em] text-accent">{eyebrow}</span>
        )}
        <h1 className="m-0 text-[28px] font-bold leading-tight sm:text-[32px]">{title}</h1>
        {subtitle && <p className="m-0 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </header>
  );
}

/* ───────── states ───────── */

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <div role="status" className="flex items-center gap-3 p-6 text-sm text-muted">
      <Loader2 className="size-5 animate-spin text-accent" aria-hidden />
      {label}
    </div>
  );
}

export function ErrorNote({ error, onRetry }: { error: Error | string; onRetry?: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-bad/40 bg-bad-bg p-4 text-sm text-bad"
    >
      <XCircle className="size-5 shrink-0" aria-hidden />
      <span className="flex-1">{typeof error === "string" ? error : error.message}</span>
      {onRetry && (
        <Button size="sm" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

export function Empty({
  title,
  children,
  icon,
}: {
  title: string;
  children?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line px-6 py-10 text-center">
      {icon && <div className="text-faint">{icon}</div>}
      <p className="m-0 font-semibold text-fg-2">{title}</p>
      {children && <div className="max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

/* ───────── segmented control ───────── */

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  tone = "dark",
  className,
}: {
  label: string;
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  tone?: "dark" | "paper";
  className?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cx(
        "inline-flex overflow-hidden rounded-[10px] border",
        tone === "dark" ? "border-line" : "border-ink-2",
        className,
      )}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(o.value)}
            className={cx(
              "min-h-11 px-3 text-[13px] whitespace-nowrap transition-colors sm:px-4",
              tone === "dark"
                ? on
                  ? "bg-gold font-semibold text-ink"
                  : "text-muted hover:bg-raised hover:text-fg"
                : on
                  ? "bg-ink-2 font-bold text-gold"
                  : "bg-paper font-semibold text-ink-2 hover:bg-paper-2",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/* ───────── dialog ───────── */

export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
  tone = "dark",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  tone?: "dark" | "paper";
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      data-theme={tone === "dark" ? undefined : "light"}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cx(
        "m-auto w-[calc(100%-2rem)] rounded-2xl border p-0 backdrop:bg-black/70",
        wide ? "max-w-3xl" : "max-w-lg",
        tone === "dark"
          ? "border-line bg-canvas text-fg"
          : "on-paper border-paper-line bg-paper text-ink-2",
      )}
    >
      {open && (
        <div className="flex max-h-[85dvh] flex-col">
          <div
            className={cx(
              "flex items-center justify-between gap-4 border-b px-5 py-4",
              tone === "dark" ? "border-line" : "border-paper-line",
            )}
          >
            <h2 id={titleId} className="m-0 text-lg font-semibold">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={cx(
                "grid size-11 place-items-center rounded-lg",
                tone === "dark" ? "text-muted hover:bg-raised" : "text-ink-muted hover:bg-paper-2",
              )}
            >
              <X className="size-5" aria-hidden />
            </button>
          </div>
          <div className="overflow-y-auto px-5 py-5">{children}</div>
          {footer && (
            <div
              className={cx(
                "flex flex-wrap justify-end gap-3 border-t px-5 py-4",
                tone === "dark" ? "border-line" : "border-paper-line",
              )}
            >
              {footer}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  danger,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  danger?: boolean;
}) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <Button onClick={onCancel}>Cancel</Button>
          <Button variant={danger ? "danger" : "gold"} onClick={onConfirm} busy={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-sm leading-relaxed text-fg-2">{children}</div>
    </Dialog>
  );
}

/* ───────── toasts ───────── */

interface Toast {
  id: number;
  tone: "ok" | "bad" | "warn";
  message: ReactNode;
}

const ToastCtx = createContext<(tone: Toast["tone"], message: ReactNode) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast["tone"], message: ReactNode) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, tone, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "bad" ? 7000 : 4500);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div
        aria-live="polite"
        className="no-print pointer-events-none fixed right-4 bottom-4 z-50 flex w-[min(420px,calc(100%-2rem))] flex-col gap-2"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === "bad" ? "alert" : "status"}
            className={cx(
              "pointer-events-auto flex animate-toast items-start gap-3 rounded-xl border p-4 text-sm shadow-2xl",
              t.tone === "ok" && "border-ok/40 bg-ok-bg text-ok",
              t.tone === "bad" && "border-bad/40 bg-bad-bg text-bad",
              t.tone === "warn" && "border-warn/40 bg-warn-bg text-warn",
            )}
          >
            {t.tone === "ok" ? (
              <CheckCircle2 className="size-5 shrink-0" aria-hidden />
            ) : t.tone === "bad" ? (
              <XCircle className="size-5 shrink-0" aria-hidden />
            ) : (
              <AlertTriangle className="size-5 shrink-0" aria-hidden />
            )}
            <div className="flex-1 text-fg">{t.message}</div>
            <button
              type="button"
              aria-label="Dismiss message"
              className="-m-2 grid size-9 place-items-center rounded-md text-muted hover:text-fg"
              onClick={() => setToasts((all) => all.filter((x) => x.id !== t.id))}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast() {
  const push = useContext(ToastCtx);
  return {
    ok: (m: ReactNode) => push("ok", m),
    error: (m: ReactNode) => push("bad", m),
    warn: (m: ReactNode) => push("warn", m),
  };
}

/** Message from anything thrown by the repository. */
export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : "Something went wrong.";
}

/* ───────── tables ───────── */

export function TableWrap({
  children,
  className,
  label,
  narrow,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
  /** Allow the table to shrink below 640px (short tables inside side panels). */
  narrow?: boolean;
}) {
  return (
    <div
      className={cx(
        "relative overflow-x-auto rounded-xl border border-line bg-panel shadow-card",
        className,
      )}
      role={label ? "region" : undefined}
      aria-label={label}
      tabIndex={label ? 0 : undefined}
    >
      <table
        className={cx(
          // Header: tinted with a firm rule. Rows: hairline dividers, faint zebra, gold hover.
          "w-full text-left text-sm text-fg-2 [&_td]:border-b [&_td]:border-line-soft [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3 [&_tbody_tr:last-child_td]:border-0 [&_thead_th]:border-b [&_thead_th]:border-line [&_thead_th]:bg-panel-2 [&_thead_th]:text-[11px] [&_thead_th]:font-semibold [&_thead_th]:uppercase [&_thead_th]:tracking-[0.06em] [&_thead_th]:text-faint [&_tbody_tr]:transition-colors [&_tbody_tr:nth-child(even)]:bg-panel-2/60 [&_tbody_tr:hover]:bg-gold-tint/60",
          !narrow && "min-w-[640px]",
        )}
      >
        {children}
      </table>
    </div>
  );
}
