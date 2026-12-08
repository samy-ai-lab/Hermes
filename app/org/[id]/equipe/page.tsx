"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import { AnimatePresence, motion } from "motion/react";
import { useOrg } from "@/lib/org-context";
import { useToast } from "@/components/providers";
import { Route } from "@/components/route";
import { PageBody, PageHeader } from "@/components/page-header";
import { UnreadBadge } from "@/components/chat";
import { AssignSheet, MissionTree, NewMissionSheet, assignMission, reassignMission } from "@/components/missions";
import { Avatar, Button, Card, Empty, Icon, SectionTitle, Segmented, Sheet, cn } from "@/components/ui";
import { dueText, isLate, isOpen, personName, plural, shortDay } from "@/lib/format";

// ---------- Données communes ----------

function useTeam() {
  const o = useOrg();
  return useMemo(() => {
    const isWork = (m: any) => !(m.target_type === "pole" && !m.parent_id);
    const bureau = o.members.filter((m) => m.role === "president" || m.role === "bureau").map((m) => m.profiles).filter(Boolean);
    const inPole = new Set(o.poleMembers.map((pm) => pm.user_id));
    const withoutPole = o.members.filter((m) => !inPole.has(m.user_id) && m.profiles).map((m) => m.profiles);
    const poles = o.poles.map((p) => ({
      ...p,
      people: o.poleMembers
        .filter((pm) => pm.pole_id === p.id && pm.profiles)
        .sort((a, b) => (a.role === b.role ? personName(a.profiles).localeCompare(personName(b.profiles)) : a.role === "respo" ? -1 : 1))
        .map((pm) => ({ ...pm.profiles, poleRole: pm.role })),
    }));
    // À confier : missions sans personne assignée que je peux confier.
    const tray = o.missions
      .filter((m) => isOpen(m.status) && o.assigneesOf(m.id).length === 0)
      .filter((m) =>
        !m.parent_id
          ? m.target_type === "person" && !m.is_personal && (o.isStaff || (m.pole_id && o.respoPoles.includes(m.pole_id)))
          : o.respoPoles.includes(m.pole_id) || o.isStaff
      )
      .sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
    // Personnes sans mission depuis un mois.
    const monthAgo = Date.now() - 30 * 86400000;
    const recent = new Set(o.assignees.filter((a) => new Date(a.created_at).getTime() > monthAgo).map((a) => a.user_id));
    const idle = o.members
      .filter((m) => m.role === "membre" && m.profiles && !recent.has(m.user_id) && o.openCountOf(m.user_id) === 0)
      .map((m) => m.profiles);
    const workOf = (userId: string) =>
      o.assignees
        .filter((a) => a.user_id === userId)
        .map((a) => o.missionById[a.mission_id])
        .filter((m) => m && isWork(m) && isOpen(m.status))
        .sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
    const respoOnly = !o.isStaff && o.isRespo;
    // Un respo ne voit et ne gère que son ou ses pôles.
    const scopePoles = respoOnly ? poles.filter((p) => o.respoPoles.includes(p.id)) : poles;
    const doneOf = (userId: string) =>
      o.assignees
        .filter((a) => a.user_id === userId)
        .map((a) => o.missionById[a.mission_id])
        .filter((m) => m && isWork(m) && m.status === "valide" && m.validated_at && new Date(m.validated_at).getTime() > monthAgo).length;
    const poleStats = (poleId: string) => {
      const ms = o.missions.filter((m) => m.pole_id === poleId && m.parent_id);
      return {
        open: ms.filter((m) => isOpen(m.status) && m.status !== "rendu").length,
        review: ms.filter((m) => m.status === "rendu").length,
        late: ms.filter(isLate).length,
        roots: o.missions.filter((m) => m.pole_id === poleId && !m.parent_id && m.target_type === "pole" && isOpen(m.status)),
      };
    };
    const scopePeople = new Set(o.poleMembers.filter((pm) => scopePoles.some((p) => p.id === pm.pole_id)).map((pm) => pm.user_id));
    const idleShown = respoOnly ? idle.filter((p: any) => scopePeople.has(p.id)) : idle;
    return { bureau, withoutPole, poles, scopePoles, respoOnly, tray, idle: idleShown, workOf, doneOf, poleStats };
  }, [o]);
}

