"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useOrg } from "@/lib/org-context";
import { PRIORITY_LABEL, formatDateTime, isOpen, personName } from "@/lib/format";
import { AssignModal, MissionCard, NewMissionModal } from "@/components/missions";
import { Avatar, Button, DueBadge, Empty, ErrorBox, StatusBadge, cardClass, inputClass } from "@/components/ui";

export default function MissionDetail() {
  const { mid } = useParams<{ mid: string }>();
  const o = useOrg();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [subs, setSubs] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [comment, setComment] = useState("");
  const [reviewComment, setReviewComment] = useState("");
  const [assigning, setAssigning] = useState<any>(null);
  const [splitting, setSplitting] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const mission = o.missions.find((m) => m.id === mid);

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
      <Empty>
        Mission introuvable ou accès refusé.{" "}
        <Link href={`/org/${o.org.id}`} className="text-indigo-600">
          Retour
        </Link>
      </Empty>
    );
  }

  const meId = o.me?.id;
  const people = o.assigneesOf(mission.id);
  const amAssignee = people.some((p) => p.id === meId);
  const canManage = o.canManage(mission);
  const isRoot = !mission.parent_id;
  const isPoleRoot = isRoot && mission.target_type === "pole";
  const children = o.missions.filter((m) => m.parent_id === mission.id).sort((a, b) => a.created_at.localeCompare(b.created_at));
  const parent = mission.parent_id ? o.missions.find((m) => m.id === mission.parent_id) : null;
  const pole = o.poles.find((p) => p.id === mission.pole_id);
  const creator = o.profileById[mission.created_by];
  const validator = mission.validated_by ? o.profileById[mission.validated_by] : null;
  const canReview =
    mission.status === "rendu" &&
    (o.isStaff ||
      (!isRoot && !!mission.pole_id && o.respoPoles.includes(mission.pole_id)) ||
      (isRoot && mission.created_by === meId));
  const allChildrenDone = children.length > 0 && children.every((c) => !isOpen(c.status));
  const canClose = isPoleRoot && canManage && isOpen(mission.status) && allChildrenDone;
  const showWork = amAssignee && !isPoleRoot && ["a_faire", "en_cours", "a_revoir"].includes(mission.status);

  async function rpc(fn: string, args: Record<string, any>) {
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
        return setError("Fichier trop lourd (20 Mo maximum). Mets-le sur le Drive et colle le lien.");
      }
      const safe = file.name.normalize("NFD").replace(/[^\w.\-]+/g, "_");
      path = `${mission.id}/${Date.now()}-${safe}`;
      const { error: upErr } = await supabase.storage.from("livrables").upload(path, file, { upsert: false });
      if (upErr) {
        setBusy(false);
        return setError(`Envoi du fichier impossible : ${upErr.message}`);
      }
    }
    setBusy(false);
    if (await rpc("submit_mission", { p_mission: mission.id, p_url: url || null, p_comment: comment || null, p_file_path: path })) {
      setUrl("");
      setComment("");
      setFile(null);
    }
  }

  async function remove() {
    if (!confirm("Supprimer cette mission et ses sous-missions ?")) return;
    const { error } = await supabase.from("missions").delete().eq("id", mission.id);
    if (error) return setError(error.message);
    await o.reload();
    router.push(parent ? `/org/${o.org.id}/mission/${parent.id}` : `/org/${o.org.id}/missions`);
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5">
      {parent && (
        <Link href={`/org/${o.org.id}/mission/${parent.id}`} className="text-sm text-indigo-600 dark:text-indigo-400">
          ↑ Mission parente : {parent.title}
        </Link>
      )}

      {/* En-tête */}
      <div className={`${cardClass} flex flex-col gap-4 p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-xl font-bold leading-tight sm:text-2xl">
            {mission.priority === "haute" && "🔥 "}
            {mission.title}
          </h1>
          <StatusBadge status={mission.status} />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <DueBadge mission={mission} />
          <span className="text-xs text-slate-500">Priorité {PRIORITY_LABEL[mission.priority]?.toLowerCase()}</span>
          {pole && (
            <span className="rounded-full px-2 py-0.5 text-xs font-medium text-white" style={{ background: pole.color }}>
              Pôle {pole.name}
            </span>
          )}
          {creator && <span className="text-xs text-slate-500">Créée par {personName(creator)}</span>}
        </div>

        {mission.context && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Contexte</p>
            <p className="mt-1 whitespace-pre-wrap text-sm">{mission.context}</p>
          </div>
        )}
        {mission.expected && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Livrable attendu</p>
            <p className="mt-1 whitespace-pre-wrap text-sm">{mission.expected}</p>
          </div>
        )}
        {mission.deliverable_url && (
          <a
            href={mission.deliverable_url}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2 rounded-xl bg-slate-100 p-3 text-sm font-medium text-indigo-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-indigo-300"
          >
            📁 Où déposer le résultat <span className="truncate text-xs font-normal text-slate-500">{mission.deliverable_url}</span>
          </a>
        )}

        {/* Personnes assignées */}
        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            {isPoleRoot ? "Respos du pôle" : "Assigné à"}
          </p>
          <div className="flex flex-wrap gap-2">
            {people.length === 0 && <span className="text-sm text-slate-400">Personne pour l'instant</span>}
            {people.map((p) => (
              <span key={p.id} className="flex items-center gap-2 rounded-full bg-slate-100 py-1 pl-1 pr-3 text-sm dark:bg-slate-800">
                <Avatar person={p} size={24} />
                {personName(p)}
                {canManage && !isPoleRoot && isOpen(mission.status) && (
                  <button
                    onClick={() => rpc("unassign_mission", { p_mission: mission.id, p_user: p.id })}
                    className="text-slate-400 hover:text-red-500"
                    aria-label="Retirer"
                  >
                    ✕
                  </button>
                )}
              </span>
            ))}
            {canManage && isOpen(mission.status) && (o.isStaff || !isRoot) && (
              <button
                onClick={() => setAssigning(mission)}
                className="rounded-full border border-dashed border-slate-300 px-3 py-1 text-sm text-slate-500 hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700"
              >
                + Attribuer
              </button>
            )}
          </div>
        </div>

        {validator && mission.status === "valide" && (
          <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
            ✅ Validée par {personName(validator)}
            {mission.validated_at && ` le ${formatDateTime(mission.validated_at)}`}
          </p>
        )}
      </div>

      <ErrorBox error={error} />

      {/* Travail de la personne assignée */}
      {showWork && (
        <div className={`${cardClass} flex flex-col gap-3 p-5`}>
          <h2 className="font-semibold">Ton travail</h2>
          {(mission.status === "a_faire" || mission.status === "a_revoir") && (
            <Button variant="secondary" disabled={busy} onClick={() => rpc("start_mission", { p_mission: mission.id })}>
              ▶ Je commence
            </Button>
          )}
          <input className={inputClass} placeholder="Lien du livrable (Drive, Figma, Canva…)" value={url} onChange={(e) => setUrl(e.target.value)} />
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 p-3 text-sm text-slate-600 hover:border-indigo-400 dark:border-slate-700 dark:text-slate-300">
            <span className="text-lg">📎</span>
            <span className="flex-1 truncate">{file ? file.name : "…ou joindre un fichier (20 Mo max)"}</span>
            {file && (
              <button type="button" onClick={(e) => { e.preventDefault(); setFile(null); }} className="text-slate-400 hover:text-red-500">
                ✕
              </button>
            )}
            <input type="file" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </label>
          <textarea className={inputClass} rows={2} placeholder="Un mot pour ton respo (facultatif)" value={comment} onChange={(e) => setComment(e.target.value)} />
          <Button disabled={busy || (!url.trim() && !file)} onClick={submitWork}>
            {busy ? "Envoi…" : "📤 Rendre la mission"}
          </Button>
        </div>
      )}

      {/* Validation */}
      {canReview && (
        <div className={`${cardClass} flex flex-col gap-3 border-amber-300 p-5 dark:border-amber-800`}>
          <h2 className="font-semibold">Livrable à vérifier</h2>
          {subs[0]?.url && (
            <a href={subs[0].url} target="_blank" rel="noreferrer" className="break-all text-sm font-medium text-indigo-600 underline dark:text-indigo-400">
              {subs[0].url}
            </a>
          )}
          {subs[0]?.file_path && (
            <button onClick={() => openFile(subs[0].file_path)} className="self-start text-sm font-medium text-indigo-600 underline dark:text-indigo-400">
              📎 Ouvrir le fichier rendu
            </button>
          )}
          {subs[0]?.comment && <p className="text-sm text-slate-600 dark:text-slate-300">« {subs[0].comment} »</p>}
          <textarea className={inputClass} rows={2} placeholder="Commentaire (obligatoire si à revoir)" value={reviewComment} onChange={(e) => setReviewComment(e.target.value)} />
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="secondary"
              disabled={busy || !reviewComment.trim()}
              onClick={async () => {
                if (await rpc("review_mission", { p_mission: mission.id, p_decision: "a_revoir", p_comment: reviewComment })) setReviewComment("");
              }}
            >
              🔁 À revoir
            </Button>
            <Button
              disabled={busy}
              onClick={async () => {
                if (await rpc("review_mission", { p_mission: mission.id, p_decision: "valide", p_comment: reviewComment })) setReviewComment("");
              }}
            >
              ✅ Valider
            </Button>
          </div>
        </div>
      )}

      {/* Sous-missions */}
      {isPoleRoot && (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">
              Sous-missions {children.length > 0 && <span className="text-slate-400">({children.filter((c) => c.status === "valide").length}/{children.length})</span>}
            </h2>
            {canManage && isOpen(mission.status) && (
              <Button variant="secondary" onClick={() => setSplitting(true)}>
                + Sous-mission
              </Button>
            )}
          </div>
          {children.length === 0 ? (
            <Empty>
              {canManage
                ? "Découpe cette mission en sous-missions, puis attribue-les aux membres de ton pôle."
                : "Pas encore de sous-missions."}
            </Empty>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {children.map((c) => (
                <MissionCard key={c.id} mission={c} compact onAssign={canManage && isOpen(c.status) ? setAssigning : undefined} />
              ))}
            </div>
          )}
          {canClose && (
            <Button disabled={busy} onClick={() => rpc("close_mission", { p_mission: mission.id })} className="h-12">
              🏁 Clôturer la mission et prévenir le bureau
            </Button>
          )}
          {isPoleRoot && canManage && isOpen(mission.status) && children.length > 0 && !allChildrenDone && (
            <p className="text-center text-xs text-slate-500">Tu pourras clôturer quand toutes les sous-missions seront validées.</p>
          )}
        </div>
      )}

      {/* Historique */}
      {subs.length > 0 && (
        <div className="flex flex-col gap-3">
          <h2 className="font-semibold">Historique des rendus</h2>
          {subs.map((s) => {
            const rs = reviews.filter((r) => r.submission_id === s.id);
            return (
              <div key={s.id} className={`${cardClass} flex flex-col gap-2 p-4`}>
                <div className="flex items-center gap-2 text-sm">
                  <Avatar person={s.profiles} size={24} />
                  <span className="font-medium">{personName(s.profiles)}</span>
                  <span className="text-xs text-slate-500">a rendu · {formatDateTime(s.created_at)}</span>
                </div>
                {s.url && (
                  <a href={s.url} target="_blank" rel="noreferrer" className="break-all text-sm text-indigo-600 underline dark:text-indigo-400">
                    {s.url}
                  </a>
                )}
                {s.file_path && (
                  <button onClick={() => openFile(s.file_path)} className="self-start text-sm text-indigo-600 underline dark:text-indigo-400">
                    📎 {s.file_path.split("/").pop()?.replace(/^\d+-/, "")}
                  </button>
                )}
                {s.comment && <p className="text-sm text-slate-600 dark:text-slate-300">« {s.comment} »</p>}
                {rs.map((r) => (
                  <p
                    key={r.id}
                    className={`rounded-lg p-2 text-sm ${
                      r.decision === "valide"
                        ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                        : "bg-orange-50 text-orange-800 dark:bg-orange-950 dark:text-orange-300"
                    }`}
                  >
                    {r.decision === "valide" ? "✅ Validé" : "🔁 À revoir"} par {personName(r.profiles)}
                    {r.comment && ` : « ${r.comment} »`}
                  </p>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {o.isStaff && (
        <button onClick={remove} className="self-center text-sm text-red-500 hover:underline">
          Supprimer la mission
        </button>
      )}

      <AssignModal mission={assigning} onClose={() => setAssigning(null)} />
      {isPoleRoot && <NewMissionModal open={splitting} onClose={() => setSplitting(false)} parent={mission} />}
    </div>
  );
}
