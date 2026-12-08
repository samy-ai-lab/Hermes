"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useOrg } from "@/lib/org-context";
import { useToast } from "@/components/providers";
import { PageBody, PageHeader } from "@/components/page-header";
import { Avatar, Button, Card, ConfirmSheet, Empty, ErrorText, Field, Segmented, SectionTitle, Sheet, Switch, cn, inputClass } from "@/components/ui";
import { hourLabel, isOpen, longDay, personName, plural, shortDay } from "@/lib/format";
import { HOUR_RANGES, addDays, addHours, dayIndex, hoursOf, sameDay, slotRows, startOfWeek, weekDays, weekLabel } from "@/lib/week";

type Range = { start: number; end: number };
const RangeCtx = createContext<Range>({ start: 7, end: 22.5 });
/** Barre « Heures » et navigation de semaine, affichée juste au-dessus de la grille. */
const ToolbarCtx = createContext<React.ReactNode>(null);
/** Ouvrir le détail d'une réunion depuis n'importe quel bloc de l'agenda. */
const OpenEventCtx = createContext<(id: string) => void>(() => {});

const RANGE_KEY = "hermes-agenda-heures";
const ROW = 22; // hauteur d'une demi-heure, en pixels
const DAY_SHORT = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

type Item = { kind: "cours" | "entreprise" | "perso" | "creneau" | "evenement"; title: string; starts_at: string; ends_at: string; mission_id: string | null; color: string | null; ref_id: string | null };

