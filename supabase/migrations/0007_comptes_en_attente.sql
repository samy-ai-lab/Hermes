-- Hermes : comptes créés librement, en attente d'une asso.
-- À exécuter après 0006_v2_interface.sql.
--
-- N'importe qui peut déjà se créer un compte (code e-mail ou Google). Cette migration ajoute :
-- 1. la demande d'adhésion (« je voudrais rejoindre telle asso »), visible par les super admins ;
-- 2. la liste des comptes pour l'administration, avec leurs assos ;
-- 3. le nettoyage automatique de la demande quand la personne est ajoutée à une asso.

-- ============================================================
-- 1. Demandes d'adhésion
-- ============================================================
create table if not exists public.join_requests (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  org_id uuid references public.organizations (id) on delete set null,
  message text check (char_length(message) <= 500),
  created_at timestamptz not null default now()
);
alter table public.join_requests enable row level security;
create policy jr_select on public.join_requests for select to authenticated
  using (user_id = auth.uid() or public.is_super_admin());
create policy jr_delete on public.join_requests for delete to authenticated
  using (user_id = auth.uid() or public.is_super_admin());
grant select, delete on public.join_requests to authenticated;
grant all on public.join_requests to service_role;

-- Liste des assos (nom et couleur seulement) pour choisir laquelle rejoindre.
create or replace function public.list_orgs_public()
returns table (id uuid, name text, color text)
language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.color from organizations o where auth.uid() is not null order by o.name;
$$;

-- Envoyer ou modifier sa demande ; les super admins sont prévenus.
create or replace function public.request_join(p_org uuid, p_message text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_org text;
  a record;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if p_org is not null and not exists (select 1 from organizations where id = p_org) then
    raise exception 'Asso introuvable';
  end if;
  insert into join_requests (user_id, org_id, message)
  values (auth.uid(), p_org, nullif(trim(coalesce(p_message, '')), ''))
  on conflict (user_id) do update set org_id = excluded.org_id, message = excluded.message, created_at = now();

  select coalesce(full_name, email) into v_name from profiles where id = auth.uid();
  select name into v_org from organizations where id = p_org;
  for a in select id from profiles where is_super_admin loop
    perform public.notify(a.id, null, 'join_request', 'Compte en attente : ' || v_name,
      case when v_org is null then 'Pas d''asso choisie' else 'Souhaite rejoindre ' || v_org end, null);
  end loop;
end;
$$;

-- ============================================================
-- 2. Liste des comptes pour l'administration
-- ============================================================
create or replace function public.admin_people()
returns table (
  user_id uuid, full_name text, email text, created_at timestamptz,
  orgs jsonb, requested_org uuid, requested_org_name text, message text, requested_at timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Réservé au super admin'; end if;
  return query
  select p.id, p.full_name, p.email, p.created_at,
    coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'role', om.role) order by o.name)
              from org_members om join organizations o on o.id = om.org_id where om.user_id = p.id), '[]'::jsonb),
    jr.org_id, ro.name, jr.message, jr.created_at
  from profiles p
  left join join_requests jr on jr.user_id = p.id
  left join organizations ro on ro.id = jr.org_id
  order by jr.created_at desc nulls last, p.created_at desc;
end;
$$;

-- ============================================================
-- 3. Ajouté à une asso : la demande disparaît
-- ============================================================
create or replace function public.clear_join_request()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from join_requests where user_id = new.user_id;
  return new;
end;
$$;
drop trigger if exists org_members_clear_request on public.org_members;
create trigger org_members_clear_request after insert on public.org_members
  for each row execute function public.clear_join_request();

grant execute on function public.list_orgs_public(), public.request_join(uuid, text), public.admin_people() to authenticated;
revoke execute on function public.clear_join_request() from public, anon, authenticated;
