-- Hermes — correctif onboarding : enregistrement du nom fiable.
-- Crée le profil s'il manque, puis enregistre le nom. Contourne les soucis de droits côté API.
create or replace function public.set_my_name(p_full_name text)
returns void language plpgsql security definer set search_path = public as $$
declare
  u auth.users;
begin
  if auth.uid() is null then
    raise exception 'Non connecté';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Le prénom est obligatoire';
  end if;
  select * into u from auth.users where id = auth.uid();
  insert into profiles (id, email, full_name, is_super_admin)
  values (
    u.id,
    lower(u.email),
    trim(p_full_name),
    exists (select 1 from app_settings where lower(super_admin_email) = lower(u.email))
  )
  on conflict (id) do update set full_name = excluded.full_name;
end;
$$;

grant execute on function public.set_my_name(text) to authenticated;
