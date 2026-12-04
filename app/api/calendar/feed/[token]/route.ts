import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Abonnement iCal personnel : échéances des missions confiées et événements acceptés.
// Le jeton (64 caractères aléatoires) fait office de mot de passe.

function esc(v: string) {
  return v.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}
function utc(d: Date) {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}
function day(d: Date) {
  const p = new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return p.replace(/-/g, "");
}
function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (rest.length > 74) {
    out.push(rest.slice(0, 74));
    rest = " " + rest.slice(74);
  }
  out.push(rest);
  return out.join("\r\n");
}

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token: raw } = await params;
  const token = raw.replace(/\.ics$/i, "");
  if (!/^[a-f0-9]{32,128}$/i.test(token)) return new Response("Introuvable", { status: 404 });

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return new Response("Serveur non configuré", { status: 500 });
  }
  const { data: tok } = await admin.from("calendar_tokens").select("user_id").eq("token", token).maybeSingle();
  if (!tok) return new Response("Introuvable", { status: 404 });
  const userId = tok.user_id;

  const { data: assigned } = await admin
    .from("mission_assignees")
    .select("missions(id, org_id, title, due_at, status, parent_id, target_type, organizations(name))")
    .eq("user_id", userId);
  const { data: attending } = await admin
    .from("event_attendees")
    .select("response, events(id, title, place, starts_at, ends_at, organizations(name))")
    .eq("user_id", userId)
    .eq("response", "oui");

  const base = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const now = utc(new Date());
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Hermes//Echeances//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Hermes", "X-PUBLISHED-TTL:PT2H", "REFRESH-INTERVAL;VALUE=DURATION:PT2H"];

  for (const row of assigned ?? []) {
    const m: any = (row as any).missions;
    if (!m?.due_at || ["valide", "annule"].includes(m.status)) continue;
    if (m.target_type === "pole" && !m.parent_id) continue;
    const due = new Date(m.due_at);
    const next = new Date(due.getTime() + 86400000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:mission-${m.id}@hermes`,
      `DTSTAMP:${now}`,
      `DTSTART;VALUE=DATE:${day(due)}`,
      `DTEND;VALUE=DATE:${day(next)}`,
      fold(`SUMMARY:${esc(`À rendre : ${m.title}`)}`),
      fold(`DESCRIPTION:${esc(`${m.organizations?.name ?? "Hermes"}. Échéance ${due.toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })}.`)}`),
      fold(`URL:${base}/org/${m.org_id}/mission/${m.id}`),
      "TRANSP:TRANSPARENT",
      "END:VEVENT"
    );
  }

  for (const row of attending ?? []) {
    const e: any = (row as any).events;
    if (!e) continue;
    lines.push(
      "BEGIN:VEVENT",
      `UID:event-${e.id}@hermes`,
      `DTSTAMP:${now}`,
      `DTSTART:${utc(new Date(e.starts_at))}`,
      `DTEND:${utc(new Date(e.ends_at))}`,
      fold(`SUMMARY:${esc(e.title)}`),
      ...(e.place ? [fold(`LOCATION:${esc(e.place)}`)] : []),
      fold(`DESCRIPTION:${esc(e.organizations?.name ?? "Hermes")}`),
      "END:VEVENT"
    );
  }

  lines.push("END:VCALENDAR");
  return new Response(lines.join("\r\n") + "\r\n", {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=600", "Content-Disposition": 'inline; filename="hermes.ics"' },
  });
}
