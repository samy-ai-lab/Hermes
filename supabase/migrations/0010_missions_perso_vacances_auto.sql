-- Hermes V2.5 : missions personnelles, et semaines en entreprise repérées dans l'emploi du temps.
-- À exécuter après 0009_annonces_agenda.sql. Peut être relancé sans risque.

-- ============================================================
-- 1. Missions personnelles : lancées par la personne elle-même
-- ============================================================
alter table public.missions add column if not exists is_personal boolean not null default false;

-- Un membre peut créer une mission principale si elle est personnelle.
do $$
declare d text;
begin
  select pg_get_functiondef('public.guard_mission_write()'::regprocedure) into d;
  if position('is_personal' in d) = 0 then
    d := replace(d, 'if not public.is_org_staff(new.org_id) then',
                    'if not public.is_org_staff(new.org_id) and not (new.is_personal and public.is_org_member(new.org_id)) then');
    execute d;
  end if;
end $$;

-- L'auteur d'une mission personnelle peut l'assigner à lui-même (sans être bureau ni respo).
do $$
declare d text;
begin
  select pg_get_functiondef('public.guard_assignee()'::regprocedure) into d;
  if position('hermes.bypass' in d) = 0 then
    d := replace(d, 'if auth.uid() is null or pg_trigger_depth() > 1 then return new; end if;',
                    'if auth.uid() is null or pg_trigger_depth() > 1 or current_setting(''hermes.bypass'', true) = ''on'' then return new; end if;');
    execute d;
  end if;
end $$;

-- L'auteur gère sa mission personnelle (la modifier, la terminer, la supprimer).
create or replace function public.can_manage_mission(p_mission uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from missions m
    where m.id = p_mission
      and (
        public.is_org_staff(m.org_id)
        or (m.pole_id is not null and public.is_pole_respo(m.pole_id))
        or (m.is_personal and m.created_by = auth.uid())
      )
  );
$$;

drop policy if exists missions_delete_personal on public.missions;
create policy missions_delete_personal on public.missions for delete to authenticated
  using (is_personal and created_by = auth.uid());

