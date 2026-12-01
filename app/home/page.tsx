import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const ROLE_LABEL: Record<string, string> = {
  president: "Président·e",
  bureau: "Bureau",
  membre: "Membre",
};

async function signOut() {
  "use server";
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

export default async function Home() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, email, avatar_url, is_super_admin")
    .eq("id", user.id)
    .single();

  if (!profile?.full_name) redirect("/onboarding");

  // Applique les invitations en attente pour cette adresse.
  await supabase.rpc("accept_pending_invitations");

  const { data: memberships } = await supabase
    .from("org_members")
    .select("role, organizations(id, name, color)")
    .eq("user_id", user.id);

  type Row = { role: string; organizations: { id: string; name: string; color: string } | null };
  const orgs = ((memberships ?? []) as unknown as Row[]).filter((m) => m.organizations);

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-5 pb-10 pt-[max(env(safe-area-inset-top),1.5rem)]">
      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {profile.avatar_url ? (
            <img src={profile.avatar_url} alt="" className="h-10 w-10 rounded-full" />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-600 font-semibold text-white">
              {profile.full_name.charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <p className="text-sm text-slate-500">Salut</p>
            <p className="font-semibold">{profile.full_name}</p>
          </div>
        </div>
        <form action={signOut}>
          <button className="text-sm text-slate-500">Déconnexion</button>
        </form>
      </header>

      {profile.is_super_admin && (
        <div className="rounded-2xl bg-indigo-600 p-4 text-white shadow">
          <p className="font-semibold">Super admin</p>
          <p className="text-sm text-indigo-100">La gestion des assos et des présidents arrive à la phase 2.</p>
        </div>
      )}

      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">Mes assos</h2>
        {orgs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500 dark:border-slate-700">
            Tu n'es encore dans aucune asso.
            <br />
            Demande à ton président de t'inviter avec <strong>{profile.email}</strong>.
          </div>
        ) : (
          orgs.map((m) => (
            <div key={m.organizations!.id} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-sm dark:bg-slate-900">
              <span className="h-10 w-10 rounded-xl" style={{ background: m.organizations!.color }} />
              <div className="flex-1">
                <p className="font-semibold">{m.organizations!.name}</p>
                <p className="text-sm text-slate-500">{ROLE_LABEL[m.role] ?? m.role}</p>
              </div>
            </div>
          ))
        )}
      </section>
    </main>
  );
}
