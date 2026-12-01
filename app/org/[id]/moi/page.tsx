"use client";

import { useOrg } from "@/lib/org-context";
import { isLate } from "@/lib/format";
import { MissionCard } from "@/components/missions";
import { Empty } from "@/components/ui";

const SECTIONS = [
  { key: "a_revoir", title: "🔁 À revoir", hint: "Ton respo a demandé des modifications." },
  { key: "a_faire", title: "📌 À faire" },
  { key: "en_cours", title: "⏳ En cours" },
  { key: "rendu", title: "📤 Rendues, en attente de validation" },
  { key: "valide", title: "✅ Terminées" },
];

export default function MyMissions() {
  const o = useOrg();
  const mineIds = new Set(o.assignees.filter((a) => a.user_id === o.me?.id).map((a) => a.mission_id));
  // Pour un respo, une mission de pôle se gère depuis l'onglet Équipe : on garde ici le travail personnel.
  const mine = o.missions
    .filter((m) => mineIds.has(m.id) && !(m.target_type === "pole" && !m.parent_id))
    .sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
  const late = mine.filter(isLate).length;

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Mes missions</h1>
        <p className="text-sm text-slate-500">
          {mine.filter((m) => m.status !== "valide" && m.status !== "annule").length} en cours
          {late > 0 && <span className="font-semibold text-red-600"> · {late} en retard</span>}
        </p>
      </div>

      {mine.length === 0 && <Empty>Aucune mission pour toi pour l'instant. Profite 😎</Empty>}

      {SECTIONS.map((s) => {
        const items = mine.filter((m) => m.status === s.key);
        if (items.length === 0) return null;
        return (
          <section key={s.key} className="flex flex-col gap-3">
            <div>
              <h2 className="font-semibold">
                {s.title} <span className="text-slate-400">({items.length})</span>
              </h2>
              {s.hint && <p className="text-xs text-slate-500">{s.hint}</p>}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((m) => (
                <MissionCard key={m.id} mission={m} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
