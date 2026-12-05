// Hermes V2 — textes, statuts et dates partagés par tous les écrans.

export const PALETTE = ["#2F5BEA", "#E8731A", "#1E9E6A", "#7B4BD6", "#0E8FA8", "#C2410C"];

export const COLOR_NAMES: Record<string, string> = {
  "#2f5bea": "Bleu",
  "#e8731a": "Orange",
  "#1e9e6a": "Vert",
  "#7b4bd6": "Violet",
  "#0e8fa8": "Turquoise",
  "#c2410c": "Brique",
  "#14213d": "Bleu nuit",
  "#64748b": "Gris",
  "#6366f1": "Indigo",
  "#0ea5e9": "Ciel",
  "#10b981": "Émeraude",
  "#f59e0b": "Ambre",
  "#ef4444": "Rouge",
  "#ec4899": "Rose",
  "#8b5cf6": "Mauve",
  "#14b8a6": "Sarcelle",
};

export function colorName(hex: string | null | undefined) {
  return (hex && COLOR_NAMES[hex.toLowerCase()]) || "Couleur";
}

export const ROLE_LABEL: Record<string, string> = {
  president: "Président·e",
  bureau: "Bureau",
  membre: "Membre",
  respo: "Respo",
};

export const PRIORITY_LABEL: Record<string, string> = {
  basse: "Basse",
  normale: "Normale",
  haute: "Haute",
};

export type Tone = "late" | "run" | "wait" | "done" | "neutral";

export function isOpen(status: string) {
  return status !== "valide" && status !== "annule";
}

export function isLate(m: { due_at: string | null; status: string }) {
  return !!m.due_at && ["a_faire", "en_cours", "a_revoir"].includes(m.status) && new Date(m.due_at).getTime() < Date.now();
}

/** Une mission de pôle dont toutes les sous-missions sont validées. */
export function isReadyToClose(m: any, children: any[]) {
  return !m.parent_id && m.target_type === "pole" && isOpen(m.status) && children.length > 0 && children.every((c) => !isOpen(c.status));
}

/** Statut affiché : toujours écrit, la couleur ne fait que l'appuyer. */
export function missionStatus(m: any, children: any[] = []): { label: string; tone: Tone } {
  if (isReadyToClose(m, children)) return { label: "Prête à clôturer", tone: "done" };
  if (isLate(m)) return { label: "En retard", tone: "late" };
  switch (m.status) {
    case "en_cours":
      return { label: "En cours", tone: "run" };
    case "rendu":
      return { label: "À valider", tone: "wait" };
    case "a_revoir":
      return { label: "À revoir", tone: "wait" };
    case "valide":
      return { label: "Validée", tone: "done" };
    case "annule":
      return { label: "Annulée", tone: "neutral" };
    default:
      return { label: "À faire", tone: "neutral" };
  }
}

export function personName(p: any) {
  return p?.full_name || p?.email || "Sans nom";
}

export function firstName(p: any) {
  const n = personName(p);
  return n.includes("@") ? n.split("@")[0] : n.split(" ")[0];
}

export function initials(p: any) {
  return personName(p)
    .split(/[\s.@_-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s: string) => s[0]?.toUpperCase())
    .join("");
}

export function plural(n: number, one: string, many: string) {
  return `${n} ${n > 1 ? many : one}`;
}

// ---------- Dates (heure locale du téléphone, en pratique Europe/Paris) ----------

export function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function dayDiff(a: Date, b: Date) {
  return Math.round((startOfDay(a).getTime() - startOfDay(b).getTime()) / 86400000);
}

/** Jours calendaires restants avant l'échéance (négatif si dépassée). */
export function daysLeft(iso: string | null) {
  if (!iso) return null;
  return dayDiff(new Date(iso), new Date());
}

function dayNumber(d: Date) {
  return d.getDate() === 1 ? "1er" : String(d.getDate());
}

/** « lun. 7 » */
export function shortDay(iso: string | Date) {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return `${d.toLocaleDateString("fr-FR", { weekday: "short" })} ${dayNumber(d)}`;
}

/** « mardi 1er décembre » */
export function longDay(iso: string | Date) {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  return `${d.toLocaleDateString("fr-FR", { weekday: "long" })} ${dayNumber(d)} ${d.toLocaleDateString("fr-FR", { month: "long" })}`;
}

/** « 14h », « 14h30 » */
export function hourLabel(iso: string | Date) {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const m = d.getMinutes();
  return `${d.getHours()}h${m ? String(m).padStart(2, "0") : ""}`;
}

export function formatDateTime(iso: string) {
  const d = new Date(iso);
  const diff = dayDiff(d, new Date());
  const when = diff === 0 ? "Aujourd'hui" : diff === -1 ? "Hier" : longDay(d);
  return `${when}, ${hourLabel(d)}`;
}

/** Texte d'échéance relatif : « encore 5 jours », « en retard depuis jeudi ». */
export function dueText(m: { due_at: string | null; status: string }) {
  if (!m.due_at) return "Sans échéance";
  const n = daysLeft(m.due_at)!;
  if (isLate(m)) {
    const late = -n;
    if (late <= 0) return "En retard depuis ce matin";
    if (late === 1) return "En retard depuis hier";
    if (late < 7) return `En retard depuis ${new Date(m.due_at).toLocaleDateString("fr-FR", { weekday: "long" })}`;
    return `En retard depuis le ${dayNumber(new Date(m.due_at))} ${new Date(m.due_at).toLocaleDateString("fr-FR", { month: "long" })}`;
  }
  if (m.status === "valide") return "Validée";
  if (m.status === "annule") return "Annulée";
  if (m.status === "rendu" && n < 0) return "Rendue, en attente de validation";
  if (n === 0) return "À rendre aujourd'hui";
  if (n === 1) return "À rendre demain";
  return `Encore ${n} jours`;
}

/** Part du temps écoulé entre le jour où la mission a été confiée et l'échéance (0 à 1). */
export function progress(fromIso: string | null, dueIso: string | null, now = Date.now()) {
  if (!fromIso || !dueIso) return null;
  const a = new Date(fromIso).getTime();
  const b = new Date(dueIso).getTime();
  if (b <= a) return 1;
  return Math.min(1, Math.max(0, (now - a) / (b - a)));
}

export function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