export default function AgendaPage() {
  const o = useOrg();
  const canTeam = o.isStaff || o.isRespo;
  const [view, setView] = useState<"moi" | "equipe">("moi");
  const [newEvent, setNewEvent] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [monday, setMonday] = useState(() => startOfWeek(new Date()));
  // Plage d'heures affichée, gardée sur cet appareil.
  const [rangeId, setRangeId] = useState<string>("soiree");
  useEffect(() => {
    try {
      const v = localStorage.getItem(RANGE_KEY);
      if (v && HOUR_RANGES.some((r) => r.id === v)) setRangeId(v);
    } catch {}
  }, []);
  const range = HOUR_RANGES.find((r) => r.id === rangeId) ?? HOUR_RANGES[0];
  const pickRange = (id: string) => {
    setRangeId(id);
    try {
      localStorage.setItem(RANGE_KEY, id);
    } catch {}
  };

  const [openEvent, setOpenEvent] = useState<string | null>(null);
  const nav = (
    <div className="flex items-center gap-2">
      <Button variant="secondary" aria-label="Semaine précédente" onClick={() => setMonday((m) => addDays(m, -7))}>
        ‹
      </Button>
      <Button variant="secondary" onClick={() => setMonday(startOfWeek(new Date()))}>
        Cette semaine
      </Button>
      <Button variant="secondary" aria-label="Semaine suivante" onClick={() => setMonday((m) => addDays(m, 7))}>
        ›
      </Button>
    </div>
  );

  const toolbar = (
    <div className="flex flex-wrap items-center justify-end gap-2">
            <label className="flex items-center gap-2 text-[14px] font-semibold text-muted">
              <span className="hidden sm:inline">Heures</span>
              <select
                className="min-h-11 rounded-md border-[1.5px] border-[#8A94AB] bg-white px-3 text-[14px] font-semibold text-ink hover:border-ink focus:border-accent focus:outline-none"
                value={range.id}
                onChange={(e) => pickRange(e.target.value)}
                aria-label="Heures affichées"
              >
                {HOUR_RANGES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            {nav}
          </div>
          );

  return (
    <>
      <PageHeader
        title={view === "moi" ? "Ma semaine" : "Agenda de l'équipe"}
        subtitle={weekLabel(monday)}
        action={
          canTeam ? (
            <Button onClick={() => setNewEvent(true)}>
              <span aria-hidden="true" className="text-[20px] leading-none">+</span> Réunion
            </Button>
          ) : undefined
        }
      />
      <PageBody>
        <div className="flex flex-wrap items-center justify-between gap-3">
          {canTeam ? (
            <Segmented
              label="Quel agenda"
              value={view}
              onChange={setView}
              options={[
                { value: "moi", label: "Ma semaine" },
                { value: "equipe", label: "L'équipe" },
              ]}
            />
          ) : (
            <span />
          )}
        </div>
        <RangeCtx.Provider value={{ start: range.start, end: range.end }}>
          <ToolbarCtx.Provider value={toolbar}>
            <OpenEventCtx.Provider value={setOpenEvent}>
              {view === "moi" ? <MyWeek key={`moi-${refresh}`} monday={monday} /> : <TeamAgenda key={`eq-${refresh}`} monday={monday} />}
            </OpenEventCtx.Provider>
          </ToolbarCtx.Provider>
        </RangeCtx.Provider>
        <EventDetailSheet eventId={openEvent} onClose={() => setOpenEvent(null)} onChanged={() => setRefresh((n) => n + 1)} />
        {canTeam && <EventSheet open={newEvent} onClose={() => setNewEvent(false)} onCreated={() => setRefresh((n) => n + 1)} />}
      </PageBody>
    </>
  );
}

// =====================================================================
// Ma semaine
// =====================================================================

function MyWeek({ monday }: { monday: Date }) {
  const range = useContext(RangeCtx);
  const toolbar = useContext(ToolbarCtx);
  const openEvent = useContext(OpenEventCtx);
  const HOURS = hoursOf(range.start, range.end);
  const totalRows = Math.round((range.end - range.start) * 2);
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<Item[]>([]);
  const [hasFeed, setHasFeed] = useState<boolean | null>(null);
  const [invites, setInvites] = useState<any[]>([]);
  const [reserve, setReserve] = useState<null | { start: Date; mode?: "perso" | "mission" }>(null);
  const [free, setFree] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const [day, setDay] = useState(() => {
    const i = dayIndex(startOfWeek(new Date()), new Date());
    return i >= 0 && i <= 6 ? i : 0;
  });
  const days = weekDays(monday);
  const meId = o.me?.id;

  const load = useCallback(async () => {
    const { data } = await supabase.rpc("my_week", { p_from: monday.toISOString(), p_to: addDays(monday, 7).toISOString() });
    setItems((data ?? []) as Item[]);
    const { count } = await supabase.from("calendar_feeds").select("id", { count: "exact", head: true });
    setHasFeed((count ?? 0) > 0);
    const { data: inv } = await supabase
      .from("event_attendees")
      .select("event_id, response, events(id, org_id, title, place, starts_at, ends_at)")
      .eq("user_id", meId)
      .eq("response", "attente");
    setInvites((inv ?? []).filter((x: any) => x.events && new Date(x.events.ends_at) > new Date()));
  }, [supabase, monday, meId]);

  useEffect(() => {
    if (meId) load();
  }, [load, meId]);

  // Missions qui me sont confiées et dont le trajet croise la semaine.
  const myMissions = useMemo(() => {
    const ids = new Set(o.assignees.filter((a) => a.user_id === meId).map((a) => a.mission_id));
    return o.missions
      .filter((m) => ids.has(m.id) && isOpen(m.status) && !(m.target_type === "pole" && !m.parent_id))
      .sort((a, b) => (a.due_at ?? "9999").localeCompare(b.due_at ?? "9999"));
  }, [o.missions, o.assignees, meId]);

  const routes = myMissions
    .filter((m) => m.due_at)
    .map((m) => {
      const from = new Date(o.assignedAt(m.id, meId) ?? m.created_at);
      const to = new Date(m.due_at);
      const a = dayIndex(monday, from);
      const b = dayIndex(monday, to);
      if (b < 0 || a > 6) return null;
      return { m, start: Math.max(0, a), end: Math.min(6, b), endsHere: b <= 6, startsHere: a >= 0 };
    })
    .filter(Boolean) as { m: any; start: number; end: number; endsHere: boolean; startsHere: boolean }[];

  async function answer(eventId: string, response: "oui" | "non") {
    const { error } = await supabase.from("event_attendees").update({ response }).eq("event_id", eventId).eq("user_id", meId);
    if (error) return toast(error.message, "error");
    toast(response === "oui" ? "C'est noté, tu viens" : "C'est noté, tu ne viens pas");
    load();
  }

  async function freeSlot() {
    if (!free) return;
    setBusy(true);
    const { error } =
      free.kind === "perso"
        ? await supabase.from("personal_events").delete().eq("id", free.ref_id)
        : await supabase.from("work_blocks").delete().eq("user_id", meId).eq("mission_id", free.mission_id).eq("starts_at", free.starts_at);
    setBusy(false);
    const kind = free.kind;
    setFree(null);
    if (error) return toast(error.message, "error");
    toast(kind === "perso" ? "Indisponibilité supprimée" : "Créneau libéré");
    load();
  }

  const now = new Date();
  const itemsOfDay = (d: Date) => items.filter((it) => sameDay(new Date(it.starts_at), d));

  return (
    <>
      {hasFeed === false && (
        <Card className="flex flex-col gap-2 p-4 lg:flex-row lg:items-center">
          <p className="flex-1 text-[15px]">
            Ajoute ton emploi du temps (et tes jours en entreprise si tu es alternant·e) pour voir tes cours ici. Le bureau verra seulement si tu es disponible, jamais le détail.
          </p>
          <Link href="/compte" className="inline-flex min-h-11 items-center justify-center rounded-md bg-ink px-4 text-[15px] font-bold text-white">
            Ajouter mon calendrier
          </Link>
        </Card>
      )}

      {invites.length > 0 && (
        <div className="flex flex-col gap-2">
          <SectionTitle>Invitations</SectionTitle>
          {invites.map((x) => (
            <Card key={x.event_id} className="flex flex-col gap-2.5 p-4 lg:flex-row lg:items-center">
              <div className="flex-1">
                <button type="button" onClick={() => openEvent(x.event_id)} className="text-left text-[16px] font-bold underline decoration-brand decoration-2 underline-offset-4">
                  {x.events.title}
                </button>
                <p className="text-[14px] text-muted">
                  {longDay(x.events.starts_at)}, {hourLabel(x.events.starts_at)} à {hourLabel(x.events.ends_at)}
                  {x.events.place ? `, ${x.events.place}` : ""}
                </p>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => answer(x.event_id, "oui")}>Je viens</Button>
                <Button variant="secondary" onClick={() => answer(x.event_id, "non")}>
                  Je ne viens pas
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {toolbar}

      {/* Trajets des missions, alignés sur les jours */}
      <Card className="overflow-x-auto p-3 lg:p-4">
        <div className="min-w-[620px]">
          <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))] items-end gap-y-1.5">
            <span />
            {days.map((d, i) => (
              <span key={i} className={cn("pb-1 text-center text-[13px] font-semibold", sameDay(d, now) ? "text-ink" : "text-muted")}>
                <span className={cn("inline-flex min-w-[52px] justify-center rounded-full px-2 py-0.5", sameDay(d, now) && "bg-brand text-ink")}>
                  {DAY_SHORT[i]} {d.getDate()}
                </span>
              </span>
            ))}
            {routes.length === 0 && <p className="col-span-8 py-2 text-center text-[14px] text-muted">Aucune mission à rendre cette semaine.</p>}
            {routes.map(({ m, start, end, endsHere, startsHere }) => (
              <RouteRow key={m.id} m={m} start={start} end={end} endsHere={endsHere} startsHere={startsHere} />
            ))}
          </div>

          <div className="mt-3 hidden items-center justify-between gap-3 lg:flex">
            <p className="text-[13px] text-muted">Clique sur une heure libre pour noter une indisponibilité ou réserver du temps pour une mission.</p>
            <Button variant="secondary" onClick={() => setReserve({ start: new Date(days[0].getFullYear(), days[0].getMonth(), days[0].getDate(), 20), mode: "perso" })}>
              Je ne suis pas dispo
            </Button>
          </div>
          {/* Grille horaire (ordinateur) */}
          <div className="relative mt-3 hidden lg:block">
            <div className="grid grid-cols-[52px_repeat(7,minmax(0,1fr))]" style={{ gridTemplateRows: `repeat(${totalRows}, ${ROW}px)` }}>
              {HOURS.map((h, i) => (
                <span key={h} className="-translate-y-2 pr-2 text-right text-[12px] text-muted" style={{ gridColumn: 1, gridRow: `${i * 2 + 1} / span ${Math.min(2, totalRows - i * 2)}` }}>
                  {h}h
                </span>
              ))}
              {days.map((d, di) =>
                HOURS.map((h, hi) => {
                  const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h);
                  const rowStart = Math.round((h - range.start) * 2) + 1;
                  return (
                    <button
                      key={`${di}-${h}`}
                      type="button"
                      aria-label={`Réserver ${DAY_SHORT[di]} ${h}h`}
                      onClick={() => setReserve({ start })}
                      className={cn("border-l border-t border-[#E3E7EF] transition-colors hover:bg-accent-soft", sameDay(d, now) && "bg-brand-soft/40")}
                      style={{ gridColumn: di + 2, gridRow: `${Math.max(1, rowStart)} / span ${Math.max(1, Math.min(2, totalRows - rowStart + 1))}` }}
                    />
                  );
                })
              )}
              {items.map((it, i) => {
                const s = new Date(it.starts_at);
                const e = new Date(it.ends_at);
                const di = dayIndex(monday, s);
                const rows = slotRows(s, e, range.start, range.end);
                if (di < 0 || di > 6 || !rows) return null;
                return (
                  <WeekBlock key={i} it={it} style={{ gridColumn: di + 2, gridRow: `${rows.start} / ${rows.end}` }} onFree={() => (it.kind === "evenement" && it.ref_id ? openEvent(it.ref_id) : setFree(it))} />
                );
              })}
            </div>
          </div>
        </div>
      </Card>

      {/* Liste par jour (téléphone) */}
      <div className="flex flex-col gap-3 lg:hidden">
        <div className="flex gap-1 overflow-x-auto">
          {days.map((d, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={day === i}
              onClick={() => setDay(i)}
              className={cn("flex min-h-12 min-w-[48px] flex-1 flex-col items-center justify-center rounded-md text-[13px] font-semibold", day === i ? "bg-ink text-white" : "bg-white text-ink shadow-card")}
            >
              <span>{DAY_SHORT[i]}</span>
              <span className="text-[15px] font-bold">{d.getDate()}</span>
            </button>
          ))}
        </div>
        <Card className="flex flex-col p-4">
          <h2 className="pb-2 text-[17px] font-bold">{longDay(days[day].toISOString())}</h2>
          {itemsOfDay(days[day]).length === 0 && <p className="text-[15px] text-muted">Rien de prévu.</p>}
          {itemsOfDay(days[day]).map((it, i) => (
            <button
              key={i}
              type="button"
              disabled={it.kind !== "creneau" && it.kind !== "perso" && it.kind !== "evenement"}
              onClick={() => (it.kind === "evenement" && it.ref_id ? openEvent(it.ref_id) : setFree(it))}
              className="flex min-h-12 items-center gap-3 border-t border-rule py-2 text-left first:border-t-0"
            >
              <span className="w-[92px] shrink-0 text-[14px] text-muted">
                {hourLabel(it.starts_at)} – {hourLabel(it.ends_at)}
              </span>
              <span aria-hidden="true" className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: it.kind === "cours" ? "#C9D0DD" : it.kind === "entreprise" ? "#FF6B3D" : it.kind === "perso" ? "#7A4A00" : it.kind === "evenement" ? "#14213D" : it.color ?? "#2F5BEA" }} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold">{it.title}</span>
                <span className="block text-[13px] text-muted">{it.kind === "cours" ? "Cours" : it.kind === "entreprise" ? "Alternance" : it.kind === "perso" ? "Indisponible, touche pour supprimer" : it.kind === "evenement" ? "Réunion, touche pour voir le détail" : "Créneau réservé, touche pour le libérer"}</span>
              </span>
            </button>
          ))}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setReserve({ start: new Date(days[day].getFullYear(), days[day].getMonth(), days[day].getDate(), 20), mode: "perso" })}>
              Je ne suis pas dispo
            </Button>
            {myMissions.length > 0 && (
              <Button variant="secondary" onClick={() => setReserve({ start: new Date(days[day].getFullYear(), days[day].getMonth(), days[day].getDate(), 18), mode: "mission" })}>
                Réserver du temps pour une mission
              </Button>
            )}
          </div>
        </Card>
      </div>

      <ReserveSheet target={reserve} missions={myMissions} onClose={() => setReserve(null)} onDone={load} />
      <ConfirmSheet
        open={!!free}
        title={free?.kind === "perso" ? "Supprimer cette indisponibilité ?" : "Libérer ce créneau ?"}
        message={
          free
            ? `${free.title}, ${shortDay(free.starts_at)} de ${hourLabel(free.starts_at)} à ${hourLabel(free.ends_at)}.${free.kind === "perso" ? " Si elle revient chaque semaine, elle est retirée de toutes les semaines." : ""}`
            : ""
        }
        confirmLabel={free?.kind === "perso" ? "Supprimer" : "Libérer le créneau"}
        busy={busy}
        onClose={() => setFree(null)}
        onConfirm={freeSlot}
      />
    </>
  );
}

