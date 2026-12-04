-- Hermes V2 — fonctions utilisées par la nouvelle interface.
-- À exécuter une fois dans Supabase > SQL Editor, APRÈS 0005.

-- ============================================================
-- 1. Réattribuer une mission à une autre personne
-- ============================================================
create or replace function public.reassign_mission(p_mission uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  m missions;
begin
  select * into m from missions where id = p_mission;
  if m.id is null or not public.can_manage_mission(p_mission) then
    raise exception 'Accès refusé';
  end if;
  if m.parent_id is null and m.target_type = 'pole' and not public.is_org_staff(m.org_id) then
    raise exception 'Seul le bureau peut réattribuer une mission de pôle';
  end if;
  if not m.status in ('a_faire', 'en_cours', 'a_revoir') then
    raise exception 'Une mission rendue ou terminée ne peut plus être réattribuée';
  end if;
  delete from mission_assignees where mission_id = p_mission and user_id <> p_user;
  if m.parent_id is null and m.target_type = 'pole' then
    update missions set target_type = 'person', pole_id = null where id = p_mission;
  end if;
  perform public.assign_mission(p_mission, null, p_user);
  perform public.log_activity(m.org_id, p_mission, 'reassign', jsonb_build_object('user', public.pname(p_user)));
end;
$$;
grant execute on function public.reassign_mission(uuid, uuid) to authenticated;

-- ============================================================
-- 2. Échéance modifiée : les personnes assignées sont prévenues
-- ============================================================
create or replace function public.notify_due_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.due_at is distinct from old.due_at and auth.uid() is not null then
    for r in select user_id from mission_assignees where mission_id = new.id loop
      perform public.notify(r.user_id, new.org_id, 'due_changed', 'Échéance modifiée',
        new.title || coalesce(' — à rendre le ' || to_char(new.due_at at time zone 'Europe/Paris', 'DD/MM à HH24"h"MI'), ' — sans échéance'),
        new.id);
    end loop;
    perform public.log_activity(new.org_id, new.id, 'edit_due');
  end if;
  return new;
end;
$$;
drop trigger if exists missions_due_change on public.missions;
create trigger missions_due_change
  after update of due_at on public.missions
  for each row execute function public.notify_due_change();

-- ============================================================
-- 3. Quota du découpage par IA : 20 appels par asso et par jour
-- ============================================================
create table if not exists public.ai_usage (
  org_id uuid not null references public.organizations (id) on delete cascade,
  day date not null default (now() at time zone 'Europe/Paris')::date,
  calls int not null default 0,
  primary key (org_id, day)
);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
grant all on public.ai_usage to service_role;

-- Renvoie 'ok', 'disabled', 'quota' ou lève 'Accès refusé'.
create or replace function public.consume_ai_quota(p_mission uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  m missions;
  v_enabled boolean;
  v_calls int;
begin
  select * into m from missions where id = p_mission;
  if m.id is null or not public.can_manage_mission(p_mission) then
    raise exception 'Accès refusé';
  end if;
  select ai_enabled into v_enabled from organizations where id = m.org_id;
  if not coalesce(v_enabled, false) then return 'disabled'; end if;
  insert into ai_usage (org_id) values (m.org_id) on conflict do nothing;
  update ai_usage set calls = calls + 1
   where org_id = m.org_id and day = (now() at time zone 'Europe/Paris')::date and calls < 20
   returning calls into v_calls;
  if v_calls is null then return 'quota'; end if;
  return 'ok';
end;
$$;
grant execute on function public.consume_ai_quota(uuid) to authenticated;

-- ============================================================
-- 4. Missions sous-missions confirmées en lot (découpage IA ou manuel)
-- ============================================================
-- Rien de plus : la création passe par les règles existantes (respo du pôle ou bureau).
