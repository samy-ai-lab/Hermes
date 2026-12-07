-- Hermes V2.4 : canal d'annonces (infos, sondages, événements), indisponibilités personnelles,
-- vacances scolaires des alternants.
-- À exécuter après 0008_alternance.sql. Peut être relancé sans risque.

-- ============================================================
-- 1. Vacances scolaires (une seule liste pour l'école, gérée par le super admin)
-- ============================================================
create table if not exists public.school_holidays (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  starts_on date not null,
  ends_on date not null,
  check (ends_on >= starts_on)
);
alter table public.school_holidays enable row level security;
drop policy if exists sh_select on public.school_holidays;
drop policy if exists sh_write on public.school_holidays;
create policy sh_select on public.school_holidays for select to authenticated using (true);
create policy sh_write on public.school_holidays for all to authenticated using (public.is_super_admin()) with check (public.is_super_admin());
grant select, insert, update, delete on public.school_holidays to authenticated;
grant all on public.school_holidays to service_role;

-- ============================================================
-- 2. Alternance : semaines entières en entreprise (vacances scolaires, périodes ajoutées à la main)
-- ============================================================
alter table public.work_study add column if not exists holidays_full boolean not null default false;
alter table public.work_study add column if not exists full_start time not null default '09:00';
alter table public.work_study add column if not exists full_end time not null default '18:00';
alter table public.work_study add column if not exists periods jsonb not null default '[]'::jsonb;

drop function if exists public.set_work_study(boolean, jsonb);
drop function if exists public.set_work_study(boolean, jsonb, boolean, jsonb, time, time);
create function public.set_work_study(
  p_active boolean, p_slots jsonb,
  p_holidays_full boolean default false, p_periods jsonb default '[]'::jsonb,
  p_full_start time default '09:00', p_full_end time default '18:00'
)
returns void language plpgsql security definer set search_path = public as $$
declare
  s jsonb;
  v_slots jsonb := '[]'::jsonb;
  v_periods jsonb := '[]'::jsonb;
  v_day int; v_start time; v_end time; v_from date; v_to date;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if jsonb_typeof(coalesce(p_slots, '[]')) <> 'array' or jsonb_typeof(coalesce(p_periods, '[]')) <> 'array' then raise exception 'Format invalide'; end if;
  if jsonb_array_length(coalesce(p_slots, '[]')) > 14 then raise exception '14 jours au maximum'; end if;
  if jsonb_array_length(coalesce(p_periods, '[]')) > 30 then raise exception '30 périodes au maximum'; end if;
  if p_full_end <= p_full_start then raise exception 'Horaires des semaines en entreprise : la fin doit être après le début'; end if;
  for s in select * from jsonb_array_elements(coalesce(p_slots, '[]')) loop
    begin
      v_day := (s->>'day')::int; v_start := (s->>'start')::time; v_end := (s->>'end')::time;
    exception when others then raise exception 'Jour invalide : vérifie le jour et les heures';
    end;
    if v_day not between 1 and 7 then raise exception 'Jour invalide'; end if;
    if v_end <= v_start then raise exception 'L''heure de fin doit être après l''heure de début'; end if;
    v_slots := v_slots || jsonb_build_object('day', v_day, 'start', to_char(v_start, 'HH24:MI'), 'end', to_char(v_end, 'HH24:MI'));
  end loop;
  for s in select * from jsonb_array_elements(coalesce(p_periods, '[]')) loop
    begin
      v_from := (s->>'from')::date; v_to := (s->>'to')::date;
    exception when others then raise exception 'Période invalide : vérifie les dates';
    end;
    if v_to < v_from then raise exception 'Période invalide : la date de fin est avant la date de début'; end if;
    v_periods := v_periods || jsonb_build_object('from', v_from, 'to', v_to);
  end loop;
  insert into work_study (user_id, active, slots, holidays_full, periods, full_start, full_end, updated_at)
  values (auth.uid(), coalesce(p_active, false), v_slots, coalesce(p_holidays_full, false), v_periods, p_full_start, p_full_end, now())
  on conflict (user_id) do update set active = excluded.active, slots = excluded.slots, holidays_full = excluded.holidays_full,
    periods = excluded.periods, full_start = excluded.full_start, full_end = excluded.full_end, updated_at = now();
end;
$$;

-- Créneaux en entreprise entre a et b : semaine entière (lundi à vendredi) pendant les vacances
-- scolaires ou les périodes ajoutées, sinon le rythme habituel de la semaine.
create or replace function public.work_study_occurrences(p_user uuid, a timestamptz, b timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  with w as (select * from work_study where user_id = p_user and active),
  days as (
    select g::date as day, extract(isodow from g)::int as dow,
      exists (
        select 1 from w where extract(isodow from g) <= 5 and (
          (w.holidays_full and exists (select 1 from school_holidays h where g::date between h.starts_on and h.ends_on))
          or exists (select 1 from jsonb_array_elements(w.periods) p where g::date between (p->>'from')::date and (p->>'to')::date)
        )
      ) as full_week
    from generate_series((a at time zone 'Europe/Paris')::date, (b at time zone 'Europe/Paris')::date, interval '1 day') g
    where exists (select 1 from w)
  ),
  occ as (
    select (d.day + w.full_start) at time zone 'Europe/Paris' as s, (d.day + w.full_end) at time zone 'Europe/Paris' as e
      from days d cross join w where d.full_week
    union all
    select (d.day + (sl->>'start')::time) at time zone 'Europe/Paris', (d.day + (sl->>'end')::time) at time zone 'Europe/Paris'
      from days d cross join w cross join lateral jsonb_array_elements(w.slots) sl
      where not d.full_week and d.dow = (sl->>'day')::int
  )
  select s, e from occ where s < b and e > a;
$$;

-- ============================================================
-- 3. Indisponibilités personnelles (soirée, anniversaire, colles…), ponctuelles ou chaque semaine
-- ============================================================
create table if not exists public.personal_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  title text not null check (char_length(title) between 1 and 120),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  weekly boolean not null default false,
  until date,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at and ends_at - starts_at <= interval '7 days')
);
create index if not exists personal_events_user on public.personal_events (user_id, starts_at);
alter table public.personal_events enable row level security;
drop policy if exists pe_own on public.personal_events;
create policy pe_own on public.personal_events for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.personal_events to authenticated;
grant all on public.personal_events to service_role;

