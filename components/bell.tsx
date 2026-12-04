"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Icon } from "@/components/ui";

export function useUnreadCount() {
  const supabase = useMemo(() => createClient(), []);
  const [count, setCount] = useState(0);
  useEffect(() => {
    let channel: any;
    async function load() {
      const { count } = await supabase.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null);
      setCount(count ?? 0);
    }
    load();
    supabase.auth.getUser().then(({ data }: any) => {
      if (!data.user) return;
      channel = supabase
        .channel(`notif-${data.user.id}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${data.user.id}` }, () => load())
        .subscribe();
    });
    return () => {
      if (channel) supabase.removeChannel(channel);
    };
  }, [supabase]);
  return count;
}

export function Bell({ onInk = false }: { onInk?: boolean }) {
  const count = useUnreadCount();
  return (
    <Link
      href="/notifications"
      aria-label={count > 0 ? `Notifications, ${count} non lues` : "Notifications"}
      className={`relative flex h-11 w-11 items-center justify-center rounded-md ${onInk ? "text-white hover:bg-ink-2" : "text-ink hover:bg-white"}`}
    >
      <Icon name="bell" />
      {count > 0 && (
        <span className="absolute right-1 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-late-line px-1 text-[11px] font-bold text-white">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
