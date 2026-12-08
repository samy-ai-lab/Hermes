-- ============================================================
-- Hermes V3.4 : réunion ciblée sur un ou plusieurs pôles, ouverte à toute l'asso
-- Les membres des pôles ciblés sont invités (notification + agenda) ;
-- les autres voient la réunion dans le canal, sans notification, et peuvent venir.
-- Un respo ne peut cibler que ses propres pôles ; le bureau, tous.
-- À lancer après 0015. Peut être relancé sans risque.
-- ============================================================

alter table public.events add column if not exists pole_ids uuid[] not null default '{}';

-- Pôles autorisés pour la personne connectée.
create or replace function public.check_event_poles(p_org uuid, p_poles uuid[])
returns uuid[] language plpgsql stable security definer set search_path = public as $$
declare v uuid[] := array(select distinct x from unnest(coalesce(p_poles, '{}')) x);
begin
  if exists (select 1 from unnest(v) x where not exists (select 1 from poles p where p.id = x and p.org_id = p_org)) then
    raise exception 'Pôle inconnu dans cette asso';
  end if;
  if not public.is_org_staff(p_org) and exists (select 1 from unnest(v) x where not public.is_pole_respo(x)) then
    raise exception 'Tu ne peux cibler que les pôles dont tu es respo';
  end if;
  return v;
end;
$$;

-- Invite les membres des pôles ciblés (sans doublon, sans notifier deux fois).
create or replace function public.invite_event_poles(p_event uuid)
returns uuid[] language plpgsql security definer set search_path = public as $$
declare e events; u uuid; v_new uuid[] := '{}'; v_when text;
begin
  select * into e from events where id = p_event;
  v_when := to_char(e.starts_at at time zone 'Europe/Paris', 'DD/MM "à" HH24"h"MI');
  for u in select distinct pm.user_id from pole_members pm where pm.pole_id = any (e.pole_ids) loop
    insert into event_attendees (event_id, user_id, response) values (p_event, u, 'attente') on conflict do nothing;
    if found and u <> auth.uid() then
      perform public.notify(u, e.org_id, 'event_new', 'Réunion de ton pôle : ' || e.title, v_when, null);
      v_new := v_new || u;
    end if;
  end loop;
  return v_new;
end;
$$;
revoke execute on function public.invite_event_poles(uuid) from public, anon, authenticated;

-- ---------- Créer ----------
drop function if exists public.create_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean);
create or replace function public.create_event(
  p_org uuid, p_title text, p_start timestamptz, p_end timestamptz, p_users uuid[],
  p_place text default null, p_announce boolean default false, p_poles uuid[] default '{}'
)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; u uuid; v_invited uuid[] := array[auth.uid()]; v_when text; v_poles uuid[];
begin
  if not (public.is_org_staff(p_org) or public.is_org_respo(p_org)) then
    raise exception 'Seuls le bureau et les respos peuvent créer une réunion';
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Donne un nom à la réunion'; end if;
  if char_length(trim(p_title)) > 120 then raise exception 'Nom trop long'; end if;
  if p_end <= p_start then raise exception 'La fin doit être après le début'; end if;
  if p_end - p_start > interval '24 hours' then raise exception 'Une réunion dure 24 heures au plus'; end if;
  v_poles := public.check_event_poles(p_org, p_poles);
  v_when := to_char(p_start at time zone 'Europe/Paris', 'DD/MM "à" HH24"h"MI');

  insert into events (org_id, title, place, starts_at, ends_at, created_by, pole_ids)
  values (p_org, trim(p_title), nullif(trim(coalesce(p_place, '')), ''), p_start, p_end, auth.uid(), v_poles) returning id into v_id;
  insert into event_attendees (event_id, user_id, response) values (v_id, auth.uid(), 'oui') on conflict do nothing;
  v_invited := v_invited || public.invite_event_poles(v_id);
  for u in select distinct x from unnest(coalesce(p_users, '{}')) x
           where x <> auth.uid() and exists (select 1 from org_members om where om.org_id = p_org and om.user_id = x) loop
    insert into event_attendees (event_id, user_id, response) values (v_id, u, 'attente') on conflict do nothing;
    if found then
      perform public.notify(u, p_org, 'event_new', 'Nouvel événement : ' || trim(p_title), v_when, null);
      v_invited := v_invited || u;
    end if;
  end loop;

  if coalesce(p_announce, false) then
    insert into announcements (org_id, author_id, kind, title, event_id) values (p_org, auth.uid(), 'evenement', trim(p_title), v_id);
    -- Réunion de pôle : le reste de l'asso la voit dans le canal, sans notification.
    if cardinality(v_poles) = 0 then
      perform public.notify_org(p_org, 'event_announce', 'Nouvel événement : ' || trim(p_title), v_when || '. Inscris-toi dans les annonces.', v_invited);
    end if;
  end if;
  return v_id;
