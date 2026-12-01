export const STATUS_LABEL: Record<string, string> = {
  a_faire: "À faire",
  en_cours: "En cours",
  rendu: "Rendu",
  a_revoir: "À revoir",
  valide: "Validé",
  annule: "Annulé",
};

export const STATUS_CLASS: Record<string, string> = {
  a_faire: "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  en_cours: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
  rendu: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300",
  a_revoir: "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300",
  valide: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
  annule: "bg-slate-100 text-slate-400 dark:bg-slate-900 dark:text-slate-500",
};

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

export function isOpen(status: string) {
  return status !== "valide" && status !== "annule";
}

export function isLate(m: { due_at: string | null; status: string }) {
  return !!m.due_at && isOpen(m.status) && new Date(m.due_at).getTime() < Date.now();
}

export function formatDue(iso: string | null) {
  if (!iso) return "Sans échéance";
  const d = new Date(iso);
  const days = Math.round((startOfDay(d) - startOfDay(new Date())) / 86400000);
  const date = d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  if (days === 0) return "Aujourd'hui";
  if (days === 1) return "Demain";
  if (days === -1) return "Hier";
  if (days > 1 && days < 7) return `Dans ${days} j · ${date}`;
  return date;
}

export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function personName(p: any) {
  return p?.full_name || p?.email || "Sans nom";
}