create or replace function public.personal_occurrences(p_user uuid, a timestamptz, b timestamptz)
returns table (id uuid, title text, starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  select pe.id, pe.title, pe.starts_at, pe.ends_at from personal_events pe
    where pe.user_id = p_user and not pe.weekly and pe.starts_at < b and pe.ends_at > a
  union all
  select pe.id, pe.title, o.s, o.s + (pe.ends_at - pe.starts_at)
  from personal_events pe
  cross join lateral generate_series(
    greatest(0, floor(extract(epoch from (a - pe.ends_at)) / 604800)::int),
    greatest(0, ceil(extract(epoch from (b - pe.starts_at)) / 604800)::int)
  ) k
  cross join lateral (select ((pe.starts_at at time zone 'Europe/Paris') + k * interval '7 days') at time zone 'Europe/Paris' as s) o
  where pe.user_id = p_user and pe.weekly
    and (pe.until is null or (o.s at time zone 'Europe/Paris')::date <= pe.until)
    and o.s < b and o.s + (pe.ends_at - pe.starts_at) > a;
$$;

-- ============================================================
-- 4. Disponibilités : tout ce qui précède compte comme « occupé »
-- ============================================================
create or replace function public.is_busy(p_user uuid, a timestamptz, b timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from busy_slots s where s.user_id = p_user and s.starts_at < b and s.ends_at > a)
      or exists (select 1 from work_blocks w where w.user_id = p_user and w.starts_at < b and w.ends_at > a)
      or exists (select 1 from event_attendees ea join events e on e.id = ea.event_id
                 where ea.user_id = p_user and ea.response = 'oui' and e.starts_at < b and e.ends_at > a)
      or exists (select 1 from public.work_study_occurrences(p_user, a, b))
      or exists (select 1 from public.personal_occurrences(p_user, a, b));
$$;

-- Occupé l'emporte sur « non renseigné » : quelqu'un sans calendrier qui a noté une soirée est occupé ce soir-là.
create or replace function public.team_availability(p_org uuid, p_users uuid[], p_from timestamptz, p_to timestamptz, p_minutes int default 60)
returns table (slot_start timestamptz, free_count int, busy_count int, unknown_count int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_view_availability(p_org, p_users) then raise exception 'Accès refusé'; end if;
  if p_minutes < 15 or p_to - p_from > interval '35 days' then raise exception 'Période ou pas invalide'; end if;
  return query
  select x.s,
    count(*) filter (where x.known and not x.busy)::int,
    count(*) filter (where x.busy)::int,
    count(*) filter (where not x.known and not x.busy)::int
  from (
    select g.s, public.has_schedule(u.id) as known, public.is_busy(u.id, g.s, g.s + make_interval(mins => p_minutes)) as busy
    from generate_series(p_from, p_to - make_interval(mins => p_minutes), make_interval(mins => p_minutes)) g(s)
    cross join unnest(p_users) u(id)
    where exists (select 1 from org_members om where om.org_id = p_org and om.user_id = u.id)
  ) x
  group by x.s order by x.s;
end;
$$;

create or replace function public.slot_people(p_org uuid, p_users uuid[], p_start timestamptz, p_end timestamptz)
returns table (user_id uuid, full_name text, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_view_availability(p_org, p_users) then raise exception 'Accès refusé'; end if;
  return query
  select u.id, public.pname(u.id),
    case when public.is_busy(u.id, p_start, p_end) then 'occupe'
         when not public.has_schedule(u.id) then 'inconnu' else 'disponible' end
  from unnest(p_users) u(id)
  where exists (select 1 from org_members om where om.org_id = p_org and om.user_id = u.id)
  order by 3, 2;
end;
$$;

drop function if exists public.my_week(timestamptz, timestamptz);
create function public.my_week(p_from timestamptz, p_to timestamptz)
returns table (kind text, title text, starts_at timestamptz, ends_at timestamptz, mission_id uuid, color text, ref_id uuid)
language sql stable security definer set search_path = public as $$
  select 'cours', coalesce(s.title, 'Occupé'), s.starts_at, s.ends_at, null::uuid, null::text, null::uuid
    from busy_slots s where s.user_id = auth.uid() and s.starts_at < p_to and s.ends_at > p_from
  union all
  select 'entreprise', 'Entreprise', o.starts_at, o.ends_at, null, null, null
    from public.work_study_occurrences(auth.uid(), p_from, p_to) o
  union all
  select 'perso', o.title, o.starts_at, o.ends_at, null, null, o.id
    from public.personal_occurrences(auth.uid(), p_from, p_to) o
  union all
  select 'creneau', m.title, w.starts_at, w.ends_at, m.id, m.color, null
    from work_blocks w join missions m on m.id = w.mission_id
    where w.user_id = auth.uid() and w.starts_at < p_to and w.ends_at > p_from
  union all
  select 'evenement', e.title, e.starts_at, e.ends_at, null, null, e.id
    from events e join event_attendees ea on ea.event_id = e.id
    where ea.user_id = auth.uid() and ea.response = 'oui' and e.starts_at < p_to and e.ends_at > p_from
  order by 3;
$$;

-- ============================================================
-- 5. Canal d'annonces : informations, sondages, événements
-- ============================================================
create table if not exists public.announcements (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  author_id uuid references public.profiles (id) on delete set null,
  kind text not null check (kind in ('info', 'sondage', 'evenement')),
  title text not null check (char_length(title) between 1 and 160),
  body text check (char_length(body) <= 4000),
  important boolean not null default false,
  event_id uuid references public.events (id) on delete cascade,
  closes_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists announcements_org on public.announcements (org_id, created_at desc);

create table if not exists public.poll_options (
  id uuid primary key default gen_random_uuid(),
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 120),
  position int not null default 0
);
create table if not exists public.poll_votes (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  option_id uuid not null references public.poll_options (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (announcement_id, user_id)
);

alter table public.announcements enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;
drop policy if exists ann_select on public.announcements;
drop policy if exists ann_delete on public.announcements;
drop policy if exists po_select on public.poll_options;
drop policy if exists pv_select on public.poll_votes;
create policy ann_select on public.announcements for select to authenticated using (public.is_org_member(org_id));
create policy ann_delete on public.announcements for delete to authenticated using (public.is_org_staff(org_id));
create policy po_select on public.poll_options for select to authenticated
  using (exists (select 1 from announcements a where a.id = announcement_id and public.is_org_member(a.org_id)));
create policy pv_select on public.poll_votes for select to authenticated using (user_id = auth.uid());
grant select, delete on public.announcements to authenticated;
grant select on public.poll_options, public.poll_votes to authenticated;
grant all on public.announcements, public.poll_options, public.poll_votes to service_role;

-- Prévenir tous les membres de l'asso (sauf l'auteur et les personnes déjà prévenues).
create or replace function public.notify_org(p_org uuid, p_type text, p_title text, p_body text, p_except uuid[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare m record;
begin
  for m in select user_id from org_members where org_id = p_org and user_id <> all (coalesce(p_except, '{}')) loop
    perform public.notify(m.user_id, p_org, p_type, p_title, p_body, null);
  end loop;
end;
$$;

-- Publier une information ou un sondage (bureau seulement).
create or replace function public.post_announcement(
  p_org uuid, p_kind text, p_title text, p_body text default null, p_important boolean default false,
  p_options text[] default null, p_closes_at timestamptz default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_opts text[]; i int;
begin
  if not public.is_org_staff(p_org) then raise exception 'Seul le bureau peut publier dans le canal'; end if;
  if p_kind not in ('info', 'sondage') then raise exception 'Type invalide'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Donne un titre'; end if;
  if p_kind = 'sondage' then
    select array_agg(trim(o)) into v_opts from unnest(coalesce(p_options, '{}')) o where trim(o) <> '';
    if coalesce(array_length(v_opts, 1), 0) < 2 then raise exception 'Un sondage demande au moins 2 réponses'; end if;
    if array_length(v_opts, 1) > 8 then raise exception '8 réponses au maximum'; end if;
  end if;
  insert into announcements (org_id, author_id, kind, title, body, important, closes_at)
  values (p_org, auth.uid(), p_kind, trim(p_title), nullif(trim(coalesce(p_body, '')), ''), coalesce(p_important, false), p_closes_at)
  returning id into v_id;
  if p_kind = 'sondage' then
    for i in 1 .. array_length(v_opts, 1) loop
      insert into poll_options (announcement_id, label, position) values (v_id, left(v_opts[i], 120), i);
    end loop;
  end if;
  perform public.notify_org(p_org, 'announcement',
    case when p_kind = 'sondage' then 'Nouveau sondage : ' when coalesce(p_important, false) then 'Annonce importante : ' else 'Nouvelle annonce : ' end || trim(p_title),
    left(nullif(trim(coalesce(p_body, '')), ''), 140), array[auth.uid()]);
  return v_id;
end;
$$;

-- Voter (un seul choix, modifiable tant que le sondage est ouvert).
create or replace function public.vote_poll(p_announcement uuid, p_option uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a record;
begin
  select * into a from announcements where id = p_announcement;
  if a.id is null or not public.is_org_member(a.org_id) then raise exception 'Sondage introuvable'; end if;
  if a.kind <> 'sondage' then raise exception 'Ce n''est pas un sondage'; end if;
  if a.closes_at is not null and a.closes_at < now() then raise exception 'Ce sondage est terminé'; end if;
  if not exists (select 1 from poll_options where id = p_option and announcement_id = p_announcement) then raise exception 'Réponse invalide'; end if;
  insert into poll_votes (announcement_id, user_id, option_id) values (p_announcement, auth.uid(), p_option)
  on conflict (announcement_id, user_id) do update set option_id = excluded.option_id, created_at = now();
end;
$$;

-- Répondre à un événement : invité, ou membre de l'asso si l'événement a été annoncé dans le canal.
create or replace function public.respond_event(p_event uuid, p_response text)
returns void language plpgsql security definer set search_path = public as $$
declare e record;
begin
  if p_response not in ('oui', 'non') then raise exception 'Réponse invalide'; end if;
  select * into e from events where id = p_event;
  if e.id is null then raise exception 'Événement introuvable'; end if;
  if not (
    exists (select 1 from event_attendees where event_id = p_event and user_id = auth.uid())
    or (public.is_org_member(e.org_id) and exists (select 1 from announcements a where a.event_id = p_event))
  ) then raise exception 'Tu n''es pas invité à cet événement'; end if;
  insert into event_attendees (event_id, user_id, response) values (p_event, auth.uid(), p_response)
  on conflict (event_id, user_id) do update set response = excluded.response;
end;
$$;

-- Le fil du canal, prêt à afficher : auteur, événement, réponses, sondage et résultats.
create or replace function public.channel_feed(p_org uuid, p_limit int default 50)
returns table (
  id uuid, kind text, title text, body text, important boolean, created_at timestamptz, closes_at timestamptz,
  author_id uuid, author_name text,
  event_id uuid, event_title text, event_place text, event_starts_at timestamptz, event_ends_at timestamptz,
  my_response text, going_count int,
  options jsonb, my_vote uuid, total_votes int
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_org_member(p_org) then raise exception 'Accès refusé'; end if;
  return query
  select a.id, a.kind, a.title, a.body, a.important, a.created_at, a.closes_at,
    a.author_id, public.pname(a.author_id),
    e.id, e.title, e.place, e.starts_at, e.ends_at,
    (select ea.response from event_attendees ea where ea.event_id = e.id and ea.user_id = auth.uid()),
    (select count(*)::int from event_attendees ea where ea.event_id = e.id and ea.response = 'oui'),
    case when a.kind = 'sondage' then (
      select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
               'votes', (select count(*) from poll_votes v where v.option_id = o.id)) order by o.position)
      from poll_options o where o.announcement_id = a.id) end,
    (select v.option_id from poll_votes v where v.announcement_id = a.id and v.user_id = auth.uid()),
    (select count(*)::int from poll_votes v where v.announcement_id = a.id)
  from announcements a
  left join events e on e.id = a.event_id
  where a.org_id = p_org
  order by a.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;

-- Créer un événement, avec l'option « Prévenir dans le canal ».
drop function if exists public.create_event(uuid, text, timestamptz, timestamptz, uuid[], text);
drop function if exists public.create_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean);
create function public.create_event(
  p_org uuid, p_title text, p_start timestamptz, p_end timestamptz, p_users uuid[],
  p_place text default null, p_announce boolean default false
)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; u uuid; v_invited uuid[] := array[auth.uid()]; v_when text;
begin
  if not public.is_org_staff(p_org) then raise exception 'Seul le bureau peut créer un événement'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Donne un nom à l''événement'; end if;
  if p_end <= p_start then raise exception 'La fin doit être après le début'; end if;
  v_when := to_char(p_start at time zone 'Europe/Paris', 'DD/MM "à" HH24"h"MI');
  insert into events (org_id, title, place, starts_at, ends_at, created_by)
  values (p_org, trim(p_title), nullif(trim(coalesce(p_place, '')), ''), p_start, p_end, auth.uid()) returning id into v_id;
  insert into event_attendees (event_id, user_id, response) values (v_id, auth.uid(), 'oui') on conflict do nothing;
  for u in select distinct x from unnest(coalesce(p_users, '{}')) x
           where x <> auth.uid() and exists (select 1 from org_members om where om.org_id = p_org and om.user_id = x) loop
    insert into event_attendees (event_id, user_id, response) values (v_id, u, 'attente') on conflict do nothing;
    perform public.notify(u, p_org, 'event_new', 'Nouvel événement : ' || trim(p_title), v_when, null);
    v_invited := v_invited || u;
  end loop;
  if coalesce(p_announce, false) then
    insert into announcements (org_id, author_id, kind, title, event_id) values (p_org, auth.uid(), 'evenement', trim(p_title), v_id);
    perform public.notify_org(p_org, 'event_announce', 'Nouvel événement : ' || trim(p_title), v_when || '. Inscris-toi dans les annonces.', v_invited);
  end if;
  return v_id;
end;
$$;

-- Les annonces suivent le réglage « Annonces et événements » des notifications.
create or replace function public.wants_push(p_user uuid, p_type text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when p_type like 'reminder%' or p_type like 'late%' then np.reminders
                when p_type like 'event%' or p_type like 'announcement%' then np.events else np.missions end
    from notification_prefs np where np.user_id = p_user), true);
$$;

grant execute on function public.set_work_study(boolean, jsonb, boolean, jsonb, time, time),
  public.post_announcement(uuid, text, text, text, boolean, text[], timestamptz),
  public.vote_poll(uuid, uuid), public.respond_event(uuid, text), public.channel_feed(uuid, int),
  public.create_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean),
  public.my_week(timestamptz, timestamptz),
  public.team_availability(uuid, uuid[], timestamptz, timestamptz, int), public.slot_people(uuid, uuid[], timestamptz, timestamptz)
  to authenticated;
revoke execute on function public.personal_occurrences(uuid, timestamptz, timestamptz), public.work_study_occurrences(uuid, timestamptz, timestamptz),
  public.is_busy(uuid, timestamptz, timestamptz), public.notify_org(uuid, text, text, text, uuid[])
  from public, anon, authenticated;

-- Le fil des annonces se met à jour en direct.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'announcements') then
    execute 'alter publication supabase_realtime add table public.announcements';
  end if;
end $$;
