"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PALETTE, initials, missionStatus, personName, type Tone } from "@/lib/format";

export function cn(...parts: (string | false | null | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

// ---------- Avatar ----------

function hash(s: string) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export function Avatar({ person, size = 40, inverted = false }: { person: any; size?: number; inverted?: boolean }) {
  const name = personName(person);
  const bg = inverted ? "#FFFFFF" : PALETTE[hash(person?.id || name) % PALETTE.length];
  if (person?.avatar_url) {
    return (
      <img
        src={person.avatar_url}
        alt=""
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex shrink-0 items-center justify-center rounded-full font-bold"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36), background: bg, color: inverted ? "#14213D" : "#FFFFFF" }}
    >
      {initials(person) || "?"}
    </span>
  );
}

// ---------- Étiquettes ----------

const TONE: Record<Tone, string> = {
  late: "bg-late-soft text-late",
  run: "bg-accent-soft text-run",
  wait: "bg-wait-soft text-wait",
  done: "bg-done-soft text-done",
  neutral: "bg-[#E6E9F0] text-muted",
};

export function Chip({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={cn("inline-flex shrink-0 items-center rounded-sm px-2.5 py-1 text-[13px] font-bold", TONE[tone])}>{children}</span>;
}

export function StatusChip({ mission, children = [] }: { mission: any; children?: any[] }) {
  const s = missionStatus(mission, children);
  return <Chip tone={s.tone}>{s.label}</Chip>;
}

// ---------- Boutons ----------

type Variant = "primary" | "secondary" | "link" | "danger" | "onInk" | "ghostOnInk";

const VARIANT: Record<Variant, string> = {
  primary: "min-h-12 px-5 bg-ink text-white hover:bg-ink-2 disabled:bg-rule disabled:text-white",
  secondary: "min-h-11 px-4 border-2 border-ink bg-white text-ink hover:bg-paper disabled:border-rule disabled:text-muted",
  link: "min-h-11 px-1 underline underline-offset-2 text-ink disabled:text-muted",
  danger: "min-h-12 px-5 bg-late text-white hover:opacity-90 disabled:opacity-50",
  onInk: "min-h-12 px-5 bg-white text-ink hover:bg-paper",
  ghostOnInk: "min-h-11 px-3 border border-ink-line text-white hover:bg-ink-2",
};

export function Button({
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-md text-[15px] font-bold transition-colors disabled:cursor-not-allowed",
        VARIANT[variant],
        className
      )}
    />
  );
}

export function LinkButton({
  href,
  variant = "primary",
  className = "",
  children,
}: {
  href: string;
  variant?: Variant;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={cn("inline-flex items-center justify-center gap-2 rounded-md text-[15px] font-bold transition-colors", VARIANT[variant], className)}
    >
      {children}
    </Link>
  );
}

// ---------- Cartes et champs ----------

export function Card({ className = "", children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div {...rest} className={cn("rounded-md bg-white shadow-card", className)}>
      {children}
    </div>
  );
}

export const inputClass =
  "w-full min-h-12 rounded-md border border-[#8A94AB] bg-white px-3 text-[15px] text-ink placeholder:text-muted focus:border-accent focus:outline-none";

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-muted">{label}</span>
      {children}
      {hint && <span className="text-[13px] text-muted">{hint}</span>}
    </label>
  );
}

export function Empty({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-md border-2 border-dashed border-rule px-6 py-8 text-center text-[15px] text-muted">
      <div>{children}</div>
      {action}
    </div>
  );
}

export function ErrorText({ error }: { error: string | null }) {
  if (!error) return null;
  return (
    <p role="alert" className="rounded-md bg-late-soft px-3 py-2.5 text-[14px] font-medium text-late">
      {error}
    </p>
  );
}

export function Loading({ label = "Chargement…" }: { label?: string }) {
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-muted" role="status">
      <span className="animate-pulse">{label}</span>
    </div>
  );
}

