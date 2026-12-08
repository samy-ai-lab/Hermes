"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOrg } from "@/lib/org-context";
import { useToast } from "@/components/providers";
import { Avatar, Button, ConfirmSheet, ErrorText, Field, Segmented, Sheet, Switch, cn, inputClass } from "@/components/ui";
import { formatDateTime, hourLabel, personName, plural } from "@/lib/format";

export type Post = {
  id: string;
  kind: "info" | "sondage" | "evenement";
  title: string;
  body: string | null;
  important: boolean;
  created_at: string;
  closes_at: string | null;
  author_id: string | null;
  author_name: string | null;
  event_id: string | null;
  event_title: string | null;
  event_place: string | null;
  event_starts_at: string | null;
  event_ends_at: string | null;
  my_response: "attente" | "oui" | "non" | null;
  going_count: number;
  options: { id: string; label: string; votes: number }[] | null;
  my_vote: string | null;
  total_votes: number;
  event_pole_ids?: string[] | null;
  event_my_pole?: boolean | null;
};

/** Le fil du canal, mis à jour en direct quand une annonce est publiée ou supprimée. */
export function useFeed(limit = 50) {
  const o = useOrg();
  const supabase = useMemo(() => createClient(), []);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("channel_feed", { p_org: o.org.id, p_limit: limit });
    if (error) setError(error.message);
    else setPosts((data ?? []) as Post[]);
  }, [supabase, o.org.id, limit]);

  useEffect(() => {
    load();
    const channel = supabase
      .channel(`annonces-${o.org.id}-${limit}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "announcements", filter: `org_id=eq.${o.org.id}` }, () => load())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [load, supabase, o.org.id, limit]);

  return { posts, error, reload: load };
}

function ago(iso: string) {
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  const d = Math.round(h / 24);
  if (d < 7) return `il y a ${d} jour${d > 1 ? "s" : ""}`;
  return formatDateTime(iso).toLowerCase();
}

const KIND_LABEL = { info: "Information", sondage: "Sondage", evenement: "Événement" } as const;

/** Une annonce : information, sondage ou événement, avec ses actions. */
export function PostCard({ post, onChange, compact = false }: { post: Post; onChange: () => void; compact?: boolean }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const author = post.author_id ? o.profileById[post.author_id] : null;
  const closed = !!post.closes_at && new Date(post.closes_at) < new Date();
  const eventPast = !!post.event_ends_at && new Date(post.event_ends_at) < new Date();
  // Le bureau voit toujours les résultats ; les membres après avoir voté.
  const showResults = post.kind === "sondage" && (!!post.my_vote || closed || o.isStaff);

  async function vote(optionId: string) {
    if (closed || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc("vote_poll", { p_announcement: post.id, p_option: optionId });
    setBusy(false);
    if (error) return toast(error.message, "error");
    toast(post.my_vote ? "Vote modifié" : "Vote enregistré");
    onChange();
    o.refreshUnread();
  }

  async function answer(response: "oui" | "non") {
    if (!post.event_id || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc("respond_event", { p_event: post.event_id, p_response: response });
    setBusy(false);
    if (error) return toast(error.message, "error");
    toast(response === "oui" ? "C'est noté, tu viens" : "C'est noté, tu ne viens pas");
    onChange();
    o.refreshUnread();
  }

  async function remove() {
    setBusy(true);
    const { error } = await supabase.from("announcements").delete().eq("id", post.id);
    setBusy(false);
    setConfirm(false);
    if (error) return toast(error.message, "error");
    toast("Annonce supprimée");
    onChange();
  }

  // Réunion ciblée sur un ou plusieurs pôles.
  const targetPoles = (post.event_pole_ids ?? []).map((id) => o.poles.find((p: any) => p.id === id)).filter(Boolean) as any[];
  const poleNames = targetPoles.map((p) => p.name).join(", ");
  const forMyPole = post.kind === "evenement" && targetPoles.length > 0 && !!post.event_my_pole;
  const openToMe = post.kind === "evenement" && targetPoles.length > 0 && !post.event_my_pole;

  const strip = post.important ? "shadow-[inset_0_4px_0_#FF6B3D,0_8px_24px_rgba(20,33,61,.07)]" : "shadow-card";

  return (
    <article
      className={cn("flex flex-col gap-3 rounded-md bg-white p-4 lg:p-5", strip, post.important && "pt-5", forMyPole && "rounded-l-none border-l-[5px]")}
      style={forMyPole ? { borderLeftColor: targetPoles[0].color } : undefined}
    >
      <header className="flex items-center gap-2.5">
        <Avatar person={author ?? { full_name: post.author_name ?? "?" }} size={32} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold">{post.author_name ?? "Le bureau"}</p>
          <p className="text-[12px] text-muted">
            {KIND_LABEL[post.kind]}, {ago(post.created_at)}
          </p>
        </div>
        {post.important && <span className="rounded-full bg-brand px-2.5 py-1 text-[12px] font-bold text-ink">Important</span>}
      </header>

      {post.kind !== "evenement" && (
        <div className="flex flex-col gap-1.5">
          <h3 className="font-display text-[21px] leading-tight">{post.title}</h3>
          {post.body && <p className={cn("whitespace-pre-wrap text-[15px] leading-relaxed", compact && "line-clamp-3")}>{post.body}</p>}
        </div>
      )}

      {post.kind === "sondage" && post.options && (
        <div className="flex flex-col gap-2" role="group" aria-label={`Réponses au sondage ${post.title}`}>
          {post.options.map((opt) => {
            const pct = post.total_votes ? Math.round((opt.votes / post.total_votes) * 100) : 0;
            const mine = post.my_vote === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={closed || busy}
                onClick={() => vote(opt.id)}
                aria-pressed={mine}
                className={cn(
                  "relative flex min-h-12 items-center justify-between gap-3 overflow-hidden rounded-md border-2 px-4 text-left text-[15px] font-semibold transition-colors",
                  mine ? "border-brand" : "border-[#D9DEE8] hover:border-ink",
                  closed && "cursor-default"
                )}
              >
                {showResults && (
                  <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 transition-[width] duration-500", mine ? "bg-brand-soft" : "bg-paper")} style={{ width: `${pct}%` }} />
                )}
                <span className="relative flex items-center gap-2">
                  {mine && (
                    <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full bg-brand text-ink">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M5 12.5l4.5 4.5L19 7.5" />
                      </svg>
                    </span>
                  )}
                  {opt.label}
                </span>
                {showResults && <span className="relative shrink-0 text-[14px] text-muted">{pct} %</span>}
              </button>
            );
          })}
          <p className="text-[13px] text-muted">
            {plural(post.total_votes, "vote", "votes")}
            {post.closes_at && (closed ? ", sondage terminé" : `, jusqu'au ${formatDateTime(post.closes_at).toLowerCase()}`)}
            {!closed && post.my_vote && ". Tu peux changer ton vote."}
            {!closed && !post.my_vote && !o.isStaff && ". Les résultats s'affichent après ton vote."}
          </p>
          {o.isStaff && !compact && <PollVoters post={post} />}
        </div>
      )}

      {post.kind === "evenement" && post.event_starts_at && (
        <div className="flex gap-4">
          <div className="flex w-16 shrink-0 flex-col items-center justify-center rounded-md bg-ink py-2 text-white">
            <span className="text-[12px] font-semibold uppercase text-ink-muted">
              {new Date(post.event_starts_at).toLocaleDateString("fr-FR", { month: "short" }).replace(".", "")}
            </span>
            <span className="font-display text-[30px] leading-none">{new Date(post.event_starts_at).getDate()}</span>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            {targetPoles.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {forMyPole ? (
                  <span className="rounded-full px-2.5 py-0.5 text-[12px] font-bold text-white" style={{ background: targetPoles[0].color }}>
                    Ton pôle
                  </span>
                ) : null}
                {targetPoles.map((p) => (
                  <span key={p.id} className="inline-flex items-center gap-1.5 rounded-full border border-rule px-2.5 py-0.5 text-[12px] font-semibold text-muted">
                    <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: p.color }} />
                    Pôle {p.name}
                  </span>
                ))}
                {openToMe && <span className="text-[12px] text-muted">Ouverte à tous</span>}
              </div>
            )}
            <h3 className="font-display text-[21px] leading-tight">{post.event_title ?? post.title}</h3>
            <p className="text-[14px] text-muted">
              {new Date(post.event_starts_at).toLocaleDateString("fr-FR", { weekday: "long" })}, {hourLabel(post.event_starts_at)}
              {post.event_ends_at ? ` – ${hourLabel(post.event_ends_at)}` : ""}
              {post.event_place ? `, ${post.event_place}` : ""}
            </p>
            <p className="text-[14px] font-semibold">{post.going_count > 0 ? plural(post.going_count, "personne vient", "personnes viennent") : "Personne n'a encore répondu"}</p>
            {forMyPole && !eventPast && <p className="text-[14px]">Ta présence est attendue.</p>}
            {openToMe && !eventPast && (
              <p className="text-[14px] text-muted">
                Surtout pour {targetPoles.length > 1 ? "les pôles" : "le pôle"} {poleNames}. Tu peux venir si le sujet t'intéresse.
              </p>
            )}
          </div>
        </div>
      )}
      {post.kind === "evenement" &&
        (eventPast ? (
          <p className="text-[14px] text-muted">Événement terminé.</p>
        ) : openToMe ? (
          <div className="flex flex-wrap items-center gap-2">
            {post.my_response === "oui" ? (
              <>
                <span className="text-[15px] font-bold text-done">Tu viens ✓</span>
                <Button variant="link" disabled={busy} onClick={() => answer("non")}>
                  Je ne viens plus
                </Button>
              </>
            ) : (
              <Button variant="secondary" disabled={busy} onClick={() => answer("oui")}>
                Je viens aussi
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant={post.my_response === "oui" ? "primary" : "secondary"} disabled={busy} onClick={() => answer("oui")} aria-pressed={post.my_response === "oui"}>
              {post.my_response === "oui" ? "Je viens ✓" : "Je viens"}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => answer("non")} aria-pressed={post.my_response === "non"} className={cn(post.my_response === "non" && "bg-paper")}>
              {post.my_response === "non" ? "Je ne viens pas ✓" : "Je ne viens pas"}
            </Button>
          </div>
        ))}

      {!compact && o.isStaff && (
        <Button variant="link" className="self-start text-[14px] text-late decoration-late" onClick={() => setConfirm(true)}>
          Supprimer
        </Button>
      )}
      {compact && (
        <Link href={`/org/${o.org.id}/annonces`} className="self-start text-[14px] font-bold underline decoration-brand decoration-2 underline-offset-4">
          Voir toutes les annonces
        </Link>
      )}
      <ConfirmSheet
        open={confirm}
        title="Supprimer cette annonce ?"
        message={post.kind === "evenement" ? "L'annonce disparaît du canal. L'événement lui-même reste dans l'agenda." : "Elle disparaît du canal pour tout le monde, avec ses votes."}
        confirmLabel="Supprimer"
        danger
        busy={busy}
        onClose={() => setConfirm(false)}
        onConfirm={remove}
      />
    </article>
  );
}