function RouteRow({ m, start, end, endsHere, startsHere }: { m: any; start: number; end: number; endsHere: boolean; startsHere: boolean }) {
  const o = useOrg();
  const color = o.colorOf(m);
  const late = m.due_at && new Date(m.due_at) < new Date();
  return (
    <>
      <span aria-hidden="true" />
      <Link
        href={`/org/${o.org.id}/mission/${m.id}`}
        className="relative flex h-7 items-center"
        style={{ gridColumn: `${start + 2} / ${end + 3}` }}
        title={m.title}
      >
        <span
          aria-hidden="true"
          className="absolute inset-x-1 top-1/2 h-1.5 -translate-y-1/2 rounded-full"
          style={{ background: late ? "#D62839" : color }}
        />
        <span className="relative z-10 ml-2 truncate rounded-full bg-white px-2 text-[13px] font-bold">{m.title}</span>
        {endsHere && (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1/2 z-10 h-4 w-4 -translate-y-1/2 rounded-full border-[3px] bg-white"
            style={{ borderColor: late ? "#D62839" : color }}
          />
        )}
      </Link>
    </>
  );
}

function WeekBlock({ it, style, onFree }: { it: Item; style: React.CSSProperties; onFree: () => void }) {
  const base = "z-10 m-px overflow-hidden rounded-[7px] px-1.5 py-0.5 text-left text-[12px] leading-tight";
  if (it.kind === "perso")
    return (
      <button type="button" onClick={onFree} className={cn(base, "border-l-[3px] border-wait bg-wait-soft text-wait")} style={style} aria-label={`${it.title}, supprimer cette indisponibilité`}>
        <strong className="block truncate font-semibold">{it.title}</strong>
        {hourLabel(it.starts_at)}
      </button>
    );
  if (it.kind === "entreprise")
    return (
      <div className={cn(base, "pointer-events-none border-l-[3px] border-brand bg-brand-soft text-brand-ink")} style={style}>
        <strong className="block truncate font-semibold">Entreprise</strong>
        {hourLabel(it.starts_at)} – {hourLabel(it.ends_at)}
      </div>
    );
  if (it.kind === "cours")
    return (
      <div className={cn(base, "pointer-events-none bg-[#E3E7EF] text-[#3B4560]")} style={style}>
        <strong className="block truncate font-semibold">{it.title}</strong>
        {hourLabel(it.starts_at)}
      </div>
    );
  if (it.kind === "evenement")
    return (
      <button type="button" onClick={onFree} className={cn(base, "bg-ink text-white hover:bg-ink-2")} style={style} aria-label={`${it.title}, voir la réunion`}>
        <strong className="block truncate">{it.title}</strong>
        {hourLabel(it.starts_at)}
      </button>
    );
  return (
    <button type="button" onClick={onFree} className={cn(base, "text-white")} style={{ ...style, background: it.color ?? "#2F5BEA" }} aria-label={`${it.title}, libérer ce créneau`}>
      <strong className="block truncate">{it.title}</strong>
      Créneau réservé
    </button>
  );
}