export function SectionTitle({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-[17px] font-bold">{children}</h2>
      {aside}
    </div>
  );
}

// ---------- Interrupteur et onglets segmentés ----------

export function Switch({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn("flex h-7 w-12 shrink-0 items-center rounded-full p-[3px] transition-colors", checked ? "justify-end bg-ink" : "justify-start bg-rule")}
    >
      <motion.span layout transition={{ duration: 0.15 }} className="h-[22px] w-[22px] rounded-full bg-white" />
    </button>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="grid gap-1 rounded-md bg-[#DDE2EC] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={cn("min-h-10 rounded-sm px-2 text-[14px] transition-colors", on ? "bg-white font-bold shadow-[0_1px_0_#C9D0DD]" : "font-medium text-muted hover:text-ink")}
          >
            {o.label}
            {o.count ? <span className="ml-1 text-muted">{o.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

// ---------- Panneau (feuille en bas sur téléphone, fenêtre centrée sur ordinateur) ----------

export function Sheet({
  open,
  onClose,
  title,
  children,
  wide = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  const titleId = useId();
  const panel = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    setTimeout(() => panel.current?.querySelector<HTMLElement>("input, textarea, select, button[data-autofocus]")?.focus(), 50);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 lg:items-center lg:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={onClose}
        >
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className={cn(
              "max-h-[92dvh] w-full overflow-y-auto rounded-t-xl bg-white pb-[env(safe-area-inset-bottom)] lg:rounded-md",
              wide ? "lg:max-w-2xl" : "lg:max-w-lg"
            )}
            initial={{ y: 40, opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            onClick={(e: any) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-rule bg-white px-5 py-3">
              <h2 id={titleId} className="text-[18px] font-bold">
                {title}
              </h2>
              <button type="button" onClick={onClose} aria-label="Fermer" className="flex h-11 w-11 items-center justify-center rounded-md text-muted hover:bg-paper">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <div className="px-5 py-4">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function ConfirmSheet({
  open,
  title,
  message,
  confirmLabel,
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="flex flex-col gap-4">
        <div className="text-[15px] leading-relaxed">{message}</div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button variant={danger ? "danger" : "primary"} onClick={onConfirm} disabled={busy} data-autofocus>
            {busy ? "Un instant…" : confirmLabel}
          </Button>
        </div>
      </div>
    </Sheet>
  );
}

// ---------- Icônes (traits simples) ----------

const ICON_PATHS: Record<string, string> = {
  missions: "M4 7h16v11H4z M4 7l8 6 8-6",
  agenda: "M4 5h16v15H4z M4 10h16 M9 3v4 M15 3v4",
  equipe: "M9 12a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M3.5 19c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5 M17 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4z M15.5 14.7c2.3-.2 4.2 1.2 4.9 3.8",
  bilan: "M6 20v-6 M12 20V8 M18 20v-9",
  organigramme: "M9 3h6v5H9z M3 16h6v5H3z M15 16h6v5h-6z M12 8v4 M6 16v-4h12v4",
  reglages: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19 12l2-1-1-3-2 .2-1.5-1.5L16.7 4l-3-1-1 2h-1.4l-1-2-3 1 .2 2.7L6 8.2 4 8 3 11l2 1v1.4l-2 1 1 3 2-.2 1.5 1.5L7.3 20l3 1 1-2h1.4l1 2 3-1-.2-2.7 1.5-1.5 2 .2 1-3-2-1z",
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.94 1.94 0 0 0 3.4 0",
  back: "M15 18l-6-6 6-6",
  chevron: "M9 6l6 6-6 6",
  down: "M6 9l6 6 6-6",
  plus: "M12 5v14 M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7.5",
};

export function Icon({ name, size = 22, className = "" }: { name: keyof typeof ICON_PATHS | string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={ICON_PATHS[name] ?? ""} />
    </svg>
  );
}
