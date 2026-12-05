import Link from "next/link";

export const metadata = { title: "Règles de confidentialité, Hermes" };

const CONTACT = "hermes.isep.bot@gmail.com";

// Règles de confidentialité publiques (demandées par Google pour la connexion avec Google).
export default function Confidentialite() {
  return (
    <main className="min-h-dvh bg-paper">
      <header className="rounded-b-[32px] bg-ink px-6 pb-8 pt-8 text-white">
        <div className="mx-auto max-w-2xl">
          <Link href="/a-propos" className="flex min-h-11 items-center text-[15px] font-semibold text-ink-muted hover:text-white">
            Hermes
          </Link>
          <h1 className="mt-2 font-display text-[38px] leading-tight">Règles de confidentialité</h1>
          <p className="mt-2 text-[15px] text-ink-muted">Dernière mise à jour : 5 décembre 2026</p>
        </div>
      </header>
      <article className="mx-auto flex max-w-2xl flex-col gap-6 px-6 py-8 text-[16px] leading-relaxed">
        <Section title="Qui gère Hermes">
          Hermes est une appli de gestion des missions pour les associations étudiantes de l'ISEP. Elle est gérée par ses administrateurs bénévoles. Pour toute
          question sur tes données : <a href={`mailto:${CONTACT}`} className="font-semibold underline decoration-brand decoration-2 underline-offset-4">{CONTACT}</a>.
        </Section>
        <Section title="Les données que nous utilisons">
          <ul className="list-disc space-y-1.5 pl-5">
            <li>Ton nom et ton adresse e-mail, pour créer ton compte et te présenter à ton équipe.</li>
            <li>Avec la connexion Google : seulement ton nom, ton adresse e-mail et ta photo de profil. Hermes n'accède ni à tes e-mails, ni à ton Drive, ni à ton agenda Google.</li>
            <li>Tes assos, tes pôles et ton rôle, ainsi que les missions qui te sont confiées, tes rendus (liens et fichiers) et les commentaires de validation.</li>
            <li>Si tu ajoutes ton emploi du temps (lien iCal) : les créneaux de tes cours. Le bureau et les respos voient seulement si tu es disponible ou occupé, jamais le contenu.</li>
            <li>Si tu actives les notifications : l'identifiant technique de ton appareil, pour t'envoyer les notifications.</li>
          </ul>
        </Section>
        <Section title="À quoi elles servent">
          Uniquement au fonctionnement d'Hermes : confier et suivre les missions, envoyer les rappels et les notifications, afficher l'agenda de l'équipe. Tes
          données ne sont ni vendues, ni utilisées pour de la publicité.
        </Section>
        <Section title="Qui peut les voir">
          Les membres de tes assos voient ton nom et les missions qui te concernent, selon leur rôle (bureau, respo de pôle, membre). Les administrateurs d'Hermes
          peuvent voir la liste des comptes pour ajouter les nouveaux membres à leur asso.
        </Section>
        <Section title="Prestataires">
          Hermes est hébergé par Vercel (site) et Supabase (base de données, connexion et fichiers). Si une asso active le découpage des missions par IA, le titre et
          la description de la mission concernée sont envoyés au service d'IA d'Anthropic pour générer une proposition ; aucune autre donnée n'est transmise.
        </Section>
        <Section title="Durée de conservation">
          Tes données sont conservées tant que ton compte existe. Les emplois du temps importés ne gardent que les créneaux des 7 derniers jours et des 60
          prochains.
        </Section>
        <Section title="Tes droits">
          Tu peux à tout moment consulter, corriger ou supprimer tes données : ton nom et tes calendriers se modifient dans « Mon compte », et pour supprimer ton
          compte, écris à <a href={`mailto:${CONTACT}`} className="font-semibold underline decoration-brand decoration-2 underline-offset-4">{CONTACT}</a>. Tu peux aussi
          adresser une réclamation à la CNIL (cnil.fr).
        </Section>
      </article>
    </main>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-display text-[24px]">{title}</h2>
      <div className="text-ink">{children}</div>
    </section>
  );
}