/** Publier une information ou un sondage (bureau). */
export function ComposerSheet({ open, onClose, onPosted }: { open: boolean; onClose: () => void; onPosted: () => void }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [kind, setKind] = useState<"info" | "sondage">("info");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [important, setImportant] = useState(false);
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [closes, setCloses] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setKind("info");
    setTitle("");
    setBody("");
    setImportant(false);
    setOptions(["", ""]);
    setCloses("");
    setError(null);
  }, [open]);

  async function publish(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return setError(kind === "sondage" ? "Écris la question du sondage." : "Donne un titre à l'annonce.");
    const opts = options.map((x) => x.trim()).filter(Boolean);
    if (kind === "sondage" && opts.length < 2) return setError("Un sondage demande au moins 2 réponses.");
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("post_announcement", {
      p_org: o.org.id,
      p_kind: kind,
      p_title: title.trim(),
      p_body: body.trim() || null,
      p_important: kind === "info" ? important : false,
      p_options: kind === "sondage" ? opts : null,
      p_closes_at: kind === "sondage" && closes ? new Date(closes).toISOString() : null,
    });
    setBusy(false);
    if (error) return setError(error.message);
    toast(kind === "sondage" ? "Sondage publié. Les membres sont prévenus." : "Annonce publiée. Les membres sont prévenus.");
    onPosted();
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Nouvelle annonce">
      <form onSubmit={publish} className="flex flex-col gap-3.5">
        <Segmented
          label="Type d'annonce"
          value={kind}
          onChange={setKind}
          options={[
            { value: "info", label: "Information" },
            { value: "sondage", label: "Sondage" },
          ]}
        />
        <Field label={kind === "sondage" ? "Question" : "Titre"}>
          <input className={inputClass} value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} placeholder={kind === "sondage" ? "Quelle date pour le gala ?" : "Réunion générale jeudi"} />
        </Field>
        <Field label={kind === "sondage" ? "Précisions (facultatif)" : "Message"}>
          <textarea className={cn(inputClass, "min-h-28 py-2.5")} value={body} maxLength={4000} onChange={(e) => setBody(e.target.value)} />
        </Field>
        {kind === "sondage" ? (
          <div className="flex flex-col gap-2">
            <span className="text-[13px] font-semibold text-muted">Réponses possibles</span>
            {options.map((opt, i) => (
              <div key={i} className="flex gap-2">
                <input
                  className={inputClass}
                  value={opt}
                  maxLength={120}
                  onChange={(e) => setOptions((l) => l.map((x, j) => (j === i ? e.target.value : x)))}
                  placeholder={`Réponse ${i + 1}`}
                  aria-label={`Réponse ${i + 1}`}
                />
                {options.length > 2 && (
                  <Button variant="link" className="shrink-0 text-late decoration-late" onClick={() => setOptions((l) => l.filter((_, j) => j !== i))} aria-label={`Retirer la réponse ${i + 1}`}>
                    Retirer
                  </Button>
                )}
              </div>
            ))}
            {options.length < 8 && (
              <Button variant="secondary" className="self-start" onClick={() => setOptions((l) => [...l, ""])}>
                Ajouter une réponse
              </Button>
            )}
            <Field label="Fin du sondage (facultatif)">
              <input type="datetime-local" className={inputClass} value={closes} onChange={(e) => setCloses(e.target.value)} />
            </Field>
          </div>
        ) : (
          <Switch checked={important} onChange={setImportant} label="Information importante (mise en avant)" />
        )}
        <p className="text-[13px] text-muted">Tous les membres de {o.org.name} reçoivent une notification.</p>
        <ErrorText error={error} />
        <Button type="submit" disabled={busy}>
          {busy ? "Publication…" : kind === "sondage" ? "Publier le sondage" : "Publier l'annonce"}
        </Button>
      </form>
    </Sheet>
  );
}


