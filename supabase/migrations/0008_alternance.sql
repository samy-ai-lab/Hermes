-- Hermes : jours en entreprise des alternants.
-- À exécuter après 0007_comptes_en_attente.sql.
--
-- Une personne peut cocher « Je suis alternant·e » et indiquer, pour chaque jour de la semaine
-- concerné, ses horaires en entreprise. Ces créneaux reviennent chaque semaine :
-- - ils apparaissent dans « Ma semaine » ;
-- - ils comptent comme « occupé » dans l'agenda de l'équipe (sans détail, comme les cours) ;
-- - une personne qui les a renseignés n'est plus « non renseignée ».
-- Les heures sont celles de Paris.

create table if not exists public.work_study (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  active boolean not null default false,
  -- [{"day": 4, "start": "09:00", "end": "18:00"}], day = 1 (lundi) à 7 (dimanche)
  slots jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.work_study enable row level security;
create policy ws_select on public.work_study for select to authenticated using (user_id = auth.uid());
grant select on public.work_study to authenticated;
grant all on public.work_study to service_role;

-- Enregistrer ses jours en entreprise (vérifie le format).
create or replace function public.set_work_study(p_active boolean, p_slots jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  s jsonb;
  v_clean jsonb := '[]'::jsonb;
  v_day int;
  v_start time;
  v_end time;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if jsonb_typeof(coalesce(p_slots, '[]'::jsonb)) <> 'array' then raise exception 'Format invalide'; end if;
  if jsonb_array_length(coalesce(p_slots, '[]'::jsonb)) > 14 then raise exception '14 créneaux au maximum'; end if;
  for s in select * from jsonb_array_elements(coalesce(p_slots, '[]'::jsonb)) loop
    begin
      v_day := (s->>'day')::int;
      v_start := (s->>'start')::time;
      v_end := (s->>'end')::time;
    exception when others then
      raise exception 'Créneau invalide : vérifie le jour et les heures';
    end;
    if v_day not between 1 and 7 then raise exception 'Jour invalide'; end if;
    if v_end <= v_start then raise exception 'L''heure de fin doit être après l''heure de début'; end if;
    v_clean := v_clean || jsonb_build_object('day', v_day, 'start', to_char(v_start, 'HH24:MI'), 'end', to_char(v_end, 'HH24:MI'));
  end loop;
  insert into work_study (user_id, active, slots, updated_at) values (auth.uid(), coalesce(p_active, false), v_clean, now())
  on conflict (user_id) do update set active = excluded.active, slots = excluded.slots, updated_at = now();
end;
$$;

-- Occurrences des jours en entreprise d'une personne entre a et b.
create or replace function public.work_study_occurrences(p_user uuid, a timestamptz, b timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select ((d::date + (s->>'start')::time) at time zone 'Europe/Paris'),
         ((d::date + (s->>'end')::time) at time zone 'Europe/Paris')
  from work_study w
  cross join lateral jsonb_array_elements(w.slots) s
  cross join lateral generate_series((a at time zone 'Europe/Paris')::date, (b at time zone 'Europe/Paris')::date, interval '1 day') d
  where w.user_id = p_user and w.active
    and extract(isodow from d) = (s->>'day')::int
    and ((d::date + (s->>'start')::time) at time zone 'Europe/Paris') < b
    and ((d::date + (s->>'end')::time) at time zone 'Europe/Paris') > a;
$$;

-- La personne a-t-elle renseigné son emploi du temps (calendrier ou jours en entreprise) ?
create or replace function public.has_schedule(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from calendar_feeds f where f.user_id = p_user)
      or exists (select 1 from work_study w where w.user_id = p_user and w.active and jsonb_array_length(w.slots) > 0);
$$;

-- Occupé : cours, créneaux réservés, événements, et maintenant jours en entreprise.
create or replace function public.is_busy(p_user uuid, a timestamptz, b timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from busy_slots s where s.user_id = p_user and s.starts_at < b and s.ends_at > a)
      or exists (select 1 from work_blocks w where w.user_id = p_user and w.starts_at < b and w.ends_at > a)
      or exists (select 1 from event_attendees ea join events e on e.id = ea.event_id
                 where ea.user_id = p_user and ea.response <> 'non' and e.starts_at < b and e.ends_at > a)
      or exists (select 1 from public.work_study_occurrences(p_user, a, b));
$$;

create or replace function public.team_availability(p_org uuid, p_users uuid[], p_from timestamptz, p_to timestamptz, p_minutes int default 60)
returns table (slot_start timestamptz, free_count int, busy_count int, unknown_count int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_view_availability(p_org, p_users) then raise exception 'Accès refusé'; end if;
  if p_minutes < 15 or p_to - p_from > interval '35 days' then raise exception 'Période ou pas invalide'; end if;
  return query
  select g.s,
    count(*) filter (where k.known and not public.is_busy(u.id, g.s, g.s + make_interval(mins => p_minutes)))::int,
    count(*) filter (where k.known and public.is_busy(u.id, g.s, g.s + make_interval(mins => p_minutes)))::int,
    count(*) filter (where not k.known)::int
  from generate_series(p_from, p_to - make_interval(mins => p_minutes), make_interval(mins => p_minutes)) g(s)
  cross join unnest(p_users) u(id)
  cross join lateral (select public.has_schedule(u.id) as known) k
  where exists (select 1 from org_members om where om.org_id = p_org and om.user_id = u.id)
  group by g.s order by g.s;
end;
$$;

create or replace function public.slot_people(p_org uuid, p_users uuid[], p_start timestamptz, p_end timestamptz)
returns table (user_id uuid, full_name text, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_view_availability(p_org, p_users) then raise exception 'Accès refusé'; end if;
  return query
  select u.id, public.pname(u.id),
    case when not public.has_schedule(u.id) then 'inconnu'
         when public.is_busy(u.id, p_start, p_end) then 'occupe' else 'disponible' end
  from unnest(p_users) u(id)
  where exists (select 1 from org_members om where om.org_id = p_org and om.user_id = u.id)
  order by 3, 2;
end;
$$;

-- « Ma semaine » : ajoute les jours en entreprise.
create or replace function public.my_week(p_from timestamptz, p_to timestamptz)
returns table (kind text, title text, starts_at timestamptz, ends_at timestamptz, mission_id uuid, color text)
language sql stable security definer set search_path = public as $$
  select 'cours', coalesce(s.title, 'Occupé'), s.starts_at, s.ends_at, null::uuid, null::text
    from busy_slots s where s.user_id = auth.uid() and s.starts_at < p_to and s.ends_at > p_from
  union all
  select 'entreprise', 'Entreprise', o.starts_at, o.ends_at, null::uuid, null::text
    from public.work_study_occurrences(auth.uid(), p_from, p_to) o
  union all
  select 'creneau', m.title, w.starts_at, w.ends_at, m.id, m.color
    from work_blocks w join missions m on m.id = w.mission_id
    where w.user_id = auth.uid() and w.starts_at < p_to and w.ends_at > p_from
  union all
  select 'evenement', e.title, e.starts_at, e.ends_at, null::uuid, null::text
    from events e join event_attendees ea on ea.event_id = e.id
    where ea.user_id = auth.uid() and ea.response <> 'non' and e.starts_at < p_to and e.ends_at > p_from
  order by 3;
$$;

grant execute on function public.set_work_study(boolean, jsonb) to authenticated;
revoke execute on function public.work_study_occurrences(uuid, timestamptz, timestamptz), public.has_schedule(uuid), public.is_busy(uuid, timestamptz, timestamptz)
  from public, anon, authenticated;
