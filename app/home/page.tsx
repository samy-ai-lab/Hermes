import { redirect } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Bell } from "@/components/bell";
import { PushSetup } from "@/components/push-setup";

const ROLE_LABEL: Record<string, string> = {
  president: "Président·e",
  bureau: "Bureau",
  membre: "Membre",
  super: "Super admin",
};

export default async function Home({ searchParams }: { searchParams: Promise<{ choisir?: string }> }) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase.from("profiles").select("full_name, email, avatar_url, is_super_admin").eq("id", user.id).single();
  if (!profile?.full_name) redirect("/onboarding");

  // Applique les invitations en attente pour cette adresse.
  await supabase.rpc("accept_pending_invitations");

  const { data: memberships } = await supabase.from("org_members").select("role, organizations(id, name, color)").eq("user_id", user.id);
  type Row = { role: string; organizations: { id: string; name: string; color: string } | null };
  const orgs = ((memberships ?? []) as unknown as Row[]).filter((m) => m.organizations);
  if (profile.is_super_admin) {
    const { data: all } = await supabase.from("organizations").select("id, name, color").order("created_at");
    for (const o of all ?? []) if (!orgs.some((m) => m.organizations?.id === o.id)) orgs.push({ role: "super", organizations: o });
  }

  // Une seule asso : on y va directement (sauf si on vient du lien « Changer d'asso »).
  const params = await searchParams;
  if (orgs.length === 1 && !profile.is_super_admin && !params?.choisir) redirect(`/org/${orgs[0].organizations!.id}`);

  const first = profile.full_name.split(" ")[0];

  return (
    <main className="min-h-dvh bg-paper">
      <header className="bg-ink px-5 pb-8 pt-[max(env(safe-area-inset-top),1.25rem)] text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between">
          <span className="font-display text-[22px]">Hermes</span>
          <div className="flex items-center gap-1">
            <Bell onInk />
            <Link href="/compte" className="flex min-h-11 items-center rounded-md px-3 text-[14px] font-semibold text-ink-muted hover:text-white">
              Mon compte
            </Link>
          </div>
        </div>
        <div className="mx-auto mt-6 max-w-xl">
          <h1 className="font-display text-[40px] leading-none">Bonjour {first}</h1>
          <p className="mt-2 text-[16px] text-ink-muted">{orgs.length ? "Choisis une asso." : "Tu n'es encore dans aucune asso."}</p>
        </div>
      </header>

      <div className="mx-auto flex max-w-xl flex-col gap-4 px-5 py-6">
        <PushSetup />

        {profile.is_super_admin && (
          <Link href="/admin" className="flex min-h-16 items-center justify-between rounded-md border-2 border-ink bg-white px-4 hover:bg-paper">
            <span>
              <span className="block text-[16px] font-bold">Administration</span>
              <span className="block text-[14px] text-muted">Créer les assos et nommer les présidents</span>
            </span>
          </Link>
        )}

        {orgs.length === 0 ? (
          <div className="rounded-md bg-white p-5 text-[15px] shadow-card">
            Demande au président ou à la présidente de ton asso de t'inviter avec l'adresse <strong>{profile.email}</strong>.
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {orgs.map((m) => (
              <Link
                key={m.organizations!.id}
                href={`/org/${m.organizations!.id}`}
                className="flex min-h-[72px] items-center gap-4 rounded-md bg-white px-4 shadow-card transition-shadow hover:shadow-lift"
              >
                <span aria-hidden="true" className="h-10 w-2 rounded-full" style={{ background: m.organizations!.color }} />
                <span className="flex-1">
                  <span className="block font-display text-[26px] leading-tight">{m.organizations!.name}</span>
                  <span className="block text-[14px] text-muted">{ROLE_LABEL[m.role] ?? m.role}</span>
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
