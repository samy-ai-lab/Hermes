-- Hermes — logique métier : assos, invitations, attribution, rendu, validation, notifications.
-- À exécuter une fois dans Supabase > SQL Editor.

-- ============================================================
-- Utilitaires
-- ============================================================
create or replace function public.pname(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(full_name, email, 'Quelqu''un') from profiles where id = p_user;
$$;

create or replace function public.notify(p_user uuid, p_org uuid, p_type text, p_title text, p_body text, p_mission uuid)
returns void language sql security definer set search_path = public as $$
  insert into notifications (user_id, org_id, type, title, body, mission_id)
  select p_user, p_org, p_type, p_title, p_body, p_mission
  where p_user is not null
    and p_user is distinct from auth.uid();
$$;

create or replace function public.log_activity(p_org uuid, p_mission uuid, p_action text, p_meta jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into activity_log (org_id, actor_id, mission_id, action, meta)
  values (p_org, auth.uid(), p_mission, p_action, coalesce(p_meta, '{}'::jsonb));
$$;

-- ============================================================
-- Invitations / ajout de membres
-- Si la personne a déjà un compte : ajout direct. Sinon : invitation en attente.
-- ============================================================
create or replace function public.invite_member(
  p_org uuid, p_email text, p_org_role text default 'membre',
  p_pole uuid default null, p_pole_role text default null
) returns text language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(trim(p_email));
  v_user uuid;
begin
  if v_email is null or v_email = '' or position('@' in v_email) = 0 then
    raise exception 'Adresse e-mail invalide';
  end if;
  if not public.is_org_president(p_org) then
    raise exception 'Seul le président peut inviter';
  end if;
  if p_org_role not in ('president', 'bureau', 'membre') then
    raise exception 'Rôle invalide';
  end if;
  if p_org_role = 'president' and not public.is_super_admin() then
    raise exception 'Seul le super admin peut nommer un président';
  end if;
  if p_pole is not null and public.pole_org(p_pole) is distinct from p_org then
    raise exception 'Pôle invalide';
  end if;
  if p_pole is null then
    p_pole_role := null;
  elsif p_pole_role is null then
    p_pole_role := 'membre';
  end if;

  select id into v_user from profiles where email = v_email;

  if v_user is null then
    insert into invitations (org_id, email, org_role, pole_id, pole_role, invited_by)
    values (p_org, v_email, p_org_role, p_pole, p_pole_role, auth.uid());
    return 'invited';
  end if;

  insert into org_members (org_id, user_id, role) values (p_org, v_user, p_org_role)
  on conflict (org_id, user_id) do update set role = case
    when org_members.role = 'president' or excluded.role = 'president' then 'president'
    when org_members.role = 'bureau' or excluded.role = 'bureau' then 'bureau'
    else 'membre' end;

  if p_pole is not null then
    insert into pole_members (pole_id, user_id, role) values (p_pole, v_user, p_pole_role)
    on conflict (pole_id, user_id) do update set role = excluded.role;
  end if;

  perform public.notify(v_user, p_org, 'invitation',
    'Tu as rejoint ' || (select name from organizations where id = p_org), null, null);
  return 'added';
end;
$$;

-- Création d'une asso par le super admin, avec son président.
create or replace function public.create_org(p_name text, p_color text default null, p_president_email text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not public.is_super_admin() then
    raise exception 'Réservé au super admin';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Nom obligatoire';
  end if;
  insert into organizations (name, slug, color)
  values (
    trim(p_name),
    trim(both '-' from lower(regexp_replace(trim(p_name), '[^a-zA-Z0-9]+', '-', 'g')))
      || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 4),
    coalesce(nullif(p_color, ''), '#6366f1')
  ) returning id into v_id;

  if coalesce(trim(p_president_email), '') <> '' then
    perform public.invite_member(v_id, p_president_email, 'president', null, null);
  end if;
  return v_id;
end;
$$;

-- ============================================================
-- Attribution d'une mission à un pôle ou à une personne
-- ============================================================
create or replace function public.assign_mission(p_mission uuid, p_pole uuid default null, p_user uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  m missions;
  r record;
begin
  select * into m from missions where id = p_mission;
  if m.id is null or not public.can_manage_mission(p_mission) then
    raise exception 'Accès refusé';
  end if;
  if (p_pole is null) = (p_user is null) then
    raise exception 'Choisis un pôle ou une personne';
  end if;

  if p_pole is not null then
    if m.parent_id is not null then
      raise exception 'Une sous-mission ne peut pas être envoyée à un pôle';
    end if;
    if not public.is_org_staff(m.org_id) then
      raise exception 'Seul le bureau envoie une mission à un pôle';
    end if;
    if public.pole_org(p_pole) is distinct from m.org_id then
      raise exception 'Pôle invalide';
    end if;
    delete from mission_assignees where mission_id = p_mission;
    update missions set target_type = 'pole', pole_id = p_pole where id = p_mission;
    for r in select pm.user_id from pole_members pm where pm.pole_id = p_pole and pm.role = 'respo' loop
      insert into mission_assignees (mission_id, user_id) values (p_mission, r.user_id) on conflict do nothing;
      perform public.notify(r.user_id, m.org_id, 'mission_pole',
        'Nouvelle mission pour ton pôle', m.title, p_mission);
    end loop;
    perform public.log_activity(m.org_id, p_mission, 'assign_pole',
      jsonb_build_object('pole', (select name from poles where id = p_pole)));
    return;
  end if;

  -- Vers une personne
  if m.parent_id is null and m.target_type = 'pole' then
    if not public.is_org_staff(m.org_id) then
      raise exception 'Découpe la mission en sous-missions pour l''attribuer à un membre';
    end if;
    delete from mission_assignees where mission_id = p_mission;
    update missions set target_type = 'person', pole_id = null where id = p_mission;
  end if;

  insert into mission_assignees (mission_id, user_id) values (p_mission, p_user) on conflict do nothing;
  perform public.notify(p_user, m.org_id, 'mission_assigned', 'Nouvelle mission pour toi', m.title, p_mission);
  perform public.log_activity(m.org_id, p_mission, 'assign_user', jsonb_build_object('user', public.pname(p_user)));
end;
$$;

create or replace function public.unassign_mission(p_mission uuid, p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  m missions;
begin
  select * into m from missions where id = p_mission;
  if m.id is null or not public.can_manage_mission(p_mission) then
    raise exception 'Accès refusé';
  end if;
  delete from mission_assignees where mission_id = p_mission and user_id = p_user;
end;
$$;

-- ============================================================
-- Cycle de vie
-- ============================================================
create or replace function public.start_mission(p_mission uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  m missions;
begin
  select * into m from missions where id = p_mission;
  if m.id is null or not (public.is_assignee(p_mission) or public.can_manage_mission(p_mission)) then
    raise exception 'Accès refusé';
  end if;
  if m.status in ('a_faire', 'a_revoir') then
    update missions set status = 'en_cours' where id = p_mission;
    perform public.log_activity(m.org_id, p_mission, 'start');
  end if;
end;
$$;

create or replace function public.submit_mission(p_mission uuid, p_url text, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  m missions;
  r record;
  v_who text := public.pname(auth.uid());
begin
  select * into m from missions where id = p_mission;
  if m.id is null or not public.is_assignee(p_mission) then
    raise exception 'Seule une personne assignée peut rendre la mission';
  end if;
  if coalesce(trim(p_url), '') = '' then
    raise exception 'Ajoute le lien du livrable';
  end if;

  insert into submissions (mission_id, user_id, url, comment)
  values (p_mission, auth.uid(), trim(p_url), nullif(trim(coalesce(p_comment, '')), ''));
  update missions set status = 'rendu' where id = p_mission;

  if m.parent_id is not null then
    for r in select pm.user_id from pole_members pm where pm.pole_id = m.pole_id and pm.role = 'respo' loop
      perform public.notify(r.user_id, m.org_id, 'submitted', v_who || ' a rendu une mission', m.title, p_mission);
    end loop;
  else
    perform public.notify(m.created_by, m.org_id, 'submitted', v_who || ' a rendu une mission', m.title, p_mission);
  end if;
  perform public.log_activity(m.org_id, p_mission, 'submit', jsonb_build_object('url', p_url));
end;
$$;

create or replace function public.review_mission(p_mission uuid, p_decision text, p_comment text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  m missions;
  v_sub uuid;
  r record;
  v_remaining int;
  v_parent missions;
begin
  select * into m from missions where id = p_mission;
  if m.id is null then raise exception 'Mission introuvable'; end if;
  if p_decision not in ('valide', 'a_revoir') then raise exception 'Décision invalide'; end if;

  if not (
    public.is_org_staff(m.org_id)
    or (m.parent_id is not null and m.pole_id is not null and public.is_pole_respo(m.pole_id))
    or (m.parent_id is null and m.created_by = auth.uid())
  ) then
    raise exception 'Tu ne peux pas valider cette mission';
  end if;

  select id into v_sub from submissions where mission_id = p_mission order by created_at desc limit 1;
  if v_sub is not null then
    insert into reviews (submission_id, reviewer_id, decision, comment)
    values (v_sub, auth.uid(), p_decision, nullif(trim(coalesce(p_comment, '')), ''));
  end if;

  if p_decision = 'valide' then
    update missions set status = 'valide', validated_by = auth.uid(), validated_at = now() where id = p_mission;
  else
    update missions set status = 'a_revoir' where id = p_mission;
  end if;

  for r in select user_id from mission_assignees where mission_id = p_mission loop
    perform public.notify(r.user_id, m.org_id, 'reviewed',
      case when p_decision = 'valide' then 'Mission validée ✅' else 'Mission à revoir' end,
      m.title || coalesce(' — ' || nullif(trim(coalesce(p_comment, '')), ''), ''), p_mission);
  end loop;

  -- Toutes les sous-missions validées : prévenir les respos qu'ils peuvent clôturer.
  if p_decision = 'valide' and m.parent_id is not null then
    select count(*) into v_remaining from missions
    where parent_id = m.parent_id and status not in ('valide', 'annule');
    if v_remaining = 0 then
      select * into v_parent from missions where id = m.parent_id;
      for r in select pm.user_id from pole_members pm where pm.pole_id = v_parent.pole_id and pm.role = 'respo' loop
        perform public.notify(r.user_id, m.org_id, 'ready_to_close',
          'Toutes les sous-missions sont validées', v_parent.title || ' — tu peux clôturer la mission', v_parent.id);
      end loop;
    end if;
  end if;

  -- Mission directe validée : prévenir le bureau.
  if p_decision = 'valide' and m.parent_id is null then
    for r in select user_id from org_members where org_id = m.org_id and role in ('president', 'bureau') loop
      perform public.notify(r.user_id, m.org_id, 'closed', 'Mission terminée : ' || m.title,
        'Réalisée par ' || coalesce((select string_agg(public.pname(a.user_id), ', ') from mission_assignees a where a.mission_id = p_mission), '—')
        || ' — vérifiée par ' || public.pname(auth.uid()), p_mission);
    end loop;
  end if;

  perform public.log_activity(m.org_id, p_mission, 'review_' || p_decision);
end;
$$;

-- Clôture d'une mission de pôle par le respo : le bureau est prévenu avec les noms.
create or replace function public.close_mission(p_mission uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  m missions;
  r record;
  v_doers text;
  v_body text;
begin
  select * into m from missions where id = p_mission;
  if m.id is null or m.parent_id is not null then raise exception 'Mission introuvable'; end if;
  if not public.can_manage_mission(p_mission) then raise exception 'Accès refusé'; end if;
  if exists (select 1 from missions where parent_id = p_mission and status not in ('valide', 'annule')) then
    raise exception 'Toutes les sous-missions doivent être validées avant de clôturer';
  end if;

  select string_agg(distinct public.pname(a.user_id), ', ') into v_doers
  from missions c join mission_assignees a on a.mission_id = c.id
  where c.parent_id = p_mission and c.status = 'valide';

  update missions set status = 'valide', validated_by = auth.uid(), validated_at = now() where id = p_mission;

  v_body := 'Réalisée par ' || coalesce(v_doers, public.pname(auth.uid()))
    || ' — vérifiée par ' || public.pname(auth.uid());

  for r in
    select distinct user_id from (
      select m.created_by as user_id
      union all
      select user_id from org_members where org_id = m.org_id and role in ('president', 'bureau')
    ) t where user_id is not null
  loop
    perform public.notify(r.user_id, m.org_id, 'closed', 'Mission terminée : ' || m.title, v_body, p_mission);
  end loop;
  perform public.log_activity(m.org_id, p_mission, 'close', jsonb_build_object('doers', v_doers));
end;
$$;

-- Notifications : tout marquer comme lu.
create or replace function public.mark_all_read()
returns void language sql security definer set search_path = public as $$
  update notifications set read_at = now() where user_id = auth.uid() and read_at is null;
$$;

-- ============================================================
-- Droits d'exécution
-- ============================================================
revoke execute on function public.notify(uuid, uuid, text, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.log_activity(uuid, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function
  public.pname(uuid),
  public.invite_member(uuid, text, text, uuid, text),
  public.create_org(text, text, text),
  public.assign_mission(uuid, uuid, uuid),
  public.unassign_mission(uuid, uuid),
  public.start_mission(uuid),
  public.submit_mission(uuid, text, text),
  public.review_mission(uuid, text, text),
  public.close_mission(uuid),
  public.mark_all_read()
to authenticated;

-- ============================================================
-- Correctif : la règle de lecture des missions lit les champs de la ligne
-- (sinon une mission tout juste créée n'est pas visible dans la réponse).
-- ============================================================
create or replace function public.has_assigned_child(p_mission uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from missions c join mission_assignees a on a.mission_id = c.id
                 where c.parent_id = p_mission and a.user_id = auth.uid());
$$;
grant execute on function public.has_assigned_child(uuid) to authenticated;

drop policy if exists missions_select on public.missions;
create policy missions_select on public.missions for select to authenticated using (
  public.is_org_staff(org_id)
  or created_by = auth.uid()
  or (pole_id is not null and public.is_pole_respo(pole_id))
  or public.is_assignee(id)
  or public.has_assigned_child(id)
);
