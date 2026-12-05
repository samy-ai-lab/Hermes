"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button, ErrorText, Field, inputClass } from "@/components/ui";
import { Logo } from "@/components/brand";

export default function Onboarding() {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [first, setFirst] = useState("");
  const [last, setLast] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!first.trim()) return setError("Indique au moins ton prénom.");
    setError(null);
    setLoading(true);
    const { error } = await supabase.rpc("set_my_name", { p_full_name: `${first.trim()} ${last.trim()}`.trim() });
    setLoading(false);
    if (error) return setError(`Ton nom n'a pas pu être enregistré : ${error.message}`);
    router.replace("/home");
    router.refresh();
  }

  return (
    <main className="flex min-h-dvh flex-col bg-paper">
      <header className="rounded-b-[32px] bg-ink px-6 pb-10 pt-[max(env(safe-area-inset-top),2.5rem)] text-white">
        <div className="mx-auto max-w-sm">
          <span className="flex items-center gap-2.5 font-display text-[22px]"><Logo size={34} />Hermes</span>
          <h1 className="mt-8 font-display text-[40px] leading-none">Bienvenue</h1>
          <p className="mt-2 text-[16px] text-ink-muted">Comment tu t'appelles ? C'est le nom que verra ton équipe.</p>
        </div>
      </header>
      <form onSubmit={save} className="mx-auto flex w-full max-w-sm flex-col gap-4 px-6 py-8">
        <Field label="Prénom">
          <input className={inputClass} value={first} onChange={(e) => setFirst(e.target.value)} autoComplete="given-name" autoFocus />
        </Field>
        <Field label="Nom">
          <input className={inputClass} value={last} onChange={(e) => setLast(e.target.value)} autoComplete="family-name" />
        </Field>
        <ErrorText error={error} />
        <Button type="submit" disabled={loading}>
          {loading ? "Enregistrement…" : "Continuer"}
        </Button>
      </form>
    </main>
  );
}
