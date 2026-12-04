-- Hermes V2 — correctifs du rapport de test, couleurs de mission, calendriers, disponibilités, événements.
-- À exécuter une fois dans Supabase > SQL Editor, APRÈS 0001 à 0004.

-- ============================================================
-- 1. Correctifs
-- ============================================================
-- 1a. Les mises à jour faites par un autre déclencheur ne sont pas bloquées par le garde-fou.
do $$
declare d text;
begin
  select pg_get_functiondef('public.guard_mission_write()'::regprocedure) into d;
  if position('pg_trigger_depth() > 1' in d) = 0 then
    d := replace(d, 'if auth.uid() is null then return new; end if;',
                    'if auth.uid() is null or pg_trigger_depth() > 1 then return new; end if;');
    execute d;
  end if;
end $$;

-- 1b. Un respo qui rejoint un pôle reçoit les missions déjà en cours de ce pôle.
create or replace function public.attach_respo_to_open_missions()
returns trigger language plpgsql security definer set search_path = public as $$
declare m record;
begin
  if new.role = 'respo' and (tg_op = 'INSERT' or old.role is distinct from 'respo') then
    for m in select id, org_id, title from missions
             where pole_id = new.pole_id and parent_id is null and target_type = 'pole'
               and status not in ('valide', 'annule')
    loop
      insert into mission_assignees (mission_id, user_id) values (m.id, new.user_id) on conflict do nothing;
      insert into notifications (user_id, org_id, type, title, body, mission_id)
      values (new.user_id, m.org_id, 'mission_pole', 'Mission en cours dans ton pôle', m.title, m.id);
    end loop;
  end if;
  return new;
end;
$$;
drop trigger if exists pole_members_attach_respo on public.pole_members;
create trigger pole_members_attach_respo
  after insert or update of role on public.pole_members
  for each row execute function public.attach_respo_to_open_missions();

-- Rattrapage : respos actuels non rattachés aux missions ouvertes de leur pôle.
insert into mission_assignees (mission_id, user_id)
select m.id, pm.user_id from missions m
join pole_members pm on pm.pole_id = m.pole_id and pm.role = 'respo'
where m.parent_id is null and m.target_type = 'pole' and m.status not in ('valide', 'annule')
on conflict do nothing;

-- 1c. La mission parente passe « en cours » dès qu'une sous-mission démarre.
create or replace function public.sync_parent_status()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.parent_id is not null and new.status <> 'a_faire' then
    update missions set status = 'en_cours' where id = new.parent_id and status = 'a_faire';
  end if;
  return new;
end;
$$;
drop trigger if exists missions_sync_parent on public.missions;
create trigger missions_sync_parent
  after update of status on public.missions
  for each row execute function public.sync_parent_status();

-- 1d. Les notifications se mettent à jour en direct pour la cloche (déjà publié en 0001 ; rien à faire).

-- ============================================================
-- 2. Couleur de mission (la même partout dans l'appli)
-- ============================================================
alter table public.missions add column if not exists color text;

create or replace function public.pick_mission_color()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  palette text[] := array['#2F5BEA', '#E8731A', '#1E9E6A', '#7B4BD6', '#0E8FA8', '#C2410C'];
  n int;
begin
  if new.color is null then
    select count(*) into n from missions where org_id = new.org_id;
    new.color := palette[1 + (n % array_length(palette, 1))];
  end if;
  return new;
end;
$$;
drop trigger if exists missions_color on public.missions;
create trigger missions_color before insert on public.missions
  for each row execute function public.pick_mission_color();

with numbered as (select id, row_number() over (partition by org_id order by created_at) - 1 as n from missions where color is null)
update missions m set color = (array['#2F5BEA', '#E8731A', '#1E9E6A', '#7B4BD6', '#0E8FA8', '#C2410C'])[1 + (numbered.n % 6)::int]
from numbered where numbered.id = m.id;

-- ============================================================
-- 3. Calendriers personnels
-- ============================================================
-- Lien iCal collé par la personne (cours ISEP, Apple, Google, Outlook). Visible par elle seule.
create table if not exists public.calendar_feeds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  label text not null default 'Mon calendrier',
  url text not null,
  last_synced_at timestamptz,
  last_error text,
  created_at timestamptz not null default now()
);
create index if not exists calendar_feeds_user on public.calendar_feeds (user_id);

