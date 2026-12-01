"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOrg } from "@/lib/org-context";
import { formatDateTime, isLate, isOpen, personName } from "@/lib/format";
import { Avatar, Empty, cardClass } from "@/components/ui";

const ACTION_TEXT: Record<string, string> = {
  assign_pole: "a envoyé une mission au pôle",
  assign_user: "a attribué une mission",
  start: "a commencé",
  submit: "a rendu",
  review_valide: "a validé",
  review_a_revoir: "a demandé une correction sur",
  close: "a clôturé",
};

export default function Bilan() {
  const o = useOrg();
  const supabase = useMemo(() => createClient(), []);
  const [log, setLog] = useState<any[]>([]);

  useEffect(() => {
    if (!o.isStaff) return;
    supabase
      .from("activity_log")
      .select("*")
      .eq("org_id", o.org.id)
      .order("created_at", { ascending: false })
      .limit(40)
      .then(({ data }) => setLog(data ?? []));
  }, [o.isStaff, o.org.id, supabase, o.missions]);

  if (!o.isStaff) return <Empty>Le bilan est réservé au bureau.</Empty>;

  const monthAgo = Date.now() - 30 * 86400000;
  const missionById: Record<string, any> = {};
  for (const m of o.missions) missionById[m.id] = m;
  // Travail « réel » : sous-missions et missions directes (pas les missions de pôle elles-mêmes).
  const work = o.missions.filter((m) => !(m.target_type === "pole" && !m.parent_id));
  const open = work.filter((m) => isOpen(m.status));
  const late = work.filter(isLate);
  const toReview = work.filter((m) => m.status === "rendu");
  const doneMonth = work.filter((m) => m.status === "valide" && m.validated_at && new Date(m.validated_at).getTime() > monthAgo);

  const people = o.members
    .map((m) => {
      const mine = o.assignees.filter((a) => a.user_id === m.user_id).map((a) => missionById[a.mission_id]).filter(Boolean);
      const mineWork = mine.filter((x) => !(x.target_type === "pole" && !x.parent_id));
      const recent = mineWork.filter((x) => new Date(x.created_at).getTime() > monthAgo);
      return {
        member: m,
        open: mineWork.filter((x) => isOpen(x.status)).length,
        done: mineWork.filter((x) => x.status === "valide").length,
        late: mineWork.filter(isLate).length,
        recent: recent.length,
      };
    })
    .sort((a, b) => b.open - a.open || b.done - a.done);
  const maxOpen = Math.max(1, ...people.map((p) => p.open));
  const idle = people.filter((p) => p.recent === 0 && p.open === 0 && p.member.role === "membre");

  const byPole = o.poles.map((p) => {
    const ms = o.missions.filter((m) => m.pole_id === p.id && m.parent_id);
    return { pole: p, open: ms.filter((m) => isOpen(m.status)).length, done: ms.filter((m) => m.status === "valide").length, late: ms.filter(isLate).length };
  });

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Bilan</h1>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="En cours" value={open.length} />
        <Stat label="En retard" value={late.length} tone={late.length ? "red" : undefined} />
        <Stat label="À valider" value={toReview.length} tone={toReview.length ? "amber" : undefined} />
        <Stat label="Terminées (30 j)" value={doneMonth.length} tone="green" />
      </div>

      {idle.length > 0 && (
        <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4 dark:border-sky-900 dark:bg-sky-950/40">
          <h2 className="font-semibold text-sky-900 dark:text-sky-200">💤 Sans mission depuis 30 jours ({idle.length})</h2>
          <p className="mb-3 text-sm text-sky-800/80 dark:text-sky-300/80">Des forces disponibles : pense à leur confier quelque chose.</p>
          <div className="flex flex-wrap gap-2">
            {idle.map((p) => (
              <span key={p.member.id} className="flex items-center gap-2 rounded-full bg-white py-1 pl-1 pr-3 text-sm dark:bg-slate-900">
                <Avatar person={p.member.profiles} size={24} />
                {personName(p.member.profiles)}
              </span>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className={`${cardClass} p-4`}>
          <h2 className="mb-3 font-semibold">Charge par personne</h2>
          {people.length === 0 && <p className="text-sm text-slate-500">Aucun membre.</p>}
          <ul className="flex flex-col gap-3">
            {people.map((p) => (
              <li key={p.member.id} className="flex items-center gap-3">
                <Avatar person={p.member.profiles} size={30} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-medium">{personName(p.member.profiles)}</span>
                    <span className="shrink-0 text-xs text-slate-500">
                      {p.open} en cours · {p.done} faites{p.late > 0 && <span className="font-semibold text-red-600"> · {p.late} en retard</span>}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full ${p.late ? "bg-red-500" : "bg-indigo-500"}`}
                      style={{ width: `${(p.open / maxOpen) * 100}%` }}
                    />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <div className="flex flex-col gap-6">
          <section className={`${cardClass} p-4`}>
            <h2 className="mb-3 font-semibold">Par pôle</h2>
            {byPole.length === 0 && <p className="text-sm text-slate-500">Aucun pôle.</p>}
            <ul className="flex flex-col gap-2">
              {byPole.map((b) => (
                <li key={b.pole.id} className="flex items-center gap-3 text-sm">
                  <span className="h-3 w-3 rounded-full" style={{ background: b.pole.color }} />
                  <span className="flex-1 font-medium">{b.pole.name}</span>
                  <span className="text-slate-500">
                    {b.open} en cours · {b.done} faites{b.late > 0 && <span className="text-red-600"> · {b.late} en retard</span>}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section className={`${cardClass} p-4`}>
            <h2 className="mb-3 font-semibold">Qui a fait quoi</h2>
            {log.length === 0 && <p className="text-sm text-slate-500">Pas encore d'activité.</p>}
            <ul className="flex flex-col gap-2">
              {log.map((l) => {
                const actor = o.profileById[l.actor_id];
                const m = l.mission_id ? missionById[l.mission_id] : null;
                return (
                  <li key={l.id} className="flex items-start gap-2 text-sm">
                    <Avatar person={actor ?? { full_name: "?" }} size={22} />
                    <div className="min-w-0 flex-1">
                      <span className="font-medium">{personName(actor)}</span>{" "}
                      <span className="text-slate-600 dark:text-slate-300">{ACTION_TEXT[l.action] ?? l.action}</span>{" "}
                      {m ? (
                        <Link href={`/org/${o.org.id}/mission/${m.id}`} className="font-medium text-indigo-600 dark:text-indigo-400">
                          {m.title}
                        </Link>
                      ) : null}
                      {l.action === "assign_pole" && l.meta?.pole && <span className="text-slate-500"> → {l.meta.pole}</span>}
                      {l.action === "assign_user" && l.meta?.user && <span className="text-slate-500"> → {l.meta.user}</span>}
                      <p className="text-xs text-slate-400">{formatDateTime(l.created_at)}</p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "red" | "amber" | "green" }) {
  const color =
    tone === "red" ? "text-red-600" : tone === "amber" ? "text-amber-600" : tone === "green" ? "text-emerald-600" : "text-slate-900 dark:text-white";
  return (
    <div className={`${cardClass} p-4`}>
      <p className={`text-3xl font-bold ${color}`}>{value}</p>
      <p className="text-sm text-slate-500">{label}</p>
    </div>
  );
}
