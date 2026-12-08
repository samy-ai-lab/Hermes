"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOrg } from "@/lib/org-context";
import { PageBody, PageHeader } from "@/components/page-header";
import { Icon, cn } from "@/components/ui";

type Chat = {
  mission_id: string;
  title: string;
  status: string;
  color: string | null;
  is_personal: boolean;
  participants: number;
  last_at: string;
  last_author: string | null;
  last_author_id: string | null;
  last_text: string | null;
  unread: number;
  mentioned: boolean;
};
type Channel = { last_title: string | null; last_kind: string | null; last_at: string | null; last_author: string | null; todo: number };

/** Heure façon messagerie : 11:07, hier, lun., 3 déc. */
function when(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  const days = Math.floor((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  if (days <= 0) return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  if (days === 1) return "hier";
  if (days < 7) return d.toLocaleDateString("fr-FR", { weekday: "short" });
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }).replace(".", "");
}

const initials = (t: string) =>
  t
    .split(/\s+/)
    .filter((w) => w.length > 2 || /^[A-Z0-9]/.test(w))
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("") || t.slice(0, 2).toUpperCase();

const KIND: Record<string, string> = { sondage: "Sondage", evenement: "Événement", info: "Info" };

/**
 * Messages : le canal d'annonces de l'asso, épinglé en haut, puis les discussions
 * des tâches collaboratives, la plus récente d'abord — comme une messagerie.
 */
export default function MessagesPage() {
  const o = useOrg();
  const supabase = useMemo(() => createClient(), []);
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [channel, setChannel] = useState<Channel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    const [c, s] = await Promise.all([supabase.rpc("my_chats", { p_org: o.org.id }), supabase.rpc("channel_summary", { p_org: o.org.id })]);
    if (c.error) return setError("Les messages ne sont pas encore disponibles : la base doit être mise à jour (migration 0019).");
    setError(null);
    setChats(c.data ?? []);
    setChannel(s.data?.[0] ?? null);
  }, [o.org.id, supabase]);

  useEffect(() => {
    load();
    let t: any;
    const soon = () => {
      clearTimeout(t);
      t = setTimeout(load, 300);
    };
    const ch = supabase
      .channel(`messages-${o.org.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "mission_messages", filter: `org_id=eq.${o.org.id}` }, soon)
      .on("postgres_changes", { event: "*", schema: "public", table: "announcements", filter: `org_id=eq.${o.org.id}` }, soon)
      .subscribe();
    return () => {
      clearTimeout(t);
      supabase.removeChannel(ch);
    };
  }, [load, o.org.id, supabase]);

  const shown = (chats ?? []).filter((c) => c.title.toLowerCase().includes(q.trim().toLowerCase()));
  const unreadTotal = (chats ?? []).reduce((n, c) => n + c.unread, 0) + (channel?.todo ?? 0);

  return (
    <>
      <PageHeader
        title="Messages"
        subtitle={unreadTotal ? `${unreadTotal} à lire ou à répondre.` : "Le canal de l'asso et tes discussions."}
        width="lg:max-w-3xl"
      />
      <PageBody className="lg:max-w-3xl">
        {error && <p className="rounded-md bg-late-soft px-4 py-3 text-[14px] font-semibold text-late">{error}</p>}

        {(chats?.length ?? 0) > 8 && (
          <input type="search" className="min-h-11 rounded-full border-[1.5px] border-[#8A94AB] bg-white px-4 text-[15px]" placeholder="Chercher une discussion" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Chercher une discussion" />
        )}

        <div className="overflow-hidden rounded-md bg-white shadow-card">
          {/* Canal d'annonces, épinglé */}
          <Link href={`/org/${o.org.id}/annonces`} className="flex min-h-[72px] items-center gap-3 border-b border-rule bg-paper/60 px-4 py-3 hover:bg-paper">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ink text-white">
              <Icon name="annonces" size={22} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-2">
                <span className="truncate text-[16px] font-bold">Annonces {o.org.name}</span>
                <Icon name="pin" size={13} />
              </span>
              <span className={cn("block truncate text-[14px]", channel?.todo ? "font-semibold text-ink" : "text-muted")}>
                {channel?.last_title
                  ? `${channel.last_kind ? `${KIND[channel.last_kind] ?? ""} : ` : ""}${channel.last_title}`
                  : "Les infos, sondages et événements de l'asso"}
              </span>
            </span>
            <span className="flex shrink-0 flex-col items-end gap-1">
              <span className={cn("text-[12px]", channel?.todo ? "font-bold text-brand-ink" : "text-muted")}>{when(channel?.last_at ?? null)}</span>
              {!!channel?.todo && (
                <span className="grid h-[22px] min-w-[22px] place-items-center rounded-full bg-brand px-1.5 text-[12px] font-bold text-ink" aria-label={`${channel.todo} à répondre`}>
                  {channel.todo}
                </span>
              )}
            </span>
          </Link>

          {/* Discussions des tâches collaboratives */}
          {chats === null && !error && <p className="px-4 py-4 text-[14px] text-muted">Chargement…</p>}
          {chats?.length === 0 && (
            <div className="px-5 py-8 text-center">
              <p className="text-[16px] font-bold">Pas encore de discussion</p>
              <p className="mx-auto mt-1 max-w-sm text-[14px] text-muted">
                Une mission « collaborative » ouvre une discussion entre ses participants. Active l'option en créant une mission, ou sur une mission existante.
              </p>
            </div>
          )}
          {shown.map((c) => {
            const mine = c.last_author_id === o.me?.id;
            const done = c.status === "valide";
            return (
              <Link
                key={c.mission_id}
                href={`/org/${o.org.id}/mission/${c.mission_id}#discussion`}
                className="flex min-h-[72px] items-center gap-3 border-b border-rule px-4 py-3 last:border-b-0 hover:bg-paper"
              >
                <span
                  className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full text-[15px] font-bold text-white", done && "opacity-60")}
                  style={{ background: c.color || o.colorOf({ id: c.mission_id }) }}
                  aria-hidden="true"
                >
                  {initials(c.title)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className={cn("truncate text-[16px]", c.unread ? "font-bold" : "font-semibold")}>{c.title}</span>
                    {c.is_personal && <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand-ink">Perso</span>}
                    {done && <span className="shrink-0 text-[12px] text-muted">terminée</span>}
                  </span>
                  <span className={cn("block truncate text-[14px]", c.unread ? "font-semibold text-ink" : "text-muted")}>
                    {c.last_text ? `${mine ? "Toi" : (c.last_author ?? "").split(" ")[0]} : ${c.last_text}` : `${c.participants} participant${c.participants > 1 ? "s" : ""}, aucun message`}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className={cn("text-[12px]", c.unread ? "font-bold text-brand-ink" : "text-muted")}>{when(c.last_at)}</span>
                  {c.unread > 0 && (
                    <span className="grid h-[22px] min-w-[22px] place-items-center rounded-full bg-brand px-1.5 text-[12px] font-bold text-ink" aria-label={`${c.unread} non lus`}>
                      {c.mentioned ? "@" : ""}
                      {c.unread}
                    </span>
                  )}
                </span>
              </Link>
            );
          })}
          {chats && chats.length > 0 && shown.length === 0 && <p className="px-4 py-4 text-[14px] text-muted">Aucune discussion ne correspond.</p>}
        </div>

      </PageBody>
    </>
  );
}
