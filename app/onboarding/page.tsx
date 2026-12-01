"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

export default function Onboarding() {
  const supabase = createClient();
  const router = useRouter();
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!first.trim()) {
      setError("Indique au moins ton prénom.");
      return;
    }
    setError(null);
    setLoading(true);
    const { error } = await supabase.rpc("set_my_name", {
      p_full_name: `${first.trim()} ${last.trim()}`.trim(),
    });
    setLoading(false);
    if (error) {
      setError(`Enregistrement impossible : ${error.message}`);
      return;
    }
    router.replace("/home");
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-6">
      <div>
        <h1 className="text-2xl font-bold">Bienvenue sur Hermes 👋</h1>
        <p className="mt-1 text-slate-500">Comment tu t'appelles ? C'est ce que verra ton équipe.</p>
      </div>
      <form onSubmit={save} className="flex flex-col gap-3">
        <input
          value={first}
          onChange={(e) => setFirst(e.target.value)}
          placeholder="Prénom"
          autoComplete="given-name"
          className="h-12 rounded-xl border border-slate-300 bg-white px-4 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <input
          value={last}
          onChange={(e) => setLast(e.target.value)}
          placeholder="Nom"
          autoComplete="family-name"
          className="h-12 rounded-xl border border-slate-300 bg-white px-4 text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        <button
          type="submit"
          disabled={loading}
          className="h-12 rounded-xl bg-indigo-600 font-medium text-white active:scale-[0.98] disabled:opacity-60"
        >
          {loading ? "Enregistrement…" : "Continuer"}
        </button>
      </form>
      {error && (
        <p className="rounded-lg bg-red-50 p-3 text-center text-sm text-red-700 dark:bg-red-950 dark:text-red-300">
          {error}
        </p>
      )}
    </main>
  );
}
