import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

// Lien reçu par e-mail (invitation, inscription) : vérifie le jeton et ouvre la session.
// Modèle d'e-mail : {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite
const TYPES = ["invite", "signup", "magiclink", "email", "recovery", "email_change"];

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type") ?? "";
  if (token_hash && TYPES.includes(type)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ token_hash, type: type as any });
    if (!error) return NextResponse.redirect(`${origin}/home`);
  }
  return NextResponse.redirect(`${origin}/login?erreur=lien`);
}