end;
$$;

-- ---------- Modifier ----------
drop function if exists public.update_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean);
create or replace function public.update_event(
  p_event uuid, p_title text, p_start timestamptz, p_end timestamptz, p_users uuid[],
  p_place text default null, p_announce boolean default false, p_poles uuid[] default '{}'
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
  v_poles uuid[];
  v_pole_people uuid[];
begin
  select * into e from events where id = p_event;
  if e.id is null or not public.can_edit_event(p_event) then
    raise exception 'Seuls la personne qui a créé la réunion et le bureau peuvent la modifier';
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Donne un nom à la réunion'; end if;
  if char_length(trim(p_title)) > 120 then raise exception 'Nom trop long'; end if;
  if p_end <= p_start then raise exception 'La fin doit être après le début'; end if;
  if p_end - p_start > interval '24 hours' then raise exception 'Une réunion dure 24 heures au plus'; end if;
  v_poles := public.check_event_poles(e.org_id, p_poles);

  v_moved := e.starts_at is distinct from p_start or e.ends_at is distinct from p_end
             or coalesce(e.place, '') is distinct from coalesce(nullif(trim(coalesce(p_place, '')), ''), '');
  v_when := to_char(p_start at time zone 'Europe/Paris', 'DD/MM "à" HH24"h"MI');
  v_before := array(select user_id from event_attendees where event_id = p_event);

  update events set title = trim(p_title), place = nullif(trim(coalesce(p_place, '')), ''),
                    starts_at = p_start, ends_at = p_end, pole_ids = v_poles
  where id = p_event;

  -- Invités gardés : la liste demandée (l'écran y remet tous les participants actuels),
  -- les membres des pôles ciblés et la personne qui a créé la réunion.
  v_pole_people := array(select distinct pm.user_id from pole_members pm where pm.pole_id = any (v_poles));
  v_keep := array(select distinct x from unnest(coalesce(p_users, '{}') || v_pole_people || e.created_by) x
                  where exists (select 1 from org_members om where om.org_id = e.org_id and om.user_id = x));
  delete from event_attendees a where a.event_id = p_event and not (a.user_id = any (v_keep));
  perform public.invite_event_poles(p_event);
  for u in select x from unnest(coalesce(p_users, '{}')) x
           where exists (select 1 from org_members om where om.org_id = e.org_id and om.user_id = x) loop
    insert into event_attendees (event_id, user_id, response) values (p_event, u, case when u = e.created_by then 'oui' else 'attente' end)
    on conflict do nothing;
    if found and u <> auth.uid() then
      perform public.notify(u, e.org_id, 'event_new', 'Nouvel événement : ' || trim(p_title), v_when, null);
    end if;
  end loop;

  v_had_announce := exists (select 1 from announcements where event_id = p_event);
  if coalesce(p_announce, false) and not v_had_announce then
    insert into announcements (org_id, author_id, kind, title, event_id) values (e.org_id, auth.uid(), 'evenement', trim(p_title), p_event);
    if cardinality(v_poles) = 0 then
      perform public.notify_org(e.org_id, 'event_announce', 'Nouvel événement : ' || trim(p_title), v_when || '. Inscris-toi dans les annonces.',
        array(select user_id from event_attendees where event_id = p_event));
    end if;
  elsif not coalesce(p_announce, false) and v_had_announce then
    delete from announcements where event_id = p_event;
  elsif v_had_announce then
    update announcements set title = trim(p_title) where event_id = p_event;
  end if;

  if v_moved then
    for u in select user_id from event_attendees where event_id = p_event and user_id <> auth.uid() and response <> 'non'
             and user_id = any (v_before) loop
      perform public.notify(u, e.org_id, 'event_changed', 'Réunion modifiée : ' || trim(p_title),
        'Nouveau créneau : ' || v_when || coalesce(', ' || nullif(trim(coalesce(p_place, '')), ''), ''), null);
    end loop;
  end if;
end;
$$;

revoke execute on function public.create_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean, uuid[]),
  public.update_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean, uuid[]),
  public.check_event_poles(uuid, uuid[]) from public, anon;
