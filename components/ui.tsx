"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { PALETTE, initials, missionStatus, personName, type Tone } from "@/lib/format";
import { WingMark } from "@/components/brand";

export function cn(...parts: (string | false | null | undefined)[]) {
  const tokens = parts.filter(Boolean).join(" ").split(/\s+/).filter(Boolean);
  // Une largeur donnée après coup (w-auto, w-[150px]…) remplace le w-full des champs.
  const lastWidth = tokens.reduce((acc, t, i) => (/^w-/.test(t) ? i : acc), -1);
  return tokens.filter((t, i) => !(t === "w-full" && lastWidth > i)).join(" ");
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
  run: "bg-run-soft text-run",
  wait: "bg-wait-soft text-wait",
  done: "bg-done-soft text-done",
  neutral: "bg-[#E6E9F0] text-muted",
};

export function Chip({ tone = "neutral", children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={cn("inline-flex shrink-0 items-center rounded-full px-3 py-1 text-[13px] font-bold", TONE[tone])}>{children}</span>;
}

export function StatusChip({ mission, children = [] }: { mission: any; children?: any[] }) {
  const s = missionStatus(mission, children);
  return <Chip tone={s.tone}>{s.label}</Chip>;
}

// ---------- Boutons ----------

type Variant = "primary" | "secondary" | "link" | "danger" | "onInk" | "ghostOnInk";

// Les boutons pleins portent l'ombre décalée du logo et s'enfoncent au clic.
const PRESS = "active:translate-y-[2px] active:shadow-none disabled:translate-y-0 disabled:shadow-none";
const VARIANT: Record<Variant, string> = {
  primary: `min-h-12 px-5 bg-brand text-ink shadow-[0_3px_0_#C9472A] hover:bg-[#FF7A50] disabled:bg-rule disabled:text-muted ${PRESS}`,
  secondary: `min-h-11 px-4 border-2 border-ink bg-white text-ink shadow-[0_2px_0_#14213D] hover:bg-paper disabled:border-rule disabled:text-muted ${PRESS}`,
  link: "min-h-11 px-1 underline decoration-2 decoration-brand underline-offset-4 text-ink hover:decoration-ink disabled:text-muted disabled:decoration-rule",
  danger: `min-h-12 px-5 bg-late text-white shadow-[0_3px_0_#6E111B] hover:bg-[#B92434] disabled:opacity-50 ${PRESS}`,
  onInk: `min-h-12 px-5 bg-brand text-ink shadow-[0_3px_0_#C9472A] hover:bg-[#FF7A50] ${PRESS}`,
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
        "inline-flex items-center justify-center gap-2 rounded-md text-[15px] font-bold transition-[transform,box-shadow,background-color] duration-100 disabled:cursor-not-allowed",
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
      className={cn("inline-flex items-center justify-center gap-2 rounded-md text-[15px] font-bold transition-[transform,box-shadow,background-color] duration-100", VARIANT[variant], className)}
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
  "w-full min-h-12 rounded-md border-[1.5px] border-[#8A94AB] bg-white px-3.5 text-[15px] text-ink placeholder:text-muted hover:border-ink focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent-soft";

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
    <div className="flex flex-col items-center gap-3 rounded-md bg-white/70 px-6 py-9 text-center text-[15px] text-muted shadow-[inset_0_0_0_1.5px_#D9DEE8]">
      <WingMark size={44} className="opacity-90" />
      <div className="max-w-sm">{children}</div>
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
      <span className="flex flex-col items-center gap-3">
        <WingMark size={40} className="animate-bounce" />
        <span>{label}</span>
      </span>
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
      onClick={() => onChange(!checked)}
      className="flex min-h-12 w-full items-center justify-between gap-4 rounded-md text-left text-[15px] font-medium text-ink"
    >
      <span>{label}</span>
      <span className={cn("flex h-8 w-[52px] shrink-0 items-center rounded-full p-[3px] transition-colors", checked ? "justify-end bg-brand" : "justify-start bg-[#C3CAD8]")}>
        <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 32 }} className="h-[26px] w-[26px] rounded-full bg-white shadow-[0_1px_2px_rgba(20,33,61,.3)]" />
      </span>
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
    <div role="tablist" aria-label={label} className="grid gap-1 rounded-full bg-[#DDE2EC] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={cn("min-h-10 rounded-full px-3 text-[14px] transition-colors", on ? "bg-white font-bold text-ink shadow-[0_2px_0_#C3CAD8]" : "font-medium text-muted hover:text-ink")}
          >
            {o.label}
            {o.count ? <span className="ml-1.5 rounded-full bg-brand-soft px-1.5 py-px text-[12px] font-bold text-brand-ink">{o.count}</span> : null}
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
              "max-h-[92dvh] w-full overflow-y-auto rounded-t-[28px] bg-white pb-[env(safe-area-inset-bottom)] lg:rounded-xl",
              wide ? "lg:max-w-3xl" : "lg:max-w-lg"
            )}
            initial={{ y: 60, opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ type: "spring", stiffness: 420, damping: 36 }}
            onClick={(e: any) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-white px-5 pb-2 pt-3 lg:pt-4">
              <span aria-hidden="true" className="absolute left-1/2 top-2 h-1.5 w-10 -translate-x-1/2 rounded-full bg-[#D9DEE8] lg:hidden" />
              <h2 id={titleId} className="pt-2 font-display text-[23px] lg:pt-0">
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
  annonces: "M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1z M15.5 8.5a5 5 0 0 1 0 7 M18.5 5.5a9 9 0 0 1 0 13",
  bell: "M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9 M10.3 21a1.94 1.94 0 0 0 3.4 0",
  back: "M15 18l-6-6 6-6",
  chevron: "M9 6l6 6-6 6",
  down: "M6 9l6 6 6-6",
  plus: "M12 5v14 M5 12h14",
  check: "M5 12.5l4.5 4.5L19 7.5",
  link: "M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1 M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1",
  image: "M4 5h16v14H4z M4 16l5-5 4 4 2-2 5 5 M15.5 9.5a1.5 1.5 0 1 0 0-.01",
  file: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z M14 3v5h5",
  clip: "M21 11.5l-8.5 8.5a5 5 0 0 1-7-7L14 4.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15.5 7.5",
  close: "M6 6l12 12 M18 6L6 18",
  download: "M12 4v11 M7 10.5l5 5 5-5 M5 20h14",
  chat: "M4 5h16v11H9l-5 4z",
  send: "M4 12l16-8-6 16-3-7z M11 13l9-9",
  reply: "M10 8L5 12l5 4 M5 12h9a5 5 0 0 1 5 5v1",
  pin: "M9 4h6l-1 6 3 3H7l3-3z M12 13v7",
  poll: "M5 20V10 M12 20V4 M19 20v-7",
  edit: "M4 20h4L19 9l-4-4L4 16z M14 6l4 4",
  trash: "M5 7h14 M10 7V4h4v3 M7 7l1 13h8l1-13",
};

export function Icon({ name, size = 22, className = "" }: { name: keyof typeof ICON_PATHS | string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={ICON_PATHS[name] ?? ""} />
    </svg>
  );
}
