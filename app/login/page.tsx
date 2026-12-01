"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Step = "choix" | "code";

export default function LoginPage() {
  const supabase = createClient();
  const router = useRouter();
  const [step, setStep] = useState<Step>("choix");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);

  function startCooldown() {
    setCooldown(60);
    const t = setInterval(() => {
      setCooldown((c) => {
        if (c <= 1) clearInterval(t);
        return c - 1;
      });
    }, 1000);
  }

  async function google() {
    setError(null);
    const base = process.env.NEXT_PUBLIC_APP_URL || window.location.origin;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: `${base}/auth/callback` },
    });
    if (error) setError("Connexion Google impossible. Réessaie.");
  }

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    setLoading(true);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { shouldCreateUser: true },
    });
    setLoading(false);
    if (error) {
      setError("Impossible d'envoyer le code. Vérifie l'adresse ou réessaie dans une minute.");
      return;
    }
    setStep("code");
    startCooldown();
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim().toLowerCase(),
      token: code.trim(),
      type: "email",
    });
    setLoading(false);
    if (error) {
      setError("Code incorrect ou expiré.");
      return;
    }
    router.replace("/home");
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-8 px-6 py-12">
      <div className="text-center">
        <img src="/icon.svg" alt="" className="mx-auto mb-4 h-16 w-16" />
        <h1 className="text-3xl font-bold tracking-tight">Hermes</h1>
        <p className="mt-2 text-sm text-slate-500">Les missions de ton asso, au bon endroit, au bon moment.</p>
      </div>

      {step === "choix" && (
        <div className="flex flex-col gap-4">
          <button
            onClick={google}
            className="flex h-12 items-center justify-center gap-3 rounded-xl border border-slate-300 bg-white font-medium text-slate-800 shadow-sm active:scale-[0.98] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <GoogleLogo /> Continuer avec Google
          </button>

          <div className="flex items-center gap-3 text-xs text-slate-400">
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" /> ou avec ton adresse ISEP
            <span className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          <form onSubmit={sendCode} className="flex flex-col gap-3">
            <input
              type="email"
              required
              autoComplete="email"
              inputMode="email"
              placeholder="prenom.nom@eleve.isep.fr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-12 rounded-xl border border-slate-300 bg-white px-4 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
            />
            <button
              disabled={loading}
              className="h-12 rounded-xl bg-indigo-600 font-medium text-white shadow-sm active:scale-[0.98] disabled:opacity-60"
            >
              {loading ? "Envoi…" : "Recevoir un code par e-mail"}
            </button>
          </form>
        </div>
      )}

      {step === "code" && (
        <form onSubmit={verify} className="flex flex-col gap-3">
          <p className="text-center text-sm text-slate-600 dark:text-slate-300">
            Code envoyé à <strong>{email}</strong>. Pense à regarder les indésirables.
          </p>
          <input
            required
            autoFocus
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            maxLength={10}
            placeholder="Code reçu"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className="h-14 rounded-xl border border-slate-300 bg-white px-4 text-center text-2xl tracking-[0.4em] outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900"
          />
          <button
            disabled={loading || code.length < 6}
            className="h-12 rounded-xl bg-indigo-600 font-medium text-white shadow-sm active:scale-[0.98] disabled:opacity-60"
          >
            {loading ? "Vérification…" : "Se connecter"}
          </button>
          <div className="flex justify-between text-sm">
            <button type="button" onClick={() => setStep("choix")} className="text-slate-500">
              Changer d'adresse
            </button>
            <button
              type="button"
              disabled={cooldown > 0 || loading}
              onClick={() => sendCode()}
              className="text-indigo-600 disabled:text-slate-400"
            >
              {cooldown > 0 ? `Renvoyer (${cooldown}s)` : "Renvoyer le code"}
            </button>
          </div>
        </form>
      )}

      {error && <p className="rounded-lg bg-red-50 p-3 text-center text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
    </main>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
