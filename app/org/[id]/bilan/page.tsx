"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOrg } from "@/lib/org-context";
import { PageBody, PageHeader } from "@/components/page-header";
import { Avatar, Card, Empty, Segmented, StatusChip, cn } from "@/components/ui";
import { formatDateTime, isLate, isOpen, personName, plural } from "@/lib/format";

/** Phrase du journal : « Léa Martin a rendu Logo du gala ». */
function sentence(action: string, meta: any) {
  switch (action) {
    case "assign_pole":
      return { before: "a confié", after: meta?.pole ? ` au pôle ${meta.pole}` : "" };
    case "assign_user":
      return { before: "a confié", after: meta?.user ? ` à ${meta.user}` : "" };
    case "reassign":
      return { before: "a réattribué", after: meta?.user ? ` à ${meta.user}` : "" };
    case "start":
      return { before: "a commencé", after: "" };
    case "submit":
      return { before: "a rendu", after: "" };
    case "review_valide":
      return { before: "a validé le rendu de", after: "" };
    case "review_a_revoir":
      return { before: "a demandé une correction sur", after: "" };
    case "close":
      return { before: "a clôturé", after: "" };
    case "edit_due":
      return { before: "a changé l'échéance de", after: "" };
    case "personal_create":
      return { before: "a lancé une mission perso :", after: "" };
    case "personal_done":
      return { before: "a terminé sa mission perso", after: "" };
    default:
      return { before: "a modifié", after: "" };
  }
}

const REVIEWER_ACTIONS = ["review_valide", "review_a_revoir", "close"];

