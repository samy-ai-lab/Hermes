-- Hermes — schéma complet V1
-- À exécuter une fois dans Supabase > SQL Editor (ou via `supabase db push`).

-- ============================================================
-- 1. Réglages de l'appli (super admin)
-- ============================================================
create table public.app_settings (
  id boolean primary key default true check (id),
  super_admin_email text not null
);

-- ============================================================
-- 2. Tables
-- ============================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text,
  avatar_url text,
  is_super_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  logo_url text,
  color text not null default '#6366f1',
  ai_enabled boolean not null default false,
  archived_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.org_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('president', 'bureau', 'membre')),
  created_at timestamptz not null default now(),
  unique (org_id, user_id)
);

create table public.poles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null,
  color text not null default '#0ea5e9',
  icon text,
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table public.pole_members (
  id uuid primary key default gen_random_uuid(),
  pole_id uuid not null references public.poles (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('respo', 'membre')),
  created_at timestamptz not null default now(),
  unique (pole_id, user_id)
);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null,
  org_role text not null default 'membre' check (org_role in ('president', 'bureau', 'membre')),
  pole_id uuid references public.poles (id) on delete cascade,
  pole_role text check (pole_role in ('respo', 'membre')),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  invited_by uuid references public.profiles (id) on delete set null,
  accepted_at timestamptz,
  created_at timestamptz not null default now(),
  check ((pole_id is null) = (pole_role is null))
);
create index on public.invitations (lower(email)) where accepted_at is null;

create table public.missions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  parent_id uuid references public.missions (id) on delete cascade,
  title text not null,
  context text,
  expected text,
  deliverable_url text,
  due_at timestamptz,
  priority text not null default 'normale' check (priority in ('basse', 'normale', 'haute')),
  status text not null default 'a_faire'
    check (status in ('a_faire', 'en_cours', 'rendu', 'a_revoir', 'valide', 'annule')),
  target_type text not null check (target_type in ('pole', 'person')),
  pole_id uuid references public.poles (id) on delete set null,
  created_by uuid references public.profiles (id) on delete set null,
  validated_by uuid references public.profiles (id) on delete set null,
  validated_at timestamptz,
  created_at timestamptz not null default now(),
  check (target_type <> 'pole' or pole_id is not null)
);
create index on public.missions (org_id);
create index on public.missions (parent_id);
create index on public.missions (pole_id);
create index on public.missions (due_at) where status not in ('valide', 'annule');

create table public.mission_assignees (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (mission_id, user_id)
);
create index on public.mission_assignees (user_id);

create table public.submissions (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  url text,
  file_path text,
  comment text,
  created_at timestamptz not null default now(),
  check (url is not null or file_path is not null)
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  submission_id uuid not null references public.submissions (id) on delete cascade,
  reviewer_id uuid not null references public.profiles (id) on delete cascade,
  decision text not null check (decision in ('valide', 'a_revoir')),
  comment text,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  org_id uuid references public.organizations (id) on delete cascade,
  type text not null,
  title text not null,
  body text,
  mission_id uuid references public.missions (id) on delete cascade,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

create table public.reminders_sent (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('j2', 'j0', 'retard')),
  sent_on date not null default (now() at time zone 'Europe/Paris')::date,
  created_at timestamptz not null default now(),
  unique (mission_id, user_id, kind, sent_on)
);

create table public.activity_log (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  mission_id uuid references public.missions (id) on delete cascade,
  action text not null,
  meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index on public.activity_log (org_id, created_at desc);

-- ============================================================
-- 3. Fonctions de droits (security definer : pas de récursion RLS)
-- ============================================================
create or replace function public.is_super_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_super_admin from profiles where id = auth.uid()), false);
$$;

create or replace function public.org_role(p_org uuid)
returns text language sql stable security definer set search_path = public as $$
  select role from org_members where org_id = p_org and user_id = auth.uid();
$$;

create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_super_admin()
    or exists (select 1 from org_members where org_id = p_org and user_id = auth.uid());
$$;

