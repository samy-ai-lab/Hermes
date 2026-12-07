"use client";

import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { createClient } from "@/lib/supabase/client";
import { useToast } from "@/components/providers";
import { Button, ErrorText, Switch, cn, inputClass } from "@/components/ui";

type Slot = { day: number; start: string; end: string };
type Period = { from: string; to: string };
type State = { active: boolean; slots: Slot[]; holidaysFull: boolean; periods: Period[]; fullStart: string; fullEnd: string };

const DAYS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const EMPTY: State = { active: false, slots: [], holidaysFull: false, periods: [], fullStart: "09:00", fullEnd: "18:00" };

const h = (t: string) => t.slice(0, 5).replace(/^0(\d)/, "$1").replace(":00", "h").replace(":", "h");
const dateFr = (d: string) => new Date(`${d}T12:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });

/** Résumé lisible : « Jeudi et vendredi, 9h – 18h ». */
function summary(s: State) {
  const groups = new Map<string, number[]>();
  for (const sl of [...s.slots].sort((a, b) => a.day - b.day)) {
    const k = `${h(sl.start)} – ${h(sl.end)}`;
    groups.set(k, [...(groups.get(k) ?? []), sl.day]);
  }
  const parts = [...groups.entries()].map(([hours, days]) => {
    const names = days.map((d) => DAYS[d - 1].toLowerCase());
    const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} et ${names[names.length - 1]}` : names[0];
    return `${list}, ${hours}`;
  });
  const text = parts.join(" ; ");
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : "Aucun jour en entreprise";
}

/**
 * « Je suis alternant·e » : jours en entreprise de chaque semaine, semaines entières pendant les vacances
 * scolaires ou sur des périodes choisies. Se règle une fois, puis se replie en résumé.
 */
