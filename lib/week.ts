// Semaines : du lundi 00:00 au lundi suivant, heure locale.

export const DAY_START = 8; // première heure affichée
export const DAY_END = 20; // dernière heure affichée (exclue)

export function startOfWeek(d: Date) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const wd = (x.getDay() + 6) % 7; // lundi = 0
  x.setDate(x.getDate() - wd);
  return x;
}

export function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function addHours(d: Date, n: number) {
  return new Date(d.getTime() + n * 3600000);
}

export function weekDays(monday: Date) {
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

export function sameDay(a: Date, b: Date) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Index du jour (0 à 6) dans la semaine, ou -1 / 7 hors de la semaine. */
export function dayIndex(monday: Date, d: Date) {
  const diff = Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - monday.getTime()) / 86400000);
  return diff < 0 ? -1 : diff > 6 ? 7 : diff;
}

export function weekLabel(monday: Date) {
  const sunday = addDays(monday, 6);
  const sameMonth = monday.getMonth() === sunday.getMonth();
  const m1 = monday.toLocaleDateString("fr-FR", { month: "long" });
  const m2 = sunday.toLocaleDateString("fr-FR", { month: "long" });
  const d1 = monday.getDate() === 1 ? "1er" : monday.getDate();
  const d2 = sunday.getDate() === 1 ? "1er" : sunday.getDate();
  return sameMonth ? `Du ${d1} au ${d2} ${m2}` : `Du ${d1} ${m1} au ${d2} ${m2}`;
}

/** Position d'un créneau dans une grille de demi-heures entre DAY_START et DAY_END (lignes CSS, à partir de 1). */
export function slotRows(start: Date, end: Date) {
  const toRow = (d: Date) => (d.getHours() + d.getMinutes() / 60 - DAY_START) * 2;
  const a = Math.max(0, Math.floor(toRow(start)));
  const b = Math.min((DAY_END - DAY_START) * 2, Math.ceil(toRow(end)));
  if (b <= a) return null;
  return { start: a + 1, end: b + 1 };
}
