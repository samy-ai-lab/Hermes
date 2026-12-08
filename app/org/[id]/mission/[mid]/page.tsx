"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { MissionResources } from "@/components/resources";
import { MissionChat } from "@/components/chat";
import { useOrg } from "@/lib/org-context";
import { useToast } from "@/components/providers";
import { Route } from "@/components/route";
import { WingMark } from "@/components/brand";
import { PageBody, PageHeader } from "@/components/page-header";
import { AiSplitSheet, AssignSheet, EditMissionSheet, NewMissionSheet, PersoBadge } from "@/components/missions";
import { Avatar, Button, Card, ConfirmSheet, Empty, ErrorText, Field, Icon, Segmented, StatusChip, cn, inputClass } from "@/components/ui";
import { PRIORITY_LABEL, dueText, formatDateTime, isOpen, isReadyToClose, longDay, personName, plural, shortDay } from "@/lib/format";

export default function MissionDetail() {
  const { mid } = useParams<{ mid: string }>();
  const o = useOrg();
  const router = useRouter();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [subs, setSubs] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [comment, setComment] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [reviewComment, setReviewComment] = useState("");
  const [assigning, setAssigning] = useState<any>(null);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [confirm, setConfirm] = useState<null | "close" | "delete">(null);
  const [tab, setTab] = useState<"details" | "discussion" | null>(null);

  const mission = o.missionById[mid];

  const loadHistory = useCallback(async () => {
    const { data: s } = await supabase
      .from("submissions")
      .select("*, profiles(id, full_name, email, avatar_url)")
      .eq("mission_id", mid)
      .order("created_at", { ascending: false });
    setSubs(s ?? []);
    const ids = (s ?? []).map((x: any) => x.id);
    if (ids.length) {
      const { data: r } = await supabase
        .from("reviews")
        .select("*, profiles(id, full_name, email, avatar_url)")
        .in("submission_id", ids)
        .order("created_at", { ascending: false });
      setReviews(r ?? []);
    } else setReviews([]);
  }, [mid, supabase]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory, mission?.status]);

  if (!mission) {
    return (
      <PageBody className="pt-6">
        <Empty action={<Link href={`/org/${o.org.id}/missions`} className="font-bold underline">Revenir aux missions</Link>}>
          Cette mission est introuvable, ou tu n'y as pas accès.
        </Empty>
      </PageBody>
    );
  }

  const meId = o.me?.id;
  const people = o.assigneesOf(mission.id);
  const amAssignee = people.some((p) => p.id === meId);
  const canManage = o.canManage(mission);
  const isRoot = !mission.parent_id;
  const isPoleRoot = isRoot && mission.target_type === "pole";
  const children = o.childrenOf(mission.id);
  const parent = mission.parent_id ? o.missionById[mission.parent_id] : null;
  const pole = o.poles.find((p) => p.id === mission.pole_id);
  const creator = o.profileById[mission.created_by];
  const canReview = o.canReview(mission);
  const ready = isReadyToClose(mission, children);
  const isPersonal = !!mission.is_personal;
  const isMinePersonal = isPersonal && mission.created_by === meId;
  const showWork = amAssignee && !isPoleRoot && !isPersonal && ["a_faire", "en_cours", "a_revoir"].includes(mission.status);
  const lastCorrection = mission.status === "a_revoir" ? reviews.find((r) => r.decision === "a_revoir") : null;
  const from = o.assignedAt(mission.id, amAssignee ? meId : undefined);
  const canReassign = canManage && !isPersonal && isOpen(mission.status) && mission.status !== "rendu" && (o.isStaff || !isRoot);
  const validatedCount = children.filter((c) => c.status === "valide").length;

  const confiedTo = isPoleRoot ? `au pôle ${pole?.name ?? ""}` : people.length ? `à ${people.map(personName).join(", ")}` : "";
  const sentence = [
    `Confiée ${confiedTo}${creator ? ` par ${personName(creator)}` : ""} le ${longDay(mission.created_at)}.`,
    mission.due_at ? (isOpen(mission.status) && mission.status !== "rendu" ? `À rendre le ${longDay(mission.due_at)}, ${dueText(mission).toLowerCase()}.` : `Échéance le ${longDay(mission.due_at)}.`) : "Sans échéance.",
  ].join(" ");
  const sentenceText = isPersonal
    ? `Mission personnelle lancée par ${creator ? personName(creator) : "un membre"} le ${longDay(mission.created_at)}.${mission.due_at ? ` Prévue pour le ${longDay(mission.due_at)}.` : ""}`
    : sentence;

  async function rpc(fn: string, args: Record<string, any>, ok?: string) {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc(fn, args);
    setBusy(false);
    if (error) {
      setError(error.message);
      return false;
    }
    await o.reload();
    await loadHistory();
    if (ok) toast(ok);
    return true;
  }

  async function openFile(path: string) {
    const { data, error } = await supabase.storage.from("livrables").createSignedUrl(path, 3600);
    if (error || !data) return setError(error?.message ?? "Fichier introuvable");
    window.open(data.signedUrl, "_blank");
  }

  async function submitWork() {
    setBusy(true);
    setError(null);
    let path: string | null = null;
    if (file) {
      if (file.size > 20 * 1024 * 1024) {
        setBusy(false);
        return setError("Fichier trop lourd : 20 Mo au maximum. Dépose-le dans le dossier et colle le lien.");
      }
      const safe = file.name.normalize("NFD").replace(/[^\w.\-]+/g, "_");
      path = `${mission.id}/${Date.now()}-${safe}`;
      const { error: upErr } = await supabase.storage.from("livrables").upload(path, file, { upsert: false });
      if (upErr) {
        setBusy(false);
        return setError(`Le fichier n'a pas pu être envoyé : ${upErr.message}`);
      }
    }
    setBusy(false);
    if (await rpc("submit_mission", { p_mission: mission.id, p_url: url || null, p_comment: comment || null, p_file_path: path }, "Mission rendue")) {
      setUrl("");
      setComment("");
      setFile(null);
    }
  }

  async function remove() {
    setBusy(true);
    // Fichiers des ressources de la mission et de ses sous-missions, à effacer après la suppression.
    const { data: files } = await supabase
      .from("mission_resources")
      .select("file_path")
      .in("mission_id", [mission.id, ...children.map((c) => c.id)])
      .not("file_path", "is", null);
    const { error } = await supabase.from("missions").delete().eq("id", mission.id);
    if (!error && files?.length) await supabase.storage.from("ressources").remove(files.map((f: any) => f.file_path));
    setBusy(false);
    setConfirm(null);
    if (error) return setError(error.message);
    await o.reload();
    toast("Mission supprimée");
    router.push(parent ? `/org/${o.org.id}/mission/${parent.id}` : `/org/${o.org.id}/missions`);
  }

  const back = parent ? { href: `/org/${o.org.id}/mission/${parent.id}`, label: parent.title } : { href: `/org/${o.org.id}/missions`, label: "Missions" };
  const manageButtons = canManage && isOpen(mission.status) && (
    <div className="flex gap-2">
      <Button variant="secondary" onClick={() => setEditing(true)}>
        Modifier
      </Button>
      {canReassign && (
        <Button variant="secondary" onClick={() => setAssigning(mission)}>
          {people.length ? "Réattribuer" : "Confier"}
        </Button>
      )}
    </div>
  );

  // ---------- Historique ----------
  const history = [
    ...subs.map((s) => ({ at: s.created_at, who: s.profiles, text: `a rendu ${mission.title}` })),
    ...reviews.map((r) => ({
      at: r.created_at,
      who: r.profiles,
      text: r.decision === "valide" ? "a validé le rendu" : "a demandé une correction",
    })),
    ...(isPoleRoot && mission.status === "valide" && mission.validated_at
      ? [{ at: mission.validated_at, who: o.profileById[mission.validated_by], text: "a clôturé la mission" }]
      : []),
    { at: mission.created_at, who: creator, text: isPersonal ? "a lancé cette mission perso" : `a confié la mission ${confiedTo}`.trim() },
  ].sort((a, b) => b.at.localeCompare(a.at));

  const unread = o.unreadOf(mission.id);
  // Discussion ouverte d'office s'il y a des messages non lus, ou depuis une notification (#discussion).
  const currentTab = tab ?? (mission.is_collab && (unread?.unread || (typeof window !== "undefined" && window.location.hash === "#discussion")) ? "discussion" : "details");

  async function makeCollab() {
    setBusy(true);
    const { error } = await supabase.from("missions").update({ is_collab: true }).eq("id", mission.id);
    setBusy(false);
    if (error) return setError(error.message);
    await o.reload();
    setTab("discussion");
    toast("Mission collaborative : ajoute les participants depuis la discussion.");
  }

  return (
    <>
      <PageHeader title={mission.title} subtitle={<span className="hidden lg:inline">{sentenceText}</span>} back={back} action={<span className="lg:hidden"><StatusChip mission={mission} children={children} /></span>} />
      <PageBody>
        <div className="hidden items-center gap-3 lg:flex">
          {isPersonal && <PersoBadge />}
          <StatusChip mission={mission} children={children} />
          {mission.priority === "haute" && <span className="text-[14px] font-semibold text-late">Priorité haute</span>}
          <div className="ml-auto">{manageButtons}</div>
        </div>
        <p className="text-[15px] text-muted lg:hidden">{sentenceText}</p>
        <div className="lg:hidden">{manageButtons}</div>
        <ErrorText error={error} />

        {mission.is_collab && (
          <Segmented
            label="Vue de la mission"
            value={currentTab}
            onChange={setTab}
            options={[
              { value: "details", label: "Détails" },
              { value: "discussion", label: unread?.unread ? `Discussion (${unread.unread})` : "Discussion" },
            ]}
          />
        )}

        {mission.is_collab && currentTab === "discussion" ? (
          <Card className="p-3 lg:p-5">
            <MissionChat mission={mission} />
          </Card>
        ) : (
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-4">
          <div className="flex min-w-0 flex-1 flex-col gap-3 lg:gap-4">
            {mission.status === "valide" && (
              <Card className="flex items-center gap-4 p-4">
                <WingMark size={48} />
                <div>
                  <p className="font-display text-[22px]">{isPoleRoot ? "Mission clôturée" : "Mission validée"}</p>
                  <p className="text-[14px] text-muted">
                    {mission.validated_by && o.profileById[mission.validated_by] ? `Par ${personName(o.profileById[mission.validated_by])}` : "C'est fait"}
                    {mission.validated_at ? `, ${formatDateTime(mission.validated_at).toLowerCase()}` : ""}. Merci pour le travail.
                  </p>
                </div>
              </Card>
            )}

            {lastCorrection && amAssignee && (
              <Card className="flex flex-col gap-1.5 p-4">
                <span className="text-[13px] font-semibold text-muted">
                  Correction demandée par {personName(lastCorrection.profiles)}, {formatDateTime(lastCorrection.created_at).toLowerCase()}
                </span>
                <p className="text-[16px] font-medium leading-relaxed">« {lastCorrection.comment} »</p>
              </Card>
            )}

            <Card className="flex flex-col gap-4 p-4 lg:p-5">
              {!isPoleRoot && mission.due_at && (
                <div className="flex flex-col gap-2">
                  <Route color={o.colorOf(mission)} from={from} mission={mission} />
                  <div className="flex justify-between text-[13px] text-muted">
                    <span>{isPersonal ? "Lancée" : "Confiée"} {from ? shortDay(from) : ""}</span>
                    <span className="font-semibold text-ink">
                      {shortDay(mission.due_at)}, {dueText(mission).toLowerCase()}
                    </span>
                  </div>
                </div>
              )}
              <div className="grid gap-4 lg:grid-cols-2">
                <div>
                  <span className="text-[13px] font-semibold text-muted">Contexte</span>
                  <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">{mission.context || "Pas de contexte précisé."}</p>
                </div>
                <div>
                  <span className="text-[13px] font-semibold text-muted">Livrable attendu</span>
                  <p className="mt-1 whitespace-pre-wrap text-[15px] leading-relaxed">{mission.expected || "Pas de livrable précisé."}</p>
                  {mission.deliverable_url && (
                    <a href={mission.deliverable_url} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-11 items-center text-[15px] font-bold underline decoration-brand decoration-2 underline-offset-4">
                      Ouvrir le dossier de dépôt
                    </a>
                  )}
                </div>
              </div>
              {parent && (
                <Link href={`/org/${o.org.id}/mission/${parent.id}`} className="text-[14px] font-bold underline decoration-brand decoration-2 underline-offset-4">
                  Fait partie de la mission {parent.title}
                </Link>
              )}
              <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-3">
                <span className="text-[13px] font-semibold text-muted">{isPoleRoot ? "Respos du pôle" : isPersonal ? "Menée par" : "Confiée à"}</span>
                {people.length === 0 && <span className="text-[14px] text-muted">personne pour l'instant</span>}
                {people.map((p) => (
                  <span key={p.id} className="flex items-center gap-2 rounded-full bg-paper py-1 pl-1 pr-3 text-[14px] font-semibold">
                    <Avatar person={p} size={26} />
                    {personName(p)}
                  </span>
                ))}
                {mission.priority !== "normale" && <span className="ml-auto text-[13px] text-muted">Priorité {PRIORITY_LABEL[mission.priority]?.toLowerCase()}</span>}
              </div>
            </Card>

            {!mission.is_collab && canManage && isOpen(mission.status) && !isPoleRoot && (
              <Card className="flex flex-wrap items-center gap-3 p-4">
                <Icon name="chat" size={22} />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-bold">Travailler à plusieurs ?</p>
                  <p className="text-[14px] text-muted">Rends la mission collaborative : plusieurs participants et une discussion pour décider ensemble.</p>
                </div>
                <Button variant="secondary" disabled={busy} onClick={makeCollab}>
                  Rendre collaborative
                </Button>
              </Card>
            )}

            <MissionResources key={mission.id} mission={mission} parent={parent} />

            {isPoleRoot && <DispatchTrack mission={mission} children={children} />}

            {isMinePersonal && isOpen(mission.status) && <FinishPersonal mission={mission} onDone={async () => { await o.reload(); await loadHistory(); }} />}

            {showWork && (
              <Card className="flex flex-col gap-3 p-4">
                <h2 className="text-[17px] font-bold">{mission.status === "a_revoir" ? "Ton nouveau rendu" : "Ton rendu"}</h2>
                {mission.status === "a_faire" && (
                  <Button variant="secondary" disabled={busy} onClick={() => rpc("start_mission", { p_mission: mission.id }, "C'est noté, la mission est en cours")}>
                    Je commence
                  </Button>
                )}
                <Field label="Lien vers ton travail">
                  <input className={inputClass} type="url" placeholder="Drive, Figma, Canva…" value={url} onChange={(e) => setUrl(e.target.value)} />
                </Field>
                <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-md border-2 border-dashed border-[#8A94AB] px-4 text-[15px] font-bold hover:border-ink hover:bg-paper">
                  <span className="truncate">{file ? file.name : "Joindre un fichier (20 Mo max)"}</span>
                  {file && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        setFile(null);
                      }}
                      className="text-[14px] font-semibold text-muted underline"
                    >
                      Retirer
                    </button>
                  )}
                  <input type="file" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                </label>
                <Field label={`Un mot pour ${parent ? "ton respo" : "le bureau"} (facultatif)`}>
                  <input className={inputClass} value={comment} onChange={(e) => setComment(e.target.value)} />
                </Field>
                <Button disabled={busy || (!url.trim() && !file)} onClick={submitWork}>
                  {busy ? "Envoi…" : mission.status === "a_revoir" ? "Rendre à nouveau" : "Rendre la mission"}
                </Button>
                {!url.trim() && !file && <p className="text-[13px] text-muted">Ajoute un lien ou un fichier pour pouvoir rendre.</p>}
              </Card>
            )}

            {isPoleRoot && (
              <Card className="p-4 lg:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                  <h2 className="text-[17px] font-bold">
                    Sous-missions{children.length > 0 && `, ${validatedCount} validée${validatedCount > 1 ? "s" : ""} sur ${children.length}`}
                  </h2>
                  {canManage && isOpen(mission.status) && (
                    <div className="flex flex-wrap gap-2">
                      {o.org.ai_enabled && (
                        <Button variant="secondary" onClick={() => setSplitting(true)}>
                          Proposer un découpage
                        </Button>
                      )}
                      <Button variant="secondary" onClick={() => setAdding(true)}>
                        Ajouter une sous-mission
                      </Button>
                    </div>
                  )}
                </div>
                {children.length === 0 ? (
                  <p className="border-t border-rule pt-3 text-[15px] text-muted">
                    {canManage ? "Découpe la mission en sous-missions, puis confie-les aux membres du pôle." : "Pas encore de sous-missions."}
                  </p>
                ) : (
                  children.map((c) => <SubRow key={c.id} sub={c} canManage={canManage} onAssign={setAssigning} />)
                )}
              </Card>
            )}

            {isPoleRoot && canManage && isOpen(mission.status) && (
              <Card className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center">
                <Button disabled={!ready || busy} onClick={() => setConfirm("close")}>
                  Clôturer la mission
                </Button>
                <p className="text-[14px] text-muted">
                  {ready
                    ? "Toutes les sous-missions sont validées. Le bureau sera prévenu avec le nom de chaque personne."
                    : children.length === 0
                    ? "Possible quand des sous-missions auront été créées et validées."
                    : `Possible quand les ${children.length} sous-missions seront validées. Le bureau sera alors prévenu, avec le nom de chaque personne.`}
                </p>
              </Card>
            )}
          </div>

          <aside className="flex flex-col gap-3 lg:w-[320px] lg:shrink-0 lg:gap-4">
            {canReview && (
              <Card className="flex flex-col gap-2.5 p-4">
                <span className="text-[13px] font-semibold text-muted">Rendu à valider</span>
                {subs[0] && (
                  <p className="text-[14px] text-muted">
                    Rendu par {personName(subs[0].profiles)}, {formatDateTime(subs[0].created_at).toLowerCase()}.
                  </p>
                )}
                {subs[0]?.url && (
                  <a href={subs[0].url} target="_blank" rel="noreferrer" className="break-all text-[15px] font-bold underline decoration-brand decoration-2 underline-offset-4">
                    {subs[0].url}
                  </a>
                )}
                {subs[0]?.file_path && (
                  <button type="button" onClick={() => openFile(subs[0].file_path)} className="w-fit text-[15px] font-bold underline decoration-brand decoration-2 underline-offset-4">
                    {subs[0].file_path.split("/").pop()?.replace(/^\d+-/, "")}
                  </button>
                )}
                {subs[0]?.comment && <p className="text-[15px] leading-relaxed">« {subs[0].comment} »</p>}
                <Field label="Ton commentaire">
                  <textarea className={cn(inputClass, "min-h-24 py-2.5")} value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} />
                </Field>
                <Button
                  disabled={busy}
                  onClick={async () => {
                    if (await rpc("review_mission", { p_mission: mission.id, p_decision: "valide", p_comment: reviewComment }, "Rendu validé")) setReviewComment("");
                  }}
                >
                  Valider le rendu
                </Button>
                <Button
                  variant="secondary"
                  disabled={busy || !reviewComment.trim()}
                  onClick={async () => {
                    if (await rpc("review_mission", { p_mission: mission.id, p_decision: "a_revoir", p_comment: reviewComment }, "Correction demandée")) setReviewComment("");
                  }}
                >
                  Demander une correction
                </Button>
                <p className="text-[13px] text-muted">
                  Pour demander une correction, écris d'abord un commentaire : {people[0] ? personName(people[0]) : "la personne"} le verra en haut de sa mission.
                </p>
              </Card>
            )}

            <Card className="flex flex-col gap-3 p-4">
              <h2 className="text-[17px] font-bold">Historique</h2>
              {history.map((h, i) => (
                <p key={i} className="text-[14px] leading-relaxed">
                  <strong>{h.who ? personName(h.who) : "Quelqu'un"}</strong> {h.text}
                  <br />
                  <span className="text-muted">{formatDateTime(h.at)}</span>
                </p>
              ))}
              {subs.length > 0 && (
                <div className="flex flex-col gap-1 border-t border-rule pt-3">
                  <span className="text-[13px] font-semibold text-muted">Rendus</span>
                  {subs.map((s) => (
                    <span key={s.id} className="text-[14px]">
                      {s.url && (
                        <a href={s.url} target="_blank" rel="noreferrer" className="break-all underline">
                          {s.url}
                        </a>
                      )}
                      {s.file_path && (
                        <button type="button" onClick={() => openFile(s.file_path)} className="underline">
                          {s.file_path.split("/").pop()?.replace(/^\d+-/, "")}
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </Card>

            {(o.isStaff || isMinePersonal) && (
              <Button variant="link" className="self-start text-late decoration-late" onClick={() => setConfirm("delete")}>
                Supprimer la mission
              </Button>
            )}
          </aside>
        </div>
        )}
      </PageBody>

      <AssignSheet mission={assigning} onClose={() => setAssigning(null)} />
      <EditMissionSheet mission={mission} open={editing} onClose={() => setEditing(false)} />
      {isPoleRoot && <NewMissionSheet open={adding} onClose={() => setAdding(false)} parent={mission} />}
      {isPoleRoot && <AiSplitSheet mission={mission} open={splitting} onClose={() => setSplitting(false)} />}
      <ConfirmSheet
        open={confirm === "close"}
        title="Clôturer la mission ?"
        message={`Le bureau sera prévenu que « ${mission.title} » est terminée, avec le nom des personnes qui l'ont réalisée.`}
        confirmLabel="Clôturer la mission"
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (await rpc("close_mission", { p_mission: mission.id }, "Mission clôturée. Le bureau est prévenu.")) setConfirm(null);
        }}
      />
      <ConfirmSheet
        open={confirm === "delete"}
        title="Supprimer la mission ?"
        message={children.length ? `Ses ${children.length} sous-missions seront supprimées aussi. Cette action est définitive.` : "Cette action est définitive."}
        confirmLabel="Supprimer"
        danger
        busy={busy}
        onClose={() => setConfirm(null)}
        onConfirm={remove}
      />
    </>
  );
}

function SubRow({ sub, canManage, onAssign }: { sub: any; canManage: boolean; onAssign: (m: any) => void }) {
  const o = useOrg();
  const people = o.assigneesOf(sub.id);
  const validator = sub.validated_by ? o.profileById[sub.validated_by] : null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule py-3">
      <Link href={`/org/${o.org.id}/mission/${sub.id}`} className="min-w-[160px] flex-1 text-[15px] font-bold hover:underline">
        {sub.title}
      </Link>
      <span className="flex w-[130px] items-center gap-2 text-[14px]">
        {people[0] ? (
          <>
            <Avatar person={people[0]} size={28} />
            <span className="truncate">{personName(people[0])}</span>
          </>
        ) : (
          <span className="text-muted">Personne</span>
        )}
      </span>
      <span className="w-[110px]">
        <StatusChip mission={sub} />
      </span>
      <span className="flex w-[190px] items-center">
        {sub.status === "rendu" ? (
          <Link href={`/org/${o.org.id}/mission/${sub.id}`} className="min-h-11 content-center text-[14px] font-bold underline decoration-brand decoration-2 underline-offset-4">
            Voir le rendu
          </Link>
        ) : sub.status === "valide" ? (
          <span className="text-[13px] text-muted">
            Validée{validator ? ` par ${personName(validator)}` : ""}
            {sub.validated_at ? ` le ${shortDay(sub.validated_at)}` : ""}
          </span>
        ) : canManage ? (
          <Button variant="link" className="text-[14px]" onClick={() => onAssign(sub)}>
            {people.length ? "Réattribuer" : "Confier"}
          </Button>
        ) : null}
      </span>
    </div>
  );
}


/** Suivi de répartition d'une mission de pôle : confiée, reçue, découpée, réalisée, clôturée. */
function DispatchTrack({ mission, children }: { mission: any; children: any[] }) {
  const o = useOrg();
  const pole = o.poles.find((p) => p.id === mission.pole_id);
  const respos = o.assigneesOf(mission.id);
  const creator = o.profileById[mission.created_by];
  const done = children.filter((c) => c.status === "valide");
  const doers = Array.from(new Set(children.flatMap((c) => o.assigneesOf(c.id).map(personName))));
  const closed = mission.status === "valide";
  const steps = [
    { ok: true, title: `Confiée au pôle ${pole?.name ?? ""}`, text: `${creator ? `Par ${personName(creator)}, l` : "L"}e ${longDay(mission.created_at)}` },
    {
      ok: respos.length > 0,
      title: respos.length ? `Reçue par ${respos.map(personName).join(", ")}` : "Pas encore de respo",
      text: respos.length ? (respos.length > 1 ? "Les respos du pôle découpent la mission" : "Le respo du pôle découpe la mission") : "Nomme un respo dans les réglages du pôle",
    },
    {
      ok: children.length > 0,
      title: children.length ? `Découpée en ${plural(children.length, "sous-mission", "sous-missions")}` : "Pas encore découpée",
      text: doers.length ? `Confiées à ${doers.join(", ")}` : children.length ? "Pas encore confiées" : "En attente du respo",
    },
    {
      ok: children.length > 0 && done.length === children.length,
      title: `${done.length}/${children.length} validée${done.length > 1 ? "s" : ""}`,
      text: done.length ? `Faites par ${Array.from(new Set(done.flatMap((c) => o.assigneesOf(c.id).map(personName)))).join(", ")}` : "Rien de validé pour l'instant",
    },
    {
      ok: closed,
      title: closed ? "Clôturée" : "Pas encore clôturée",
      text: closed && mission.validated_at ? `Le ${longDay(mission.validated_at)}${mission.validated_by && o.profileById[mission.validated_by] ? ` par ${personName(o.profileById[mission.validated_by])}` : ""}` : "Le respo clôture quand tout est validé",
    },
  ];
  const current = steps.findIndex((s) => !s.ok);
  return (
    <Card className="p-4 lg:p-5">
      <h2 className="pb-3 text-[17px] font-bold">Suivi de la répartition</h2>
      <ol className="relative flex flex-col gap-3">
        <span aria-hidden="true" className="absolute bottom-3 left-[11px] top-3 w-0.5 rounded-full bg-[#E3E7EF]" />
        {steps.map((st, i) => (
          <li key={i} className="relative flex gap-3">
            <span
              aria-hidden="true"
              className={cn(
                "relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[3px]",
                st.ok ? "border-done bg-done text-white" : i === current ? "border-brand bg-white" : "border-[#C3CAD8] bg-white"
              )}
            >
              {st.ok && (
                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              )}
            </span>
            <div className={cn(!st.ok && i !== current && "opacity-60")}>
              <p className="text-[15px] font-bold">{st.title}</p>
              <p className="text-[13px] text-muted">{st.text}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

/** Terminer sa mission perso, avec un lien vers le travail si on veut. */
function FinishPersonal({ mission, onDone }: { mission: any; onDone: () => void }) {
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [url, setUrl] = useState("");
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function finish() {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("complete_personal_mission", { p_mission: mission.id, p_url: url.trim() || null, p_comment: comment.trim() || null });
    setBusy(false);
    if (error) return setError(error.message);
    toast("Bravo, mission perso terminée");
    onDone();
  }
  return (
    <Card className="flex flex-col gap-3 p-4">
      <h2 className="text-[17px] font-bold">C'est fait ?</h2>
      <p className="text-[14px] text-muted">Pas besoin de validation : c'est ton initiative. Le bureau la verra dans le bilan, avec ton lien si tu en mets un.</p>
      <Field label="Lien vers ton travail (facultatif)">
        <input className={inputClass} type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Drive, Notion, tableur…" />
      </Field>
      {url.trim() && (
        <Field label="Un mot sur ce que tu as fait (facultatif)">
          <input className={inputClass} value={comment} onChange={(e) => setComment(e.target.value)} />
        </Field>
      )}
      <ErrorText error={error} />
      <Button onClick={finish} disabled={busy}>
        {busy ? "Enregistrement…" : "Marquer comme terminée"}
      </Button>
    </Card>
  );
}
