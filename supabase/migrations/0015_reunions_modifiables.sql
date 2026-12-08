-- ============================================================
-- Hermes V3.3 : modifier ou supprimer une réunion
-- Qui l'a créée, ou le bureau, peut changer le titre, l'heure, le lieu,
-- les invités et la diffusion dans le canal d'annonces.
-- Les personnes concernées sont prévenues. À lancer après 0014.
-- Peut être relancé sans risque.
-- ============================================================

create or replace function public.can_edit_event(p_event uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from events e where e.id = p_event and (e.created_by = auth.uid() or public.is_org_staff(e.org_id)));
$$;
grant execute on function public.can_edit_event(uuid) to authenticated;

-- Détail d'une réunion : visible par qui y est invité, qui gère, ou tout membre si elle est annoncée.
create or replace function public.event_details(p_event uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e events; v_edit boolean; v_announced boolean;
begin
  select * into e from events where id = p_event;
  if e.id is null then raise exception 'Réunion introuvable'; end if;
  v_announced := exists (select 1 from announcements where event_id = e.id);
  v_edit := public.can_edit_event(e.id);
  if not (v_edit or public.is_event_attendee(e.id) or (v_announced and public.is_org_member(e.org_id))) then
    raise exception 'Réunion introuvable';
  end if;
  return jsonb_build_object(
    'id', e.id, 'org_id', e.org_id, 'title', e.title, 'place', e.place,
    'starts_at', e.starts_at, 'ends_at', e.ends_at, 'created_by', e.created_by,
    'creator_name', public.pname(e.created_by),
    'can_edit', v_edit, 'announced', v_announced,
    'my_response', (select response from event_attendees where event_id = e.id and user_id = auth.uid()),
    -- La liste des réponses n'est montrée qu'à qui gère la réunion.
    'attendees', case when v_edit then coalesce((
      select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'full_name', public.pname(a.user_id), 'response', a.response) order by public.pname(a.user_id))
      from event_attendees a where a.event_id = e.id), '[]'::jsonb) else null end
  );
end;
$$;
grant execute on function public.event_details(uuid) to authenticated;

create or replace function public.update_event(
  p_event uuid, p_title text, p_start timestamptz, p_end timestamptz, p_users uuid[],
  p_place text default null, p_announce boolean default false
)
returns void language plpgsql security definer set search_path = public as $$
declare
  e events;
  u uuid;
  v_when text;
  v_moved boolean;
  v_had_announce boolean;
  v_keep uuid[];
  v_before uuid[];
begin
  select * into e from events where id = p_event;
  if e.id is null or not public.can_edit_event(p_event) then
    raise exception 'Seuls la personne qui a créé la réunion et le bureau peuvent la modifier';
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Donne un nom à la réunion'; end if;
  if char_length(trim(p_title)) > 120 then raise exception 'Nom trop long'; end if;
  if p_end <= p_start then raise exception 'La fin doit être après le début'; end if;
  if p_end - p_start > interval '24 hours' then raise exception 'Une réunion dure 24 heures au plus'; end if;

  v_moved := e.starts_at is distinct from p_start or e.ends_at is distinct from p_end
             or coalesce(e.place, '') is distinct from coalesce(nullif(trim(coalesce(p_place, '')), ''), '');
  v_when := to_char(p_start at time zone 'Europe/Paris', 'DD/MM "à" HH24"h"MI');

  v_before := array(select user_id from event_attendees where event_id = p_event);
  update events set title = trim(p_title), place = nullif(trim(coalesce(p_place, '')), ''), starts_at = p_start, ends_at = p_end
  where id = p_event;

  -- Invités : on garde la liste demandée (et toujours la personne qui a créé la réunion).
  v_keep := array(select distinct x from unnest(coalesce(p_users, '{}') || e.created_by) x
                  where exists (select 1 from org_members om where om.org_id = e.org_id and om.user_id = x));
  delete from event_attendees where event_id = p_event and not (user_id = any (v_keep));
  for u in select x from unnest(v_keep) x loop
    insert into event_attendees (event_id, user_id, response) values (p_event, u, case when u = e.created_by then 'oui' else 'attente' end)
    on conflict do nothing;
    if found and u <> auth.uid() then
      perform public.notify(u, e.org_id, 'event_new', 'Nouvel événement : ' || trim(p_title), v_when, null);
    end if;
  end loop;

  -- Diffusion dans le canal d'annonces.
  v_had_announce := exists (select 1 from announcements where event_id = p_event);
  if coalesce(p_announce, false) and not v_had_announce then
    insert into announcements (org_id, author_id, kind, title, event_id) values (e.org_id, auth.uid(), 'evenement', trim(p_title), p_event);
    perform public.notify_org(e.org_id, 'event_announce', 'Nouvel événement : ' || trim(p_title), v_when || '. Inscris-toi dans les annonces.', v_keep);
  elsif not coalesce(p_announce, false) and v_had_announce then
    delete from announcements where event_id = p_event;
  elsif v_had_announce then
    update announcements set title = trim(p_title) where event_id = p_event;
  end if;

  -- Prévenir les invités restants d'un changement d'heure ou de lieu.
  if v_moved then
    for u in select user_id from event_attendees where event_id = p_event and user_id <> auth.uid() and response <> 'non'
             and user_id = any (v_before) loop
      perform public.notify(u, e.org_id, 'event_changed', 'Réunion modifiée : ' || trim(p_title),
        'Nouveau créneau : ' || v_when || coalesce(', ' || nullif(trim(coalesce(p_place, '')), ''), ''), null);
    end loop;
  end if;
end;
$$;

create or replace function public.delete_event(p_event uuid)
returns void language plpgsql security definer set search_path = public as $$
declare e events; u uuid;
begin
  select * into e from events where id = p_event;
  if e.id is null or not public.can_edit_event(p_event) then
    raise exception 'Seuls la personne qui a créé la réunion et le bureau peuvent la supprimer';
  end if;
  for u in select user_id from event_attendees where event_id = p_event and user_id <> auth.uid() and response <> 'non' loop
    perform public.notify(u, e.org_id, 'event_cancelled', 'Réunion annulée : ' || e.title,
      to_char(e.starts_at at time zone 'Europe/Paris', 'DD/MM "à" HH24"h"MI'), null);
  end loop;
  delete from announcements where event_id = p_event;
  delete from events where id = p_event;
end;
$$;

revoke execute on function public.update_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean), public.delete_event(uuid) from public, anon;
grant execute on function public.update_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean), public.delete_event(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
