"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ResourcePicker } from "@/components/resources";
import { CollabFields, UnreadBadge } from "@/components/chat";
import { type Draft, saveDraft } from "@/lib/resources";
import { useOrg } from "@/lib/org-context";
import { useToast } from "@/components/providers";
import { Route } from "@/components/route";
import { Avatar, Button, Card, Chip, ErrorText, Field, Icon, LinkButton, Sheet, StatusChip, cn, inputClass } from "@/components/ui";
import { daysLeft, dueText, isLate, longDay, personName, plural, shortDay, toLocalInput } from "@/lib/format";

// ---------- Actions ----------

export async function assignMission(missionId: string, target: { pole?: string; user?: string }) {
  const supabase = createClient();
  const { error } = await supabase.rpc("assign_mission", { p_mission: missionId, p_pole: target.pole ?? null, p_user: target.user ?? null });
  return error?.message ?? null;
}

export async function reassignMission(missionId: string, userId: string) {
  const supabase = createClient();
  const { error } = await supabase.rpc("reassign_mission", { p_mission: missionId, p_user: userId });
  return error?.message ?? null;
}

// ---------- Cartes ----------

/** Carte de liste : jours restants à gauche, titre, trajet, dates. */
export function MissionRow({ mission, userId, showPeople = false }: { mission: any; userId?: string; showPeople?: boolean }) {
  const o = useOrg();
  const from = o.assignedAt(mission.id, userId);
  const n = daysLeft(mission.due_at);
  const late = isLate(mission);
  const pole = o.poles.find((p) => p.id === mission.pole_id);
  const parent = mission.parent_id ? o.missionById[mission.parent_id] : null;
  const people = o.assigneesOf(mission.id);
  const children = o.childrenOf(mission.id);
  const showChip = ["rendu", "a_revoir", "valide"].includes(mission.status) || (children.length > 0 && !mission.parent_id);

  let big = "—";
  let small = "sans date";
  if (n !== null) {
    if (late) {
      big = String(Math.max(1, -n));
      small = -n <= 1 ? "j de retard" : "j de retard";
    } else if (n === 0) {
      big = "0";
      small = "aujourd'hui";
    } else {
      big = String(n);
      small = n > 1 ? "jours" : "jour";
    }
  }

  return (
    <Link href={`/org/${o.org.id}/mission/${mission.id}`} className="flex items-stretch rounded-md bg-white shadow-card transition-shadow hover:shadow-lift">
      <span className="flex w-[68px] shrink-0 flex-col items-center justify-center border-r-2 border-dashed border-rule leading-none">
        <span className={cn("font-display text-[32px]", late && "text-late")}>{big}</span>
        <span className={cn("mt-1 text-center text-[12px] font-semibold", late ? "text-late" : "text-muted")}>{small}</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-2 px-3.5 py-3">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-[17px] font-bold leading-tight">
              {mission.is_personal && <PersoBadge />}
              {mission.title}
              <UnreadBadge missionId={mission.id} className="ml-2 align-middle" />
            </span>
            {parent && <span className="mt-0.5 block truncate text-[13px] text-muted">Pour {parent.title}</span>}
            {!parent && mission.target_type === "pole" && pole && <span className="mt-0.5 block text-[13px] text-muted">Pôle {pole.name}</span>}
          </span>
          {showChip && <StatusChip mission={mission} children={children} />}
        </span>
        <Route color={o.colorOf(mission)} from={from} mission={mission} />
        <span className="flex items-center justify-between gap-2 text-[13px] text-muted">
          <span>Confiée {from ? shortDay(from) : ""}</span>
          {showPeople && people.length > 0 ? (
            <span className="flex -space-x-1.5">
              {people.slice(0, 4).map((p) => (
                <span key={p.id} className="rounded-full ring-2 ring-white">
                  <Avatar person={p} size={22} />
                </span>
              ))}
            </span>
          ) : (
            <span className="font-semibold text-ink">{mission.due_at ? shortDay(mission.due_at) : "Sans échéance"}</span>
          )}
        </span>
      </span>
    </Link>
  );
}

