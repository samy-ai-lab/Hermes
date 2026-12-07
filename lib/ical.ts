// Lecture d'un calendrier iCalendar (RFC 5545), juste ce qu'il faut pour un emploi du temps :
// événements simples, fuseaux horaires (TZID ou heure « flottante »), récurrences DAILY / WEEKLY / MONTHLY,
// EXDATE et RECURRENCE-ID. Les journées entières, les événements annulés et « disponible » sont ignorés.

export type BusyEvent = { title: string; start: Date; end: Date };

const DEFAULT_TZ = "Europe/Paris";
const MAX_OCCURRENCES = 5000;

// Noms Windows fréquents dans les exports Outlook.
const WINDOWS_TZ: Record<string, string> = {
  "Romance Standard Time": "Europe/Paris",
  "W. Europe Standard Time": "Europe/Berlin",
  "Central Europe Standard Time": "Europe/Budapest",
  "GMT Standard Time": "Europe/London",
  UTC: "UTC",
};

type Prop = { name: string; params: Record<string, string>; value: string };
type Wall = { y: number; mo: number; d: number; h: number; mi: number; s: number };
type Stamp = { wall: Wall; tz: string; dateOnly: boolean };

// ---------- Lignes et propriétés ----------

function unfold(text: string) {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function parseLine(line: string): Prop | null {
  // NOM;PARAM=val;PARAM="v:al":valeur — le premier « : » hors guillemets sépare la valeur.
  let inQuote = false;
  let split = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ":" && !inQuote) {
      split = i;
      break;
    }
  }
  if (split < 0) return null;
  const head = line.slice(0, split);
  const value = line.slice(split + 1);
  const parts = head.split(";");
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, "");
  }
  return { name: parts[0].toUpperCase(), params, value };
}

function unescapeText(v: string) {
  return v.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1").trim();
}

// ---------- Fuseaux horaires ----------

function resolveTz(tzid?: string) {
  if (!tzid) return DEFAULT_TZ;
  const clean = tzid.replace(/^\//, "");
  if (WINDOWS_TZ[clean]) return WINDOWS_TZ[clean];
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: clean });
    return clean;
  } catch {
    return DEFAULT_TZ;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();
function tzOffset(utcMs: number, tz: string) {
  if (tz === "UTC") return 0;
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    formatters.set(tz, f);
  }
  const p: Record<string, number> = {};
  for (const part of f.formatToParts(new Date(utcMs))) if (part.type !== "literal") p[part.type] = Number(part.value);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour === 24 ? 0 : p.hour, p.minute, p.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** Heure murale dans un fuseau → instant UTC (gère le passage à l'heure d'été). */
export function wallToUtc(w: Wall, tz: string) {
  const guess = Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s);
  if (tz === "UTC") return new Date(guess);
  const first = guess - tzOffset(guess, tz);
  return new Date(guess - tzOffset(first, tz));
}

function parseStamp(prop: Prop): Stamp | null {
  const v = prop.value.trim();
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(v);
  if (!m) return null;
  const wall: Wall = { y: +m[1], mo: +m[2], d: +m[3], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0) };
  const dateOnly = prop.params.VALUE === "DATE" || !m[4];
  const tz = m[7] ? "UTC" : resolveTz(prop.params.TZID);
  return { wall, tz, dateOnly };
}

function stampToDate(s: Stamp) {
  return wallToUtc(s.wall, s.tz);
}

function parseDuration(v: string) {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(v.trim());
  if (!m) return null;
  const ms = ((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 86400 + +(m[4] ?? 0) * 3600 + +(m[5] ?? 0) * 60 + +(m[6] ?? 0)) * 1000;
  return m[1] === "-" ? -ms : ms;
}

// ---------- Récurrences ----------

const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];

function addDaysWall(w: Wall, n: number): Wall {
  const d = new Date(Date.UTC(w.y, w.mo - 1, w.d + n));
  return { ...w, y: d.getUTCFullYear(), mo: d.getUTCMonth() + 1, d: d.getUTCDate() };
}
function weekdayOf(w: Wall) {
  return new Date(Date.UTC(w.y, w.mo - 1, w.d)).getUTCDay();
}
function daysInMonth(y: number, mo: number) {
  return new Date(Date.UTC(y, mo, 0)).getUTCDate();
}

function parseRule(v: string) {
  const r: Record<string, string> = {};
  for (const part of v.split(";")) {
    const [k, val] = part.split("=");
    if (k && val) r[k.toUpperCase()] = val.toUpperCase();
  }
  return r;
}