grant execute on function public.create_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean, uuid[]),
  public.update_event(uuid, text, timestamptz, timestamptz, uuid[], text, boolean, uuid[]),
  public.check_event_poles(uuid, uuid[]) to authenticated, service_role;

-- ---------- Détail : pôles ciblés et « c'est mon pôle » ----------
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
    'pole_ids', to_jsonb(e.pole_ids),
    'my_pole', exists (select 1 from pole_members pm where pm.pole_id = any (e.pole_ids) and pm.user_id = auth.uid()),
    'my_response', (select response from event_attendees where event_id = e.id and user_id = auth.uid()),
    'attendees', case when v_edit then coalesce((
      select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'full_name', public.pname(a.user_id), 'response', a.response) order by public.pname(a.user_id))
      from event_attendees a where a.event_id = e.id), '[]'::jsonb) else null end
  );
end;
$$;

-- ---------- Canal : pôles ciblés de la réunion, et si c'est le mien ----------
drop function if exists public.channel_feed(uuid, int);
create function public.channel_feed(p_org uuid, p_limit int default 50)
returns table (
  id uuid, kind text, title text, body text, important boolean, created_at timestamptz, closes_at timestamptz,
  author_id uuid, author_name text,
  event_id uuid, event_title text, event_place text, event_starts_at timestamptz, event_ends_at timestamptz,
  my_response text, going_count int,
  options jsonb, my_vote uuid, total_votes int,
  event_pole_ids uuid[], event_my_pole boolean
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_org_member(p_org) then raise exception 'Accès refusé'; end if;
  return query
  select a.id, a.kind, a.title, a.body, a.important, a.created_at, a.closes_at,
    a.author_id, public.pname(a.author_id),
    e.id, e.title, e.place, e.starts_at, e.ends_at,
    (select ea.response from event_attendees ea where ea.event_id = e.id and ea.user_id = auth.uid()),
    (select count(*)::int from event_attendees ea where ea.event_id = e.id and ea.response = 'oui'),
    case when a.kind = 'sondage' then (
      select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
               'votes', (select count(*) from poll_votes v where v.option_id = o.id)) order by o.position)
      from poll_options o where o.announcement_id = a.id) end,
    (select v.option_id from poll_votes v where v.announcement_id = a.id and v.user_id = auth.uid()),
    (select count(*)::int from poll_votes v where v.announcement_id = a.id),
    coalesce(e.pole_ids, '{}'),
    coalesce(exists (select 1 from pole_members pm where pm.pole_id = any (e.pole_ids) and pm.user_id = auth.uid()), false)
  from announcements a
  left join events e on e.id = a.event_id
  where a.org_id = p_org
  order by a.created_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 200));
end;
$$;
revoke execute on function public.channel_feed(uuid, int) from public, anon;
grant execute on function public.channel_feed(uuid, int) to authenticated, service_role;

notify pgrst, 'reload schema';
