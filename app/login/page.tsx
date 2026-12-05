"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button, ErrorText, Field, cn, inputClass } from "@/components/ui";
import { Logo } from "@/components/brand";
import { motion } from "motion/react";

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

  useEffect(() => {
    const e = new URLSearchParams(window.location.search).get("erreur");
    if (e === "lien") setError("Ce lien n'est plus valable. Entre ton adresse pour recevoir un code de connexion.");
    else if (e) setError("La connexion n'a pas abouti. Réessaie.");
  }, []);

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
    <main className="flex min-h-dvh flex-col bg-paper">
      <header className="relative overflow-hidden rounded-b-[36px] bg-ink px-6 pb-12 pt-[max(env(safe-area-inset-top),2.5rem)] text-white">
        <div className="relative mx-auto max-w-sm">
          <motion.div
            initial={{ scale: 0.6, rotate: -12, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 16 }}
            className="w-fit"
          >
            <Logo size={84} className="shadow-[0_10px_30px_rgba(0,0,0,.35)]" />
          </motion.div>
          <h1 className="mt-6 font-display text-[52px] leading-none">Hermes</h1>
          <p className="mt-3 text-[17px] leading-snug text-ink-muted">Les missions de ton asso : qui fait quoi, pour quand, et ce qui est validé.</p>
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-sm flex-col gap-4 px-6 py-8">
        {step === "choix" && (
          <>
            <button
              type="button"
              onClick={google}
              className="flex min-h-12 items-center justify-center gap-3 rounded-md border-2 border-ink bg-white text-[16px] font-bold shadow-[0_2px_0_#14213D] transition-transform hover:bg-paper active:translate-y-[2px] active:shadow-none"
            >
              <GoogleLogo /> Continuer avec Google
            </button>
            <div className="flex items-center gap-3 text-[13px] text-muted">
              <span className="h-px flex-1 bg-rule" /> ou avec ton adresse e-mail
              <span className="h-px flex-1 bg-rule" />
            </div>
            <form onSubmit={sendCode} className="flex flex-col gap-3">
              <Field label="Adresse e-mail">
                <input
                  type="email"
                  required
                  autoComplete="email"
                  inputMode="email"
                  placeholder="ton.adresse@exemple.fr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                />
              </Field>
              <Button type="submit" disabled={loading}>
                {loading ? "Envoi…" : "Recevoir un code par e-mail"}
              </Button>
            </form>
            <p className="text-[14px] text-muted">
              Pas encore de compte ? Utilise Google ou ton adresse e-mail : ton compte est créé à ta première connexion. Tu choisiras ensuite ton asso.
            </p>
          </>
        )}

        {step === "code" && (
          <form onSubmit={verify} className="flex flex-col gap-3">
            <p className="text-[15px]">
              Code envoyé à <strong>{email}</strong>. S'il n'arrive pas, regarde dans les indésirables.
            </p>
            <Field label="Code reçu">
              <input
                required
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]*"
                maxLength={10}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                className={cn(inputClass, "h-14 text-center text-[24px] font-bold tracking-[0.4em]")}
              />
            </Field>
            <Button type="submit" disabled={loading || code.length < 6}>
              {loading ? "Vérification…" : "Se connecter"}
            </Button>
            <div className="flex justify-between">
              <Button variant="link" onClick={() => setStep("choix")}>
                Changer d'adresse
              </Button>
              <Button variant="link" disabled={cooldown > 0 || loading} onClick={() => sendCode()}>
                {cooldown > 0 ? `Renvoyer dans ${cooldown} s` : "Renvoyer le code"}
              </Button>
            </div>
          </form>
        )}

        <ErrorText error={error} />
        <p className="pt-4 text-center text-[13px] text-muted">
          <a href="/confidentialite" className="underline decoration-brand decoration-2 underline-offset-4">
            Règles de confidentialité
          </a>
        </p>
      </div>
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