/** Débuts (heure murale) d'une série, dans l'ordre, jusqu'à `to`. */
function* expand(start: Stamp, rule: Record<string, string>, to: Date): Generator<Wall> {
  const freq = rule.FREQ;
  const interval = Math.max(1, Number(rule.INTERVAL ?? 1) || 1);
  const count = rule.COUNT ? Number(rule.COUNT) : Infinity;
  let until: Date | null = null;
  if (rule.UNTIL) {
    const st = parseStamp({ name: "UNTIL", params: {}, value: rule.UNTIL });
    if (st) until = st.dateOnly ? wallToUtc({ ...st.wall, h: 23, mi: 59, s: 59 }, start.tz) : stampToDate(st.tz === "UTC" ? st : { ...st, tz: start.tz });
  }
  const s = start.wall;
  let emitted = 0;
  const keep = (w: Wall) => {
    const at = wallToUtc(w, start.tz);
    if (until && at > until) return "stop";
    if (at > to) return "stop";
    return "ok";
  };

  if (freq === "DAILY") {
    for (let i = 0; emitted < count && i < 4000; i++) {
      const w = addDaysWall(s, i * interval);
      if (keep(w) === "stop") return;
      emitted++;
      yield w;
    }
    return;
  }

  if (freq === "WEEKLY") {
    const byday = (rule.BYDAY ? rule.BYDAY.split(",") : [WEEKDAYS[weekdayOf(s)]]).map((d) => WEEKDAYS.indexOf(d.replace(/^[+-]?\d+/, ""))).filter((d) => d >= 0);
    // Semaine du départ, commençant le lundi (WKST=MO par défaut).
    const mondayOffset = (weekdayOf(s) + 6) % 7;
    const weekStart = addDaysWall(s, -mondayOffset);
    const order = [...byday].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    for (let week = 0; emitted < count && week < 600; week++) {
      for (const wd of order) {
        const w = addDaysWall(weekStart, week * 7 * interval + ((wd + 6) % 7));
        if (wallToUtc(w, start.tz) < wallToUtc(s, start.tz)) continue;
        if (keep(w) === "stop") return;
        emitted++;
        yield w;
        if (emitted >= count) return;
      }
    }
    return;
  }

  if (freq === "MONTHLY") {
    const day = rule.BYMONTHDAY ? Number(rule.BYMONTHDAY) : s.d;
    for (let i = 0; emitted < count && i < 240; i++) {
      const total = s.mo - 1 + i * interval;
      const y = s.y + Math.floor(total / 12);
      const mo = (total % 12) + 1;
      if (day > daysInMonth(y, mo)) continue;
      const w = { ...s, y, mo, d: day };
      if (keep(w) === "stop") return;
      emitted++;
      yield w;
    }
    return;
  }

  // Autres fréquences : seulement la première occurrence.
  yield s;
}

// ---------- Lecture du calendrier ----------

type VEvent = Record<string, Prop[]>;

function readEvents(text: string): VEvent[] {
  const events: VEvent[] = [];
  let cur: VEvent | null = null;
  let depth = 0; // pour ignorer les VALARM imbriqués
  for (const raw of unfold(text)) {
    const line = raw.trimEnd();
    if (!line) continue;
    const up = line.toUpperCase();
    if (up === "BEGIN:VEVENT") {
      cur = {};
      depth = 0;
      continue;
    }
    if (!cur) continue;
    if (up.startsWith("BEGIN:")) {
      depth++;
      continue;
    }
    if (up.startsWith("END:")) {
      if (up === "END:VEVENT" && depth === 0) {
        events.push(cur);
        cur = null;
      } else depth = Math.max(0, depth - 1);
      continue;
    }
    if (depth > 0) continue;
    const p = parseLine(line);
    if (p) (cur[p.name] ??= []).push(p);
  }
  return events;
}

const first = (e: VEvent, k: string) => e[k]?.[0];