-- Créneaux occupés tirés des calendriers. Le titre n'est lisible que par la personne elle-même.
create table if not exists public.busy_slots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  feed_id uuid references public.calendar_feeds (id) on delete cascade,
  title text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  check (ends_at > starts_at)
);
create index if not exists busy_slots_user_time on public.busy_slots (user_id, starts_at, ends_at);

-- Créneaux qu'une personne se réserve pour une mission.
create table if not exists public.work_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  mission_id uuid not null references public.missions (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists work_blocks_user_time on public.work_blocks (user_id, starts_at, ends_at);

-- Jeton secret du lien d'abonnement « mes échéances dans mon calendrier ».
create table if not exists public.calendar_tokens (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  created_at timestamptz not null default now()
);

-- Préférences de notification.
create table if not exists public.notification_prefs (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  missions boolean not null default true,
  reminders boolean not null default true,
  events boolean not null default true
);

-- ============================================================
-- 4. Événements de l'asso
-- ============================================================
create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  title text not null,
  place text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists events_org_time on public.events (org_id, starts_at);

create table if not exists public.event_attendees (
  event_id uuid not null references public.events (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  response text not null default 'attente' check (response in ('attente', 'oui', 'non')),
  primary key (event_id, user_id)
);
create index if not exists event_attendees_user on public.event_attendees (user_id);

create or replace function public.is_event_attendee(p_event uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_attendees where event_id = p_event and user_id = auth.uid());
$$;

-- ============================================================
-- 5. Sécurité
-- ============================================================
alter table public.calendar_feeds enable row level security;
alter table public.busy_slots enable row level security;
alter table public.work_blocks enable row level security;
alter table public.calendar_tokens enable row level security;
alter table public.notification_prefs enable row level security;
alter table public.events enable row level security;
alter table public.event_attendees enable row level security;

create policy feeds_own on public.calendar_feeds for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy busy_own on public.busy_slots for select to authenticated using (user_id = auth.uid());
create policy blocks_own on public.work_blocks for all to authenticated using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.is_assignee(mission_id));
create policy tokens_own on public.calendar_tokens for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy prefs_own on public.notification_prefs for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy events_select on public.events for select to authenticated
  using (public.is_org_staff(org_id) or public.is_event_attendee(id));
create policy events_write on public.events for update to authenticated
  using (public.is_org_staff(org_id)) with check (public.is_org_staff(org_id));
create policy events_delete on public.events for delete to authenticated using (public.is_org_staff(org_id));
create policy attendees_select on public.event_attendees for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from events e where e.id = event_id and public.is_org_staff(e.org_id)));
create policy attendees_answer on public.event_attendees for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

grant select, insert, update, delete on public.calendar_feeds, public.work_blocks, public.calendar_tokens, public.notification_prefs to authenticated;
grant select on public.busy_slots, public.events, public.event_attendees to authenticated;
grant update, delete on public.events to authenticated;
grant update (response) on public.event_attendees to authenticated;
grant all on public.calendar_feeds, public.busy_slots, public.work_blocks, public.calendar_tokens, public.notification_prefs, public.events, public.event_attendees to service_role;

-- ============================================================
-- 6. Disponibilités superposées (le bureau et les respos voient occupé / disponible, jamais le détail)
-- ============================================================
create or replace function public.can_view_availability(p_org uuid, p_users uuid[])
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_org_staff(p_org)
    or not exists (
      select 1 from unnest(p_users) u(id)
      where u.id <> auth.uid()
        and not exists (
          select 1 from pole_members mine
          join pole_members theirs on theirs.pole_id = mine.pole_id
          join poles p on p.id = mine.pole_id
          where mine.user_id = auth.uid() and mine.role = 'respo' and theirs.user_id = u.id and p.org_id = p_org
        )
    );
$$;

