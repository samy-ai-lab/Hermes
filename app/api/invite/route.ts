import { createClient } from "@/lib/supabase/server";
import { sendInviteEmail } from "@/lib/invite-email";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Inviter quelqu'un par e-mail dans une asso.
// - mode "invite" : enregistre l'invitation (droits vérifiés par invite_member) puis envoie l'e-mail ;
// - mode "resend" : renvoie l'e-mail d'une invitation déjà en attente (visible seulement par le président).
export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return Response.json({ error: "Non connecté" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const mode = body.mode === "resend" ? "resend" : "invite";
  const orgId = typeof body.orgId === "string" ? body.orgId : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!orgId || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return Response.json({ error: "Adresse e-mail invalide" }, { status: 400 });

  const { data: org } = await supabase.from("organizations").select("id, name").eq("id", orgId).maybeSingle();
  if (!org) return Response.json({ error: "Asso introuvable" }, { status: 404 });
  const { data: me } = await supabase.from("profiles").select("full_name, email").eq("id", user.id).single();
  const inviter = me?.full_name || me?.email || "Ton asso";
  const base = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;

  if (mode === "invite") {
    const { data: status, error } = await supabase.rpc("invite_member", {
      p_org: orgId,
      p_email: email,
      p_org_role: body.role ?? "membre",
      p_pole: body.poleId || null,
      p_pole_role: body.poleId ? body.poleRole ?? "membre" : null,
    });
    if (error) return Response.json({ error: error.message }, { status: 403 });
    // La personne a déjà un compte : elle est ajoutée tout de suite et prévenue dans l'appli.
    if (status === "added") return Response.json({ status: "added" });
  } else {
    const { data: pending } = await supabase.from("invitations").select("id").eq("org_id", orgId).eq("email", email).is("accepted_at", null).limit(1);
    if (!pending?.length) return Response.json({ error: "Aucune invitation en attente pour cette adresse" }, { status: 404 });
  }

  try {
    const res = await sendInviteEmail(email, org.name, inviter, base);
    if (!res.sent) return Response.json({ status: "invited", emailSent: false, emailError: res.error });
    return Response.json({ status: "invited", emailSent: true, kind: res.kind });
  } catch (e: any) {
    return Response.json({ status: "invited", emailSent: false, emailError: e?.message ?? "envoi impossible" });
  }
}
