import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchCalendar } from "@/lib/safe-fetch";
import { parseIcs, parseIcsHolidays } from "@/lib/ical";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Relit les calendriers :
// - appelée par la base toutes les 2 heures (en-tête x-hermes-secret) : tous les calendriers ;
// - appelée par l'appli (utilisateur connecté) : ses propres calendriers.
export async function POST(req: Request) {
  const secret = process.env.PUSH_WEBHOOK_SECRET;
  const fromCron = !!secret && req.headers.get("x-hermes-secret") === secret;

  let userId: string | null = null;
  if (!fromCron) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return Response.json({ error: "Non connecté" }, { status: 401 });
    userId = user.id;
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch (e: any) {
    return Response.json({ error: e.message }, { status: 500 });
  }

  let q = admin.from("calendar_feeds").select("id, user_id, url").order("last_synced_at", { ascending: true, nullsFirst: true });
  if (userId) q = q.eq("user_id", userId);
  else q = q.limit(200);
  const { data: feeds, error } = await q;
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const from = new Date(Date.now() - 7 * 86400000);
  const to = new Date(Date.now() + 60 * 86400000);
  let events = 0;
  let errors = 0;

  // Par petits paquets pour rester dans le temps imparti.
  const list = feeds ?? [];
  for (let i = 0; i < list.length; i += 5) {
    await Promise.all(
      list.slice(i, i + 5).map(async (f: any) => {
        try {
          const text = await fetchCalendar(f.url);
          const busy = parseIcs(text, from, to);
          await admin.from("busy_slots").delete().eq("feed_id", f.id);
          for (let j = 0; j < busy.length; j += 500) {
            const rows = busy.slice(j, j + 500).map((b) => ({ user_id: f.user_id, feed_id: f.id, title: b.title.slice(0, 200), starts_at: b.start.toISOString(), ends_at: b.end.toISOString() }));
            const { error } = await admin.from("busy_slots").insert(rows);
            if (error) throw new Error(error.message);
          }
          // Périodes marquées « vacances », « férié »… : servent à repérer les semaines en entreprise des alternants.
          const holidays = parseIcsHolidays(text, from, new Date(Date.now() + 365 * 86400000));
          await admin.from("feed_holidays").delete().eq("feed_id", f.id);
          if (holidays.length)
            await admin.from("feed_holidays").insert(holidays.map((h) => ({ user_id: f.user_id, feed_id: f.id, label: h.label, starts_on: h.startsOn, ends_on: h.endsOn })));
          await admin.from("calendar_feeds").update({ last_synced_at: new Date().toISOString(), last_error: null }).eq("id", f.id);
          events += busy.length;
        } catch (e: any) {
          errors++;
          await admin.from("calendar_feeds").update({ last_error: String(e?.message ?? e).slice(0, 200) }).eq("id", f.id);
        }
      })
    );
  }

  return Response.json({ feeds: list.length, events, errors });
}
