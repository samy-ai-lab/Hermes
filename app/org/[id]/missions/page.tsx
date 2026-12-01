"use client";

import { useState } from "react";
import { useOrg } from "@/lib/org-context";
import { isLate, isOpen } from "@/lib/format";
import { AssignModal, MissionCard, NewMissionModal } from "@/components/missions";
import { Button, Empty } from "@/components/ui";

const FILTERS = [
  { key: "open", label: "En cours" },
  { key: "late", label: "En retard" },
  { key: "review", label: "À valider" },
  { key: "done", label: "Terminées" },
  { key: "all", label: "Toutes" },
];

export default function MissionsPage() {
  const o = useOrg();
  const [filter, setFilter] = useState("open");
  const [creating, setCreating] = useState(false);
  const [assigning, setAssigning] = useState<any>(null);

  // Le bureau voit les missions principales ; le respo voit celles de ses pôles.
  const roots = o.missions.filter(
    (m) => !m.parent_id && (o.isStaff || (m.pole_id && o.respoPoles.includes(m.pole_id)))
  );
  const subsToReview = o.missions.filter(
    (m) => m.parent_id && m.status === "rendu" && o.canManage(m)
  );

  const list = (() => {
    switch (filter) {
      case "late":
        return roots.filter(isLate);
      case "review":
        return [...roots.filter((m) => m.status === "rendu"), ...subsToReview];
      case "done":
        return roots.filter((m) => !isOpen(m.status));
      case "all":
        return roots;
      default:
        return roots.filter((m) => isOpen(m.status));
    }
  })().sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));

  const counts: Record<string, number> = {
    open: roots.filter((m) => isOpen(m.status)).length,
    late: roots.filter(isLate).length,
    review: roots.filter((m) => m.status === "rendu").length + subsToReview.length,
    done: roots.filter((m) => !isOpen(m.status)).length,
    all: roots.length,
  };

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Missions</h1>
        {o.isStaff && <Button onClick={() => setCreating(true)}>+ Nouvelle mission</Button>}
      </div>

      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 md:mx-0 md:px-0">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium ${
              filter === f.key
                ? "bg-indigo-600 text-white"
                : "bg-white text-slate-600 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800"
            }`}
          >
            {f.label} <span className="opacity-70">{counts[f.key]}</span>
          </button>
        ))}
      </div>

      {list.length === 0 ? (
        <Empty>Aucune mission ici.</Empty>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((m) => (
            <MissionCard
              key={m.id}
              mission={m}
              onAssign={o.canManage(m) && isOpen(m.status) && (o.isStaff || m.parent_id) ? setAssigning : undefined}
            />
          ))}
        </div>
      )}

      <NewMissionModal open={creating} onClose={() => setCreating(false)} />
      <AssignModal mission={assigning} onClose={() => setAssigning(null)} />
    </div>
  );
}
