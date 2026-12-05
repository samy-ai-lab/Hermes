"use client";

import { isLate, progress } from "@/lib/format";

/**
 * Trajet d'une mission : point au départ (jour où elle a été confiée), anneau à l'arrivée (échéance), plein et vert une fois validée,
 * partie écoulée dans la couleur de la mission, anneau blanc à la position d'aujourd'hui.
 * En retard : trait plein rouge, sans anneau.
 */
export function Route({
  color,
  from,
  mission,
  showEnd = true,
}: {
  color: string;
  from: string | null;
  mission: { due_at: string | null; status: string };
  showEnd?: boolean;
}) {
  const late = isLate(mission);
  const p = progress(from, mission.due_at);
  const c = late ? "#D62839" : color;
  const pct = p === null ? 0 : p * 100;
  const done = mission.status === "valide";
  return (
    <span aria-hidden="true" className="relative block h-4">
      <span className="absolute inset-x-0 top-[5px] h-1.5 rounded-full bg-[#E3E7EF]" />
      <span className="absolute left-0 top-[5px] h-1.5 rounded-full transition-[width] duration-500" style={{ background: c, width: done ? "100%" : `${pct}%` }} />
      <span className="absolute left-0 top-[3px] h-2.5 w-2.5 rounded-full" style={{ background: c }} />
      {showEnd && <span className={`absolute right-0 top-[1px] h-3.5 w-3.5 rounded-full border-[3px] ${done ? "border-done bg-done" : "border-ink bg-white"}`} />}
      {!late && !done && p !== null && (
        <span
          className="absolute top-0 -ml-2 h-4 w-4 rounded-full border-[4px] bg-white shadow-[0_1px_2px_rgba(20,33,61,.25)]"
          style={{ left: `${pct}%`, borderColor: c }}
        />
      )}
    </span>
  );
}