const PERSO_IDEAS = ["Soirée", "Anniversaire", "Colle", "Rendez-vous", "Sport", "Week-end"];
const toDateInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Ajouter dans ma semaine : une indisponibilité perso, ou du temps réservé pour une mission. */
function ReserveSheet({
  target,
  missions,
  onClose,
  onDone,
}: {
  target: null | { start: Date; mode?: "perso" | "mission" };
  missions: any[];
  onClose: () => void;
  onDone: () => void;
}) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [mode, setMode] = useState<"perso" | "mission">("perso");
  const [mission, setMission] = useState("");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [from, setFrom] = useState("20:00");
  const [to, setTo] = useState("23:00");
  const [hours, setHours] = useState(1);
  const [weekly, setWeekly] = useState(false);
  const [until, setUntil] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!target) return;
    const hh = target.start.getHours();
    setMode(target.mode ?? (missions.length ? "mission" : "perso"));
    setMission(missions[0]?.id ?? "");
    setTitle("");
    setDate(toDateInput(target.start));
    setFrom(`${String(hh).padStart(2, "0")}:00`);
    setTo(`${String(Math.min(hh + (target.mode === "perso" ? 3 : 1), 23)).padStart(2, "0")}:${hh + 3 > 23 && target.mode === "perso" ? "59" : "00"}`);
    setHours(1);
    setWeekly(false);
    setUntil("");
    setError(null);
  }, [target, missions]);

  const overnight = to <= from;

  async function save() {
    if (!target) return;
    setError(null);
    const [y, mo, d] = date.split("-").map(Number);
    const [h1, m1] = from.split(":").map(Number);
    const start = new Date(y, mo - 1, d, h1, m1);
    if (mode === "mission") {
      if (!mission) return setError("Choisis la mission.");
      setBusy(true);
      const { error } = await supabase.from("work_blocks").insert({ user_id: o.me.id, mission_id: mission, starts_at: start.toISOString(), ends_at: addHours(start, hours).toISOString() });
      setBusy(false);
      if (error) return setError(error.message);
      toast("Créneau réservé");
    } else {
      if (!title.trim()) return setError("Donne un nom : soirée, colle, anniversaire…");
      const [h2, m2] = to.split(":").map(Number);
      const end = new Date(y, mo - 1, d + (overnight ? 1 : 0), h2, m2);
      setBusy(true);
      const { error } = await supabase.from("personal_events").insert({
        user_id: o.me.id,
        title: title.trim(),
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        weekly,
        until: weekly && until ? until : null,
      });
      setBusy(false);
      if (error) return setError(error.message);
      toast(weekly ? "Indisponibilité ajoutée, chaque semaine" : "Indisponibilité ajoutée");
    }
    onDone();
    onClose();
  }

  return (
    <Sheet open={!!target} onClose={onClose} title={mode === "perso" ? "Je ne suis pas dispo" : "Réserver du temps pour une mission"}>
      <div className="flex flex-col gap-3.5">
        {missions.length > 0 && (
          <Segmented
            label="Que veux-tu ajouter"
            value={mode}
            onChange={setMode}
            options={[
              { value: "perso", label: "Indisponible" },
              { value: "mission", label: "Pour une mission" },
            ]}
          />
        )}

        {mode === "perso" ? (
          <>
            <p className="text-[14px] text-muted">Soirée, anniversaire, colle… Le bureau verra seulement que tu es occupé·e, jamais le nom.</p>
            <Field label="C'est quoi ?">
              <input className={inputClass} value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} placeholder="Anniversaire de Léa" />
            </Field>
            <div className="flex flex-wrap gap-1.5">
              {PERSO_IDEAS.map((x) => (
                <button
                  key={x}
                  type="button"
                  onClick={() => setTitle(x)}
                  className={cn("min-h-9 rounded-full px-3 text-[13px] font-semibold", title === x ? "bg-ink text-white" : "bg-paper text-ink hover:bg-ink-muted")}
                >
                  {x}
                </button>
              ))}
            </div>
            <Field label="Jour">
              <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="De">
                <input type="time" step={900} className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="À" hint={overnight ? "Finit le lendemain" : undefined}>
                <input type="time" step={900} className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} />
              </Field>
            </div>
            <Switch checked={weekly} onChange={setWeekly} label="Chaque semaine (colles, entraînement…)" />
            {weekly && (
              <Field label="Jusqu'au (facultatif)">
                <input type="date" className={inputClass} value={until} min={date} onChange={(e) => setUntil(e.target.value)} />
              </Field>
            )}
          </>
        ) : (
          <>
            <p className="text-[14px] text-muted">Le créneau apparaît dans ta semaine. Pour le bureau, tu seras simplement occupé·e.</p>
            <Field label="Pour quelle mission">
              <select className={inputClass} value={mission} onChange={(e) => setMission(e.target.value)}>
                {missions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Jour">
              <input type="date" className={inputClass} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Début">
                <input type="time" step={1800} className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
              </Field>
              <Field label="Durée">
                <select className={inputClass} value={hours} onChange={(e) => setHours(Number(e.target.value))}>
                  {[0.5, 1, 1.5, 2, 3, 4].map((x) => (
                    <option key={x} value={x}>
                      {x < 1 ? "30 min" : `${String(x).replace(".5", "h30").replace(/^(\d)$/, "$1h")}`}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </>
        )}
        <ErrorText error={error} />
        <Button onClick={save} disabled={busy}>
          {busy ? "Enregistrement…" : mode === "perso" ? "Ajouter à ma semaine" : "Réserver le créneau"}
        </Button>
      </div>
    </Sheet>
  );
}

// =====================================================================
// Agenda de l'équipe
// =====================================================================

type Slot = { slot_start: string; free_count: number; busy_count: number; unknown_count: number };

function TeamAgenda({ monday }: { monday: Date }) {
  const toolbar = useContext(ToolbarCtx);
  const range = useContext(RangeCtx);
  const HOURS = hoursOf(range.start, range.end);
  const o = useOrg();
  const supabase = useMemo(() => createClient(), []);
  const days = weekDays(monday);

  // Groupes possibles : le bureau voit tout le monde, un respo voit ses pôles.
  const groups = useMemo(() => {
    const list: { id: string; label: string; users: string[] }[] = [];
    const visiblePoles = o.isStaff ? o.poles : o.poles.filter((p) => o.respoPoles.includes(p.id));
    if (o.isStaff) {
      list.push({ id: "all", label: "Tout le monde", users: o.members.map((m) => m.user_id) });
      list.push({ id: "bureau", label: "Le bureau", users: o.members.filter((m) => m.role !== "membre").map((m) => m.user_id) });
    }
    for (const p of visiblePoles) list.push({ id: p.id, label: `Pôle ${p.name}`, users: o.poleMembers.filter((pm) => pm.pole_id === p.id).map((pm) => pm.user_id) });
    return list;
  }, [o.isStaff, o.poles, o.respoPoles, o.members, o.poleMembers]);

  const [group, setGroup] = useState(groups[0]?.id ?? "");
  const [picked, setPicked] = useState<string[]>(groups[0]?.users ?? []);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Date | null>(null);
  const [events, setEvents] = useState<any[]>([]);

  const pool = groups.find((g) => g.id === group)?.users ?? [];
  const pickGroup = (id: string) => {
    setGroup(id);
    setPicked(groups.find((g) => g.id === id)?.users ?? []);
  };

  const load = useCallback(async () => {
    setError(null);
    if (picked.length === 0) return setSlots([]);
    const { data, error } = await supabase.rpc("team_availability", {
      p_org: o.org.id,
      p_users: picked,
      p_from: monday.toISOString(),
      p_to: addDays(monday, 7).toISOString(),
      p_minutes: 60,
    });
    if (error) return setError(error.message);
    setSlots((data ?? []) as Slot[]);
  }, [supabase, o.org.id, picked, monday]);

  const loadEvents = useCallback(async () => {
    const { data } = await supabase
      .from("events")
      .select("id, title, place, starts_at, ends_at, event_attendees(user_id, response)")
      .eq("org_id", o.org.id)
      .gte("ends_at", new Date().toISOString())
      .order("starts_at")
      .limit(10);
    setEvents(data ?? []);
  }, [supabase, o.org.id]);

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    loadEvents();
  }, [loadEvents]);

  const slotAt = (d: Date, h: number) => {
    const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h).getTime();
    return slots.find((s) => new Date(s.slot_start).getTime() === t);
  };
  const total = picked.length;

  // Meilleurs créneaux de deux heures : le moins de personnes occupées, en ignorant le passé.
  const best = useMemo(() => {
    const out: { start: Date; free: number; unknown: number }[] = [];
    for (const d of days)
      for (const h of HOURS.slice(0, -1)) {
        const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h);
        if (start < new Date()) continue;
        const a = slotAt(d, h);
        const b = slotAt(d, h + 1);
        if (!a || !b) continue;
        out.push({ start, free: Math.min(a.free_count, b.free_count), unknown: Math.max(a.unknown_count, b.unknown_count) });
      }
    return out.sort((x, y) => y.free - x.free || x.start.getTime() - y.start.getTime()).slice(0, 3);
  }, [slots, monday, range.start, range.end]);

  const shade = (s?: Slot) => {
    if (!s || total === 0) return { bg: "#FFFFFF", fg: "#56607A" };
    const known = s.free_count + s.busy_count;
    if (known === 0) return { bg: "#F4F6FA", fg: "#56607A" };
    const r = s.free_count / total;
    if (r >= 0.75) return { bg: "#14213D", fg: "#FFFFFF" };
    if (r >= 0.5) return { bg: "#3D5287", fg: "#FFFFFF" };
    if (r >= 0.25) return { bg: "#AEB9D3", fg: "#14213D" };
    return { bg: "#E6EAF2", fg: "#14213D" };
  };

  return (
    <>
      <Card className="flex flex-col gap-3 p-4">
        <h2 className="text-[17px] font-bold">Avec qui ?</h2>
        <div className="flex flex-wrap gap-2">
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={group === g.id}
              onClick={() => pickGroup(g.id)}
              className={cn("min-h-11 rounded-full px-4 text-[14px] font-bold", group === g.id ? "bg-ink text-white" : "bg-paper text-ink hover:bg-ink-muted")}
            >
              {g.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {pool.map((uid) => {
            const p = o.profileById[uid];
            if (!p) return null;
            const on = picked.includes(uid);
            return (
              <button
                key={uid}
                type="button"
                aria-pressed={on}
                onClick={() => setPicked((list) => (on ? list.filter((x) => x !== uid) : [...list, uid]))}
                className={cn("flex min-h-10 items-center gap-1.5 rounded-full border py-1 pl-1 pr-3 text-[13px] font-semibold", on ? "border-ink bg-white" : "border-rule bg-paper text-muted line-through")}
              >
                <Avatar person={p} size={26} />
                {personName(p)}
              </button>
            );
          })}
        </div>
        <p className="text-[13px] text-muted">Tu vois seulement qui est disponible ou occupé, jamais le contenu des agendas.</p>
      </Card>

      <ErrorText error={error} />

      {toolbar}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:gap-4">
        <Card className="min-w-0 flex-1 overflow-x-auto p-3 lg:p-4">
          <div className="min-w-[560px]">
            <div className="grid grid-cols-[44px_repeat(7,minmax(0,1fr))] gap-1">
              <span />
              {days.map((d, i) => (
                <span key={i} className="pb-1 text-center text-[13px] font-semibold text-muted">
                  {DAY_SHORT[i]} {d.getDate()}
                </span>
              ))}
              {HOURS.map((h) => (
                <Row key={h}>
                  <span className="pr-1 text-right text-[12px] leading-9 text-muted">{h}h</span>
                  {days.map((d, di) => {
                    const s = slotAt(d, h);
                    const c = shade(s);
                    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h);
                    return (
                      <button
                        key={di}
                        type="button"
                        onClick={() => setOpen(start)}
                        aria-label={`${DAY_SHORT[di]} ${h}h : ${s ? `${s.free_count} disponibles sur ${total}` : "pas d'information"}`}
                        className="h-9 rounded-[9px] text-[13px] font-bold transition-transform hover:scale-[1.06]"
                        style={{ background: c.bg, color: c.fg }}
                      >
                        {s && s.free_count + s.busy_count > 0 ? s.free_count : ""}
                      </button>
                    );
                  })}
                </Row>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-[12px] text-muted">
              <span>Disponibles sur {total} :</span>
              {[
                ["#E6EAF2", "moins d'un quart"],
                ["#AEB9D3", "un quart"],
                ["#3D5287", "la moitié"],
                ["#14213D", "trois quarts ou plus"],
              ].map(([bg, label]) => (
                <span key={label} className="flex items-center gap-1.5">
                  <span className="h-3 w-5 rounded-sm" style={{ background: bg }} />
                  {label}
                </span>
              ))}
            </div>
          </div>
        </Card>

        <aside className="flex flex-col gap-3 lg:w-[300px] lg:shrink-0">
          <Card className="flex flex-col gap-2 p-4">
            <h2 className="text-[17px] font-bold">Meilleurs créneaux de 2 h</h2>
            {best.length === 0 && <p className="text-[14px] text-muted">Pas encore assez d'agendas renseignés cette semaine.</p>}
            {best.map((b) => (
              <button key={b.start.toISOString()} type="button" onClick={() => setOpen(b.start)} className="flex min-h-12 items-center justify-between gap-2 border-t border-rule text-left first:border-t-0">
                <span className="text-[15px] font-bold">
                  {shortDay(b.start.toISOString())}, {hourLabel(b.start.toISOString())} – {hourLabel(addHours(b.start, 2).toISOString())}
                </span>
                <span className="text-[13px] text-muted">
                  {b.free}/{total} dispo
                </span>
              </button>
            ))}
          </Card>
          <Card className="flex flex-col gap-2 p-4">
            <h2 className="text-[17px] font-bold">Événements à venir</h2>
            {events.length === 0 && <p className="text-[14px] text-muted">Aucun événement prévu.</p>}
            {events.map((e) => {
              const att = e.event_attendees ?? [];
              const yes = att.filter((a: any) => a.response === "oui").length;
              const no = att.filter((a: any) => a.response === "non").length;
              return (
                <div key={e.id} className="border-t border-rule pt-2 first:border-t-0 first:pt-0">
                  <p className="text-[15px] font-bold">{e.title}</p>
                  <p className="text-[13px] text-muted">
                    {shortDay(e.starts_at)}, {hourLabel(e.starts_at)}
                    {e.place ? `, ${e.place}` : ""}
                  </p>
                  {att.length > 0 && (
                    <p className="text-[13px] text-muted">
                      {yes} viennent, {no} ne viennent pas, {att.length - yes - no} sans réponse
                    </p>
                  )}
                </div>
              );
            })}
          </Card>
        </aside>
      </div>

      <SlotSheet
        start={open}
        users={picked}
        onClose={() => setOpen(null)}
        onCreated={() => {
          load();
          loadEvents();
        }}
      />
    </>
  );
}

function Row({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}

function SlotSheet({ start, users, onClose, onCreated }: { start: Date | null; users: string[]; onClose: () => void; onCreated: () => void }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [minutes, setMinutes] = useState(60);
  const [people, setPeople] = useState<{ user_id: string; full_name: string; status: string }[]>([]);
  const [title, setTitle] = useState("");
  const [place, setPlace] = useState("");
  const [announce, setAnnounce] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!start) return;
    setMinutes(60);
    setTitle("");
    setPlace("");
    setAnnounce(true);
    setError(null);
  }, [start]);

  useEffect(() => {
    if (!start || users.length === 0) return setPeople([]);
    (async () => {
      const { data, error } = await supabase.rpc("slot_people", {
        p_org: o.org.id,
        p_users: users,
        p_start: start.toISOString(),
        p_end: new Date(start.getTime() + minutes * 60000).toISOString(),
      });
      if (error) return setError(error.message);
      setPeople(data ?? []);
    })();
  }, [start, minutes, users, supabase, o.org.id]);

  const end = start ? new Date(start.getTime() + minutes * 60000) : null;
  const byStatus = (s: string) => people.filter((p) => p.status === s);
  const dur = minutes % 60 ? `${Math.floor(minutes / 60)}h30` : `${minutes / 60}h`;

  async function create() {
    if (!start || !end) return;
    if (!title.trim()) return setError("Donne un nom à l'événement.");
    setBusy(true);
    setError(null);
    const { error } = await supabase.rpc("create_event", {
      p_org: o.org.id,
      p_title: title,
      p_start: start.toISOString(),
      p_end: end.toISOString(),
      p_users: users,
      p_place: place || null,
      p_announce: announce,
    });
    setBusy(false);
    if (error) return setError(error.message);
    toast(announce ? "Événement créé et annoncé dans le canal" : `Événement créé. ${plural(users.length, "personne invitée", "personnes invitées")}.`);
    onCreated();
    onClose();
  }

  const group = (label: string, list: typeof people, tone: string) =>
    list.length > 0 && (
      <div className="flex flex-col gap-1">
        <span className={cn("text-[13px] font-semibold", tone)}>
          {label} ({list.length})
        </span>
        <p className="text-[14px]">{list.map((p) => p.full_name).join(", ")}</p>
      </div>
    );

  return (
    <Sheet open={!!start} onClose={onClose} title={start ? `${longDay(start.toISOString())}, ${hourLabel(start.toISOString())} – ${hourLabel(end!.toISOString())}` : ""}>
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <span className="text-[14px] font-semibold text-muted">Durée</span>
          <Button variant="secondary" aria-label="Raccourcir" disabled={minutes <= 30} onClick={() => setMinutes((m) => m - 30)}>
            −
          </Button>
          <span className="min-w-[48px] text-center text-[16px] font-bold">{dur}</span>
          <Button variant="secondary" aria-label="Allonger" disabled={minutes >= 360} onClick={() => setMinutes((m) => m + 30)}>
            +
          </Button>
        </div>
        {group("Disponibles", byStatus("disponible"), "text-done")}
        {group("Occupés", byStatus("occupe"), "text-late")}
        {group("Agenda non renseigné", byStatus("inconnu"), "text-muted")}
        {o.isStaff || o.isRespo ? (
          <div className="flex flex-col gap-3 border-t border-rule pt-4">
            <Field label="Nom de l'événement">
              <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Réunion de pôle" />
            </Field>
            <Field label="Lieu (facultatif)">
              <input className={inputClass} value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Salle N16" />
            </Field>
            <Switch checked={announce} onChange={setAnnounce} label="Prévenir dans le canal d'annonces" />
            <p className="-mt-2 text-[13px] text-muted">
              {announce ? "Tous les membres de l'asso le voient dans les annonces et peuvent répondre Je viens ou Je ne viens pas." : "Seules les personnes sélectionnées sont invitées."}
            </p>
            <ErrorText error={error} />
            <Button onClick={create} disabled={busy || (users.length === 0 && !announce)}>
              {busy ? "Création…" : announce ? "Créer et annoncer l'événement" : `Créer et inviter ${plural(users.length, "personne", "personnes")}`}
            </Button>
          </div>
        ) : (
          <>
            <ErrorText error={error} />
            <p className="text-[13px] text-muted">Seuls le bureau et les respos peuvent créer une réunion. Partage ce créneau avec eux.</p>
          </>
        )}
      </div>
    </Sheet>
  );
}


// =====================================================================
// Nouvelle réunion (bouton « + Réunion », bureau et respos)
// =====================================================================

const pad = (n: number) => String(n).padStart(2, "0");
const dateInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Prochain créneau raisonnable : l'heure pleine suivante, ou demain 18h le soir. */
function nextSlot() {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1);
  if (d.getHours() >= 22 || d.getHours() < 7) {
    if (d.getHours() >= 22) d.setDate(d.getDate() + 1);
    d.setHours(18);
  }
  return d;
}