create or replace function public.create_personal_mission(
  p_org uuid, p_title text, p_context text default null, p_expected text default null,
  p_due timestamptz default null, p_pole uuid default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not exists (select 1 from org_members where org_id = p_org and user_id = auth.uid()) and not public.is_super_admin() then
    raise exception 'Tu ne fais pas partie de cette asso';
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Donne un titre à ta mission'; end if;
  if p_pole is not null and public.pole_org(p_pole) <> p_org then raise exception 'Pôle hors de l''asso'; end if;
  insert into missions (org_id, title, context, expected, due_at, pole_id, target_type, status, is_personal)
  values (p_org, left(trim(p_title), 200), nullif(trim(coalesce(p_context, '')), ''), nullif(trim(coalesce(p_expected, '')), ''),
          p_due, p_pole, 'person', 'en_cours', true)
  returning id into v_id;
  perform set_config('hermes.bypass', 'on', true);
  insert into mission_assignees (mission_id, user_id) values (v_id, auth.uid()) on conflict do nothing;
  perform set_config('hermes.bypass', 'off', true);
  perform public.log_activity(p_org, v_id, 'personal_create', '{}'::jsonb);
  return v_id;
end;
$$;

-- Terminer sa mission personnelle : pas de validation par un tiers, c'est une initiative.
create or replace function public.complete_personal_mission(p_mission uuid, p_url text default null, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare m missions;
begin
  select * into m from missions where id = p_mission;
  if m.id is null or not m.is_personal or m.created_by <> auth.uid() then
    raise exception 'Seule la personne qui a lancé cette mission peut la terminer';
  end if;
  if m.status = 'valide' then return; end if;
  if coalesce(trim(p_url), '') <> '' then
    insert into submissions (mission_id, user_id, url, comment)
    values (p_mission, auth.uid(), trim(p_url), nullif(trim(coalesce(p_comment, '')), ''));
  end if;
  update missions set status = 'valide', validated_by = auth.uid(), validated_at = now() where id = p_mission;
  perform public.log_activity(m.org_id, p_mission, 'personal_done',
    jsonb_build_object('url', nullif(trim(coalesce(p_url, '')), ''), 'comment', nullif(trim(coalesce(p_comment, '')), '')));
end;
$$;

-- ============================================================
-- 2. Semaines sans cours = semaines en entreprise (alternants)
-- ============================================================
-- Périodes marquées « vacances », « férié »… dans l'emploi du temps importé (écrites par la synchro).
create table if not exists public.feed_holidays (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  feed_id uuid not null references public.calendar_feeds (id) on delete cascade,
  label text,
  starts_on date not null,
  ends_on date not null
);
create index if not exists feed_holidays_user on public.feed_holidays (user_id, starts_on);
alter table public.feed_holidays enable row level security;
drop policy if exists fh_select on public.feed_holidays;
create policy fh_select on public.feed_holidays for select to authenticated using (user_id = auth.uid());
grant select on public.feed_holidays to authenticated;
grant all on public.feed_holidays to service_role;

-- Ce jour (lundi à vendredi) tombe-t-il dans une semaine entière en entreprise ?
-- Oui si l'option est cochée et : semaine sans aucun cours dans l'emploi du temps importé,
-- période marquée vacances dans cet emploi du temps, vacances saisies par le super admin,
-- ou période ajoutée à la main.
create or replace function public.is_full_company_day(p_user uuid, d date)
returns boolean language sql stable security definer set search_path = public as $$
  select extract(isodow from d) <= 5 and exists (
    select 1 from work_study w
    where w.user_id = p_user and w.active and (
      exists (select 1 from jsonb_array_elements(w.periods) p where d between (p->>'from')::date and (p->>'to')::date)
      or (w.holidays_full and (
        exists (select 1 from school_holidays h where d between h.starts_on and h.ends_on)
        or exists (select 1 from feed_holidays fh where fh.user_id = p_user and d between fh.starts_on and fh.ends_on)
        or (
          -- La semaine entière est couverte par la dernière lecture du calendrier…
          exists (select 1 from calendar_feeds f
                  where f.user_id = p_user and f.last_synced_at is not null and f.last_error is null
                    and date_trunc('week', d)::date >= (f.last_synced_at - interval '7 days')::date
                    and (date_trunc('week', d)::date + 4) <= (f.last_synced_at + interval '60 days')::date)
          -- … et ne contient aucun cours du lundi au vendredi.
          and not exists (select 1 from busy_slots s
                          where s.user_id = p_user
                            and s.starts_at >= (date_trunc('week', d)::date::timestamp at time zone 'Europe/Paris')
                            and s.starts_at < ((date_trunc('week', d)::date + 5)::timestamp at time zone 'Europe/Paris'))
          -- … alors que l'emploi du temps continue après (sinon, ce sont des cours pas encore publiés).
          and exists (select 1 from busy_slots s
                      where s.user_id = p_user
                        and s.starts_at >= ((date_trunc('week', d)::date + 5)::timestamp at time zone 'Europe/Paris'))
        )
      ))
    )
  );
$$;

create or replace function public.work_study_occurrences(p_user uuid, a timestamptz, b timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  with w as (select * from work_study where user_id = p_user and active),
  days as (
    select g::date as day, extract(isodow from g)::int as dow, public.is_full_company_day(p_user, g::date) as full_week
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

-- Les semaines entières en entreprise repérées pour moi (pour les afficher dans Mon compte).
create or replace function public.my_company_weeks(p_from date default current_date, p_to date default current_date + 70)
returns table (week_start date, week_end date)
language sql stable security definer set search_path = public as $$
  select distinct date_trunc('week', g)::date, date_trunc('week', g)::date + 4
  from generate_series(p_from, p_to, interval '1 day') g
  where public.is_full_company_day(auth.uid(), g::date)
  order by 1;
$$;

grant execute on function public.create_personal_mission(uuid, text, text, text, timestamptz, uuid),
  public.complete_personal_mission(uuid, text, text), public.my_company_weeks(date, date) to authenticated;
revoke execute on function public.is_full_company_day(uuid, date) from public, anon, authenticated;