/** Mission en retard ou à revoir : en grand, avec une seule action. */
export function UrgentMissionCard({ mission }: { mission: any }) {
  const o = useOrg();
  const parent = mission.parent_id ? o.missionById[mission.parent_id] : null;
  const reviewer = parent ? "Ton respo" : o.profileById[mission.created_by] ? personName(o.profileById[mission.created_by]) : "Le bureau";
  const revoir = mission.status === "a_revoir";
  return (
    <div className={cn("flex flex-col gap-2.5 rounded-md bg-white p-4 pt-5", revoir ? "shadow-[inset_0_4px_0_#E8A33A,0_8px_24px_rgba(20,33,61,.07)]" : "shadow-[inset_0_4px_0_#D62839,0_8px_24px_rgba(20,33,61,.07)]")}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-[20px] font-bold leading-tight">{mission.title}</h2>
        <StatusChip mission={mission} />
      </div>
      <p className="text-[15px] text-muted">
        {revoir
          ? "Une correction a été demandée. Lis le commentaire avant de rendre à nouveau."
          : `À rendre depuis ${longDay(mission.due_at)}. ${reviewer} attend ton rendu.`}
      </p>
      <LinkButton href={`/org/${o.org.id}/mission/${mission.id}`} className="lg:self-start">{revoir ? "Voir la correction" : "Rendre la mission"}</LinkButton>
    </div>
  );
}

// ---------- Confier ou réattribuer ----------

export function useTargets(mission: any) {
  const o = useOrg();
  return useMemo(() => {
    if (!mission) return { poles: [] as any[], people: [] as any[] };
    const isRoot = !mission.parent_id;
    const polePeople = (poleId: string) =>
      o.poleMembers
        .filter((pm) => pm.pole_id === poleId && pm.profiles)
        .map((pm) => ({ ...pm.profiles, note: pm.role === "respo" ? "Respo" : "" }));
    if (!isRoot) return { poles: [], people: polePeople(mission.pole_id) };
    if (o.isStaff) {
      return {
        poles: o.poles,
        people: o.members
          .filter((m) => m.profiles)
          .map((m) => {
            const myPoles = o.poleMembers.filter((pm) => pm.user_id === m.user_id).map((pm) => o.poles.find((p) => p.id === pm.pole_id)?.name).filter(Boolean);
            return { ...m.profiles, note: myPoles.join(", ") || (m.role !== "membre" ? "Bureau" : "") };
          }),
      };
    }
    return { poles: [], people: [] };
  }, [mission, o.isStaff, o.poles, o.members, o.poleMembers]);
}

