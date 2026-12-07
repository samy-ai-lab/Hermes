-- Hermes V2.6 : le bureau voit qui a répondu à un sondage, et quoi.
-- Les membres, eux, ne voient que les pourcentages.
-- À exécuter après 0010. Peut être relancé sans risque.

create or replace function public.poll_voters(p_announcement uuid)
returns table (option_id uuid, user_id uuid, full_name text, voted_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid;
begin
  select org_id into v_org from announcements where id = p_announcement and kind = 'sondage';
  if v_org is null then raise exception 'Sondage introuvable'; end if;
  if not public.is_org_staff(v_org) then raise exception 'Réservé au bureau'; end if;
  return query
  select v.option_id, v.user_id, public.pname(v.user_id), v.created_at
  from poll_votes v where v.announcement_id = p_announcement
  order by public.pname(v.user_id);
end;
$$;

grant execute on function public.poll_voters(uuid) to authenticated;