create or replace function public.is_org_staff(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_super_admin()
    or exists (select 1 from org_members
               where org_id = p_org and user_id = auth.uid() and role in ('president', 'bureau'));
$$;

create or replace function public.is_org_president(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_super_admin()
    or exists (select 1 from org_members
               where org_id = p_org and user_id = auth.uid() and role = 'president');
$$;

create or replace function public.is_pole_respo(p_pole uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from pole_members
                 where pole_id = p_pole and user_id = auth.uid() and role = 'respo');
$$;

create or replace function public.is_pole_member(p_pole uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from pole_members where pole_id = p_pole and user_id = p_user);
$$;

create or replace function public.pole_org(p_pole uuid)
returns uuid language sql stable security definer set search_path = public as $$
  select org_id from poles where id = p_pole;
$$;

create or replace function public.is_assignee(p_mission uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from mission_assignees where mission_id = p_mission and user_id = auth.uid());
$$;

-- Peut voir une mission : staff de l'asso, respo du pôle, assigné,
-- ou assigné d'une de ses sous-missions (pour voir le titre du parent).
create or replace function public.can_see_mission(p_mission uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from missions m
    where m.id = p_mission
      and (
        public.is_org_staff(m.org_id)
        or (m.pole_id is not null and public.is_pole_respo(m.pole_id))
        or public.is_assignee(m.id)
        or exists (select 1 from missions c
                   join mission_assignees a on a.mission_id = c.id
                   where c.parent_id = m.id and a.user_id = auth.uid())
      )
  );
$$;

-- Peut gérer (modifier, assigner, valider) une mission.
create or replace function public.can_manage_mission(p_mission uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from missions m
    where m.id = p_mission
      and (
        public.is_org_staff(m.org_id)
        or (m.pole_id is not null and public.is_pole_respo(m.pole_id))
      )
  );
$$;

-- ============================================================
-- 4. Création du profil + invitations à la connexion
-- ============================================================
create or replace function public.accept_pending_invitations()
returns int language plpgsql security definer set search_path = public as $$
declare
  v_email text;
  v_count int := 0;
  inv record;
begin
  select lower(email) into v_email from profiles where id = auth.uid();
  if v_email is null then return 0; end if;

  for inv in
    select * from invitations where lower(email) = v_email and accepted_at is null
  loop
    insert into org_members (org_id, user_id, role)
    values (inv.org_id, auth.uid(), inv.org_role)
    on conflict (org_id, user_id) do update
      set role = case
        when org_members.role = 'president' or excluded.role = 'president' then 'president'
        when org_members.role = 'bureau' or excluded.role = 'bureau' then 'bureau'
        else 'membre' end;

    if inv.pole_id is not null then
      insert into pole_members (pole_id, user_id, role)
      values (inv.pole_id, auth.uid(), inv.pole_role)
      on conflict (pole_id, user_id) do update
        set role = case when pole_members.role = 'respo' or excluded.role = 'respo'
                        then 'respo' else 'membre' end;
    end if;

    update invitations set accepted_at = now() where id = inv.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, email, full_name, avatar_url, is_super_admin)
  values (
    new.id,
    lower(new.email),
    nullif(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), ''),
    new.raw_user_meta_data ->> 'avatar_url',
    exists (select 1 from app_settings where lower(super_admin_email) = lower(new.email))
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============================================================
-- 5. Garde-fous sur les missions
-- ============================================================
create or replace function public.guard_mission_write()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  parent missions;
begin
  -- Appels serveur (service role, relances) : pas de contrôle.
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    if new.parent_id is null then
      if not public.is_org_staff(new.org_id) then
        raise exception 'Seuls le président et le bureau peuvent créer une mission';
      end if;
    else
      select * into parent from missions where id = new.parent_id;
      if parent.pole_id is null or not (public.is_pole_respo(parent.pole_id) or public.is_org_staff(parent.org_id)) then
        raise exception 'Seuls les respos du pôle peuvent créer des sous-missions';
      end if;
      new.org_id := parent.org_id;
      new.pole_id := parent.pole_id;
      new.target_type := 'person';
    end if;
    new.created_by := auth.uid();
    if new.pole_id is not null and public.pole_org(new.pole_id) <> new.org_id then
      raise exception 'Pôle hors de l''asso';
    end if;
    return new;
  end if;

  -- UPDATE : un simple assigné ne peut changer que le statut, vers en_cours ou rendu.
  if not public.can_manage_mission(old.id) then
    if not public.is_assignee(old.id) then
      raise exception 'Accès refusé';
    end if;
    if new.status not in ('en_cours', 'rendu')
       or (new.title, new.context, new.expected, new.deliverable_url, new.due_at, new.priority,
           new.target_type, new.pole_id, new.parent_id, new.org_id, new.validated_by, new.validated_at)
          is distinct from
          (old.title, old.context, old.expected, old.deliverable_url, old.due_at, old.priority,
           old.target_type, old.pole_id, old.parent_id, old.org_id, old.validated_by, old.validated_at)
    then
      raise exception 'Un membre ne peut que passer sa mission en cours ou la rendre';
    end if;
  end if;
  new.org_id := old.org_id;
  new.created_by := old.created_by;
  return new;
end;
$$;

create trigger missions_guard
  before insert or update on public.missions
  for each row execute function public.guard_mission_write();

-- Assignation : le respo n'assigne que des membres de son pôle ;
-- le bureau assigne des membres de l'asso.
create or replace function public.guard_assignee()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  m missions;
begin
  -- Service role, ou assignation automatique des respos par trigger.
  if auth.uid() is null or pg_trigger_depth() > 1 then return new; end if;
  select * into m from missions where id = new.mission_id;
  if public.is_org_staff(m.org_id) then
    if not exists (select 1 from org_members where org_id = m.org_id and user_id = new.user_id) then
      raise exception 'Cette personne n''est pas dans l''asso';
    end if;
  elsif m.pole_id is not null and public.is_pole_respo(m.pole_id) then
    if not public.is_pole_member(m.pole_id, new.user_id) then
      raise exception 'Un respo ne peut assigner que des membres de son pôle';
    end if;
  else
    raise exception 'Accès refusé';
  end if;
  return new;
end;
$$;

create trigger assignees_guard
  before insert on public.mission_assignees
  for each row execute function public.guard_assignee();

-- Mission de pôle : les respos du pôle sont assignés automatiquement.
create or replace function public.assign_pole_respos()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.parent_id is null and new.target_type = 'pole' then
    insert into mission_assignees (mission_id, user_id)
    select new.id, pm.user_id from pole_members pm
    where pm.pole_id = new.pole_id and pm.role = 'respo'
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger missions_assign_respos
  after insert on public.missions
  for each row execute function public.assign_pole_respos();

-- ============================================================
-- 6. Row Level Security
-- ============================================================
alter table public.app_settings enable row level security;
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.org_members enable row level security;
alter table public.poles enable row level security;
alter table public.pole_members enable row level security;
alter table public.invitations enable row level security;
alter table public.missions enable row level security;
alter table public.mission_assignees enable row level security;
alter table public.submissions enable row level security;
alter table public.reviews enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.reminders_sent enable row level security;
alter table public.activity_log enable row level security;

-- app_settings et reminders_sent : aucun accès client (service role uniquement).

-- profiles
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid() or public.is_super_admin()
  or exists (select 1 from org_members a join org_members b on a.org_id = b.org_id
             where a.user_id = auth.uid() and b.user_id = profiles.id)
);
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- organizations
create policy orgs_select on public.organizations for select to authenticated
  using (public.is_org_member(id));
