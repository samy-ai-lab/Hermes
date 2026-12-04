"use client";

import { isLate, progress } from "@/lib/format";

/**
 * Trajet d'une mission : point au départ (jour où elle a été confiée), carré à l'arrivée (échéance),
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
    <span aria-hidden="true" className="relative block h-3.5">
      <span className="absolute inset-x-0 top-[5px] h-1 rounded-full bg-rule" />
      <span className="absolute left-0 top-[5px] h-1 rounded-full" style={{ background: c, width: done ? "100%" : `${pct}%` }} />
      <span className="absolute left-0 top-[2px] h-2.5 w-2.5 rounded-full" style={{ background: c }} />
      {showEnd && <span className="absolute right-0 top-[2px] h-2.5 w-2.5 rounded-[2px] bg-ink" />}
      {!late && !done && p !== null && (
        <span
          className="absolute top-0 -ml-[7px] h-3.5 w-3.5 rounded-full border-4 bg-white"
          style={{ left: `${pct}%`, borderColor: c }}
        />
      )}
    </span>
  );
}