-- Une personne est occupée sur [a, b[ si un cours, un créneau réservé ou un événement accepté le recouvre.
create or replace function public.is_busy(p_user uuid, a timestamptz, b timestamptz)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from busy_slots s where s.user_id = p_user and s.starts_at < b and s.ends_at > a)
      or exists (select 1 from work_blocks w where w.user_id = p_user and w.starts_at < b and w.ends_at > a)
      or exists (select 1 from event_attendees ea join events e on e.id = ea.event_id
                 where ea.user_id = p_user and ea.response <> 'non' and e.starts_at < b and e.ends_at > a);
$$;
revoke execute on function public.is_busy(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- Grille : pour chaque créneau, combien de personnes sont disponibles, occupées, non renseignées.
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
  cross join lateral (select exists (select 1 from calendar_feeds f where f.user_id = u.id) as known) k
  where exists (select 1 from org_members om where om.org_id = p_org and om.user_id = u.id)
  group by g.s order by g.s;
end;
$$;

-- Détail d'un créneau : qui est disponible, occupé, non renseigné.
create or replace function public.slot_people(p_org uuid, p_users uuid[], p_start timestamptz, p_end timestamptz)
returns table (user_id uuid, full_name text, status text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_view_availability(p_org, p_users) then raise exception 'Accès refusé'; end if;
  return query
  select u.id, public.pname(u.id),
    case when not exists (select 1 from calendar_feeds f where f.user_id = u.id) then 'inconnu'
         when public.is_busy(u.id, p_start, p_end) then 'occupe' else 'disponible' end
  from unnest(p_users) u(id)
  where exists (select 1 from org_members om where om.org_id = p_org and om.user_id = u.id)
  order by 3, 2;
end;
$$;

-- Créer un événement et prévenir les invités.
create or replace function public.create_event(p_org uuid, p_title text, p_start timestamptz, p_end timestamptz, p_users uuid[], p_place text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; u uuid;
begin
  if not public.is_org_staff(p_org) then raise exception 'Seul le bureau peut créer un événement'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Donne un nom à l''événement'; end if;
  insert into events (org_id, title, place, starts_at, ends_at, created_by)
  values (p_org, trim(p_title), nullif(trim(coalesce(p_place, '')), ''), p_start, p_end, auth.uid()) returning id into v_id;
  for u in select distinct x from unnest(p_users) x where exists (select 1 from org_members om where om.org_id = p_org and om.user_id = x) loop
    insert into event_attendees (event_id, user_id, response) values (v_id, u, case when u = auth.uid() then 'oui' else 'attente' end);
    perform public.notify(u, p_org, 'event_new', 'Nouvel événement : ' || trim(p_title),
      to_char(p_start at time zone 'Europe/Paris', 'DD/MM "à" HH24"h"MI'), null);
  end loop;
  return v_id;
end;
$$;

-- Ma semaine : cours (avec titre, pour moi seul), créneaux réservés, événements.
create or replace function public.my_week(p_from timestamptz, p_to timestamptz)
returns table (kind text, title text, starts_at timestamptz, ends_at timestamptz, mission_id uuid, color text)
language sql stable security definer set search_path = public as $$
  select 'cours', coalesce(s.title, 'Occupé'), s.starts_at, s.ends_at, null::uuid, null::text
    from busy_slots s where s.user_id = auth.uid() and s.starts_at < p_to and s.ends_at > p_from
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

grant execute on function public.can_view_availability(uuid, uuid[]), public.team_availability(uuid, uuid[], timestamptz, timestamptz, int),
  public.slot_people(uuid, uuid[], timestamptz, timestamptz), public.create_event(uuid, text, timestamptz, timestamptz, uuid[], text),
  public.my_week(timestamptz, timestamptz), public.is_event_attendee(uuid) to authenticated;

-- ============================================================
-- 7. Push : respecter les préférences de notification
-- ============================================================
create or replace function public.wants_push(p_user uuid, p_type text)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when p_type like 'reminder%' or p_type like 'late%' then np.reminders
                when p_type like 'event%' then np.events else np.missions end
    from notification_prefs np where np.user_id = p_user), true);
$$;
do $$
declare d text;
begin
  select pg_get_functiondef('public.push_on_notification()'::regprocedure) into d;
  if position('wants_push' in d) = 0 then
    d := replace(d, 'if not exists (select 1 from push_subscriptions where user_id = new.user_id) then',
                    'if not public.wants_push(new.user_id, new.type) or not exists (select 1 from push_subscriptions where user_id = new.user_id) then');
    execute d;
  end if;
end $$;

-- ============================================================
-- 8. Synchronisation des calendriers : toutes les 2 heures, la base appelle /api/calendar/sync
-- ============================================================
create or replace function public.request_calendar_sync()
returns void language plpgsql security definer set search_path = public, extensions as $$
declare v_url text; v_secret text;
begin
  select value into v_url from app_config where key = 'calendar_sync_url';
  select value into v_secret from app_config where key = 'push_secret';
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(url := v_url, body := '{}'::jsonb, params := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hermes-secret', v_secret), timeout_milliseconds := 8000);
end;
$$;
revoke execute on function public.request_calendar_sync() from public, anon, authenticated;
select cron.schedule('hermes-calendar-sync', '15 */2 * * *', $cron$select public.request_calendar_sync()$cron$);
