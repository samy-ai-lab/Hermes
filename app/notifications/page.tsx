"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { formatDateTime } from "@/lib/format";
import { Empty } from "@/components/ui";

export default function Notifications() {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<any[] | null>(null);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("notifications")
        .select("*, organizations(name, color)")
        .order("created_at", { ascending: false })
        .limit(100);
      setItems(data ?? []);
      await supabase.rpc("mark_all_read");
    })();
  }, [supabase]);

  return (
    <main className="mx-auto flex max-w-2xl flex-col gap-4 px-4 pb-16 pt-[max(env(safe-area-inset-top),1.5rem)]">
      <div className="flex items-center gap-3">
        <button onClick={() => history.back()} className="text-slate-500">←</button>
        <h1 className="text-2xl font-bold">Notifications</h1>
      </div>
      {items === null && <p className="text-slate-500">Chargement…</p>}
      {items?.length === 0 && <Empty>Rien de neuf pour l'instant.</Empty>}
      <ul className="flex flex-col gap-2">
        {items?.map((n) => {
          const href = n.mission_id && n.org_id ? `/org/${n.org_id}/mission/${n.mission_id}` : n.org_id ? `/org/${n.org_id}` : "/home";
          return (
            <li key={n.id}>
              <Link
                href={href}
                className={`flex gap-3 rounded-2xl border p-4 ${
                  n.read_at
                    ? "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900"
                    : "border-indigo-200 bg-indigo-50 dark:border-indigo-900 dark:bg-indigo-950/50"
                }`}
              >
                <span className="mt-1 h-3 w-3 shrink-0 rounded-full" style={{ background: n.organizations?.color ?? "#6366f1" }} />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{n.title}</p>
                  {n.body && <p className="text-sm text-slate-600 dark:text-slate-300">{n.body}</p>}
                  <p className="mt-1 text-xs text-slate-500">
                    {n.organizations?.name && `${n.organizations.name} · `}
                    {formatDateTime(n.created_at)}
                  </p>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
    </main>
  );
}
