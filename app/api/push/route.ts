import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Appelée par la base (déclencheur sur la table notifications) pour envoyer le push.
export async function POST(req: Request) {
  if (!process.env.PUSH_WEBHOOK_SECRET || req.headers.get("x-hermes-secret") !== process.env.PUSH_WEBHOOK_SECRET) {
    return new Response("Non autorisé", { status: 401 });
  }
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return new Response("Clés VAPID manquantes", { status: 500 });

  const { user_id, title, body, url } = await req.json();
  if (!user_id) return new Response("user_id manquant", { status: 400 });

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: subs, error } = await admin.from("push_subscriptions").select("*").eq("user_id", user_id);
  if (error) return new Response(error.message, { status: 500 });

  webpush.setVapidDetails(`mailto:${process.env.VAPID_CONTACT || "hermes.isep.bot@gmail.com"}`, pub, priv);
  const payload = JSON.stringify({ title, body, url });

  let sent = 0;
  await Promise.all(
    (subs ?? []).map(async (s: any) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400 });
        sent++;
      } catch (e: any) {
        // Abonnement expiré ou révoqué : on le supprime.
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          await admin.from("push_subscriptions").delete().eq("id", s.id);
        }
      }
    })
  );
  return Response.json({ ok: true, sent });
}