/** Créneaux occupés entre `from` et `to`. */
export function parseIcs(text: string, from: Date, to: Date): BusyEvent[] {
  const events = readEvents(text);
  const out: BusyEvent[] = [];

  // Occurrences remplacées (RECURRENCE-ID) : UID → instants d'origine.
  const overridden = new Map<string, Set<number>>();
  for (const e of events) {
    const rid = first(e, "RECURRENCE-ID");
    const uid = first(e, "UID")?.value;
    if (!rid || !uid) continue;
    const st = parseStamp(rid);
    if (!st) continue;
    if (!overridden.has(uid)) overridden.set(uid, new Set());
    overridden.get(uid)!.add(stampToDate(st).getTime());
  }

  for (const e of events) {
    if (out.length >= MAX_OCCURRENCES) break;
    const status = first(e, "STATUS")?.value.toUpperCase();
    const transp = first(e, "TRANSP")?.value.toUpperCase();
    if (status === "CANCELLED" || transp === "TRANSPARENT") continue;
    const dtstart = first(e, "DTSTART");
    if (!dtstart) continue;
    const start = parseStamp(dtstart);
    if (!start || start.dateOnly) continue; // journées entières : pas un cours

    const startDate = stampToDate(start);
    let duration = 3600000;
    const dtend = first(e, "DTEND");
    const dur = first(e, "DURATION");
    if (dtend) {
      const end = parseStamp(dtend);
      if (end) duration = stampToDate(end).getTime() - startDate.getTime();
    } else if (dur) {
      duration = parseDuration(dur.value) ?? duration;
    }
    if (duration <= 0 || duration > 24 * 3600000) continue;

    const title = unescapeText(first(e, "SUMMARY")?.value ?? "Occupé") || "Occupé";
    const rrule = first(e, "RRULE");

    if (!rrule || first(e, "RECURRENCE-ID")) {
      const end = new Date(startDate.getTime() + duration);
      if (startDate < to && end > from) out.push({ title, start: startDate, end });
      continue;
    }

    const exdates = new Set<number>();
    for (const ex of e.EXDATE ?? [])
      for (const v of ex.value.split(",")) {
        const st = parseStamp({ ...ex, value: v });
        if (st) exdates.add(stampToDate(st.tz === "UTC" || ex.params.TZID ? st : { ...st, tz: start.tz }).getTime());
      }
    const skip = overridden.get(first(e, "UID")?.value ?? "") ?? new Set<number>();

    for (const w of expand(start, parseRule(rrule.value), to)) {
      const s = wallToUtc(w, start.tz);
      const t = s.getTime();
      if (exdates.has(t) || skip.has(t)) continue;
      const end = new Date(t + duration);
      if (end <= from) continue;
      out.push({ title, start: s, end });
      if (out.length >= MAX_OCCURRENCES) break;
    }
  }

  return out.sort((a, b) => a.start.getTime() - b.start.getTime());
}

// ---------- Vacances et jours fériés annoncés dans le calendrier ----------

export type HolidayRange = { label: string; startsOn: string; endsOn: string };

const HOLIDAY_WORDS = /vacances|cong[ée]s?|f[ée]ri[ée]|interruption|fermeture|pause p[ée]dagogique|semaine (blanche|banalis[ée]e)|holiday/i;

function parisDate(d: Date) {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: DEFAULT_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/** Périodes nommées « vacances », « férié », « congés »… entre `from` et `to` (dates au format AAAA-MM-JJ, fin incluse). */
export function parseIcsHolidays(text: string, from: Date, to: Date): HolidayRange[] {
  const out: HolidayRange[] = [];
  for (const e of readEvents(text)) {
    const title = unescapeText(first(e, "SUMMARY")?.value ?? "");
    if (!HOLIDAY_WORDS.test(title)) continue;
    if (first(e, "STATUS")?.value.toUpperCase() === "CANCELLED") continue;
    const dtstart = first(e, "DTSTART");
    const start = dtstart && parseStamp(dtstart);
    if (!start) continue;
    const dtend = first(e, "DTEND");
    const end = dtend ? parseStamp(dtend) : null;
    let startsOn: string;
    let endsOn: string;
    if (start.dateOnly) {
      const s = start.wall;
      startsOn = `${s.y}-${String(s.mo).padStart(2, "0")}-${String(s.d).padStart(2, "0")}`;
      // DTEND d'une journée entière est exclusif : on retire un jour.
      const last = end ? addDaysWall(end.wall, -1) : s;
      endsOn = `${last.y}-${String(last.mo).padStart(2, "0")}-${String(last.d).padStart(2, "0")}`;
      if (endsOn < startsOn) endsOn = startsOn;
    } else {
      const sd = stampToDate(start);
      const ed = end ? new Date(stampToDate(end).getTime() - 1) : sd;
      startsOn = parisDate(sd);
      endsOn = parisDate(ed);
    }
    if (endsOn < parisDate(from) || startsOn > parisDate(to)) continue;
    out.push({ label: title.slice(0, 120), startsOn, endsOn });
    if (out.length >= 200) break;
  }
  return out;
}