create policy orgs_insert on public.organizations for insert to authenticated
  with check (public.is_super_admin());
create policy orgs_update on public.organizations for update to authenticated
  using (public.is_org_president(id)) with check (public.is_org_president(id));
create policy orgs_delete on public.organizations for delete to authenticated
  using (public.is_super_admin());

-- org_members
create policy om_select on public.org_members for select to authenticated
  using (public.is_org_member(org_id));
create policy om_write on public.org_members for all to authenticated
  using (public.is_org_president(org_id)) with check (public.is_org_president(org_id));

-- poles
create policy poles_select on public.poles for select to authenticated
  using (public.is_org_member(org_id));
create policy poles_write on public.poles for all to authenticated
  using (public.is_org_president(org_id)) with check (public.is_org_president(org_id));

-- pole_members
create policy pm_select on public.pole_members for select to authenticated
  using (public.is_org_member(public.pole_org(pole_id)));
create policy pm_write on public.pole_members for all to authenticated
  using (public.is_org_president(public.pole_org(pole_id)))
  with check (public.is_org_president(public.pole_org(pole_id)));

-- invitations
create policy inv_all on public.invitations for all to authenticated
  using (public.is_org_president(org_id))
  with check (public.is_org_president(org_id) and (org_role <> 'president' or public.is_super_admin()));

-- missions
create policy missions_select on public.missions for select to authenticated
  using (public.can_see_mission(id));
create policy missions_insert on public.missions for insert to authenticated
  with check (public.is_org_member(org_id) or parent_id is not null);
create policy missions_update on public.missions for update to authenticated
  using (public.can_manage_mission(id) or public.is_assignee(id));
create policy missions_delete on public.missions for delete to authenticated
  using (public.is_org_staff(org_id));

-- mission_assignees
create policy ma_select on public.mission_assignees for select to authenticated
  using (public.can_see_mission(mission_id));
create policy ma_insert on public.mission_assignees for insert to authenticated
  with check (public.can_manage_mission(mission_id));
create policy ma_delete on public.mission_assignees for delete to authenticated
  using (public.can_manage_mission(mission_id));

-- submissions
create policy sub_select on public.submissions for select to authenticated
  using (public.can_see_mission(mission_id));
create policy sub_insert on public.submissions for insert to authenticated
  with check (user_id = auth.uid() and public.is_assignee(mission_id));

-- reviews
create policy rev_select on public.reviews for select to authenticated
  using (exists (select 1 from submissions s where s.id = submission_id and public.can_see_mission(s.mission_id)));
create policy rev_insert on public.reviews for insert to authenticated
  with check (
    reviewer_id = auth.uid()
    and exists (select 1 from submissions s join missions m on m.id = s.mission_id
                where s.id = submission_id
                  and (public.can_manage_mission(m.id) or m.created_by = auth.uid()))
  );

-- notifications (créées côté serveur ; l'utilisateur lit et marque comme lues)
create policy notif_select on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy notif_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- push_subscriptions
create policy push_all on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- activity_log
create policy log_select on public.activity_log for select to authenticated
  using (public.is_org_staff(org_id));

-- ============================================================
-- 7. Droits API (obligatoires sur les projets Supabase récents)
-- ============================================================
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on public.app_settings, public.reminders_sent from authenticated;
revoke update on public.profiles from authenticated;
grant update (full_name, avatar_url) on public.profiles to authenticated;
revoke insert, update, delete on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke insert, update, delete on public.activity_log from authenticated;
grant execute on all functions in schema public to authenticated;

-- ============================================================
-- 8. Temps réel et stockage
-- ============================================================
alter publication supabase_realtime add table public.notifications, public.missions;

insert into storage.buckets (id, name, public, file_size_limit)
values ('livrables', 'livrables', false, 20971520)
on conflict (id) do nothing;