export function WorkStudy() {
  const supabase = useMemo(() => createClient(), []);
  const toast = useToast();
  const [saved, setSaved] = useState<State>(EMPTY);
  const [draft, setDraft] = useState<State>(EMPTY);
  const [editing, setEditing] = useState(false);
  const [holidays, setHolidays] = useState<any[]>([]);
  const [weeks, setWeeks] = useState<{ week_start: string; week_end: string }[]>([]);
  const [hasFeed, setHasFeed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      const [{ data }, { data: hol }, { data: wk }, { count }] = await Promise.all([
        supabase.from("work_study").select("*").maybeSingle(),
        supabase.from("school_holidays").select("*").gte("ends_on", new Date().toISOString().slice(0, 10)).order("starts_on"),
        supabase.rpc("my_company_weeks"),
        supabase.from("calendar_feeds").select("id", { count: "exact", head: true }),
      ]);
      setHolidays(hol ?? []);
      setWeeks(wk ?? []);
      setHasFeed((count ?? 0) > 0);
      if (data) {
        const s: State = {
          active: !!data.active,
          slots: data.slots ?? [],
          holidaysFull: !!data.holidays_full,
          periods: data.periods ?? [],
          fullStart: String(data.full_start ?? "09:00").slice(0, 5),
          fullEnd: String(data.full_end ?? "18:00").slice(0, 5),
        };
        setSaved(s);
        setDraft(s);
      }
    })();
  }, [supabase]);

  async function persist(s: State, message: string) {
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("set_work_study", {
      p_active: s.active,
      p_slots: s.slots,
      p_holidays_full: s.holidaysFull,
      p_periods: s.periods,
      p_full_start: s.fullStart,
      p_full_end: s.fullEnd,
    });
    setBusy(false);
    if (error) {
      setError(error.message);
      return false;
    }
    setSaved(s);
    setDraft(s);
    const { data: wk } = await supabase.rpc("my_company_weeks");
    setWeeks(wk ?? []);
    toast(message);
    return true;
  }

  async function toggle(v: boolean) {
    if (v) {
      const next = { ...saved, active: true, slots: saved.slots.length ? saved.slots : [{ day: 4, start: "09:00", end: "18:00" }] };
      setDraft(next);
      if (saved.slots.length) await persist(next, "Jours en entreprise réactivés");
      else setEditing(true);
    } else {
      setEditing(false);
      if (saved.active) await persist({ ...saved, active: false }, "Jours en entreprise désactivés");
      else setDraft({ ...draft, active: false });
    }
  }

  const set = (patch: Partial<State>) => setDraft((d) => ({ ...d, ...patch }));
  const setSlot = (i: number, patch: Partial<Slot>) => set({ slots: draft.slots.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const setPeriod = (i: number, patch: Partial<Period>) => set({ periods: draft.periods.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const nextFreeDay = () => [4, 5, 1, 2, 3, 6, 7].find((d) => !draft.slots.some((s) => s.day === d)) ?? 1;
  const invalid =
    draft.slots.some((s) => !s.start || !s.end || s.end <= s.start) ||
    draft.periods.some((p) => !p.from || !p.to || p.to < p.from) ||
    draft.fullEnd <= draft.fullStart;
  const upcoming = saved.periods.filter((p) => p.to >= new Date().toISOString().slice(0, 10));
  const active = editing ? draft.active : saved.active;

  return (
    <div className="flex flex-col gap-2 border-t border-rule pt-3">
      <Switch checked={active} onChange={toggle} label="Je suis alternant·e" />

      {/* Réglé : résumé replié, on rouvre avec « Modifier ». */}
      {saved.active && !editing && (
        <div className="flex flex-col gap-1.5 rounded-md bg-brand-soft/60 px-4 py-3">
          <p className="text-[15px] font-bold">{summary(saved)}</p>
          {saved.holidaysFull && (
            <p className="text-[14px] text-muted">
              Les semaines sans cours, toute la semaine en entreprise, {h(saved.fullStart)} – {h(saved.fullEnd)}.
              {weeks.length > 0
                ? ` Repérées : ${weeks.slice(0, 4).map((w) => `${dateFr(w.week_start)} – ${dateFr(w.week_end)}`).join(", ")}${weeks.length > 4 ? "…" : "."}`
                : hasFeed
                ? " Aucune dans les 10 prochaines semaines."
                : " Ajoute ton emploi du temps ci-dessus pour qu'Hermes les repère."}
            </p>
          )}
          {upcoming.length > 0 && (
            <p className="text-[14px] text-muted">
              Semaines en entreprise : {upcoming.map((p) => `du ${dateFr(p.from)} au ${dateFr(p.to)}`).join(", ")}.
            </p>
          )}
          <Button
            variant="link"
            className="self-start"
            onClick={() => {
              setDraft(saved);
              setEditing(true);
            }}
          >
            Modifier mes jours en entreprise
          </Button>
        </div>
      )}
      {!saved.active && !editing && <p className="text-[13px] text-muted">Indique tes jours en entreprise : tu apparais occupé·e sur ces créneaux, sans détail.</p>}

      <AnimatePresence initial={false}>
        {editing && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
            <div className="flex flex-col gap-4 rounded-md bg-paper p-3.5">
              <section className="flex flex-col gap-3">
                <h3 className="text-[15px] font-bold">Chaque semaine</h3>
                {draft.slots.length === 0 && <p className="text-[14px] text-muted">Aucun jour pour l'instant.</p>}
                {draft.slots.map((s, i) => (
                  <div key={i} className="grid grid-cols-[1fr_auto] items-end gap-2 border-t border-rule pt-3 first-of-type:border-t-0 first-of-type:pt-0 sm:grid-cols-[1.2fr_1fr_1fr_auto] sm:border-t-0 sm:pt-0">
                    <label className="col-span-2 flex flex-col gap-1 sm:col-span-1">
                      <span className="text-[13px] font-semibold text-muted">Jour</span>
                      <select className={inputClass} value={s.day} onChange={(e) => setSlot(i, { day: Number(e.target.value) })}>
                        {DAYS.map((d, k) => (
                          <option key={d} value={k + 1}>
                            {d}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="col-span-2 grid grid-cols-2 gap-2 sm:col-span-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-[13px] font-semibold text-muted">De</span>
                        <input type="time" step={900} className={inputClass} value={s.start} onChange={(e) => setSlot(i, { start: e.target.value })} />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[13px] font-semibold text-muted">À</span>
                        <input type="time" step={900} className={cn(inputClass, s.end && s.start && s.end <= s.start && "border-late")} value={s.end} onChange={(e) => setSlot(i, { end: e.target.value })} />
                      </label>
                    </div>
                    <Button variant="link" className="col-span-2 justify-self-start text-late decoration-late sm:col-span-1" onClick={() => set({ slots: draft.slots.filter((_, j) => j !== i) })} aria-label={`Retirer ${DAYS[s.day - 1]}`}>
                      Retirer
                    </Button>
                  </div>
                ))}
                {draft.slots.length < 14 && (
                  <Button
                    variant="secondary"
                    className="self-start"
                    onClick={() => set({ slots: [...draft.slots, { day: nextFreeDay(), start: draft.slots.at(-1)?.start ?? "09:00", end: draft.slots.at(-1)?.end ?? "18:00" }] })}
                  >
                    Ajouter un jour
                  </Button>
                )}
              </section>

              <section className="flex flex-col gap-3 border-t border-rule pt-4">
                <h3 className="text-[15px] font-bold">Semaines entières en entreprise</h3>
                <Switch checked={draft.holidaysFull} onChange={(v) => set({ holidaysFull: v })} label="Les semaines sans aucun cours, je suis en entreprise toute la semaine" />
                {draft.holidaysFull && (
                  <p className="text-[13px] text-muted">
                    Hermes les repère tout seul dans ton emploi du temps : semaines vides (vacances, périodes en entreprise) et périodes notées « vacances » ou « férié ».
                    {!hasFeed && " Pour ça, ajoute d'abord ton lien d'emploi du temps ci-dessus."}
                    {weeks.length > 0 && ` En ce moment : ${weeks.slice(0, 4).map((w) => `${dateFr(w.week_start)} – ${dateFr(w.week_end)}`).join(", ")}.`}
                    {holidays.length > 0 && ` Vacances de l'école : ${holidays.slice(0, 2).map((x) => `${x.label} (${dateFr(x.starts_on)} – ${dateFr(x.ends_on)})`).join(", ")}.`}
                  </p>
                )}
                <div className="flex flex-col gap-1.5">
                  <span className="text-[13px] font-semibold text-muted">Autres semaines en entreprise, si ton emploi du temps ne les montre pas</span>
                  {draft.periods.map((p, i) => (
                    <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                      <label className="flex flex-col gap-1">
                        <span className="text-[13px] text-muted">Du</span>
                        <input type="date" className={inputClass} value={p.from} onChange={(e) => setPeriod(i, { from: e.target.value })} />
                      </label>
                      <label className="flex flex-col gap-1">
                        <span className="text-[13px] text-muted">Au</span>
                        <input type="date" className={cn(inputClass, p.to && p.from && p.to < p.from && "border-late")} value={p.to} onChange={(e) => setPeriod(i, { to: e.target.value })} />
                      </label>
                      <Button variant="link" className="text-late decoration-late" onClick={() => set({ periods: draft.periods.filter((_, j) => j !== i) })} aria-label="Retirer cette période">
                        Retirer
                      </Button>
                    </div>
                  ))}
                  <Button variant="secondary" className="self-start" onClick={() => set({ periods: [...draft.periods, { from: "", to: "" }] })}>
                    Ajouter une période
                  </Button>
                </div>
                {(draft.holidaysFull || draft.periods.length > 0) && (
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex flex-col gap-1">
                      <span className="text-[13px] font-semibold text-muted">Ces semaines-là, de</span>
                      <input type="time" step={900} className={inputClass} value={draft.fullStart} onChange={(e) => set({ fullStart: e.target.value })} />
                    </label>
                    <label className="flex flex-col gap-1">
                      <span className="text-[13px] font-semibold text-muted">à</span>
                      <input type="time" step={900} className={cn(inputClass, draft.fullEnd <= draft.fullStart && "border-late")} value={draft.fullEnd} onChange={(e) => set({ fullEnd: e.target.value })} />
                    </label>
                  </div>
                )}
                <p className="text-[13px] text-muted">Ces semaines-là, du lundi au vendredi, elles remplacent tes jours habituels.</p>
              </section>

              {invalid && <p className="text-[13px] font-semibold text-late">Vérifie les horaires et les dates en rouge : la fin doit être après le début.</p>}
              <ErrorText error={error} />
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={busy || invalid}
                  onClick={async () => {
                    if (await persist({ ...draft, active: true }, "Jours en entreprise enregistrés")) setEditing(false);
                  }}
                >
                  {busy ? "Enregistrement…" : "Enregistrer"}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setDraft(saved);
                    setEditing(false);
                  }}
                >
                  Annuler
                </Button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