function EventSheet({ open, onClose, onCreated, editing }: { open: boolean; onClose: () => void; onCreated: () => void; editing?: any }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [title, setTitle] = useState("");
  const [day, setDay] = useState("");
  const [time, setTime] = useState("18:00");
  const [minutes, setMinutes] = useState(60);
  const [place, setPlace] = useState("");
  const [invited, setInvited] = useState<Set<string>>(new Set());
  const [poles, setPoles] = useState<string[]>([]);
  const [announce, setAnnounce] = useState(false);
  const [people, setPeople] = useState<{ user_id: string; full_name: string; status: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const meId = o.me?.id;

  // Groupes rapides : les pôles du respo (tous pour le bureau), le bureau, toute l'asso.
  // Pôles qu'on peut cibler : tous pour le bureau, les siens pour un respo.
  const targetable = useMemo(() => (o.isStaff ? o.poles : o.poles.filter((p: any) => o.respoPoles.includes(p.id))), [o.isStaff, o.poles, o.respoPoles]);
  const membersOfPoles = useCallback(
    (ids: string[]) => new Set(o.poleMembers.filter((pm: any) => ids.includes(pm.pole_id)).map((pm: any) => pm.user_id as string)),
    [o.poleMembers]
  );
  const viaPole = useMemo(() => membersOfPoles(poles), [membersOfPoles, poles]);

  const groups = useMemo(() => {
    const list: { id: string; label: string; color: string; ids: string[] }[] = [];
    if (o.isStaff) {
      list.push({ id: "bureau", label: "Bureau", color: "#8A94AB", ids: o.members.filter((m: any) => ["president", "bureau"].includes(m.role)).map((m: any) => m.user_id).filter((id: string) => id !== meId) });
      list.push({ id: "tous", label: "Toute l'asso", color: "#FF6B3D", ids: o.members.map((m: any) => m.user_id).filter((id: string) => id !== meId) });
    }
    return list.filter((g) => g.ids.length > 0);
  }, [o.isStaff, o.members, meId]);

  // Personnes qu'on peut inviter : tout le monde pour le bureau, ses pôles d'abord pour un respo.
  const candidates = useMemo(() => {
    const mine = membersOfPoles(targetable.map((p: any) => p.id));
    return o.members
      .map((m: any) => m.profiles)
      .filter((p: any) => p && p.id !== meId)
      .sort((a: any, b: any) => Number(mine.has(b.id)) - Number(mine.has(a.id)) || personName(a).localeCompare(personName(b), "fr"));
  }, [o.members, membersOfPoles, targetable, meId]);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      // Modification : on repart de la réunion telle qu'elle est.
      const st = new Date(editing.starts_at);
      setTitle(editing.title ?? "");
      setDay(dateInput(st));
      setTime(`${pad(st.getHours())}:${pad(st.getMinutes())}`);
      setMinutes(Math.max(15, Math.round((new Date(editing.ends_at).getTime() - st.getTime()) / 60000)));
      setPlace(editing.place ?? "");
      const evPoles: string[] = editing.pole_ids ?? [];
      const fromPoles = membersOfPoles(evPoles);
      setPoles(evPoles);
      // Les membres des pôles ciblés sont invités d'office : on garde à part les invités ajoutés à la main.
      setInvited(new Set((editing.attendees ?? []).map((a: any) => a.user_id).filter((id: string) => id !== meId && id !== editing.created_by && !fromPoles.has(id))));
      setAnnounce(!!editing.announced);
      return;
    }
    const s = nextSlot();
    setTitle("");
    setDay(dateInput(s));
    setTime(`${pad(s.getHours())}:00`);
    setMinutes(60);
    setPlace("");
    // Un respo cible son pôle par défaut, visible par toute l'asso ; le bureau choisit.
    const first = !o.isStaff && targetable[0] ? [targetable[0].id] : [];
    setPoles(first);
    setInvited(new Set());
    setAnnounce(first.length > 0);
  }, [open, editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = day && time ? new Date(`${day}T${time}`) : null;
  const end = start ? new Date(start.getTime() + minutes * 60000) : null;
  const ids = useMemo(() => Array.from(invited), [invited]);
  const everyone = useMemo(() => Array.from(new Set([...ids, ...Array.from(viaPole)])).filter((id) => id !== meId), [ids, viaPole, meId]);

  // Disponibilités des invités (affichées seulement si on a le droit de les voir).
  useEffect(() => {
    if (!open || !start || everyone.length === 0) return setPeople([]);
    let alive = true;
    (async () => {
      const { data, error } = await supabase.rpc("slot_people", { p_org: o.org.id, p_users: everyone, p_start: start.toISOString(), p_end: end!.toISOString() });
      if (alive) setPeople(error ? [] : data ?? []);
    })();
    return () => {
      alive = false;
    };
  }, [open, day, time, minutes, everyone, supabase, o.org.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (id: string) =>
    setInvited((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const groupOn = (g: { ids: string[] }) => g.ids.every((id) => invited.has(id));
  const toggleGroup = (g: { ids: string[] }) =>
    setInvited((s) => {
      const n = new Set(s);
      if (g.ids.every((id) => n.has(id))) g.ids.forEach((id) => n.delete(id));
      else g.ids.forEach((id) => n.add(id));
      return n;
    });

  const dur = minutes % 60 ? `${Math.floor(minutes / 60)}h30` : `${minutes / 60}h`;
  const busyPeople = people.filter((p) => p.status === "occupe");

  async function create() {
    if (!title.trim()) return setError("Donne un nom à la réunion.");
    if (!start || isNaN(start.getTime())) return setError("Choisis une date et une heure.");
    if (everyone.length === 0 && !announce) return setError("Choisis un pôle, invite au moins une personne, ou rends la réunion visible par toute l'asso.");
    setBusy(true);
    setError(null);
    const args = { p_title: title.trim(), p_start: start.toISOString(), p_end: end!.toISOString(), p_users: ids, p_place: place.trim() || null, p_announce: announce, p_poles: poles };
    const { error } = editing
      ? await supabase.rpc("update_event", { p_event: editing.id, ...args })
      : await supabase.rpc("create_event", { p_org: o.org.id, ...args });
    setBusy(false);
    if (error) return setError(error.message);
    toast(
      editing
        ? "Réunion modifiée. Les invités sont prévenus."
        : announce
        ? poles.length
          ? "Réunion créée : le pôle est invité, le reste de l'asso la voit dans le canal"
          : "Réunion créée et annoncée dans le canal"
        : `Réunion créée. ${plural(everyone.length, "personne invitée", "personnes invitées")}.`
    );
    onCreated();
    onClose();
  }

  return (
    <Sheet open={open} onClose={onClose} title={editing ? "Modifier la réunion" : "Nouvelle réunion"}>
      <div className="flex flex-col gap-4">
        <Field label="Nom">
          <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Réunion de pôle" maxLength={120} autoFocus={!editing} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Jour">
            <input type="date" className={inputClass} value={day} min={editing ? undefined : dateInput(new Date())} onChange={(e) => setDay(e.target.value)} />
          </Field>
          <Field label="Heure">
            <input type="time" step={900} className={inputClass} value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[14px] font-semibold text-muted">Durée</span>
          <Button variant="secondary" aria-label="Raccourcir" disabled={minutes <= 30} onClick={() => setMinutes((m) => m - 30)}>
            −
          </Button>
          <span className="min-w-[48px] text-center text-[16px] font-bold">{dur}</span>
          <Button variant="secondary" aria-label="Allonger" disabled={minutes >= 480} onClick={() => setMinutes((m) => m + 30)}>
            +
          </Button>
          {start && end && !isNaN(start.getTime()) && (
            <span className="text-[14px] text-muted">
              {longDay(start.toISOString())}, {hourLabel(start.toISOString())} – {hourLabel(end.toISOString())}
            </span>
          )}
        </div>
        <Field label="Lieu (facultatif)">
          <input className={inputClass} value={place} onChange={(e) => setPlace(e.target.value)} placeholder="Salle N16, ou lien Teams / Meet" />
        </Field>

        {targetable.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-rule pt-4">
            <span className="text-[15px] font-bold">Pour quel pôle ?</span>
            <div className="flex flex-wrap gap-2">
              {targetable.map((p: any) => {
                const on = poles.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPoles((list) => (on ? list.filter((x) => x !== p.id) : [...list, p.id]))}
                    className={cn(
                      "inline-flex min-h-10 items-center gap-2 rounded-full border-2 px-3.5 text-[14px] font-bold transition-colors",
                      on ? "border-transparent text-white" : "border-rule bg-white text-ink hover:border-ink"
                    )}
                    style={on ? { background: p.color } : undefined}
                  >
                    {!on && <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />}
                    Pôle {p.name}
                  </button>
                );
              })}
            </div>
            <p className="text-[13px] text-muted">
              {poles.length
                ? `Ses membres sont invités d'office (${plural(viaPole.size - (viaPole.has(meId ?? "") ? 1 : 0), "personne", "personnes")}) et la réunion porte la pastille du pôle.`
                : "Aucun pôle : invite les personnes une par une ci-dessous."}
            </p>
          </div>
        )}

        <div className="flex flex-col gap-2.5 border-t border-rule pt-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[15px] font-bold">{poles.length ? "Inviter aussi" : "Qui inviter ?"}</span>
            <span className="text-[13px] text-muted">{plural(everyone.length, "invité", "invités")} au total</span>
          </div>
          {groups.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {groups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  aria-pressed={groupOn(g)}
                  onClick={() => toggleGroup(g)}
                  className={cn(
                    "inline-flex min-h-10 items-center gap-2 rounded-full border-2 px-3.5 text-[14px] font-bold transition-colors",
                    groupOn(g) ? "border-ink bg-ink text-white" : "border-rule bg-white text-ink hover:border-ink"
                  )}
                >
                  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: g.color }} />
                  {g.label}
                  <span className={groupOn(g) ? "text-ink-muted" : "text-muted"}>{g.ids.length}</span>
                </button>
              ))}
            </div>
          )}
          <div className="max-h-56 overflow-y-auto rounded-md border border-rule bg-white">
            {candidates.map((p: any) => (
              <label key={p.id} className={cn("flex min-h-12 items-center gap-3 border-b border-rule px-3 last:border-b-0", viaPole.has(p.id) ? "bg-paper" : "cursor-pointer hover:bg-paper")}>
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[#FF6B3D]"
                  checked={viaPole.has(p.id) || invited.has(p.id)}
                  disabled={viaPole.has(p.id)}
                  onChange={() => toggle(p.id)}
                />
                <Avatar person={p} size={28} />
                <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{personName(p)}</span>
                {viaPole.has(p.id) && <span className="text-[12px] text-muted">via le pôle</span>}
                {people.find((x) => x.user_id === p.id)?.status === "occupe" && <span className="text-[12px] font-bold text-late">Occupé·e</span>}
                {people.find((x) => x.user_id === p.id)?.status === "disponible" && <span className="text-[12px] font-bold text-done">Dispo</span>}
              </label>
            ))}
          </div>
          {busyPeople.length > 0 && (
            <p className="text-[13px] text-late">
              {plural(busyPeople.length, "personne est occupée", "personnes sont occupées")} sur ce créneau : {busyPeople.map((p) => p.full_name).join(", ")}.
            </p>
          )}
        </div>

        <fieldset className="flex flex-col gap-2 border-t border-rule pt-4">
          <legend className="pb-2 text-[15px] font-bold">Qui peut la voir ?</legend>
          {[
            {
              v: true,
              label: "Toute l'asso",
              text: poles.length
                ? "Le pôle est invité. Les autres la voient dans le canal d'annonces, sans notification, et peuvent venir."
                : "Annoncée dans le canal : tout le monde est prévenu et peut répondre Je viens.",
            },
            {
              v: false,
              label: "Seulement les invités",
              text: editing?.announced ? "L'annonce sera retirée du canal." : "Elle n'apparaît pas dans le canal d'annonces.",
            },
          ].map((c) => (
            <label
              key={String(c.v)}
              className={cn("flex cursor-pointer items-start gap-3 rounded-md border-2 p-3", announce === c.v ? "border-ink bg-white" : "border-rule hover:border-ink-line")}
            >
              <input type="radio" name="visibilite" className="mt-1 h-4 w-4 accent-[#14213D]" checked={announce === c.v} onChange={() => setAnnounce(c.v)} />
              <span>
                <span className="block text-[15px] font-bold">{c.label}</span>
                <span className="block text-[13px] text-muted">{c.text}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <ErrorText error={error} />
        <Button onClick={create} disabled={busy}>
          {busy
            ? editing
              ? "Enregistrement…"
              : "Création…"
            : editing
            ? "Enregistrer les modifications"
            : announce
            ? "Créer et annoncer la réunion"
            : `Créer et inviter ${plural(everyone.length, "personne", "personnes")}`}
        </Button>
      </div>
    </Sheet>
  );
}


// =====================================================================
// Détail d'une réunion : réponses, modifier, supprimer
// =====================================================================

const RESPONSE_LABEL: Record<string, { text: string; cls: string }> = {
  oui: { text: "Vient", cls: "text-done" },
  non: { text: "Ne vient pas", cls: "text-late" },
  attente: { text: "Pas encore répondu", cls: "text-muted" },
};

function EventDetailSheet({ eventId, onClose, onChanged }: { eventId: string | null; onClose: () => void; onChanged: () => void }) {
  const o = useOrg();
  const toast = useToast();
  const supabase = useMemo(() => createClient(), []);
  const [ev, setEv] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!eventId) return;
    const { data, error } = await supabase.rpc("event_details", { p_event: eventId });
    if (error) return setError(error.message);
    setError(null);
    setEv(data);
  }, [eventId, supabase]);

  useEffect(() => {
    setEv(null);
    setEditing(false);
    load();
  }, [load]);

  async function answer(response: "oui" | "non") {
    const { error } = await supabase.rpc("respond_event", { p_event: eventId, p_response: response });
    if (error) return toast(error.message, "error");
    toast(response === "oui" ? "Noté, tu viens" : "Noté, tu ne viens pas");
    load();
    onChanged();
  }

  async function remove() {
    setBusy(true);
    const { error } = await supabase.rpc("delete_event", { p_event: eventId });
    setBusy(false);
    setConfirmDelete(false);
    if (error) return toast(error.message, "error");
    toast("Réunion supprimée. Les invités sont prévenus.");
    onChanged();
    onClose();
  }

  const count = (r: string) => (ev?.attendees ?? []).filter((a: any) => a.response === r).length;

  return (
    <>
      <Sheet open={!!eventId && !editing} onClose={onClose} title={ev?.title ?? "Réunion"}>
        {error && <ErrorText error={error} />}
        {!ev && !error && <p className="text-[15px] text-muted">Chargement…</p>}
        {ev && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <p className="text-[16px] font-bold">
                {longDay(ev.starts_at)}, {hourLabel(ev.starts_at)} – {hourLabel(ev.ends_at)}
              </p>
              {ev.place && <p className="text-[15px]">{ev.place}</p>}
              <p className="text-[14px] text-muted">
                Organisée par {ev.creator_name}
                {ev.announced ? " · visible par toute l'asso" : " · sur invitation"}
              </p>
              {(ev.pole_ids ?? []).length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {ev.my_pole && <span className="rounded-full bg-ink px-2.5 py-0.5 text-[12px] font-bold text-white">Ton pôle</span>}
                  {(ev.pole_ids as string[]).map((id) => {
                    const p = o.poles.find((x: any) => x.id === id);
                    return p ? (
                      <span key={id} className="inline-flex items-center gap-1.5 rounded-full border border-rule px-2.5 py-0.5 text-[12px] font-semibold text-muted">
                        <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: p.color }} />
                        Pôle {p.name}
                      </span>
                    ) : null;
                  })}
                </div>
              )}
            </div>

            {ev.my_response !== undefined && (ev.my_response !== null || ev.announced) && ev.created_by !== o.me?.id && (
              <div className="flex flex-wrap items-center gap-2">
                <Button variant={ev.my_response === "oui" ? "primary" : "secondary"} onClick={() => answer("oui")}>
                  Je viens
                </Button>
                <Button variant={ev.my_response === "non" ? "primary" : "secondary"} onClick={() => answer("non")}>
                  Je ne viens pas
                </Button>
              </div>
            )}

            {ev.attendees && (
              <div className="flex flex-col gap-2 border-t border-rule pt-3">
                <p className="text-[14px] font-semibold text-muted">
                  {count("oui")} viennent · {count("non")} ne viennent pas · {count("attente")} sans réponse
                </p>
                <ul className="flex flex-col">
                  {ev.attendees.map((a: any) => (
                    <li key={a.user_id} className="flex min-h-11 items-center gap-3 border-b border-rule last:border-b-0">
                      <Avatar person={o.profileById[a.user_id] ?? { full_name: a.full_name }} size={28} />
                      <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{a.full_name}</span>
                      <span className={cn("text-[13px] font-bold", RESPONSE_LABEL[a.response]?.cls)}>{RESPONSE_LABEL[a.response]?.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {ev.can_edit && (
              <div className="flex flex-wrap items-center gap-3 border-t border-rule pt-4">
                <Button variant="secondary" onClick={() => setEditing(true)}>
                  Modifier la réunion
                </Button>
                <Button variant="link" className="text-late decoration-late" onClick={() => setConfirmDelete(true)}>
                  Supprimer
                </Button>
              </div>
            )}
          </div>
        )}
      </Sheet>
      <EventSheet
        open={!!eventId && editing && !!ev}
        editing={ev}
        onClose={() => setEditing(false)}
        onCreated={() => {
          load();
          onChanged();
        }}
      />
      <ConfirmSheet
        open={confirmDelete}
        title="Supprimer cette réunion ?"
        message={ev ? `${ev.title}, ${shortDay(ev.starts_at)} à ${hourLabel(ev.starts_at)}. Les invités seront prévenus de l'annulation.` : ""}
        confirmLabel="Supprimer la réunion"
        busy={busy}
        onClose={() => setConfirmDelete(false)}
        onConfirm={remove}
      />
    </>
  );
}