/** Bureau : qui a répondu à quoi, et qui n'a pas encore répondu. Les membres ne voient que les pourcentages. */
function PollVoters({ post }: { post: Post }) {
  const o = useOrg();
  const supabase = useMemo(() => createClient(), []);
  const [open, setOpen] = useState(false);
  const [voters, setVoters] = useState<{ option_id: string; user_id: string; full_name: string }[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    supabase.rpc("poll_voters", { p_announcement: post.id }).then(({ data, error }: any) => {
      if (error) setError(error.message);
      else setVoters(data ?? []);
    });
  }, [open, post.id, post.total_votes, supabase]);

  const voted = new Set((voters ?? []).map((v) => v.user_id));
  const missing = o.members.filter((m) => m.profiles && !voted.has(m.user_id));

  return (
    <div className="rounded-md bg-paper/70">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center justify-between gap-2 px-3 text-left text-[14px] font-bold">
        <span className="flex flex-col py-1.5 leading-tight">
          Qui a répondu ?
          <span className="text-[12px] font-semibold text-muted">Visible par le bureau seulement</span>
        </span>
        <span className="flex shrink-0 items-center text-muted">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={cn("transition-transform", open && "rotate-180")}>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 px-3 pb-3">
          <ErrorText error={error} />
          {voters === null && !error && <p className="text-[13px] text-muted">Chargement…</p>}
          {voters &&
            (post.options ?? []).map((opt) => {
              const list = voters.filter((v) => v.option_id === opt.id);
              return (
                <div key={opt.id} className="flex flex-col gap-1.5">
                  <p className="text-[13px] font-bold">
                    {opt.label} <span className="font-semibold text-muted">({list.length})</span>
                  </p>
                  {list.length === 0 ? (
                    <p className="text-[13px] text-muted">Personne</p>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {list.map((v) => (
                        <span key={v.user_id} className="flex items-center gap-1.5 rounded-full bg-white py-0.5 pl-0.5 pr-2.5 text-[13px] font-semibold">
                          <Avatar person={o.profileById[v.user_id] ?? { full_name: v.full_name }} size={22} />
                          {v.full_name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          {voters && missing.length > 0 && (
            <div className="flex flex-col gap-1.5 border-t border-rule pt-2.5">
              <p className="text-[13px] font-bold">
                Pas encore répondu <span className="font-semibold text-muted">({missing.length})</span>
              </p>
              <p className="text-[13px] text-muted">{missing.map((m) => personName(m.profiles)).join(", ")}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
