"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOrg } from "@/lib/org-context";
import { personName, ROLE_LABEL } from "@/lib/format";
import { Avatar, Button, DueBadge, ErrorBox, Field, Modal, StatusBadge, cardClass, inputClass } from "@/components/ui";

export function MissionCard({
  mission,
  draggable = false,
  onAssign,
  compact = false,
}: {
  mission: any;
  draggable?: boolean;
  onAssign?: (m: any) => void;
  compact?: boolean;
}) {
  const { org, poles, assigneesOf, missions } = useOrg();
  const pole = poles.find((p) => p.id === mission.pole_id);
  const people = assigneesOf(mission.id);
  const subs = missions.filter((m) => m.parent_id === mission.id);
  const doneSubs = subs.filter((m) => m.status === "valide").length;
  const parent = mission.parent_id ? missions.find((m) => m.id === mission.parent_id) : null;

  return (
    <div
      draggable={draggable}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", mission.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      className={`${cardClass} flex flex-col gap-2 p-3 ${draggable ? "cursor-grab active:cursor-grabbing" : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <Link href={`/org/${org.id}/mission/${mission.id}`} className="font-medium leading-snug hover:underline">
          {mission.priority === "haute" && <span title="Priorité haute">🔥 </span>}
          {mission.title}
        </Link>
        <StatusBadge status={mission.status} />
      </div>
      {parent && !compact && <p className="text-xs text-slate-500">↳ {parent.title}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <DueBadge mission={mission} />
        {mission.target_type === "pole" && pole && (
          <span className="rounded-full px-2 py-0.5 text-xs font-medium text-white" style={{ background: pole.color }}>
            {pole.name}
          </span>
        )}
        {subs.length > 0 && (
          <span className="text-xs text-slate-500">
            {doneSubs}/{subs.length} sous-missions
          </span>
        )}
      </div>
      {subs.length > 0 && (
        <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
          <div className="h-full bg-emerald-500 transition-all" style={{ width: `${(doneSubs / subs.length) * 100}%` }} />
        </div>
      )}
      <div className="flex items-center justify-between">
        <div className="flex -space-x-2">
          {people.slice(0, 5).map((p) => (
            <span key={p.id} className="rounded-full ring-2 ring-white dark:ring-slate-900">
              <Avatar person={p} size={24} />
            </span>
          ))}
          {people.length === 0 && <span className="text-xs text-slate-400">Personne assignée</span>}
        </div>
        {onAssign && (
          <button
            onClick={() => onAssign(mission)}
            className="rounded-lg px-2 py-1 text-xs font-medium text-indigo-600 hover:bg-indigo-50 dark:text-indigo-400 dark:hover:bg-indigo-950"
          >
            Attribuer →
          </button>
        )}
      </div>
    </div>
  );
}

/** Cibles possibles pour une mission selon les droits de l'utilisateur. */
export function useTargets(mission: any) {
  const { isStaff, poles, members, poleMembers, respoPoles } = useOrg();
  return useMemo(() => {
    if (!mission) return { poles: [] as any[], people: [] as any[] };
    const isRoot = !mission.parent_id;
    // Sous-mission (ou mission de pôle gérée par un respo) : membres du pôle.
    if (mission.pole_id && (!isRoot || !isStaff)) {
      const people = poleMembers
        .filter((pm) => pm.pole_id === mission.pole_id)
        .map((pm) => ({ ...pm.profiles, poleRole: pm.role }))
        .filter((p) => p.id);
      return { poles: [], people: isRoot ? [] : people };
    }
    if (isStaff) {
      return {
        poles: isRoot ? poles : [],
        people: members.map((m) => ({ ...m.profiles, orgRole: m.role })).filter((p) => p.id),
      };
    }
    if (!isRoot && respoPoles.includes(mission.pole_id)) {
      return {
        poles: [],
        people: poleMembers.filter((pm) => pm.pole_id === mission.pole_id).map((pm) => pm.profiles),
      };
    }
    return { poles: [], people: [] };
  }, [mission, isStaff, poles, members, poleMembers, respoPoles]);
}

export async function assignMission(missionId: string, target: { pole?: string; user?: string }) {
  const supabase = createClient();
  const { error } = await supabase.rpc("assign_mission", {
    p_mission: missionId,
    p_pole: target.pole ?? null,
    p_user: target.user ?? null,
  });
  return error?.message ?? null;
}

export function AssignModal({ mission, onClose }: { mission: any | null; onClose: () => void }) {
  const { reload } = useOrg();
  const targets = useTargets(mission);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");

  async function go(target: { pole?: string; user?: string }) {
    if (!mission) return;
    setBusy(true);
    setError(null);
    const err = await assignMission(mission.id, target);
    setBusy(false);
    if (err) return setError(err);
    await reload();
    onClose();
  }

  const people = targets.people.filter((p: any) => personName(p).toLowerCase().includes(q.toLowerCase()));

  return (
    <Modal open={!!mission} onClose={onClose} title={`Attribuer « ${mission?.title ?? ""} »`}>
      <div className="flex flex-col gap-4">
        {targets.poles.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">À un pôle (ses respos la reçoivent)</p>
            <div className="flex flex-wrap gap-2">
              {targets.poles.map((p) => (
                <button
                  key={p.id}
                  disabled={busy}
                  onClick={() => go({ pole: p.id })}
                  className="rounded-full px-3 py-1.5 text-sm font-medium text-white active:scale-95"
                  style={{ background: p.color }}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        )}
        {targets.people.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">À une personne</p>
            {targets.people.length > 6 && (
              <input className={`${inputClass} mb-2`} placeholder="Rechercher…" value={q} onChange={(e) => setQ(e.target.value)} />
            )}
            <div className="flex flex-col gap-1">
              {people.map((p: any) => (
                <button
                  key={p.id}
                  disabled={busy}
                  onClick={() => go({ user: p.id })}
                  className="flex items-center gap-3 rounded-xl p-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Avatar person={p} size={32} />
                  <span className="flex-1 text-sm font-medium">{personName(p)}</span>
                  {(p.poleRole === "respo" || p.orgRole) && (
                    <span className="text-xs text-slate-500">{ROLE_LABEL[p.poleRole === "respo" ? "respo" : p.orgRole]}</span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
        {targets.poles.length === 0 && targets.people.length === 0 && (
          <p className="text-sm text-slate-500">
            Aucune cible possible. Pour une mission de pôle, ouvre-la et découpe-la en sous-missions.
          </p>
        )}
        <ErrorBox error={error} />
      </div>
    </Modal>
  );
}

export function NewMissionModal({
  open,
  onClose,
  parent,
}: {
  open: boolean;
  onClose: () => void;
  parent?: any;
}) {
  const { org, reload, poles, poleMembers, members, isStaff } = useOrg();
  const supabase = useMemo(() => createClient(), []);
  const [title, setTitle] = useState("");
  const [context, setContext] = useState("");
  const [expected, setExpected] = useState("");
  const [url, setUrl] = useState("");
  const [due, setDue] = useState("");
  const [priority, setPriority] = useState("normale");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const isSub = !!parent;
  const peopleOptions = isSub
    ? poleMembers.filter((pm) => pm.pole_id === parent.pole_id).map((pm) => pm.profiles).filter(Boolean)
    : members.map((m) => m.profiles).filter(Boolean);

  function reset() {
    setTitle("");
    setContext("");
    setExpected("");
    setUrl("");
    setDue("");
    setPriority("normale");
    setTarget("");
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError("Donne un titre à la mission.");
    setBusy(true);
    setError(null);
    const { data, error } = await supabase
      .from("missions")
      .insert({
        org_id: org.id,
        parent_id: parent?.id ?? null,
        title: title.trim(),
        context: context.trim() || null,
        expected: expected.trim() || null,
        deliverable_url: url.trim() || (parent?.deliverable_url ?? null),
        due_at: due ? new Date(due).toISOString() : parent?.due_at ?? null,
        priority,
        target_type: "person",
      })
      .select()
      .single();
    if (error || !data) {
      setBusy(false);
      return setError(error?.message ?? "Création impossible");
    }
    if (target) {
      const [kind, id] = target.split(":");
      const err = await assignMission(data.id, kind === "pole" ? { pole: id } : { user: id });
      if (err) {
        setBusy(false);
        await reload();
        return setError(`Mission créée, mais attribution impossible : ${err}`);
      }
    }
    setBusy(false);
    await reload();
    reset();
    onClose();
  }

  return (
    <Modal open={open} onClose={onClose} title={isSub ? `Sous-mission de « ${parent.title} »` : "Nouvelle mission"}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <Field label="Titre *">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Faire le logo du gala" autoFocus />
        </Field>
        <Field label="Contexte (ce qu'on vous donne)">
          <textarea className={inputClass} rows={3} value={context} onChange={(e) => setContext(e.target.value)} />
        </Field>
        <Field label="Livrable attendu (ce qu'on attend en retour)">
          <textarea className={inputClass} rows={2} value={expected} onChange={(e) => setExpected(e.target.value)} />
        </Field>
        <Field label="Où déposer le résultat (lien Drive)">
          <input className={inputClass} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={parent?.deliverable_url || "https://drive.google.com/…"} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Échéance">
            <input type="datetime-local" className={inputClass} value={due} onChange={(e) => setDue(e.target.value)} />
          </Field>
          <Field label="Priorité">
            <select className={inputClass} value={priority} onChange={(e) => setPriority(e.target.value)}>
              <option value="basse">Basse</option>
              <option value="normale">Normale</option>
              <option value="haute">Haute 🔥</option>
            </select>
          </Field>
        </div>
        <Field label="Attribuer tout de suite (facultatif)">
          <select className={inputClass} value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Plus tard (glisser-déposer)</option>
            {!isSub && isStaff && poles.length > 0 && (
              <optgroup label="Pôles">
                {poles.map((p) => (
                  <option key={p.id} value={`pole:${p.id}`}>
                    Pôle {p.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Personnes">
              {peopleOptions.map((p: any) => (
                <option key={p.id} value={`user:${p.id}`}>
                  {personName(p)}
                </option>
              ))}
            </optgroup>
          </select>
        </Field>
        <ErrorBox error={error} />
        <Button type="submit" disabled={busy} className="h-12">
          {busy ? "Création…" : isSub ? "Créer la sous-mission" : "Créer la mission"}
        </Button>
      </form>
    </Modal>
  );
}
