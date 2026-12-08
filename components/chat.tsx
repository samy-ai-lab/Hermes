"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOrg } from "@/lib/org-context";
import { useToast } from "@/components/providers";
import { Avatar, Button, Icon, Sheet, Switch, cn, inputClass } from "@/components/ui";
import { ACCEPT, fileLabel, isImage, mimeOf, safeName, sizeLabel, toDrafts } from "@/lib/resources";
import { personName } from "@/lib/format";

// =====================================================================
// Création : interrupteur « Tâche collaborative » et choix des participants
// =====================================================================

export function CollabFields({
  enabled,
  onEnabled,
  people,
  selected,
  onSelected,
}: {
  enabled: boolean;
  onEnabled: (v: boolean) => void;
  people: any[];
  selected: string[];
  onSelected: (ids: string[]) => void;
}) {
  const [q, setQ] = useState("");
  const shown = people.filter((p) => personName(p).toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (id: string) => onSelected(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <div className="flex flex-col gap-2.5 rounded-md border-2 border-rule p-3">
      <Switch checked={enabled} onChange={onEnabled} label="Tâche collaborative" />
      <p className="-mt-1 text-[13px] text-muted">Plusieurs personnes, avec une discussion pour avancer ensemble, montrer des pistes et prendre des décisions.</p>
      {enabled && (
        <div className="flex flex-col gap-2">
          <span className="text-[14px] font-semibold">Qui participe ? {selected.length > 0 && <span className="text-muted">({selected.length})</span>}</span>
          {selected.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {selected.map((id) => {
                const p = people.find((x) => x.id === id);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => toggle(id)}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-brand-soft px-3 text-[13px] font-bold text-brand-ink hover:bg-[#FFD6C7]"
                    aria-label={`Retirer ${p ? personName(p) : ""}`}
                  >
                    {p ? personName(p) : "?"} <Icon name="close" size={14} />
                  </button>
                );
              })}
            </div>
          )}
          {people.length > 7 && <input className={inputClass} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher un nom" aria-label="Chercher un participant" />}
          <div className="max-h-48 overflow-y-auto rounded-md border border-rule bg-white">
            {shown.map((p) => (
              <label key={p.id} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-rule px-3 last:border-b-0 hover:bg-paper">
                <input type="checkbox" className="h-5 w-5 accent-[#FF6B3D]" checked={selected.includes(p.id)} onChange={() => toggle(p.id)} />
                <Avatar person={p} size={26} />
                <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{personName(p)}</span>
              </label>
            ))}
            {shown.length === 0 && <p className="px-3 py-3 text-[14px] text-muted">Personne à proposer.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

// =====================================================================
// Discussion d'une tâche collaborative
// =====================================================================

type Msg = {
  id: string;
  kind: "texte" | "vote";
  body: string | null;
  author_id: string;
  author_name: string;
  created_at: string;
  edited_at: string | null;
  reply_to: string | null;
  reply_author: string | null;
  reply_body: string | null;
  mentions: string[];
  file_path: string | null;
  file_name: string | null;
  mime: string | null;
  size_bytes: number | null;
  decision: boolean;
  decided_by_name: string | null;
  decided_at: string | null;
  deleted: boolean;
  deleted_by_staff: boolean;
  options: { id: string; label: string; votes: number; voters: string[] }[] | null;
  my_vote: string | null;
  total_votes: number;
};

const EDIT_WINDOW = 15 * 60 * 1000;
const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
const dayLabel = (iso: string) => {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Aujourd'hui";
  if (d.toDateString() === y.toDateString()) return "Hier";
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
};
const firstName = (p: any) => (personName(p) || "").split(" ")[0];

/** Met en valeur les @Prénom dans un message. */
function RichText({ text }: { text: string }) {
  const parts = text.split(/(@[\p{L}\p{M}'-]+)/u);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("@") ? (
          <span key={i} className="font-bold text-run">
            {part}
          </span>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export function MissionChat({ mission }: { mission: any }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<Record<string, string>>({}); // id -> @Prénom
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [editing, setEditing] = useState<Msg | null>(null);
  const [voteMode, setVoteMode] = useState(false);
  const [voteOptions, setVoteOptions] = useState<string[]>(["", ""]);
  const [file, setFile] = useState<{ file: File; preview?: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const firstLoad = useRef(true);

  const meId = o.me?.id as string;
  const participants = useMemo(() => {
    const list = o.assigneesOf(mission.id);
    const creator = o.profileById[mission.created_by];
    return creator && !list.some((p: any) => p.id === creator.id) ? [creator, ...list] : list;
  }, [o, mission.id, mission.created_by]);
  const amParticipant = participants.some((p: any) => p.id === meId);
  const canManage = o.canManage(mission);
  const closed = ["valide", "annule"].includes(mission.status);
  const canWrite = !closed && (amParticipant || canManage);
  const isStaff = o.isStaff;

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc("chat_feed", { p_mission: mission.id });
    if (error) return setError(error.message);
    setError(null);
    const list: Msg[] = data ?? [];
    setMsgs(list);
    const imgs = list.filter((m) => m.file_path && isImage(m.mime)).map((m) => m.file_path!);
    if (imgs.length) {
      const { data: signed } = await supabase.storage.from("ressources").createSignedUrls(imgs, 3600);
      const map: Record<string, string> = {};
      (signed ?? []).forEach((s: any) => s.signedUrl && (map[s.path] = s.signedUrl));
      setUrls(map);
    }
    await supabase.rpc("mark_chat_read", { p_mission: mission.id });
    o.refreshUnread();
  }, [mission.id, supabase]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load();
    let t: any;
    const soon = () => {
      clearTimeout(t);
      t = setTimeout(load, 200);
    };
    const ch = supabase
      .channel(`chat-${mission.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "mission_messages", filter: `mission_id=eq.${mission.id}` }, soon)
      .on("postgres_changes", { event: "*", schema: "public", table: "mission_votes", filter: `mission_id=eq.${mission.id}` }, soon)
      .subscribe();
    return () => {
      clearTimeout(t);
      supabase.removeChannel(ch);
    };
  }, [load, mission.id, supabase]);

  // Défile vers le dernier message à l'ouverture et à chaque nouveau message.
  const count = msgs?.length ?? 0;
  useEffect(() => {
    const el = listRef.current;
    if (!el || !count) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (firstLoad.current || nearBottom) {
      el.scrollTop = el.scrollHeight;
      firstLoad.current = false;
    }
  }, [count]);

  // ---------- Mentions ----------
  const mentionable = useMemo(() => {
    const ids = new Set<string>(participants.map((p: any) => p.id));
    // Le respo du pôle et le bureau peuvent aussi être appelés.
    o.poleMembers.filter((pm: any) => pm.pole_id === mission.pole_id && pm.role === "respo").forEach((pm: any) => ids.add(pm.user_id));
    o.members.filter((m: any) => ["president", "bureau"].includes(m.role)).forEach((m: any) => ids.add(m.user_id));
    ids.delete(meId);
    return Array.from(ids)
      .map((id) => o.profileById[id])
      .filter(Boolean);
  }, [participants, o.poleMembers, o.members, o.profileById, mission.pole_id, meId]);
  const suggestions = mentionQuery === null ? [] : mentionable.filter((p: any) => personName(p).toLowerCase().includes(mentionQuery.toLowerCase())).slice(0, 6);

  function onType(v: string) {
    setText(v);
    const el = inputRef.current;
    const upto = v.slice(0, el?.selectionStart ?? v.length);
    const m = upto.match(/(?:^|\s)@([\p{L}\p{M}'-]*)$/u);
    setMentionQuery(m ? m[1] : null);
  }
  function pickMention(p: any) {
    const el = inputRef.current;
    const pos = el?.selectionStart ?? text.length;
    const before = text.slice(0, pos).replace(/@([\p{L}\p{M}'-]*)$/u, `@${firstName(p)} `);
    const next = before + text.slice(pos);
    setText(next);
    setMentions((m) => ({ ...m, [p.id]: `@${firstName(p)}` }));
    setMentionQuery(null);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(before.length, before.length);
    });
  }

  // ---------- Envoyer ----------
  async function pickFile(files: File[]) {
    if (!files[0]) return;
    const { drafts, refused } = await toDrafts([files[0]]);
    if (refused.length) return toast(refused.join(" · "), "error");
    const d = drafts[0];
    if (d && d.kind !== "lien") setFile({ file: d.file, preview: d.preview });
  }

  function resetComposer() {
    setText("");
    setMentions({});
    setReplyTo(null);
    setVoteMode(false);
    setVoteOptions(["", ""]);
    if (file?.preview) URL.revokeObjectURL(file.preview);
    setFile(null);
  }

  async function send() {
    if (sending) return;
    const body = text.trim();
    if (editing) {
      setSending(true);
      const { error } = await supabase.rpc("edit_message", { p_message: editing.id, p_body: body });
      setSending(false);
      if (error) return toast(error.message, "error");
      setEditing(null);
      setText("");
      return load();
    }
    const opts = voteOptions.map((x) => x.trim()).filter(Boolean);
    if (voteMode && (!body || opts.length < 2)) return toast("Écris la question et au moins deux choix.", "error");
    if (!voteMode && !body && !file) return;
    setSending(true);
    let path: string | null = null;
    if (file) {
      path = `${mission.id}/chat-${Date.now()}-${safeName(file.file.name)}`;
      const up = await supabase.storage.from("ressources").upload(path, file.file, { contentType: mimeOf(file.file) });
      if (up.error) {
        setSending(false);
        return toast(`Le fichier n'a pas pu être envoyé : ${up.error.message}`, "error");
      }
    }
    const ids = Object.entries(mentions)
      .filter(([, tag]) => body.includes(tag))
      .map(([id]) => id);
    const { error } = await supabase.rpc("post_message", {
      p_mission: mission.id,
      p_body: body || null,
      p_reply: replyTo?.id ?? null,
      p_mentions: ids,
      p_file_path: path,
      p_file_name: file ? file.file.name : null,
      p_mime: file ? mimeOf(file.file) : null,
      p_size: file ? file.file.size : null,
      p_vote_options: voteMode ? opts : null,
    });
    setSending(false);
    if (error) {
      if (path) await supabase.storage.from("ressources").remove([path]);
      return toast(error.message, "error");
    }
    resetComposer();
    firstLoad.current = true;
    load();
  }

  // ---------- Actions sur un message ----------
  async function vote(optionId: string) {
    const { error } = await supabase.rpc("vote_message", { p_option: optionId });
    if (error) return toast(error.message, "error");
    load();
  }
  async function decide(m: Msg, on: boolean) {
    const { error } = await supabase.rpc("set_decision", { p_message: m.id, p_on: on });
    if (error) return toast(error.message, "error");
    toast(on ? "Ajouté aux décisions" : "Retiré des décisions");
    load();
  }
  async function remove(m: Msg) {
    const { data, error } = await supabase.rpc("delete_message", { p_message: m.id });
    if (error) return toast(error.message, "error");
    if (data) await supabase.storage.from("ressources").remove([data as string]);
    toast(m.author_id === meId ? "Message supprimé" : "Message retiré");
    load();
  }
  async function openFile(m: Msg) {
    const { data } = await supabase.storage.from("ressources").createSignedUrl(m.file_path!, 600, { download: isImage(m.mime) ? undefined : m.file_name ?? undefined });
    if (data?.signedUrl) window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  }
  function startEdit(m: Msg) {
    setEditing(m);
    setReplyTo(null);
    setVoteMode(false);
    setText(m.body ?? "");
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  const decisions = (msgs ?? []).filter((m) => m.decision && !m.deleted);
  const now = Date.now();

  return (
    <div className="flex flex-col gap-3">
      {/* Participants */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex -space-x-2">
          {participants.slice(0, 6).map((p: any) => (
            <span key={p.id} className="rounded-full ring-2 ring-white" title={personName(p)}>
              <Avatar person={p} size={30} />
            </span>
          ))}
        </div>
        <p className="min-w-0 flex-1 text-[14px] text-muted">
          {participants.map((p: any) => (p.id === meId ? "toi" : firstName(p))).join(", ")}
        </p>
        {canManage && !closed && (
          <Button variant="link" onClick={() => setAdding(true)}>
            Participants
          </Button>
        )}
      </div>
      {!amParticipant && (
        <p className="rounded-md bg-paper px-3 py-2 text-[13px] text-muted">Tu lis cette discussion sans y participer : tu n'es pas notifié des messages, sauf si on te mentionne.</p>
      )}

      {/* Décisions prises */}
      {decisions.length > 0 && (
        <div className="rounded-md border-l-4 border-done bg-done-soft px-3 py-2.5">
          <p className="mb-1 flex items-center gap-1.5 text-[13px] font-bold text-done">
            <Icon name="pin" size={15} /> Décisions prises
          </p>
          <ul className="flex flex-col gap-1">
            {decisions.map((d) => {
              const winner = d.kind === "vote" && d.options ? [...d.options].sort((a, b) => b.votes - a.votes)[0] : null;
              return (
                <li key={d.id} className="text-[14px] text-ink">
                  {d.kind === "vote" ? (
                    <>
                      {d.body} : <strong>{winner?.label}</strong> <span className="text-muted">({winner?.votes} sur {d.total_votes})</span>
                    </>
                  ) : (
                    d.body || d.file_name
                  )}
                  <span className="text-[12px] text-muted"> · {d.decided_by_name}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* Fil */}
      <div ref={listRef} className="flex max-h-[62vh] min-h-[220px] flex-col gap-1 overflow-y-auto rounded-md bg-paper p-3" aria-live="polite">
        {error && <p className="text-[14px] font-semibold text-late">{error}</p>}
        {msgs === null && !error && <p className="text-[14px] text-muted">Chargement…</p>}
        {msgs?.length === 0 && (
          <div className="m-auto max-w-xs py-8 text-center">
            <p className="text-[15px] font-bold">Lancez la discussion</p>
            <p className="text-[14px] text-muted">Partagez une piste, une capture, ou lancez un vote pour trancher.</p>
          </div>
        )}
        {(msgs ?? []).map((m, i) => {
          const prev = msgs![i - 1];
          const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
          const grouped = !newDay && prev && prev.author_id === m.author_id && new Date(m.created_at).getTime() - new Date(prev.created_at).getTime() < 5 * 60000 && !m.reply_to;
          const mine = m.author_id === meId;
          const fresh = now - new Date(m.created_at).getTime() < EDIT_WINDOW;
          const author = o.profileById[m.author_id] ?? { full_name: m.author_name };
          return (
            <div key={m.id}>
              {newDay && <p className="my-2 text-center text-[12px] font-semibold text-muted first-letter:uppercase">{dayLabel(m.created_at)}</p>}
              <div className={cn("group flex gap-2.5 rounded-md px-1.5 py-1 hover:bg-white/70", m.decision && "bg-done-soft/60")}>
                <div className="w-8 shrink-0">{!grouped && <Avatar person={author} size={32} />}</div>
                <div className="min-w-0 flex-1">
                  {!grouped && (
                    <p className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
                      <span className="font-bold">{mine ? "Toi" : m.author_name}</span>
                      <span className="text-muted">{time(m.created_at)}</span>
                      {m.edited_at && !m.deleted && <span className="text-muted">modifié</span>}
                      {m.decision && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-done-soft px-2 py-0.5 text-[11px] font-bold text-done">
                          <Icon name="pin" size={11} /> Décision
                        </span>
                      )}
                    </p>
                  )}
                  {m.reply_to && !m.deleted && (
                    <p className="mt-0.5 truncate border-l-2 border-ink-line pl-2 text-[12px] text-muted">
                      <strong>{m.reply_author}</strong> : {m.reply_body ?? "message supprimé"}
                    </p>
                  )}

                  {m.deleted ? (
                    <p className="text-[14px] italic text-muted">{m.deleted_by_staff ? "Message retiré par le bureau" : "Message supprimé"}</p>
                  ) : (
                    <>
                      {m.body && m.kind === "texte" && (
                        <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">
                          <RichText text={m.body} />
                        </p>
                      )}
                      {m.file_path &&
                        (isImage(m.mime) ? (
                          <button type="button" onClick={() => openFile(m)} className="mt-1 block overflow-hidden rounded-md" aria-label={`Ouvrir ${m.file_name}`}>
                            {urls[m.file_path] ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={urls[m.file_path]} alt={m.file_name ?? ""} className="max-h-64 max-w-full rounded-md object-contain sm:max-w-sm" loading="lazy" />
                            ) : (
                              <span className="grid h-32 w-48 place-items-center rounded-md bg-white text-muted">
                                <Icon name="image" />
                              </span>
                            )}
                          </button>
                        ) : (
                          <button type="button" onClick={() => openFile(m)} className="mt-1 flex max-w-sm items-center gap-3 rounded-md bg-white p-2 text-left shadow-card">
                            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-sm bg-brand-soft text-[11px] font-bold text-brand-ink">{fileLabel(m.mime, m.file_name ?? "")}</span>
                            <span className="min-w-0">
                              <span className="block truncate text-[14px] font-bold underline decoration-brand decoration-2 underline-offset-4">{m.file_name}</span>
                              <span className="block text-[12px] text-muted">{sizeLabel(m.size_bytes)}</span>
                            </span>
                          </button>
                        ))}
                      {m.kind === "vote" && m.options && (
                        <div className="mt-1 max-w-md rounded-md border-2 border-rule bg-white p-3">
                          <p className="mb-2 flex items-center gap-1.5 text-[14px] font-bold">
                            <Icon name="poll" size={16} /> {m.body}
                          </p>
                          <div className="flex flex-col gap-1.5">
                            {m.options.map((opt) => {
                              const pct = m.total_votes ? Math.round((opt.votes / m.total_votes) * 100) : 0;
                              const chosen = m.my_vote === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  disabled={!canWrite}
                                  onClick={() => vote(opt.id)}
                                  title={opt.voters.join(", ")}
                                  className={cn(
                                    "relative flex min-h-10 items-center overflow-hidden rounded-sm border-2 px-3 text-left text-[14px] font-semibold disabled:cursor-default",
                                    chosen ? "border-brand" : "border-rule hover:border-ink-line"
                                  )}
                                >
                                  <span aria-hidden="true" className={cn("absolute inset-y-0 left-0", chosen ? "bg-brand-soft" : "bg-paper")} style={{ width: `${pct}%` }} />
                                  <span className="relative flex-1">
                                    {chosen && "✓ "}
                                    {opt.label}
                                  </span>
                                  <span className="relative text-[13px] text-muted">{opt.votes}</span>
                                </button>
                              );
                            })}
                          </div>
                          <p className="mt-1.5 text-[12px] text-muted">
                            {m.total_votes} vote{m.total_votes > 1 ? "s" : ""}
                            {canWrite ? " · tu peux changer ton vote" : ""}
                          </p>
                        </div>
                      )}

                      {/* Actions */}
                      <div className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] font-semibold text-muted sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                        {canWrite && (
                          <button type="button" className="min-h-8 hover:text-ink" onClick={() => (setReplyTo(m), setEditing(null), inputRef.current?.focus())}>
                            Répondre
                          </button>
                        )}
                        {canWrite && mine && fresh && m.kind === "texte" && (
                          <button type="button" className="min-h-8 hover:text-ink" onClick={() => startEdit(m)}>
                            Modifier
                          </button>
                        )}
                        {!closed && mine && fresh && (
                          <button type="button" className="min-h-8 hover:text-late" onClick={() => remove(m)}>
                            Supprimer
                          </button>
                        )}
                        {canManage && canWrite && (
                          <button type="button" className="min-h-8 hover:text-done" onClick={() => decide(m, !m.decision)}>
                            {m.decision ? "Retirer des décisions" : m.kind === "vote" ? "Garder le résultat comme décision" : "Marquer comme décision"}
                          </button>
                        )}
                        {isStaff && !(mine && fresh) && (
                          <button type="button" className="min-h-8 hover:text-late" onClick={() => remove(m)}>
                            Retirer
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Écrire */}
      {closed ? (
        <p className="rounded-md bg-paper px-3 py-2.5 text-[14px] text-muted">
          {mission.status === "valide" ? "Mission validée" : "Mission annulée"} : la discussion est en lecture seule.
        </p>
      ) : canWrite ? (
        <div className="relative flex flex-col gap-2">
          {(replyTo || editing) && (
            <div className="flex items-center gap-2 rounded-md bg-paper px-3 py-2 text-[13px]">
              <Icon name={editing ? "edit" : "reply"} size={15} />
              <span className="min-w-0 flex-1 truncate">
                {editing ? "Modification de ton message" : (
                  <>
                    Réponse à <strong>{replyTo!.author_name}</strong> : {replyTo!.body ?? replyTo!.file_name}
                  </>
                )}
              </span>
              <button
                type="button"
                aria-label="Annuler"
                className="grid h-8 w-8 place-items-center rounded-full hover:bg-white"
                onClick={() => {
                  setReplyTo(null);
                  if (editing) {
                    setEditing(null);
                    setText("");
                  }
                }}
              >
                <Icon name="close" size={15} />
              </button>
            </div>
          )}
          {file && (
            <div className="flex items-center gap-3 rounded-md bg-paper p-2">
              {file.preview ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={file.preview} alt="" className="h-12 w-12 rounded-sm object-cover" />
              ) : (
                <span className="grid h-12 w-12 place-items-center rounded-sm bg-brand-soft text-[11px] font-bold text-brand-ink">{fileLabel(file.file.type, file.file.name)}</span>
              )}
              <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{file.file.name}</span>
              <button type="button" aria-label="Retirer le fichier" className="grid h-9 w-9 place-items-center rounded-full hover:bg-white" onClick={() => setFile(null)}>
                <Icon name="close" size={16} />
              </button>
            </div>
          )}
          {voteMode && (
            <div className="flex flex-col gap-2 rounded-md border-2 border-rule bg-white p-3">
              <p className="text-[13px] font-semibold text-muted">Vote rapide : écris la question dans le message, puis les choix.</p>
              {voteOptions.map((v, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    className={inputClass}
                    value={v}
                    maxLength={80}
                    onChange={(e) => setVoteOptions((list) => list.map((x, j) => (j === i ? e.target.value : x)))}
                    placeholder={`Choix ${i + 1}`}
                    aria-label={`Choix ${i + 1}`}
                  />
                  {voteOptions.length > 2 && (
                    <button type="button" aria-label="Retirer ce choix" className="grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-paper" onClick={() => setVoteOptions((l) => l.filter((_, j) => j !== i))}>
                      <Icon name="close" size={16} />
                    </button>
                  )}
                </div>
              ))}
              {voteOptions.length < 6 && (
                <Button variant="link" className="self-start" onClick={() => setVoteOptions((l) => [...l, ""])}>
                  Ajouter un choix
                </Button>
              )}
            </div>
          )}
          {suggestions.length > 0 && (
            <ul className="absolute bottom-full left-0 z-20 mb-1 w-64 overflow-hidden rounded-md bg-white shadow-lift" role="listbox" aria-label="Mentionner">
              {suggestions.map((p: any) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickMention(p);
                    }}
                    className="flex min-h-11 w-full items-center gap-2.5 px-3 text-left text-[14px] font-semibold hover:bg-paper"
                  >
                    <Avatar person={p} size={24} /> {personName(p)}
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-end gap-1.5 rounded-[24px] border-2 border-ink-line bg-white p-1.5 focus-within:border-ink">
            {!editing && (
              <>
                <button type="button" aria-label="Joindre une image ou un fichier" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-paper hover:text-ink" onClick={() => fileRef.current?.click()}>
                  <Icon name="clip" size={20} />
                </button>
                <button
                  type="button"
                  aria-label="Lancer un vote rapide"
                  aria-pressed={voteMode}
                  className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-paper", voteMode ? "bg-brand-soft text-brand-ink" : "text-muted hover:text-ink")}
                  onClick={() => setVoteMode((v) => !v)}
                >
                  <Icon name="poll" size={20} />
                </button>
              </>
            )}
            <textarea
              ref={inputRef}
              rows={1}
              value={text}
              onChange={(e) => onType(e.target.value)}
              onPaste={(e) => {
                const f = Array.from(e.clipboardData.files ?? []) as File[];
                if (f.length) {
                  e.preventDefault();
                  pickFile(f);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
                  e.preventDefault();
                  if (suggestions.length) return pickMention(suggestions[0]);
                  send();
                }
                if (e.key === "Escape") setMentionQuery(null);
              }}
              placeholder={voteMode ? "La question du vote" : editing ? "Ton message" : "Écrire à l'équipe… (@ pour mentionner)"}
              aria-label="Message"
              className="max-h-40 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 text-[15px] outline-none"
              style={{ fieldSizing: "content" } as any}
            />
            <button
              type="button"
              onClick={send}
              disabled={sending || (!text.trim() && !file)}
              aria-label={editing ? "Enregistrer" : "Envoyer"}
              className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand text-ink shadow-[0_2px_0_#C9472A] disabled:opacity-40"
            >
              <Icon name={editing ? "check" : "send"} size={18} />
            </button>
          </div>
          <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={(e) => (pickFile(Array.from(e.target.files ?? []) as File[]), (e.target.value = ""))} />
        </div>
      ) : null}

      <ParticipantsSheet open={adding} onClose={() => setAdding(false)} mission={mission} participants={participants} />
    </div>
  );
}

/** Ajouter ou retirer des participants (créateur, respo du pôle, bureau). */
function ParticipantsSheet({ open, onClose, mission, participants }: { open: boolean; onClose: () => void; mission: any; participants: any[] }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const inMission = new Set(participants.map((p: any) => p.id));
  // Le bureau peut ajouter tout le monde ; un respo, les membres du pôle ; le créateur d'une mission perso, toute l'asso.
  const candidates = (o.isStaff || (mission.is_personal && mission.created_by === o.me?.id)
    ? o.members.map((m: any) => m.profiles)
    : o.poleMembers.filter((pm: any) => pm.pole_id === mission.pole_id).map((pm: any) => pm.profiles)
  ).filter((p: any) => p && !inMission.has(p.id));

  async function add(p: any) {
    setBusy(p.id);
    const { error } = await supabase.rpc("assign_mission", { p_mission: mission.id, p_pole: null, p_user: p.id });
    setBusy(null);
    if (error) return toast(error.message, "error");
    toast(`${personName(p)} participe`);
    o.reload();
  }
  async function removeP(p: any) {
    setBusy(p.id);
    const { error } = await supabase.from("mission_assignees").delete().eq("mission_id", mission.id).eq("user_id", p.id);
    setBusy(null);
    if (error) return toast(error.message, "error");
    toast(`${personName(p)} ne participe plus`);
    o.reload();
  }

  return (
    <Sheet open={open} onClose={onClose} title="Participants">
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col">
          {participants.map((p: any) => (
            <li key={p.id} className="flex min-h-12 items-center gap-3 border-b border-rule last:border-b-0">
              <Avatar person={p} size={30} />
              <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{personName(p)}</span>
              {p.id === mission.created_by ? (
                <span className="text-[12px] text-muted">A créé la mission</span>
              ) : (
                <Button variant="link" className="text-late decoration-late" disabled={busy === p.id} onClick={() => removeP(p)}>
                  Retirer
                </Button>
              )}
            </li>
          ))}
        </ul>
        {candidates.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-[14px] font-bold">Ajouter</p>
            <div className="max-h-60 overflow-y-auto rounded-md border border-rule">
              {candidates.map((p: any) => (
                <button key={p.id} type="button" disabled={busy === p.id} onClick={() => add(p)} className="flex min-h-12 w-full items-center gap-3 border-b border-rule px-3 text-left last:border-b-0 hover:bg-paper">
                  <Avatar person={p} size={28} />
                  <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{personName(p)}</span>
                  <span className="text-[13px] font-bold text-brand-ink">+ Ajouter</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
}

/** Pastille de messages non lus, pour les listes. */
export function UnreadBadge({ missionId, className }: { missionId: string; className?: string }) {
  const o = useOrg();
  const u = o.unreadOf(missionId);
  if (!u || u.unread === 0) return null;
  return (
    <span
      className={cn("inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-2 py-0.5 text-[12px] font-bold text-ink", className)}
      title={`${u.unread} message${u.unread > 1 ? "s" : ""} non lu${u.unread > 1 ? "s" : ""}`}
    >
      <Icon name="chat" size={12} />
      {u.mentioned ? "@" : ""}
      {u.unread}
    </span>
  );
}