function statusOf(o: ReturnType<typeof useOrg>, userId: string) {
  const late = o.lateCountOf(userId);
  const open = o.openCountOf(userId);
  if (late) return { text: plural(late, "mission en retard", "missions en retard"), cls: "font-semibold text-late" };
  if (open) return { text: plural(open, "mission en cours", "missions en cours"), cls: "text-muted" };
  return { text: "Disponible", cls: "text-done font-medium" };
}

// ---------- Page ----------

export default function EquipePage() {
  const o = useOrg();
  const [creating, setCreating] = useState(false);
  return (
    <>
      <PageHeader
        title={!o.isStaff && o.isRespo ? `Ton pôle : ${o.poles.filter((p) => o.respoPoles.includes(p.id)).map((p) => p.name).join(", ")}` : "L'équipe"}
        subtitle={
          !o.isStaff && o.isRespo
            ? plural(new Set(o.poleMembers.filter((pm) => o.respoPoles.includes(pm.pole_id)).map((pm) => pm.user_id)).size, "personne", "personnes")
            : `${o.org.name}, ${plural(o.members.length, "personne", "personnes")}`
        }
        desktopTitle={!o.isStaff && o.isRespo ? `Ton pôle : ${o.poles.filter((p) => o.respoPoles.includes(p.id)).map((p) => p.name).join(", ")}` : `Organigramme de ${o.org.name}`}
        desktopSubtitle={
          o.isStaff
            ? "Glisse une mission sur un pôle ou sur une personne pour la confier. « Tout voir » montre qui fait quoi dans chaque pôle."
            : o.isRespo
            ? "Crée une mission pour ton pôle, puis glisse-la sur quelqu'un pour la confier ou la réattribuer."
            : `${plural(o.members.length, "personne", "personnes")}`
        }
        action={
          o.isStaff || o.isRespo ? (
            <Button variant="onInk" className="lg:hidden" onClick={() => setCreating(true)}>
              Nouvelle mission
            </Button>
          ) : undefined
        }
      />
      <div className="lg:hidden">
        <TeamList />
      </div>
      <div className="hidden lg:block">
        <OrgChart onCreate={() => setCreating(true)} />
      </div>
      <NewMissionSheet open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

// ---------- Téléphone : liste dépliable ----------

function TeamList() {
  const o = useOrg();
  const t = useTeam();
  const [open, setOpen] = useState<string | null>(o.respoPoles[0] ?? o.poleMembers.find((pm) => pm.user_id === o.me?.id)?.pole_id ?? o.poles[0]?.id ?? null);
  const shownPoles = t.respoOnly ? t.scopePoles : t.poles;
  const [target, setTarget] = useState<null | { pole?: any; person?: any }>(null);

  const canConfideTo = (personId: string, poleId?: string) => o.isStaff || (!!poleId && o.respoPoles.includes(poleId));

  return (
    <PageBody>
      {t.respoOnly &&
        t.scopePoles.map((p) => {
          const st = t.poleStats(p.id);
          return (
            <section key={`sum-${p.id}`} className="flex flex-col gap-2">
              <SectionTitle>Missions du pôle {p.name}</SectionTitle>
              <p className="px-1 text-[13px] text-muted">
                {st.open} en cours{st.review > 0 ? `, ${st.review} à valider` : ""}
                {st.late > 0 ? `, ${st.late} en retard` : ""}
              </p>
              {st.roots.length === 0 ? (
                <p className="px-1 text-[14px] text-muted">Aucune mission de pôle en cours.</p>
              ) : (
                st.roots.map((m) => <MissionTree key={m.id} mission={m} />)
              )}
            </section>
          );
        })}

      {!t.respoOnly && t.bureau.length > 0 && (
        <Card className="flex items-center gap-2 px-4 py-3">
          <span className="flex-1 font-display text-[24px]">Le bureau</span>
          <span className="flex -space-x-2">
            {t.bureau.slice(0, 5).map((p: any) => (
              <span key={p.id} className="rounded-full ring-2 ring-white">
                <Avatar person={p} size={34} />
              </span>
            ))}
          </span>
        </Card>
      )}

      {shownPoles.length === 0 && <Empty>Aucun pôle pour l'instant.{o.isPresident ? " Crée tes pôles dans les réglages." : ""}</Empty>}
      {t.respoOnly && <SectionTitle>L'équipe</SectionTitle>}

      {shownPoles.map((p) => {
        const isOpenPole = open === p.id;
        return (
          <Card key={p.id} className="overflow-hidden">
            <button
              type="button"
              aria-expanded={isOpenPole}
              onClick={() => setOpen(isOpenPole ? null : p.id)}
              className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left"
            >
              <span aria-hidden="true" className="h-2 w-7 shrink-0 rounded-full" style={{ background: p.color }} />
              <span className="min-w-0 flex-1 truncate font-display text-[24px]">{p.name}</span>
              <span className="shrink-0 whitespace-nowrap text-[14px] text-muted">{p.people.length} pers.</span>
              <span className="shrink-0 text-[14px] font-bold underline decoration-brand decoration-2 underline-offset-4">{isOpenPole ? "Replier" : "Ouvrir"}</span>
            </button>
            <AnimatePresence initial={false}>
              {isOpenPole && (
                <motion.div initial={{ height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                  {p.people.length === 0 && <p className="border-t border-rule px-4 py-3 text-[14px] text-muted">Personne dans ce pôle.</p>}
                  {p.people.map((person: any) => {
                    const st = statusOf(o, person.id);
                    return (
                      <div key={person.id} className="flex items-center gap-3 border-t border-rule px-4 py-2.5">
                        <Avatar person={person} size={40} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-[16px] font-bold">
                            {personName(person)}
                            {person.poleRole === "respo" && <span className="font-medium text-muted">, respo</span>}
                          </span>
                          <span className={cn("block text-[14px]", st.cls)}>{st.text}</span>
                          <MiniWork work={t.workOf(person.id)} />
                        </span>
                        {canConfideTo(person.id, p.id) && (
                          <Button variant="secondary" onClick={() => setTarget({ person: { ...person, poleId: p.id } })} aria-label={`Confier une mission à ${personName(person)}`}>
                            Confier
                          </Button>
                        )}
                      </div>
                    );
                  })}
                  {o.isStaff && (
                    <div className="border-t border-rule px-4 py-3">
                      <Button variant="link" onClick={() => setTarget({ pole: p })}>
                        Confier une mission au pôle {p.name}
                      </Button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </Card>
        );
      })}

      {o.isStaff && t.withoutPole.length > 0 && (
        <Card className="overflow-hidden">
          <div className="px-4 py-3 text-[17px] font-bold">Sans pôle</div>
          {t.withoutPole.map((person: any) => {
            const st = statusOf(o, person.id);
            return (
              <div key={person.id} className="flex items-center gap-3 border-t border-rule px-4 py-2.5">
                <Avatar person={person} size={40} />
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-bold">{personName(person)}</span>
                  <span className={cn("block text-[14px]", st.cls)}>{st.text}</span>
                </span>
                <Button variant="secondary" onClick={() => setTarget({ person })}>
                  Confier
                </Button>
              </div>
            );
          })}
        </Card>
      )}

      {(o.isStaff || o.isRespo) && t.idle.length > 0 && (
        <Card className="flex flex-col gap-1 px-4 py-3.5">
          <h2 className="text-[17px] font-bold">{plural(t.idle.length, "personne sans mission", "personnes sans mission")} depuis un mois</h2>
          <p className="text-[15px] text-muted">
            {t.idle.slice(0, 5).map(personName).join(", ")}
            {t.idle.length > 5 ? ` et ${t.idle.length - 5} autres` : ""} {t.idle.length > 1 ? "sont disponibles" : "est disponible"}.
          </p>
        </Card>
      )}

      <ConfideSheet target={target} tray={t.tray} onClose={() => setTarget(null)} />
    </PageBody>
  );
}

/** Feuille « Confier » : choisir une mission déjà créée, ou en créer une. */
function ConfideSheet({ target, tray, onClose }: { target: null | { pole?: any; person?: any }; tray: any[]; onClose: () => void }) {
  const o = useOrg();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const name = target?.pole ? `au pôle ${target.pole.name}` : target?.person ? `à ${personName(target.person)}` : "";

  const choices = tray.filter((m) => {
    if (target?.pole) return !m.parent_id;
    if (!target?.person) return false;
    if (!m.parent_id) return o.isStaff;
    return o.poleMembers.some((pm) => pm.pole_id === m.pole_id && pm.user_id === target.person.id);
  });

  async function confide(m: any) {
    setBusy(true);
    const err = await assignMission(m.id, target?.pole ? { pole: target.pole.id } : { user: target!.person.id });
    setBusy(false);
    if (err) return toast(err, "error");
    await o.reload();
    toast(`Mission confiée ${name}`);
    onClose();
  }

  return (
    <>
      <Sheet open={!!target && !creating} onClose={onClose} title={`Confier ${name}`}>
        <div className="flex flex-col gap-3">
          {choices.length === 0 ? (
            <p className="text-[15px] text-muted">Aucune mission en attente de personne.</p>
          ) : (
            <div className="flex flex-col">
              <p className="pb-1 text-[13px] font-semibold text-muted">Missions à confier</p>
              {choices.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={busy}
                  onClick={() => confide(m)}
                  className="flex min-h-14 items-center gap-3 border-t border-rule px-1 text-left first:border-t-0 hover:bg-paper"
                >
                  <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: o.colorOf(m) }} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-bold">{m.title}</span>
                    <span className="block text-[13px] text-muted">{m.due_at ? `Pour ${shortDay(m.due_at)}` : "Pas d'échéance"}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {o.isStaff ? (
            <Button variant="secondary" onClick={() => setCreating(true)}>
              Créer une nouvelle mission {name}
            </Button>
          ) : (
            <p className="text-[13px] text-muted">Pour une nouvelle tâche, ajoute une sous-mission depuis une mission de ton pôle.</p>
          )}
        </div>
      </Sheet>
      <NewMissionSheet
        open={creating}
        onClose={() => {
          setCreating(false);
          onClose();
        }}
        preset={target?.pole ? { pole: target.pole.id } : target?.person ? { user: target.person.id } : undefined}
      />
    </>
  );
}

// ---------- Ordinateur : organigramme avec glisser-déposer ----------

type DragData = { missionId: string; from: string | null };

function OrgChart({ onCreate }: { onCreate: () => void }) {
  const o = useOrg();
  const t = useTeam();
  const toast = useToast();
  const [openPole, setOpenPole] = useState<string | null>(o.respoPoles[0] ?? o.poles[0]?.id ?? null);
  const [mode, setMode] = useState<"arbre" | "tout">("arbre");
  const [active, setActive] = useState<DragData | null>(null);
  const [assigning, setAssigning] = useState<any>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor)
  );

  const activeMission = active ? o.missionById[active.missionId] : null;

  function allowed(data: DragData | null, target: string) {
    if (!data) return false;
    const m = o.missionById[data.missionId];
    if (!m || !o.canManage(m)) return false;
    const [kind, id] = target.split(":");
    if (kind === "pole") return o.isStaff && !m.parent_id;
    if (kind === "user") {
      if (id === data.from) return false;
      if (!m.parent_id && o.isStaff) return true;
      if (!m.parent_id && !(m.pole_id && o.respoPoles.includes(m.pole_id) && m.target_type === "person")) return false;
      return o.poleMembers.some((pm) => pm.pole_id === m.pole_id && pm.user_id === id);
    }
    return false;
  }

  async function onDragEnd(e: any) {
    const data = active;
    setActive(null);
    const target = e.over?.id as string | undefined;
    if (!data || !target || !allowed(data, target)) return;
    const [kind, id] = target.split(":");
    const label = kind === "pole" ? `au pôle ${o.poles.find((p) => p.id === id)?.name ?? ""}` : `à ${personName(o.profileById[id])}`;
    const err = kind === "pole" ? await assignMission(data.missionId, { pole: id }) : data.from ? await reassignMission(data.missionId, id) : await assignMission(data.missionId, { user: id });
    if (err) return toast(err, "error");
    await o.reload();
    toast(data.from ? `Mission réattribuée ${label}` : `Mission confiée ${label}`);
  }

  const visiblePoles = [...t.scopePoles, ...(o.isStaff && t.withoutPole.length ? [{ id: "__sans", name: "Sans pôle", color: "#56607A", people: t.withoutPole.map((p: any) => ({ ...p, poleRole: "membre" })) }] : [])];
  const open = visiblePoles.find((p) => p.id === openPole) ?? null;
  // Un respo voit directement son pôle en entier ; le bureau choisit entre l'arbre et la vue d'ensemble.
  const showAll = t.respoOnly || mode === "tout";

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={(e: any) => setActive(e.active.data.current as DragData)}
      onDragCancel={() => setActive(null)}
      onDragEnd={onDragEnd}
    >
      <div className="flex items-start gap-6 px-8">
        {(o.isStaff || o.isRespo) && (
          <aside aria-label="Missions à confier" className="sticky top-6 flex w-[264px] shrink-0 flex-col gap-3 rounded-md bg-ink p-4 text-white">
            <h2 className="font-display text-[24px]">À confier</h2>
            {(o.isStaff || o.isRespo) && (
              <Button variant="onInk" onClick={onCreate}>
                Nouvelle mission
              </Button>
            )}
            {t.tray.length === 0 && (
              <p className="text-[14px] text-ink-muted">
                {t.respoOnly ? "Tout est confié. Crée une mission pour ton pôle, ou découpe une mission du pôle." : "Tout est confié. Les nouvelles missions apparaîtront ici."}
              </p>
            )}
            <AnimatePresence initial={false}>
              {t.tray.map((m) => (
                <motion.div key={m.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.18 }}>
                  <TrayCard mission={m} dragging={active?.missionId === m.id} />
                </motion.div>
              ))}
            </AnimatePresence>
            <p className="pt-1 text-[13px] leading-relaxed text-ink-muted">
              {t.respoOnly
                ? t.tray.length > 0
                  ? "Glisse une mission sur quelqu'un de ton pôle pour la lui confier."
                  : ""
                : "Déposée sur un pôle, la mission arrive chez ses respos. Déposée sur une personne, elle lui arrive directement."}
            </p>
            {t.respoOnly &&
              t.scopePoles.map((p) =>
                t.poleStats(p.id).roots.length > 0 ? (
                  <div key={p.id} className="flex flex-col gap-2 border-t border-ink-line pt-3">
                    <p className="text-[13px] font-semibold text-ink-muted">Missions du pôle {p.name}</p>
                    {t.poleStats(p.id).roots.map((m) => {
                      const ch = o.childrenOf(m.id);
                      const done = ch.filter((c) => c.status === "valide").length;
                      return (
                        <Link key={m.id} href={`/org/${o.org.id}/mission/${m.id}`} className="flex flex-col gap-1.5 rounded-md bg-ink-2 px-3 py-2.5 hover:bg-[#33437A]">
                          <span className="text-[14px] font-bold leading-tight">{m.title}</span>
                          <span className="flex items-center gap-2">
                            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-line">
                              <span className="block h-full rounded-full bg-brand" style={{ width: `${ch.length ? (done / ch.length) * 100 : 0}%` }} />
                            </span>
                            <span className="text-[12px] text-ink-muted">{ch.length ? `${done}/${ch.length}` : "À découper"}</span>
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                ) : null
              )}
          </aside>
        )}

        <div className="flex min-w-0 flex-1 flex-col items-center gap-0">
          {o.isStaff && visiblePoles.length > 1 && (
            <div className="mb-4 self-stretch">
              <Segmented
                label="Vue"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "arbre", label: "Par pôle" },
                  { value: "tout", label: "Tout voir : qui fait quoi" },
                ]}
              />
            </div>
          )}
          {showAll ? (
            <div className="flex w-full flex-col gap-5">
              {visiblePoles.length === 0 && <Empty>Aucun pôle pour l'instant.</Empty>}
              {visiblePoles.map((p) => (
                <PoleSection key={p.id} pole={p} active={active} allowed={allowed} onReassign={setAssigning} />
              ))}
            </div>
          ) : (
            <>
          {t.bureau.length > 0 && (
            <Card className="flex items-center gap-3 px-5 py-2.5">
              <span className="pr-1 font-display text-[26px]">Le bureau</span>
              {t.bureau.slice(0, 6).map((p: any) => (
                <span key={p.id} title={personName(p)}>
                  <Avatar person={p} size={40} />
                </span>
              ))}
            </Card>
          )}
          {visiblePoles.length > 0 && (
            <>
              <div aria-hidden="true" className="h-5 w-0.5 bg-ink" />
            </>
          )}
          <div className="grid w-full gap-5" style={{ gridTemplateColumns: `repeat(${Math.max(1, visiblePoles.length)}, minmax(0, 1fr))` }}>
            {visiblePoles.map((p, i) => (
              <div key={p.id} className="flex flex-col items-center">
                {/* Trait horizontal calculé par colonne : il rejoint toujours le centre de chaque pôle, quel que soit l'écart entre colonnes. */}
                <div aria-hidden="true" className="relative h-4 w-full">
                  {visiblePoles.length > 1 && (
                    <span
                      className="absolute top-0 h-0.5 bg-ink"
                      style={{ left: i === 0 ? "50%" : "-10px", right: i === visiblePoles.length - 1 ? "50%" : "-10px" }}
                    />
                  )}
                  <span className="absolute left-1/2 top-0 h-full w-0.5 -translate-x-1/2 bg-ink" />
                </div>
                <PoleHeader pole={p} open={openPole === p.id} onToggle={() => setOpenPole(openPole === p.id ? null : p.id)} active={active} allowed={allowed} />
                <div aria-hidden="true" className={cn("h-4 w-0.5", openPole === p.id ? "bg-ink" : "bg-transparent")} />
              </div>
            ))}
          </div>

          {visiblePoles.length === 0 && <Empty>Aucun pôle pour l'instant.{o.isPresident ? " Crée tes pôles dans les réglages." : ""}</Empty>}

          <AnimatePresence mode="wait">
            {open && (
              <motion.section
                key={open.id}
                aria-label={`Pôle ${open.name}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.18 }}
                className="w-full overflow-x-auto rounded-md bg-white p-4 shadow-card"
              >
                {open.people.length === 0 ? (
                  <p className="p-2 text-[15px] text-muted">Personne dans ce pôle.</p>
                ) : (
                  <div className="grid gap-3.5" style={{ gridTemplateColumns: `repeat(${Math.min(open.people.length, 4)}, minmax(220px, 1fr))` }}>
                    {open.people.map((person: any) => (
                      <PersonColumn key={person.id} person={person} work={t.workOf(person.id)} active={active} allowed={allowed} onReassign={setAssigning} />
                    ))}
                  </div>
                )}
              </motion.section>
            )}
          </AnimatePresence>

            </>
          )}
          {(o.isStaff || o.isRespo) && t.idle.length > 0 && (
            <p className="mt-4 self-start text-[15px] text-muted">
              <strong className="text-ink">{plural(t.idle.length, "personne sans mission", "personnes sans mission")} depuis un mois :</strong>{" "}
              {t.idle.slice(0, 8).map(personName).join(", ")}
              {t.idle.length > 8 ? "…" : "."}
            </p>
          )}
        </div>
      </div>

      <DragOverlay dropAnimation={{ duration: 180, easing: "ease-out" }}>
        {activeMission ? (
          <div className="w-[240px] rotate-[-2deg] rounded-md bg-white px-3.5 py-3 text-ink shadow-lift ring-2 ring-brand">
            <strong className="block text-[16px] font-bold">{activeMission.title}</strong>
            <span className="text-[14px] text-muted">{activeMission.due_at ? `Pour ${shortDay(activeMission.due_at)}` : "Pas d'échéance"}</span>
          </div>
        ) : null}
      </DragOverlay>
      <AssignSheet mission={assigning} onClose={() => setAssigning(null)} />
    </DndContext>
  );
}

function TrayCard({ mission, dragging }: { mission: any; dragging: boolean }) {
  const o = useOrg();
  const { attributes, listeners, setNodeRef } = useDraggable({ id: `tray:${mission.id}`, data: { missionId: mission.id, from: null } });
  const parent = mission.parent_id ? o.missionById[mission.parent_id] : null;
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      aria-label={`${mission.title}. Glisser pour confier.`}
      className={cn("cursor-grab touch-none rounded-md bg-white px-3 py-2.5 text-ink active:cursor-grabbing", dragging && "opacity-40")}
    >
      <span className="flex items-center gap-2">
        <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: o.colorOf(mission) }} />
        <strong className="text-[15px] font-bold leading-tight">{mission.title}</strong>
      </span>
      <span className="mt-0.5 block text-[13px] text-muted">
        {parent ? `${parent.title} · ` : ""}
        {mission.due_at ? `Pour ${shortDay(mission.due_at)}` : "Pas d'échéance"}
      </span>
    </div>
  );
}

function PoleHeader({
  pole,
  open,
  onToggle,
  active,
  allowed,
}: {
  pole: any;
  open: boolean;
  onToggle: () => void;
  active: DragData | null;
  allowed: (d: DragData | null, target: string) => boolean;
}) {
  const ok = pole.id !== "__sans" && allowed(active, `pole:${pole.id}`);
  const { setNodeRef, isOver } = useDroppable({ id: `pole:${pole.id}`, disabled: !ok });
  return (
    <button
      ref={setNodeRef}
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className={cn(
        "flex w-full min-w-0 flex-col gap-2 rounded-md bg-white px-4 pb-3.5 pt-3 text-left shadow-card transition-all",
        open && "outline outline-2 outline-ink",
        ok && "outline-dashed outline-2 outline-accent",
        ok && isOver && "bg-accent-soft outline-solid"
      )}
    >
      <span aria-hidden="true" className="h-2 rounded-full" style={{ background: pole.color }} />
      <span className="block truncate font-display text-[22px] leading-tight" title={pole.name}>{pole.name}</span>
      <span className="flex items-center justify-between gap-2 text-[14px]">
        <span className="truncate text-muted">{pole.people.length} pers.</span>
        <span className={cn("shrink-0 font-bold underline decoration-2 underline-offset-4", ok ? "decoration-accent" : "decoration-brand")}>{ok ? "Déposer" : open ? "Replier" : "Ouvrir"}</span>
      </span>
    </button>
  );
}

function PersonColumn({
  person,
  work,
  active,
  allowed,
  onReassign,
}: {
  person: any;
  work: any[];
  active: DragData | null;
  allowed: (d: DragData | null, target: string) => boolean;
  onReassign: (m: any) => void;
}) {
  const o = useOrg();
  const ok = allowed(active, `user:${person.id}`);
  const { setNodeRef, isOver } = useDroppable({ id: `user:${person.id}`, disabled: !ok });
  const st = statusOf(o, person.id);
  const doneCount = useTeam().doneOf(person.id);
  return (
    <div ref={setNodeRef} className={cn("flex flex-col gap-2.5 rounded-md p-3 transition-colors", ok && isOver ? "bg-accent-soft" : "bg-paper")}>
      <div className="flex items-center gap-2.5">
        <Avatar person={person} size={44} />
        <span className="min-w-0">
          <span className="block truncate text-[16px] font-bold">
            {personName(person)}
            {person.poleRole === "respo" && <span className="font-medium text-muted">, respo</span>}
          </span>
          <span className={cn("block text-[14px]", st.cls)}>{st.text}</span>
          {doneCount > 0 && <span className="block text-[13px] text-done">{plural(doneCount, "terminée ce mois", "terminées ce mois")}</span>}
        </span>
      </div>
      <AnimatePresence initial={false}>
        {work.map((m) => (
          <motion.div key={m.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
            <WorkCard mission={m} personId={person.id} dragging={active?.missionId === m.id} onReassign={onReassign} />
          </motion.div>
        ))}
      </AnimatePresence>
      <div
        className={cn(
          "flex min-h-11 items-center justify-center rounded-md border-2 border-dashed text-[14px] font-semibold transition-colors",
          ok ? (isOver ? "border-accent bg-white text-ink" : "border-accent text-ink") : "border-[#A9B3C6] text-muted"
        )}
      >
        {ok ? "Déposer ici" : "Déposer une mission"}
      </div>
    </div>
  );
}

function WorkCard({ mission, personId, dragging, onReassign }: { mission: any; personId: string; dragging: boolean; onReassign: (m: any) => void }) {
  const o = useOrg();
  const movable = o.canManage(mission) && ["a_faire", "en_cours", "a_revoir"].includes(mission.status);
  const { attributes, listeners, setNodeRef } = useDraggable({
    id: `card:${mission.id}:${personId}`,
    data: { missionId: mission.id, from: personId },
    disabled: !movable,
  });
  const late = isLate(mission);
  return (
    <div
      ref={setNodeRef}
      {...(movable ? attributes : {})}
      {...(movable ? listeners : {})}
      className={cn("flex flex-col gap-1.5 rounded-md bg-white px-3 py-2.5 shadow-[0_1px_0_#C9D0DD]", movable && "cursor-grab touch-none", dragging && "opacity-40")}
    >
      <a href={`/org/${o.org.id}/mission/${mission.id}`} className="text-[15px] font-bold leading-tight hover:underline" onPointerDown={(e: any) => e.stopPropagation()}>
        {mission.title}
      </a>
      {mission.is_collab && (
        <span className="flex items-center gap-1.5 text-[12px] font-semibold text-muted">
          <Icon name="chat" size={13} /> Collaborative · {o.assigneesOf(mission.id).length} pers.
          <UnreadBadge missionId={mission.id} />
        </span>
      )}
      <Route color={o.colorOf(mission)} from={o.assignedAt(mission.id, personId)} mission={mission} />
      <span className="flex items-center justify-between gap-2">
        <span className={cn("text-[13px]", late ? "font-bold text-late" : "text-muted")}>{dueText(mission)}</span>
        {movable && (
          <button
            type="button"
            onPointerDown={(e: any) => e.stopPropagation()}
            onClick={() => onReassign(mission)}
            className="text-[13px] font-semibold text-muted underline decoration-brand decoration-2 underline-offset-4 hover:text-ink"
          >
            Réattribuer
          </button>
        )}
      </span>
    </div>
  );
}


/** Un pôle en entier : en-tête avec ses chiffres, puis une colonne par personne avec ce qu'elle fait. */
function PoleSection({
  pole,
  active,
  allowed,
  onReassign,
}: {
  pole: any;
  active: DragData | null;
  allowed: (d: DragData | null, target: string) => boolean;
  onReassign: (m: any) => void;
}) {
  const t = useTeam();
  const ok = pole.id !== "__sans" && allowed(active, `pole:${pole.id}`);
  const { setNodeRef, isOver } = useDroppable({ id: `pole:${pole.id}`, disabled: !ok });
  const st = pole.id === "__sans" ? null : t.poleStats(pole.id);
  return (
    <section aria-label={`Pôle ${pole.name}`} className="overflow-hidden rounded-md bg-white shadow-card">
      <div
        ref={setNodeRef}
        className={cn(
          "flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule px-5 py-3.5 transition-colors",
          ok && "outline-dashed outline-2 -outline-offset-4 outline-accent",
          ok && isOver && "bg-accent-soft"
        )}
      >
        <span aria-hidden="true" className="h-8 w-2 rounded-full" style={{ background: pole.color }} />
        <h2 className="font-display text-[26px] leading-none">{pole.name}</h2>
        <span className="text-[14px] text-muted">{plural(pole.people.length, "personne", "personnes")}</span>
        {st && (
          <span className="ml-auto flex flex-wrap gap-2 text-[13px] font-bold">
            {st.open > 0 && <span className="rounded-full bg-run-soft px-2.5 py-1 text-run">{st.open} en cours</span>}
            {st.review > 0 && <span className="rounded-full bg-wait-soft px-2.5 py-1 text-wait">{st.review} à valider</span>}
            {st.late > 0 && <span className="rounded-full bg-late-soft px-2.5 py-1 text-late">{st.late} en retard</span>}
            {ok && <span className="rounded-full bg-accent-soft px-2.5 py-1 text-ink">Déposer ici pour confier au pôle</span>}
          </span>
        )}
      </div>
      {pole.people.length === 0 ? (
        <p className="px-5 py-4 text-[15px] text-muted">Personne dans ce pôle.</p>
      ) : (
        <div className="grid gap-3.5 p-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(230px, 1fr))" }}>
          {pole.people.map((person: any) => (
            <PersonColumn key={person.id} person={person} work={t.workOf(person.id)} active={active} allowed={allowed} onReassign={onReassign} />
          ))}
        </div>
      )}
    </section>
  );
}

/** Sous le nom d'une personne (téléphone) : ce qu'elle fait en ce moment. */
function MiniWork({ work }: { work: any[] }) {
  const o = useOrg();
  if (work.length === 0) return null;
  return (
    <span className="mt-1.5 flex flex-col gap-1">
      {work.slice(0, 2).map((m) => (
        <Link key={m.id} href={`/org/${o.org.id}/mission/${m.id}`} className="flex min-w-0 items-center gap-2 text-[13px]">
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ background: o.colorOf(m) }} />
          <span className="truncate font-semibold">{m.title}</span>
          <span className={cn("shrink-0", isLate(m) ? "font-bold text-late" : "text-muted")}>{m.due_at ? shortDay(m.due_at) : ""}</span>
        </Link>
      ))}
      {work.length > 2 && <span className="pl-4 text-[12px] text-muted">et {work.length - 2} autre{work.length > 3 ? "s" : ""}</span>}
    </span>
  );
}
