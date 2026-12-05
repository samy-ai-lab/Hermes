import Link from "next/link";
import { Logo } from "@/components/brand";

export const metadata = { title: "Hermes, l'appli des missions d'asso" };

// Page d'accueil publique (demandée par Google pour la connexion avec Google).
export default function APropos() {
  return (
    <main className="min-h-dvh bg-paper">
      <header className="rounded-b-[36px] bg-ink px-6 pb-12 pt-10 text-white">
        <div className="mx-auto max-w-2xl">
          <Logo size={72} />
          <h1 className="mt-6 font-display text-[48px] leading-none">Hermes</h1>
          <p className="mt-3 max-w-xl text-[18px] leading-snug text-ink-muted">
            L'appli qui organise les missions des associations étudiantes : qui fait quoi, pour quand, et ce qui est validé.
          </p>
          <Link
            href="/login"
            className="mt-7 inline-flex min-h-12 items-center rounded-md bg-brand px-5 text-[15px] font-bold text-ink shadow-[0_3px_0_#C9472A] active:translate-y-[2px] active:shadow-none"
          >
            Se connecter
          </Link>
        </div>
      </header>
      <div className="mx-auto grid max-w-2xl gap-4 px-6 py-8 sm:grid-cols-3">
        {[
          ["Confier", "Le bureau confie les missions à un pôle ou à une personne, avec un contexte, un livrable attendu et une échéance."],
          ["Rendre", "Chacun rend son travail par un lien ou un fichier. Les respos valident ou demandent une correction."],
          ["Suivre", "Rappels avant l'échéance, agenda de l'équipe et bilan de qui a fait quoi."],
        ].map(([t, d]) => (
          <section key={t} className="rounded-md bg-white p-5 shadow-card">
            <h2 className="font-display text-[24px]">{t}</h2>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">{d}</p>
          </section>
        ))}
      </div>
      <footer className="mx-auto flex max-w-2xl flex-wrap gap-x-6 gap-y-2 px-6 pb-10 text-[14px] text-muted">
        <span>Hermes, pour les associations de l'ISEP</span>
        <Link href="/confidentialite" className="underline decoration-brand decoration-2 underline-offset-4">
          Règles de confidentialité
        </Link>
        <a href="mailto:hermes.isep.bot@gmail.com" className="underline decoration-brand decoration-2 underline-offset-4">
          Contact
        </a>
      </footer>
    </main>
  );
}
