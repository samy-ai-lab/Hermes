"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useOrg } from "@/lib/org-context";
import { isOpen, personName } from "@/lib/format";
import { AssignModal, MissionCard, NewMissionModal, assignMission } from "@/components/missions";
import { Avatar, Button, Empty, ErrorBox } from "@/components/ui";

export default function TeamBoard() {
  const o = useOrg();
  const router = useRouter();
  const [assigning, setAssigning] = useState<any>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!o.isStaff && !o.isRespo) router.replace(`/org/${o.org.id}/moi`);
  }, [o.isStaff, o.isRespo, o.org.id, router]);

  // Missions à placer
  const unassignedRoot = o.isStaff
    ? o.missions.filter(
        (m) => !m.parent_id && m.target_type === "person" && isOpen(m.status) && o.assigneesOf(m.id).length === 0
      )
    : [];
  const respoPoleMissions = o.missions.filter(
    (m) => !m.parent_id && m.target_type === "pole" && isOpen(m.status) && o.respoPoles.includes(m.pole_id)
  );
  const respoUnassignedSubs = o.missions.filter(
    (m) => m.parent_id && isOpen(m.status) && o.respoPoles.includes(m.pole_id) && o.assigneesOf(m.id).length === 0
  );
  const drawer = [...unassignedRoot, ...respoUnassignedSubs];

  const visiblePoles = o.isStaff ? o.poles : o.poles.filter((p) => o.respoPoles.includes(p.id));
  const inSomePole = new Set(o.poleMembers.map((pm) => pm.user_id));
  const withoutPole = o.members.filter((m) => !inSomePole.has(m.user_id));

  async function drop(e: React.DragEvent, target: { pole?: string; user?: string }, label: string) {
    e.preventDefault();
    setDragOver(null);
    const missionId = e.dataTransfer.getData("text/plain");
    if (!missionId) return;
    setError(null);
    const err = await assignMission(missionId, target);
    if (err) return setError(err);
    await o.reload();
    setToast(`Mission envoyée à ${label} ✉️`);
    setTimeout(() => setToast(null), 2500);
  }

  function dropProps(key: string, target: { pole?: string; user?: string }, label: string) {
    return {
      onDragOver: (e: React.DragEvent) => {
        e.preventDefault();
        setDragOver(key);
      },
      onDragLeave: () => setDragOver((k) => (k === key ? null : k)),
      onDrop: (e: React.DragEvent) => drop(e, target, label),
    };
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Équipe</h1>
          <p className="text-sm text-slate-500">
            {o.members.length} membre{o.members.length > 1 ? "s" : ""} · {o.poles.length} pôle{o.poles.length > 1 ? "s" : ""}
            <span className="hidden md:inline"> · Glisse une mission sur un pôle ou une personne</span>
          </p>
        </div>
        {o.isStaff && <Button onClick={() => setCreating(true)}>+ Nouvelle mission</Button>}
      </div>

      <ErrorBox error={error} />

      {/* Tiroir des missions à attribuer */}
      {(o.isStaff || o.isRespo) && (
        <section className="rounded-3xl bg-indigo-50 p-4 dark:bg-indigo-950/40">
          <h2 className="mb-3 font-semibold text-indigo-900 dark:text-indigo-200">
            📥 À attribuer {drawer.length > 0 && <span className="text-indigo-500">({drawer.length})</span>}
          </h2>
          {drawer.length === 0 ? (
            <p className="text-sm text-indigo-700/70 dark:text-indigo-300/70">
              {o.isStaff ? "Tout est attribué. Crée une nouvelle mission pour commencer." : "Rien à attribuer pour l'instant."}
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {drawer.map((m) => (
                <MissionCard key={m.id} mission={m} draggable onAssign={setAssigning} />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Missions de pôle reçues par le respo */}
      {o.isRespo && respoPoleMissions.length > 0 && (
        <section>
          <h2 className="mb-3 font-semibold">🎯 Missions reçues par ton pôle</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {respoPoleMissions.map((m) => (
              <div key={m.id} className="flex flex-col gap-2">
                <MissionCard mission={m} />
                <Link href={`/org/${o.org.id}/mission/${m.id}`} className="text-center text-sm font-medium text-indigo-600 dark:text-indigo-400">
                  Découper et déléguer →
                </Link>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Tableau des pôles */}
      {visiblePoles.length === 0 && o.isStaff ? (
        <Empty>
          Aucun pôle pour l'instant.
          {o.isPresident && (
            <>
              {" "}
              <Link href={`/org/${o.org.id}/reglages`} className="font-medium text-indigo-600">
                Crée tes pôles et invite ton équipe →
              </Link>
            </>
          )}
        </Empty>
      ) : (
        <div className="-mx-4 flex snap-x gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 lg:grid-cols-3">
          {visiblePoles.map((pole) => {
            const people = o.poleMembers
              .filter((pm) => pm.pole_id === pole.id)
              .sort((a, b) => (a.role === b.role ? 0 : a.role === "respo" ? -1 : 1));
            const poleOpen = o.missions.filter((m) => m.pole_id === pole.id && isOpen(m.status)).length;
            const poleKey = `pole-${pole.id}`;
            return (
              <section
                key={pole.id}
                className="w-[85vw] max-w-sm shrink-0 snap-start overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm md:w-auto md:max-w-none dark:border-slate-800 dark:bg-slate-900"
              >
                <div
                  {...(o.isStaff ? dropProps(poleKey, { pole: pole.id }, `pôle ${pole.name}`) : {})}
                  className={`flex items-center justify-between px-4 py-3 text-white transition ${dragOver === poleKey ? "ring-4 ring-inset ring-white/70" : ""}`}
                  style={{ background: pole.color }}
                >
                  <div>
                    <p className="font-semibold">{pole.name}</p>
                    <p className="text-xs text-white/80">
                      {people.length} pers. · {poleOpen} mission{poleOpen > 1 ? "s" : ""} en cours
                    </p>
                  </div>
                  {o.isStaff && <span className="text-xs text-white/80">Déposer ici</span>}
                </div>
                <ul className="flex flex-col gap-1 p-2">
                  {people.length === 0 && <li className="p-3 text-sm text-slate-400">Personne dans ce pôle.</li>}
                  {people.map((pm) => {
                    const key = `user-${pole.id}-${pm.user_id}`;
                    const load = o.openCountOf(pm.user_id);
                    return (
                      <li
                        key={pm.id}
                        {...dropProps(key, { user: pm.user_id }, personName(pm.profiles))}
                        className={`flex items-center gap-3 rounded-2xl p-2 transition ${
                          dragOver === key ? "bg-indigo-100 ring-2 ring-indigo-400 dark:bg-indigo-900" : "hover:bg-slate-50 dark:hover:bg-slate-800"
                        }`}
                      >
                        <Avatar person={pm.profiles} size={36} />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{personName(pm.profiles)}</p>
                          {pm.role === "respo" && (
                            <span className="text-xs font-semibold text-amber-600 dark:text-amber-400">★ Respo</span>
                          )}
                        </div>
                        <LoadPill count={load} />
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}

          {o.isStaff && withoutPole.length > 0 && (
            <section className="w-[85vw] max-w-sm shrink-0 snap-start overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm md:w-auto md:max-w-none dark:border-slate-800 dark:bg-slate-900">
              <div className="bg-slate-700 px-4 py-3 text-white">
                <p className="font-semibold">Bureau & sans pôle</p>
                <p className="text-xs text-white/80">{withoutPole.length} pers.</p>
              </div>
              <ul className="flex flex-col gap-1 p-2">
                {withoutPole.map((m) => {
                  const key = `user-none-${m.user_id}`;
                  return (
                    <li
                      key={m.id}
                      {...dropProps(key, { user: m.user_id }, personName(m.profiles))}
                      className={`flex items-center gap-3 rounded-2xl p-2 transition ${
                        dragOver === key ? "bg-indigo-100 ring-2 ring-indigo-400 dark:bg-indigo-900" : "hover:bg-slate-50 dark:hover:bg-slate-800"
                      }`}
                    >
                      <Avatar person={m.profiles} size={36} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">{personName(m.profiles)}</p>
                        <span className="text-xs text-slate-500">{m.role === "president" ? "Président·e" : m.role === "bureau" ? "Bureau" : "Membre"}</span>
                      </div>
                      <LoadPill count={o.openCountOf(m.user_id)} />
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>
      )}

      <AssignModal mission={assigning} onClose={() => setAssigning(null)} />
      <NewMissionModal open={creating} onClose={() => setCreating(false)} />

      {toast && (
        <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-sm text-white shadow-lg md:bottom-8 dark:bg-white dark:text-slate-900">
          {toast}
        </div>
      )}
    </div>
  );
}

function LoadPill({ count }: { count: number }) {
  const cls =
    count === 0
      ? "bg-slate-100 text-slate-500 dark:bg-slate-800"
      : count >= 4
      ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300"
      : "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300";
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${cls}`} title="Missions en cours">
      {count === 0 ? "Libre" : `${count} en cours`}
    </span>
  );
}
