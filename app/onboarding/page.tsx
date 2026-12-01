import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

async function saveName(formData: FormData) {
  "use server";
  const first = String(formData.get("first") ?? "").trim();
  const last = String(formData.get("last") ?? "").trim();
  if (!first) return;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  await supabase.from("profiles").update({ full_name: `${first} ${last}`.trim() }).eq("id", user.id);
  redirect("/home");
}

export default function Onboarding() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6">
      <div>
        <h1 className="text-2xl font-bold">Bienvenue sur Hermes 👋</h1>
        <p className="mt-1 text-slate-500">Comment tu t'appelles ? C'est ce que verra ton équipe.</p>
      </div>
      <form action={saveName} className="flex flex-col gap-3">
        <input name="first" required placeholder="Prénom" className="h-12 rounded-xl border border-slate-300 bg-white px-4 dark:border-slate-700 dark:bg-slate-900" />
        <input name="last" placeholder="Nom" className="h-12 rounded-xl border border-slate-300 bg-white px-4 dark:border-slate-700 dark:bg-slate-900" />
        <button className="h-12 rounded-xl bg-indigo-600 font-medium text-white">Continuer</button>
      </form>
    </main>
  );
}