export function AssignSheet({ mission, onClose }: { mission: any | null; onClose: () => void }) {
  const o = useOrg();
  const toast = useToast();
  const targets = useTargets(mission);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const reassign = !!mission && o.assigneesOf(mission.id).length > 0 && !(mission.target_type === "pole" && !mission.parent_id && !o.isStaff);

  useEffect(() => {
    setError(null);
    setQ("");
  }, [mission?.id]);

  async function go(target: { pole?: string; user?: string }, label: string) {
    if (!mission) return;
    setBusy(true);
    setError(null);
    const err = target.user && reassign ? await reassignMission(mission.id, target.user) : await assignMission(mission.id, target);
    setBusy(false);
    if (err) return setError(err);
    await o.reload();
    toast(reassign ? `Mission réattribuée à ${label}` : `Mission confiée à ${label}`);
    onClose();
  }

  const people = targets.people.filter((p: any) => personName(p).toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <Sheet open={!!mission} onClose={onClose} title={`${reassign ? "Réattribuer" : "Confier"} « ${mission?.title ?? ""} »`}>
      <div className="flex flex-col gap-4">
        {targets.poles.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-[13px] font-semibold text-muted">À un pôle : ses respos la reçoivent et la découpent</p>
            <div className="flex flex-wrap gap-2">
              {targets.poles.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={busy}
                  onClick={() => go({ pole: p.id }, `pôle ${p.name}`)}
                  className="flex min-h-11 items-center gap-2 rounded-md border-2 border-ink bg-white px-3 text-[15px] font-bold hover:bg-paper"
                >
                  <span aria-hidden="true" className="h-2 w-6 rounded-full" style={{ background: p.color }} />
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {targets.people.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-[13px] font-semibold text-muted">À une personne</p>
            {targets.people.length > 7 && <input className={inputClass} placeholder="Chercher un nom" value={q} onChange={(e) => setQ(e.target.value)} />}
            <div className="flex flex-col">
              {people.map((p: any) => {
                const late = o.lateCountOf(p.id);
                const open = o.openCountOf(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    disabled={busy}
                    onClick={() => go({ user: p.id }, personName(p))}
                    className="flex min-h-14 items-center gap-3 border-t border-rule px-1 text-left first:border-t-0 hover:bg-paper"
                  >
                    <Avatar person={p} size={36} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-bold">{personName(p)}</span>
                      <span className={cn("block text-[13px]", late ? "font-semibold text-late" : "text-muted")}>
                        {late ? `${late} en retard` : open ? `${open} en cours` : "Disponible"}
                        {p.note ? ` · ${p.note}` : ""}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {targets.poles.length === 0 && targets.people.length === 0 && (
          <p className="text-[15px] text-muted">Pour une mission de pôle, ouvre-la et découpe-la en sous-missions.</p>
        )}
        <ErrorText error={error} />
      </div>
    </Sheet>
  );
}

// ---------- Créer une mission ou une sous-mission ----------

export function NewMissionSheet({
  open,
  onClose,
  parent,
  preset,
}: {
  open: boolean;
  onClose: () => void;
  parent?: any;
  preset?: { pole?: string; user?: string };
}) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [title, setTitle] = useState("");
  const [context, setContext] = useState("");
  const [expected, setExpected] = useState("");
  const [url, setUrl] = useState("");
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState("normale");
  const [target, setTarget] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [showResources, setShowResources] = useState(false);
  // Un respo (hors bureau) crée une mission rattachée à l'un de ses pôles.
  const respoMode = !parent && !o.isStaff && o.respoPoles.length > 0;
  const [pole, setPole] = useState<string>("");
  const [collab, setCollab] = useState(false);
  const [collabPeople, setCollabPeople] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isSub = !!parent;

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setContext("");
    setExpected("");
    setUrl("");
    setDue(parent?.due_at ? toLocalInput(parent.due_at) : "");
    setPriority("normale");
    setTarget(preset?.pole ? `pole:${preset.pole}` : preset?.user ? `user:${preset.user}` : "");
    setDrafts([]);
    setShowResources(false);
    setPole(o.respoPoles[0] ?? "");
    setCollab(false);
    setCollabPeople([]);
    setError(null);
  }, [open, parent?.id, parent?.due_at, preset?.pole, preset?.user]);

  const people = isSub
    ? o.poleMembers.filter((pm) => pm.pole_id === parent.pole_id).map((pm) => pm.profiles).filter(Boolean)
    : respoMode
    ? o.poleMembers.filter((pm) => pm.pole_id === pole).map((pm) => pm.profiles).filter(Boolean)
    : o.members.map((m) => m.profiles).filter(Boolean);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError("Donne un titre à la mission.");
    if (collab && collabPeople.length === 0) return setError("Choisis au moins une personne qui participe.");
    setBusy(true);
    setError(null);
    const { data, error } = await supabase
      .from("missions")
      .insert({
        org_id: o.org.id,
        parent_id: parent?.id ?? null,
        title: title.trim(),
        context: context.trim() || null,
        expected: expected.trim() || null,
        deliverable_url: url.trim() || parent?.deliverable_url || null,
        due_at: due ? new Date(due).toISOString() : null,
        priority,
        target_type: "person",
        ...(respoMode ? { pole_id: pole } : {}),
        ...(collab ? { is_collab: true } : {}),
      })
      .select()
      .single();
    if (error || !data) {
      setBusy(false);
      return setError(error?.message ?? "La mission n'a pas pu être créée.");
    }
    // Ressources : envoyées avant de confier la mission, pour qu'elles soient là dès la notification.
    const resourceErrors: string[] = [];
    for (const d of drafts) {
      const err = await saveDraft(supabase, data.id, d);
      if (err) resourceErrors.push(err);
    }
    if (resourceErrors.length) toast(`Mission créée, mais certaines ressources n'ont pas été ajoutées : ${resourceErrors.join(" · ")}`, "error");
    let label = "";
    if (collab) {
      // Tâche collaborative : chaque participant reçoit la mission.
      const errs: string[] = [];
      for (const id of collabPeople) {
        const err = await assignMission(data.id, { user: id });
        if (err) errs.push(err);
      }
      if (errs.length) toast(`Certaines personnes n'ont pas pu être ajoutées : ${errs[0]}`, "error");
      label = ` et partagée avec ${collabPeople.length} personne${collabPeople.length > 1 ? "s" : ""}`;
    } else if (target) {
      const [kind, id] = target.split(":");
      const err = await assignMission(data.id, kind === "pole" ? { pole: id } : { user: id });
      if (err) {
        setBusy(false);
        await o.reload();
        return setError(`Mission créée, mais pas confiée : ${err}`);
      }
      label = kind === "pole" ? `au pôle ${o.poles.find((p) => p.id === id)?.name ?? ""}` : `à ${personName(o.profileById[id])}`;
    }
    setBusy(false);
    await o.reload();
    toast(label ? `Mission créée et confiée ${label}` : "Mission créée");
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title={isSub ? `Sous-mission de « ${parent.title} »` : "Nouvelle mission"}>
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <Field label="Titre">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Faire le logo du gala" />
        </Field>
        <Field label="Contexte : ce qu'on vous donne">
          <textarea className={cn(inputClass, "min-h-24 py-2.5")} value={context} onChange={(e) => setContext(e.target.value)} />
        </Field>
        <Field label="Livrable attendu : ce qu'on attend en retour">
          <textarea className={cn(inputClass, "min-h-20 py-2.5")} value={expected} onChange={(e) => setExpected(e.target.value)} />
        </Field>
        <Field label="Où déposer le résultat (lien du dossier)">
          <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={parent?.deliverable_url || "https://drive.google.com/…"} />
        </Field>
        {showResources || drafts.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold">Ressources : liens Drive, images, documents utiles</span>
            <ResourcePicker drafts={drafts} onChange={setDrafts} />
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowResources(true)}
            className="flex min-h-12 items-center gap-3 rounded-md border-2 border-dashed border-rule px-4 py-2 text-left hover:border-brand hover:bg-brand-soft"
          >
            <Icon name="clip" size={20} />
            <span className="flex flex-col">
              <span className="text-[15px] font-bold text-ink">Ajouter des ressources</span>
              <span className="text-[13px] text-muted">Liens Drive, images, PDF, Excel…</span>
            </span>
          </button>
        )}
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <Field label="Échéance">
            <input type="datetime-local" className={inputClass} value={due} onChange={(e) => setDue(e.target.value)} />
          </Field>
          <Field label="Priorité">
            <select className={inputClass} value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="basse">Basse</option>
              <option value="normale">Normale</option>
              <option value="haute">Haute</option>
            </select>
          </Field>
        </div>
        {respoMode && o.respoPoles.length > 1 && (
          <Field label="Pour quel pôle">
            <select
              className={inputClass}
              value={pole}
              onChange={(e) => {
                setPole(e.target.value);
                setTarget("");
              }}
            >
              {o.poles
                .filter((p: any) => o.respoPoles.includes(p.id))
                .map((p: any) => (
                  <option key={p.id} value={p.id}>
                    Pôle {p.name}
                  </option>
                ))}
            </select>
          </Field>
        )}
        <CollabFields
          enabled={collab}
          onEnabled={setCollab}
          people={people.filter((p: any) => p.id !== o.me?.id).concat(people.some((p: any) => p.id === o.me?.id) ? [o.me] : [])}
          selected={collabPeople}
          onSelected={setCollabPeople}
        />
        {!collab && (
        <Field label={respoMode ? `Confier à quelqu'un du pôle ${o.poles.find((p: any) => p.id === pole)?.name ?? ""}` : "Confier à"}>
          <select className={inputClass} value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Plus tard</option>
            {!isSub && o.isStaff && o.poles.length > 0 && (
              <optgroup label="Pôles">
                {o.poles.map((p) => (
                  <option key={p.id} value={`pole:${p.id}`}>
                    Pôle {p.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Personnes">
              {people.map((p: any) => (
                <option key={p.id} value={`user:${p.id}`}>
                  {personName(p)}
                </option>
              ))}
            </optgroup>
          </select>
        </Field>
        )}
        <ErrorText error={error} />
        <Button type="submit" disabled={busy}>
          {busy ? "Création…" : isSub ? "Créer la sous-mission" : "Créer la mission"}
        </Button>
      </form>
    </Sheet>
  );
}

// ---------- Modifier une mission ----------

export function EditMissionSheet({ mission, open, onClose }: { mission: any; open: boolean; onClose: () => void }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [f, setF] = useState({ title: "", context: "", expected: "", url: "", due: "", priority: "normale" });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !mission) return;
    setF({
      title: mission.title ?? "",
      context: mission.context ?? "",
      expected: mission.expected ?? "",
      url: mission.deliverable_url ?? "",
      due: toLocalInput(mission.due_at),
      priority: mission.priority ?? "normale",
    });
    setError(null);
  }, [open, mission]);

  const set = (k: keyof typeof f) => (e: any) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f.title.trim()) return setError("Le titre ne peut pas être vide.");
    setBusy(true);
    const { error } = await supabase
      .from("missions")
      .update({
        title: f.title.trim(),
        context: f.context.trim() || null,
        expected: f.expected.trim() || null,
        deliverable_url: f.url.trim() || null,
        due_at: f.due ? new Date(f.due).toISOString() : null,
        priority: f.priority,
      })
      .eq("id", mission.id);
    setBusy(false);
    if (error) return setError(error.message);
    await o.reload();
    toast(toLocalInput(mission.due_at) !== f.due ? "Mission modifiée. Les personnes concernées sont prévenues." : "Mission modifiée");
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Modifier la mission">
      <form onSubmit={save} className="flex flex-col gap-3.5">
        <Field label="Titre">
          <input className={inputClass} value={f.title} onChange={set("title")} />
        </Field>
        <Field label="Contexte">
          <textarea className={cn(inputClass, "min-h-24 py-2.5")} value={f.context} onChange={set("context")} />
        </Field>
        <Field label="Livrable attendu">
          <textarea className={cn(inputClass, "min-h-20 py-2.5")} value={f.expected} onChange={set("expected")} />
        </Field>
        <Field label="Où déposer le résultat">
          <input className={inputClass} value={f.url} onChange={set("url")} />
        </Field>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <Field label="Échéance" hint="Si tu la changes, les personnes assignées sont prévenues.">
            <input type="datetime-local" className={inputClass} value={f.due} onChange={set("due")} />
          </Field>
          <Field label="Priorité">
            <select className={inputClass} value={f.priority} onChange={set("priority")}>
              <option value="basse">Basse</option>
              <option value="normale">Normale</option>
              <option value="haute">Haute</option>
            </select>
          </Field>
        </div>
        <ErrorText error={error} />
        <Button type="submit" disabled={busy}>
          {busy ? "Enregistrement…" : "Enregistrer les modifications"}
        </Button>
      </form>
    </Sheet>
  );
}

// ---------- Proposer un découpage (IA) ----------

type Suggestion = { keep: boolean; title: string; description: string; due: string };

export function AiSplitSheet({ mission, open, onClose }: { mission: any; open: boolean; onClose: () => void }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<Suggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setItems(null);
    setError(null);
    (async () => {
      const res = await fetch("/api/ai/split", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ missionId: mission.id }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return setError(json.error ?? "La proposition n'a pas pu être générée.");
      setItems(
        (json.suggestions ?? []).map((s: any) => ({
          keep: true,
          title: String(s.title ?? ""),
          description: String(s.description ?? ""),
          due: s.due ? String(s.due).slice(0, 10) : "",
        }))
      );
    })();
  }, [open, mission?.id]);

  const update = (i: number, patch: Partial<Suggestion>) => setItems((list) => (list ?? []).map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const kept = (items ?? []).filter((s) => s.keep && s.title.trim());

  async function create() {
    setBusy(true);
    setError(null);
    for (const s of kept) {
      const { error } = await supabase.from("missions").insert({
        org_id: o.org.id,
        parent_id: mission.id,
        title: s.title.trim(),
        context: s.description.trim() || null,
        due_at: s.due ? new Date(`${s.due}T18:00`).toISOString() : mission.due_at,
        deliverable_url: mission.deliverable_url,
        target_type: "person",
      });
      if (error) {
        setBusy(false);
        await o.reload();
        return setError(error.message);
      }
    }
    setBusy(false);
    await o.reload();
    toast(`${kept.length} sous-missions créées. Il reste à les confier.`);
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Proposition de découpage" wide>
      <div className="flex flex-col gap-4">
        {!items && !error && <p className="animate-pulse text-[15px] text-muted">Préparation de la proposition…</p>}
        <ErrorText error={error} />
        {items && (
          <>
            <p className="text-[14px] text-muted">Modifie, décoche ou complète avant de créer. Rien n'est créé sans ta confirmation.</p>
            <div className="flex flex-col gap-3">
              {items.map((s, i) => (
                <div key={i} className={cn("flex gap-3 rounded-md border border-rule p-3", !s.keep && "opacity-60")}>
                  <input
                    type="checkbox"
                    checked={s.keep}
                    onChange={(e) => update(i, { keep: e.target.checked })}
                    aria-label={`Garder ${s.title || "cette sous-mission"}`}
                    className="mt-3 h-5 w-5 shrink-0 accent-[#14213D]"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <input className={inputClass} value={s.title} onChange={(e) => update(i, { title: e.target.value })} aria-label="Titre" />
                    <textarea className={cn(inputClass, "min-h-16 py-2")} value={s.description} onChange={(e) => update(i, { description: e.target.value })} aria-label="Description" />
                    <input type="date" className={cn(inputClass, "sm:max-w-[200px]")} value={s.due} onChange={(e) => update(i, { due: e.target.value })} aria-label="Échéance" />
                  </div>
                </div>
              ))}
            </div>
            <Button onClick={create} disabled={busy || kept.length === 0}>
              {busy ? "Création…" : `Créer ${kept.length} sous-mission${kept.length > 1 ? "s" : ""}`}
            </Button>
          </>
        )}
      </div>
    </Sheet>
  );
}

export { Chip };


// ---------- Mission personnelle ----------

export function PersoBadge() {
  return <span className="mr-1.5 inline-flex -translate-y-px items-center rounded-full bg-brand-soft px-2 py-0.5 align-middle text-[12px] font-bold text-brand-ink">Perso</span>;
}

/** Lancer une mission de sa propre initiative : elle est à soi, sans validation par un tiers. */
export function PersonalMissionSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [title, setTitle] = useState("");
  const [context, setContext] = useState("");
  const [due, setDue] = useState("");
  const [pole, setPole] = useState("");
  const [collab, setCollab] = useState(false);
  const [collabPeople, setCollabPeople] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const myPoles = o.poles.filter((p) => o.poleMembers.some((pm) => pm.pole_id === p.id && pm.user_id === o.me?.id));

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setContext("");
    setDue("");
    setPole(myPoles.length === 1 ? myPoles[0].id : "");
    setCollab(false);
    setCollabPeople([]);
    setError(null);
  }, [open]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError("Donne un titre à ta mission.");
    if (collab && collabPeople.length === 0) return setError("Choisis au moins une personne avec qui la faire.");
    setBusy(true);
    setError(null);
    const { data: newId, error } = await supabase.rpc("create_personal_mission", {
      p_org: o.org.id,
      p_title: title.trim(),
      p_context: context.trim() || null,
      p_expected: null,
      p_due: due ? new Date(`${due}T18:00`).toISOString() : null,
      p_pole: pole || null,
    });
    if (!error && collab && newId) {
      await supabase.from("missions").update({ is_collab: true }).eq("id", newId);
      for (const id of collabPeople) await assignMission(newId as string, { user: id });
    }
    setBusy(false);
    if (error) return setError(error.message);
    await o.reload();
    toast(collab ? "Mission perso lancée, la discussion est ouverte." : "Mission perso lancée. Le bureau la verra dans le bilan.");
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Lancer une mission perso">
      <form onSubmit={submit} className="flex flex-col gap-3.5">
        <p className="text-[14px] text-muted">
          Une idée que tu prends en main toi-même : une recherche, des contacts à trouver, un outil à monter… Elle apparaît dans tes missions avec l'étiquette Perso,
          et le bureau voit tes initiatives dans le bilan.
        </p>
        <Field label="Ce que tu fais">
          <input className={inputClass} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="Trouver 20 contacts de partenaires tech" />
        </Field>
        <Field label="Pourquoi, et ce que tu vises (facultatif)">
          <textarea className={cn(inputClass, "min-h-24 py-2.5")} value={context} onChange={(e) => setContext(e.target.value)} />
        </Field>
        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <Field label="Pour quand (facultatif)">
            <input type="date" className={inputClass} value={due} onChange={(e) => setDue(e.target.value)} />
          </Field>
          {myPoles.length > 0 && (
            <Field label="Pôle concerné (facultatif)">
              <select className={inputClass} value={pole} onChange={(e) => setPole(e.target.value)}>
                <option value="">Aucun</option>
                {myPoles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </div>
        <CollabFields
          enabled={collab}
          onEnabled={setCollab}
          people={o.members.map((m: any) => m.profiles).filter((p: any) => p && p.id !== o.me?.id)}
          selected={collabPeople}
          onSelected={setCollabPeople}
        />
        <ErrorText error={error} />
        <Button type="submit" disabled={busy}>
          {busy ? "Création…" : "Lancer ma mission"}
        </Button>
      </form>
    </Sheet>
  );
}

// ---------- Arborescence : la mission principale et ses sous-missions ----------

/** Une mission principale, dépliable, avec ses sous-missions juste en dessous. */
export function MissionTree({ mission, defaultOpen = false }: { mission: any; defaultOpen?: boolean }) {
  const o = useOrg();
  const [open, setOpen] = useState(defaultOpen);
  const children = o.childrenOf(mission.id).sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
  const pole = o.poles.find((p) => p.id === mission.pole_id);
  const respos = o.assigneesOf(mission.id);
  const done = children.filter((c) => c.status === "valide").length;
  const toReview = children.filter((c) => c.status === "rendu").length;
  const late = children.filter(isLate).length;
  const pct = children.length ? Math.round((done / children.length) * 100) : 0;
  const isPoleRoot = mission.target_type === "pole";
  const sub = isPoleRoot
    ? `Pôle ${pole?.name ?? ""}${respos.length ? `, reçue par ${respos.map(personName).join(", ")}` : ""}`
    : respos.length
    ? `Confiée à ${respos.map(personName).join(", ")}`
    : "Pas encore confiée";

  return (
    <div className="overflow-hidden rounded-md bg-white shadow-card">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left hover:bg-paper/60">
        <span aria-hidden="true" className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: o.colorOf(mission) }} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[17px] font-bold leading-tight">
              {mission.is_personal && <PersoBadge />}
              {mission.title}
            </span>
            <StatusChip mission={mission} children={children} />
            <UnreadBadge missionId={mission.id} />
          </span>
          <span className="mt-0.5 block text-[13px] text-muted">
            {sub}
            {mission.due_at ? `, pour ${shortDay(mission.due_at)}` : ""}
          </span>
          {children.length > 0 && (
            <span className="mt-2.5 flex items-center gap-3">
              <span className="h-2 flex-1 overflow-hidden rounded-full bg-[#E3E7EF]">
                <span className="block h-full rounded-full bg-done transition-[width] duration-500" style={{ width: `${pct}%` }} />
              </span>
              <span className="shrink-0 text-[13px] font-semibold">
                {done}/{children.length} validée{done > 1 ? "s" : ""}
              </span>
            </span>
          )}
          {(toReview > 0 || late > 0) && (
            <span className="mt-1.5 flex flex-wrap gap-x-3 text-[13px] font-semibold">
              {toReview > 0 && <span className="text-wait">{plural(toReview, "rendu à valider", "rendus à valider")}</span>}
              {late > 0 && <span className="text-late">{plural(late, "en retard", "en retard")}</span>}
            </span>
          )}
        </span>
        <span aria-hidden="true" className={cn("mt-1 shrink-0 text-muted transition-transform", open && "rotate-180")}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </span>
      </button>
      {open && (
        <div className="border-t border-rule">
          {children.length === 0 ? (
            <p className="px-4 py-3 text-[14px] text-muted">
              {isPoleRoot ? "Pas encore découpée en sous-missions." : "Pas de sous-missions : c'est une mission confiée directement."}
            </p>
          ) : (
            <ul className="relative py-1">
              <span aria-hidden="true" className="absolute bottom-4 left-[21px] top-4 w-0.5 rounded-full bg-[#E3E7EF]" />
              {children.map((c) => {
                const who = o.assigneesOf(c.id)[0];
                const validator = c.validated_by ? o.profileById[c.validated_by] : null;
                return (
                  <li key={c.id}>
                    <Link href={`/org/${o.org.id}/mission/${c.id}`} className="relative flex items-center gap-3 py-2.5 pl-4 pr-4 hover:bg-paper/60">
                      <span
                        aria-hidden="true"
                        className={cn("relative z-10 h-3 w-3 shrink-0 rounded-full border-[3px] bg-white", c.status === "valide" ? "border-done bg-done" : c.status === "rendu" ? "border-wait" : isLate(c) ? "border-late" : "border-ink")}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-[15px] font-semibold">{c.title}</span>
                          <UnreadBadge missionId={c.id} />
                        </span>
                        <span className="block truncate text-[13px] text-muted">
                          {who ? personName(who) : "Personne"}
                          {c.status === "valide"
                            ? `, validée${validator ? ` par ${personName(validator)}` : ""}`
                            : c.status === "rendu"
                            ? ", rendue, à valider"
                            : c.due_at
                            ? `, ${dueText(c).toLowerCase()}`
                            : ""}
                        </span>
                      </span>
                      {who && <span className="hidden sm:block"><Avatar person={who} size={28} /></span>}
                      <StatusChip mission={c} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="flex flex-wrap gap-x-5 border-t border-rule px-4 py-2.5">
            <Link href={`/org/${o.org.id}/mission/${mission.id}`} className="min-h-11 content-center text-[14px] font-bold underline decoration-brand decoration-2 underline-offset-4">
              Ouvrir la mission
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
