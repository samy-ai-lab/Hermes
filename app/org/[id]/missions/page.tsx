"use client";

import Link from "next/link";

import { useState } from "react";
import { useOrg } from "@/lib/org-context";
import { MissionRow, MissionTree, NewMissionSheet, PersonalMissionSheet, UrgentMissionCard } from "@/components/missions";
import { PostCard, useFeed } from "@/components/announcements";
import { PageBody, PageHeader } from "@/components/page-header";
import { Button, Empty, Icon, Segmented, SectionTitle, cn } from "@/components/ui";
import { firstName, isLate, isOpen, plural } from "@/lib/format";

type View = "miennes" | "valider" | "toutes";
type Filter = "cours" | "retard" | "terminees";

export default function MissionsPage() {
  const o = useOrg();
  const [view, setView] = useState<View>("miennes");
  const [filter, setFilter] = useState<Filter>("cours");
  const [creating, setCreating] = useState(false);
  const [creatingPerso, setCreatingPerso] = useState(false);
  const meId = o.me?.id;
  const canTeam = o.isStaff || o.isRespo;

  const byDue = (a: any, b: any) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999");

  // Les miennes : tout ce qui m'est confié, y compris les missions de pôle reçues en tant que respo.
  const mineIds = new Set(o.assignees.filter((a) => a.user_id === meId).map((a) => a.mission_id));
  const mine = o.missions.filter((m) => mineIds.has(m.id));
  const mineOpen = mine.filter((m) => isOpen(m.status) && m.status !== "rendu");
  // Une mission de pôle reçue en tant que respo se découpe, elle ne se « rend » pas : jamais en carte urgente.
  const isPoleRoot = (m: any) => m.target_type === "pole" && !m.parent_id;
  const urgent = mineOpen.filter((m) => !isPoleRoot(m) && (isLate(m) || m.status === "a_revoir")).sort(byDue);
  const waiting = mine.filter((m) => m.status === "rendu").sort(byDue);
  // Missions de pôle reçues en tant que respo : affichées en arborescence avec leurs sous-missions.
  const myPoleRoots = mineOpen.filter(isPoleRoot).sort(byDue);
  const rest = mineOpen.filter((m) => !urgent.includes(m) && !isPoleRoot(m)).sort(byDue);
  const weekAgo = Date.now() - 7 * 86400000;
  const doneWeek = mine.filter((m) => m.status === "valide" && m.validated_at && new Date(m.validated_at).getTime() > weekAgo).length;

  // À valider : les rendus que je peux valider.
  const toReview = o.missions.filter((m) => o.canReview(m)).sort(byDue);

  // Toutes : les missions principales visibles (bureau) ou celles de mes pôles (respo).
  const roots = o.missions.filter((m) => !m.parent_id && (o.isStaff || (m.pole_id && o.respoPoles.includes(m.pole_id))));
  const all =
    filter === "retard"
      ? roots.filter((m) => isLate(m) || o.childrenOf(m.id).some(isLate))
      : filter === "terminees"
      ? roots.filter((m) => !isOpen(m.status))
      : roots.filter((m) => isOpen(m.status));

  const lateCount = urgent.filter(isLate).length;
  const openCount = mineOpen.length + waiting.length;
  const title = openCount === 0 ? "Aucune mission en cours" : `${plural(openCount, "mission en cours", "missions en cours")}`;
  const subtitle =
    lateCount > 0
      ? `Bonjour ${firstName(o.me)}. ${lateCount > 1 ? `${lateCount} missions sont en retard.` : "Une mission est en retard."}`
      : `Bonjour ${firstName(o.me)}.`;

  return (
    <>
      <PageHeader
        width="lg:max-w-4xl"
        title={view === "miennes" ? title : view === "valider" ? "Rendus à valider" : "Toutes les missions"}
        subtitle={view === "miennes" ? subtitle : view === "valider" ? `${plural(toReview.length, "rendu attend", "rendus attendent")} ta validation.` : o.org.name}
        action={
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant={o.isStaff || o.isRespo ? "ghostOnInk" : "onInk"}
              className={o.isStaff || o.isRespo ? "lg:border-ink lg:text-ink lg:hover:bg-white" : ""}
              onClick={() => setCreatingPerso(true)}
            >
              Mission perso
            </Button>
            {(o.isStaff || o.isRespo) && (
              <Button variant="onInk" onClick={() => setCreating(true)}>
                Nouvelle mission
              </Button>
            )}

          </div>
        }
      />
      <PageBody className="lg:max-w-4xl">
        {canTeam && (
          <Segmented
            label="Quelles missions"
            value={view}
            onChange={setView}
            options={[
              { value: "miennes", label: "Les miennes" },
              { value: "valider", label: "À valider", count: toReview.length },
              { value: "toutes", label: "Toutes" },
            ]}
          />
        )}

        {view === "miennes" && <LatestAnnouncement />}

        {view === "miennes" && (
          <>
            {mine.length === 0 && <Empty>Aucune mission ne t'est confiée pour l'instant.</Empty>}
            {urgent.map((m) => (
              <UrgentMissionCard key={m.id} mission={m} />
            ))}
            {myPoleRoots.length > 0 && (
              <div className="flex flex-col gap-3">
                <SectionTitle>Missions de mon pôle</SectionTitle>
                {myPoleRoots.map((m) => (
                  <MissionTree key={m.id} mission={m} defaultOpen={myPoleRoots.length <= 2} />
                ))}
              </div>
            )}
            {rest.length > 0 && (
              <div className="flex flex-col gap-3">
                {(urgent.length > 0 || myPoleRoots.length > 0) && <SectionTitle>{myPoleRoots.length > 0 ? "Mes missions à moi" : "La suite"}</SectionTitle>}
                {rest.map((m) => (
                  <MissionRow key={m.id} mission={m} userId={meId} />
                ))}
              </div>
            )}
            {waiting.length > 0 && (
              <div className="flex flex-col gap-3">
                <SectionTitle>Rendues, en attente de validation</SectionTitle>
                {waiting.map((m) => (
                  <MissionRow key={m.id} mission={m} userId={meId} />
                ))}
              </div>
            )}
            {doneWeek > 0 && <p className="px-1 text-[14px] text-muted">{plural(doneWeek, "mission validée", "missions validées")} cette semaine.</p>}
          </>
        )}

        {view === "valider" &&
          (toReview.length === 0 ? (
            <Empty>Aucun rendu en attente.</Empty>
          ) : (
            toReview.map((m) => <MissionRow key={m.id} mission={m} showPeople />)
          ))}

        {view === "toutes" && (
          <>
            <Segmented
              label="Filtrer"
              value={filter}
              onChange={setFilter}
              options={[
                { value: "cours", label: "En cours" },
                { value: "retard", label: "En retard" },
                { value: "terminees", label: "Terminées" },
              ]}
            />
            {all.length === 0 ? (
              <Empty>Aucune mission ici.</Empty>
            ) : (
              <div className="flex flex-col gap-3">
                {all.sort(byDue).map((m) =>
                  m.target_type === "pole" || o.childrenOf(m.id).length > 0 ? (
                    <MissionTree key={m.id} mission={m} defaultOpen={all.length <= 3} />
                  ) : (
                    <MissionRow key={m.id} mission={m} showPeople />
                  )
                )}
              </div>
            )}
          </>
        )}
      </PageBody>
      <NewMissionSheet open={creating} onClose={() => setCreating(false)} />
      <PersonalMissionSheet open={creatingPerso} onClose={() => setCreatingPerso(false)} />
    </>
  );
}

/** Dernière annonce du canal, en haut de « Mes missions », pendant 7 jours. */
function LatestAnnouncement() {
  const { posts, reload } = useFeed(1);
  const last = posts?.[0];
  if (!last || Date.now() - new Date(last.created_at).getTime() > 7 * 86400000) return null;
  return (
    <section aria-label="Dernière annonce" className="flex flex-col gap-2">
      <SectionTitle>Dernière annonce</SectionTitle>
      <PostCard post={last} onChange={reload} compact />
    </section>
  );
}
