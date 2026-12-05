import { createClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Envoie l'e-mail d'invitation (modèle « Invite user » de Supabase, envoyé par le SMTP déjà configuré).
 * Si la personne a déjà un compte de connexion (invitation déjà envoyée une fois), on lui envoie
 * à la place un code de connexion (modèle « Magic Link »).
 */
export async function sendInviteEmail(email: string, orgName: string, inviterName: string, base: string) {
  const admin = createAdminClient();
  const { error } = await admin.auth.admin.inviteUserByEmail(email, {
    data: { org_name: orgName, invited_by: inviterName },
    redirectTo: `${base}/home`,
  });
  if (!error) return { sent: true as const, kind: "invitation" as const };

  const exists = /already|registered|exists/i.test(error.message) || (error as any).code === "email_exists";
  if (!exists) return { sent: false as const, error: error.message };

  const anon = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: otpErr } = await anon.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (otpErr) return { sent: false as const, error: otpErr.message };
  return { sent: true as const, kind: "code" as const };
}
