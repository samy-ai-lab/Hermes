-- ============================================================
-- Hermes V3.2 : « Ressources » d'une mission, et réunions créées par les respos
-- Liens utiles (Drive, Canva…), images et petits documents (PDF, Excel, Word…).
-- Visibles par tous ceux qui voient la mission ; les sous-missions montrent
-- aussi les ressources de la mission principale.
-- Ajout : la présidence, le bureau, les respos du pôle et les personnes assignées.
-- Suppression : qui gère la mission, ou qui a ajouté la ressource.
-- Peut être relancé sans risque.
-- ============================================================

create table if not exists public.mission_resources (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  kind text not null check (kind in ('lien', 'image', 'fichier')),
  title text not null check (char_length(title) between 1 and 120),
  url text check (url is null or url ~* '^https?://'),
  file_path text,
  mime text,
  size_bytes int check (size_bytes is null or size_bytes between 0 and 10485760),
  created_by uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((kind = 'lien' and url is not null and file_path is null) or (kind <> 'lien' and file_path is not null and url is null))
);
create index if not exists mission_resources_mission_idx on public.mission_resources (mission_id, created_at);

-- Peut ajouter une ressource : gère la mission, ou y est assigné.
create or replace function public.can_add_resource(p_mission uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_manage_mission(p_mission) or public.is_assignee(p_mission);
$$;
grant execute on function public.can_add_resource(uuid) to authenticated;

-- 15 ressources au plus par mission.
create or replace function public.guard_resource_count()
returns trigger language plpgsql set search_path = public as $$
begin
  if (select count(*) from mission_resources where mission_id = new.mission_id) >= 15 then
    raise exception 'Une mission peut avoir 15 ressources au plus. Supprime-en une avant d''en ajouter.';
  end if;
  new.created_by := coalesce(auth.uid(), new.created_by);
  new.created_at := now();
  return new;
end;
$$;
drop trigger if exists mission_resources_guard on public.mission_resources;
create trigger mission_resources_guard before insert on public.mission_resources
  for each row execute function public.guard_resource_count();

alter table public.mission_resources enable row level security;

drop policy if exists mission_resources_select on public.mission_resources;
create policy mission_resources_select on public.mission_resources for select to authenticated
  using (public.can_see_mission(mission_id)
         or exists (select 1 from missions c where c.parent_id = mission_resources.mission_id and public.can_see_mission(c.id)));

drop policy if exists mission_resources_insert on public.mission_resources;
create policy mission_resources_insert on public.mission_resources for insert to authenticated
  with check (public.can_add_resource(mission_id)
              and (file_path is null or split_part(file_path, '/', 1) = mission_id::text));

drop policy if exists mission_resources_delete on public.mission_resources;
create policy mission_resources_delete on public.mission_resources for delete to authenticated
  using (created_by = auth.uid() or public.can_manage_mission(mission_id));

grant select, insert, delete on public.mission_resources to authenticated;

-- ------------------------------------------------------------
-- Fichiers : espace privé « ressources », chemin = <mission_id>/<fichier>, 10 Mo au plus
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ressources', 'ressources', false, 10485760, array[
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
  'application/pdf',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet', 'application/vnd.oasis.opendocument.presentation',
  'text/plain'
])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Voir un fichier : voir sa mission (ou une de ses sous-missions).
drop policy if exists ressources_select on storage.objects;
create policy ressources_select on storage.objects for select to authenticated
  using (bucket_id = 'ressources' and (
    public.can_see_mission(public.safe_uuid((storage.foldername(name))[1]))
    or exists (select 1 from public.missions c
               where c.parent_id = public.safe_uuid((storage.foldername(name))[1]) and public.can_see_mission(c.id))));

drop policy if exists ressources_insert on storage.objects;
create policy ressources_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'ressources' and public.can_add_resource(public.safe_uuid((storage.foldername(name))[1])));

drop policy if exists ressources_delete on storage.objects;
create policy ressources_delete on storage.objects for delete to authenticated
  using (bucket_id = 'ressources' and (owner = auth.uid() or public.can_manage_mission(public.safe_uuid((storage.foldername(name))[1]))));

-- ============================================================
-- Réunions : les respos peuvent aussi créer un événement (bouton « + Réunion »
-- de l'agenda) et, s'ils le souhaitent, l'annoncer dans le canal de l'asso.
-- ============================================================
create or replace function public.is_org_respo(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from pole_members pm join poles p on p.id = pm.pole_id
                 where p.org_id = p_org and pm.user_id = auth.uid() and pm.role = 'respo');
$$;
grant execute on function public.is_org_respo(uuid) to authenticated;

create or replace function public.create_event(
  p_org uuid, p_title text, p_start timestamptz, p_end timestamptz, p_users uuid[],
  p_place text default null, p_announce boolean default false
)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; u uuid; v_invited uuid[] := array[auth.uid()]; v_when text;
begin
  if not (public.is_org_staff(p_org) or public.is_org_respo(p_org)) then
    raise exception 'Seuls le bureau et les respos peuvent créer une réunion';
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Donne un nom à la réunion'; end if;
  if char_length(trim(p_title)) > 120 then raise exception 'Nom trop long'; end if;
  if p_end <= p_start then raise exception 'La fin doit être après le début'; end if;
  if p_end - p_start > interval '24 hours' then raise exception 'Une réunion dure 24 heures au plus'; end if;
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
revoke execute on function public.create_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean) from public, anon;
grant execute on function public.create_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
