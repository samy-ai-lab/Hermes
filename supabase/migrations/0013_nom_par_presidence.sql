-- ============================================================
-- Hermes V3.1 : le nom affiché (pseudo) n'est plus modifiable par la personne.
-- Elle le choisit une seule fois à l'inscription ; ensuite seuls la présidence
-- d'une de ses assos et le super admin peuvent le changer.
-- Peut être relancé sans risque. À lancer après 0012.
-- ============================================================

-- 1. Garde-fou sur la table : un nom déjà renseigné ne change que par la présidence ou le super admin.
create or replace function public.guard_profile_name()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.full_name is distinct from old.full_name
     and coalesce(trim(old.full_name), '') <> ''
     and coalesce(current_setting('hermes.bypass', true), '') <> 'on'
     and not public.is_super_admin() then
    raise exception 'Ton nom ne peut être changé que par la présidence de ton asso.';
  end if;
  if new.name_locked is distinct from old.name_locked
     and coalesce(current_setting('hermes.bypass', true), '') <> 'on'
     and not public.is_super_admin() then
    new.name_locked := old.name_locked;
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_guard_name on public.profiles;
create trigger profiles_guard_name before update on public.profiles
  for each row execute function public.guard_profile_name();

-- 2. À l'inscription seulement : la personne donne son nom une fois.
create or replace function public.set_my_name(p_full_name text)
returns void language plpgsql security definer set search_path = public as $$
declare
  u auth.users;
  v_current text;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if coalesce(trim(p_full_name), '') = '' then raise exception 'Le prénom est obligatoire'; end if;
  if char_length(trim(p_full_name)) > 80 then raise exception 'Nom trop long'; end if;
  select full_name into v_current from profiles where id = auth.uid();
  if coalesce(trim(v_current), '') <> '' and not public.is_super_admin() then
    raise exception 'Ton nom ne peut être changé que par la présidence de ton asso.';
  end if;
  select * into u from auth.users where id = auth.uid();
  insert into profiles (id, email, full_name, is_super_admin)
  values (u.id, lower(u.email), trim(p_full_name),
          exists (select 1 from app_settings where lower(super_admin_email) = lower(u.email)))
  on conflict (id) do update set full_name = excluded.full_name;
end;
$$;
grant execute on function public.set_my_name(text) to authenticated;

-- 3. Changer le nom d'une personne : super admin, ou présidence d'une asso dont elle est membre.
create or replace function public.set_member_name(p_user uuid, p_first text, p_last text)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text := trim(regexp_replace(coalesce(p_first, '') || ' ' || coalesce(p_last, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if not (public.is_super_admin() or exists (
      select 1 from org_members a join org_members b on b.org_id = a.org_id
      where a.user_id = auth.uid() and a.role = 'president' and b.user_id = p_user)) then
    raise exception 'Seuls la présidence de son asso et le super admin peuvent changer ce nom';
  end if;
  if coalesce(trim(p_first), '') = '' then raise exception 'Le prénom est obligatoire'; end if;
  if char_length(v_name) > 80 then raise exception 'Nom trop long'; end if;
  perform set_config('hermes.bypass', 'on', true);
  update profiles set full_name = v_name, name_locked = true where id = p_user;
  if not found then raise exception 'Compte introuvable'; end if;
  perform set_config('hermes.bypass', '', true);
  perform public.notify(p_user, null, 'name_set', 'Ton nom a été mis à jour', 'Il apparaît désormais comme « ' || v_name || ' ».', null);
end;
$$;
revoke execute on function public.set_member_name(uuid, text, text) from public, anon;
grant execute on function public.set_member_name(uuid, text, text) to authenticated, service_role;

-- Supabase relit tout de suite la liste des fonctions (sinon « Could not find the function … in the schema cache »).
notify pgrst, 'reload schema';
