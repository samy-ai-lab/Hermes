"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatDateTime } from "@/lib/format";
import { Empty, Loading, cn } from "@/components/ui";

function hrefOf(n: any) {
  if (n.type === "join_request") return "/admin";
  if ((n.type === "announcement" || n.type === "event_announce") && n.org_id) return `/org/${n.org_id}/annonces`;
  if (n.type?.startsWith("event") && n.org_id) return `/org/${n.org_id}/agenda`;
  if (n.mission_id && n.org_id) return `/org/${n.org_id}/mission/${n.mission_id}${String(n.type ?? "").startsWith("chat") ? "#discussion" : ""}`;
  if (n.org_id) return `/org/${n.org_id}`;
  return "/home";
}

export default function Notifications() {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<any[] | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("notifications").select("*, organizations(name, color)").order("created_at", { ascending: false }).limit(100);
      setItems(data ?? []);
      await supabase.rpc("mark_all_read");
    })();
  }, [supabase]);

  const unread = (items ?? []).filter((n) => !n.read_at).length;

  return (
    <main className="min-h-dvh bg-paper">
      <header className="rounded-b-[32px] bg-ink px-5 pb-6 pt-[max(env(safe-area-inset-top),1rem)] text-white">
        <div className="mx-auto max-w-2xl">
          <button type="button" onClick={() => history.back()} className="flex min-h-11 items-center text-[15px] font-semibold text-ink-muted hover:text-white">
            Retour
          </button>
          <h1 className="mt-2 font-display text-[38px] leading-none">Notifications</h1>
          <p className="mt-2 text-[15px] text-ink-muted">{unread ? `${unread} nouvelle${unread > 1 ? "s" : ""}` : "Tout est lu."}</p>
        </div>
      </header>
      <div className="mx-auto flex max-w-2xl flex-col gap-2 px-5 py-5">
        {items === null && <Loading />}
        {items?.length === 0 && <Empty>Rien de neuf pour l'instant.</Empty>}
        {items?.map((n) => (
          <Link
            key={n.id}
            href={hrefOf(n)}
            className={cn("flex gap-3 rounded-md bg-white p-4 shadow-card transition-shadow hover:shadow-lift", !n.read_at && "border-l-4 border-brand")}
          >
            <span aria-hidden="true" className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: n.organizations?.color ?? "#2F5BEA" }} />
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-bold">{n.title}</span>
              {n.body && <span className="block text-[14px] text-muted">{n.body}</span>}
              <span className="mt-1 block text-[12px] text-muted">
                {n.organizations?.name ? `${n.organizations.name}, ` : ""}
                {formatDateTime(n.created_at).toLowerCase()}
              </span>
            </span>
          </Link>
        ))}
      </div>
    </main>
  );
}