export default function Bilan() {
  const o = useOrg();
  const supabase = useMemo(() => createClient(), []);
  const [log, setLog] = useState<any[]>([]);
  const [period, setPeriod] = useState<"30" | "90">("30");

  useEffect(() => {
    if (!o.isStaff) return;
    supabase
      .from("activity_log")
      .select("*")
      .eq("org_id", o.org.id)
      .gte("created_at", new Date(Date.now() - 90 * 86400000).toISOString())
      .order("created_at", { ascending: false })
      .limit(500)
      .then(({ data }: any) => setLog(data ?? []));
  }, [o.isStaff, o.org.id, supabase, o.missions]);

  if (!o.isStaff)
    return (
      <PageBody className="pt-6">
        <Empty>Le bilan est réservé au bureau.</Empty>
      </PageBody>
    );

  const since = Date.now() - Number(period) * 86400000;
  const recentLog = log.filter((l) => new Date(l.created_at).getTime() > since);
  // Le travail réel : sous-missions et missions confiées à une personne, pas la mission de pôle elle-même.
  const work = o.missions.filter((m) => !(m.target_type === "pole" && !m.parent_id));
  const open = work.filter((m) => isOpen(m.status));
  const late = work.filter(isLate);
  const toReview = work.filter((m) => m.status === "rendu");
  const done = work.filter((m) => m.status === "valide" && m.validated_at && new Date(m.validated_at).getTime() > since);
  const doneList = [...done].sort((a, b) => b.validated_at.localeCompare(a.validated_at));
  const personal = o.missions.filter((m) => m.is_personal).sort((a, b) => b.created_at.localeCompare(a.created_at));

  // Une personne est active si elle a fait quelque chose sur la période : rendre, valider, clôturer, confier.
  const activeIds = new Set(recentLog.map((l) => l.actor_id));
  const people = o.members
    .filter((m) => m.profiles)
    .map((m) => {
      const mine = o.assignees
        .filter((a) => a.user_id === m.user_id)
        .map((a) => o.missionById[a.mission_id])
        .filter((x) => x && !(x.target_type === "pole" && !x.parent_id));
      const reviewed = recentLog.filter((l) => l.actor_id === m.user_id && REVIEWER_ACTIONS.includes(l.action)).length;
      return {
        member: m,
        open: mine.filter((x) => isOpen(x.status)).length,
        late: mine.filter(isLate).length,
        done: mine.filter((x) => x.status === "valide" && x.validated_at && new Date(x.validated_at).getTime() > since).length,
        reviewed,
        perso: mine.filter((x) => x.is_personal).length,
        active: activeIds.has(m.user_id),
      };
    })
    .sort((a, b) => b.late - a.late || b.open - a.open || b.done - a.done);
  const maxLoad = Math.max(1, ...people.map((p) => p.open));
  const idle = people.filter((p) => !p.active && p.open === 0 && p.done === 0);

  const byPole = o.poles.map((p) => {
    const ms = o.missions.filter((m) => m.pole_id === p.id && m.parent_id);
    return {
      pole: p,
      open: ms.filter((m) => isOpen(m.status)).length,
      late: ms.filter(isLate).length,
      done: ms.filter((m) => m.status === "valide" && m.validated_at && new Date(m.validated_at).getTime() > since).length,
    };
  });

  return (
    <>
      <PageHeader title="Bilan" subtitle={`${o.org.name}, sur les ${period} derniers jours`} />
      <PageBody>
        <Segmented
          label="Période"
          value={period}
          onChange={setPeriod}
          options={[
            { value: "30", label: "30 jours" },
            { value: "90", label: "3 mois" },
          ]}
        />

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="En cours" value={open.length} />
          <Stat label="En retard" value={late.length} tone={late.length ? "text-late" : undefined} />
          <Stat label="À valider" value={toReview.length} tone={toReview.length ? "text-wait" : undefined} />
          <Stat label="Terminées" value={done.length} tone="text-done" note="validées sur la période" />
        </div>

        {idle.length > 0 && (
          <Card className="flex flex-col gap-2 p-4">
            <h2 className="text-[17px] font-bold">{plural(idle.length, "personne n'a rien fait", "personnes n'ont rien fait")} sur la période</h2>
            <p className="text-[14px] text-muted">Ni mission en cours, ni rendu, ni validation. Pense à leur confier quelque chose.</p>
            <div className="flex flex-wrap gap-2">
              {idle.map((p) => (
                <span key={p.member.user_id} className="flex items-center gap-2 rounded-full bg-paper py-1 pl-1 pr-3 text-[14px] font-semibold">
                  <Avatar person={p.member.profiles} size={26} />
                  {personName(p.member.profiles)}
                </span>
              ))}
            </div>
          </Card>
        )}

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <h2 className="pb-1 text-[17px] font-bold">Travail réalisé</h2>
            <p className="pb-3 text-[13px] text-muted">Missions, sous-missions et missions perso terminées sur la période, avec qui les a faites.</p>
            {doneList.length === 0 && <p className="text-[14px] text-muted">Rien de terminé sur la période.</p>}
            <ul className="flex flex-col">
              {doneList.slice(0, 30).map((m) => {
                const who = o.assigneesOf(m.id);
                const parent = m.parent_id ? o.missionById[m.parent_id] : null;
                const validator = m.validated_by ? o.profileById[m.validated_by] : null;
                return (
                  <li key={m.id} className="flex items-center gap-3 border-t border-rule py-2.5 first:border-t-0">
                    <span className="flex -space-x-1.5">
                      {who.slice(0, 2).map((p) => (
                        <span key={p.id} className="rounded-full ring-2 ring-white">
                          <Avatar person={p} size={28} />
                        </span>
                      ))}
                    </span>
                    <Link href={`/org/${o.org.id}/mission/${m.id}`} className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">
                        {m.is_personal && <span className="mr-1.5 rounded-full bg-brand-soft px-1.5 py-px text-[11px] font-bold text-brand-ink">Perso</span>}
                        {m.title}
                      </span>
                      <span className="block truncate text-[13px] text-muted">
                        {who.map(personName).join(", ") || "Personne"}
                        {parent ? `, pour ${parent.title}` : ""}
                        {!m.is_personal && validator ? `, validée par ${personName(validator)}` : ""}
                      </span>
                    </Link>
                    <span className="shrink-0 text-[12px] text-muted">{new Date(m.validated_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}</span>
                  </li>
                );
              })}
            </ul>
          </Card>

          <Card className="p-4">
            <h2 className="pb-1 text-[17px] font-bold">Initiatives personnelles</h2>
            <p className="pb-3 text-[13px] text-muted">Ce que les membres lancent d'eux-mêmes. De bonnes idées de missions à confier.</p>
            {personal.length === 0 && <p className="text-[14px] text-muted">Aucune mission perso pour l'instant.</p>}
            <ul className="flex flex-col">
              {personal.slice(0, 20).map((m) => {
                const author = o.profileById[m.created_by];
                return (
                  <li key={m.id} className="flex items-center gap-3 border-t border-rule py-2.5 first:border-t-0">
                    <Avatar person={author ?? { full_name: "?" }} size={28} />
                    <Link href={`/org/${o.org.id}/mission/${m.id}`} className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold">{m.title}</span>
                      <span className="block truncate text-[13px] text-muted">
                        {author ? personName(author) : "Un membre"}, lancée le {new Date(m.created_at).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}
                      </span>
                    </Link>
                    <StatusChip mission={m} />
                  </li>
                );
              })}
            </ul>
          </Card>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4">
            <h2 className="pb-3 text-[17px] font-bold">Charge par personne</h2>
            {people.length === 0 && <p className="text-[14px] text-muted">Aucun membre.</p>}
            <ul className="flex flex-col gap-3">
              {people.map((p) => {
                const parts = [
                  p.open ? `${p.open} en cours` : "",
                  p.late ? `${p.late} en retard` : "",
                  p.done ? `${p.done} terminée${p.done > 1 ? "s" : ""}` : "",
                  p.reviewed ? `${p.reviewed} validation${p.reviewed > 1 ? "s" : ""}` : "",
                  p.perso ? `${p.perso} perso` : "",
                ].filter(Boolean);
                return (
                  <li key={p.member.user_id} className="flex items-center gap-3">
                    <Avatar person={p.member.profiles} size={34} />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                        <span className="truncate text-[15px] font-bold">{personName(p.member.profiles)}</span>
                        <span className={cn("text-[13px]", p.late ? "font-semibold text-late" : "text-muted")}>{parts.join(", ") || "Rien sur la période"}</span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-[#E3E7EF]">
                        <div className="h-full rounded-full" style={{ width: `${(p.open / maxLoad) * 100}%`, background: p.late ? "#D62839" : "#14213D" }} />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </Card>

          <div className="flex flex-col gap-4">
            <Card className="p-4">
              <h2 className="pb-3 text-[17px] font-bold">Par pôle</h2>
              {byPole.length === 0 && <p className="text-[14px] text-muted">Aucun pôle.</p>}
              <ul className="flex flex-col">
                {byPole.map((b) => (
                  <li key={b.pole.id} className="flex min-h-11 items-center gap-3 border-t border-rule text-[14px] first:border-t-0">
                    <span aria-hidden="true" className="h-2 w-6 rounded-full" style={{ background: b.pole.color }} />
                    <span className="flex-1 text-[15px] font-bold">{b.pole.name}</span>
                    <span className="text-muted">
                      {b.open} en cours{b.late > 0 && <span className="font-semibold text-late">, {b.late} en retard</span>}, {b.done} terminée{b.done > 1 ? "s" : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="p-4">
              <h2 className="pb-3 text-[17px] font-bold">Qui a fait quoi</h2>
              {recentLog.length === 0 && <p className="text-[14px] text-muted">Pas encore d'activité sur la période.</p>}
              <ul className="flex flex-col gap-2.5">
                {recentLog.slice(0, 40).map((l) => {
                  const actor = o.profileById[l.actor_id];
                  const m = l.mission_id ? o.missionById[l.mission_id] : null;
                  const s = sentence(l.action, l.meta);
                  return (
                    <li key={l.id} className="flex items-start gap-2.5 text-[14px] leading-snug">
                      <Avatar person={actor ?? { full_name: "?" }} size={26} />
                      <div className="min-w-0 flex-1">
                        <strong>{actor ? personName(actor) : "Quelqu'un"}</strong> {s.before}{" "}
                        {m ? (
                          <Link href={`/org/${o.org.id}/mission/${m.id}`} className="font-bold underline decoration-brand decoration-2 underline-offset-4">
                            {m.title}
                          </Link>
                        ) : (
                          "une mission supprimée"
                        )}
                        {s.after}
                        <span className="block text-[12px] text-muted">{formatDateTime(l.created_at)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
        </div>
      </PageBody>
    </>
  );
}

function Stat({ label, value, tone, note }: { label: string; value: number; tone?: string; note?: string }) {
  return (
    <Card className="p-4">
      <p className={cn("font-display text-[40px] leading-none", tone)}>{value}</p>
      <p className="mt-1.5 text-[14px] font-semibold">{label}</p>
      {note && <p className="text-[12px] text-muted">{note}</p>}
    </Card>
  );
}
