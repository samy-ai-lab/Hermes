-- ============================================================
-- Hermes V3 : inscription discrète
-- Les comptes en attente ne voient plus la liste des assos.
-- Ils écrivent un message (asso, pôle, promo) ; le super admin les ajoute.
-- Peut être relancé sans risque.
-- ============================================================

-- 1. La liste publique des assos ne renvoie plus rien
--    (gardée vide pour que l'ancienne version de l'appli ne plante pas pendant la mise à jour).
create or replace function public.list_orgs_public()
returns table (id uuid, name text, color text)
language sql stable security definer set search_path = public as $$
  select o.id, o.name, o.color from organizations o where false;
$$;

-- 2. La demande : un message obligatoire, l'asso choisie est ignorée.
create or replace function public.request_join(p_org uuid, p_message text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_name text;
  v_msg text := nullif(trim(coalesce(p_message, '')), '');
  a record;
begin
  if auth.uid() is null then raise exception 'Non connecté'; end if;
  if v_msg is null or char_length(v_msg) < 2 then
    raise exception 'Écris dans quelle asso tu es pour que l''administrateur puisse t''ajouter';
  end if;
  if char_length(v_msg) > 500 then raise exception 'Message trop long (500 caractères au plus)'; end if;

  insert into join_requests (user_id, org_id, message)
  values (auth.uid(), null, v_msg)
  on conflict (user_id) do update set org_id = null, message = excluded.message, created_at = now();

  select coalesce(full_name, email) into v_name from profiles where id = auth.uid();
  for a in select id from profiles where is_super_admin loop
    perform public.notify(a.id, null, 'join_request', 'Compte en attente : ' || v_name, left(v_msg, 140), null);
  end loop;
end;
$$;

grant execute on function public.list_orgs_public(), public.request_join(uuid, text) to authenticated;

-- 3. Les anciennes demandes ne gardent plus d'asso choisie.
update public.join_requests set org_id = null where org_id is not null;

-- ============================================================
-- 4. Nom officiel fixé par le super admin
-- Quand un compte a un nom fantaisiste, le super admin entre le prénom et
-- le nom officiels ; la personne ne peut plus le modifier elle-même.
-- ============================================================
alter table public.profiles add column if not exists name_locked boolean not null default false;

create or replace function public.guard_profile_name()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.full_name is distinct from old.full_name and old.name_locked
     and coalesce(current_setting('hermes.bypass', true), '') <> 'on'
     and not public.is_super_admin() then
    raise exception 'Ton nom a été fixé par un administrateur. Demande-lui si tu veux le changer.';
  end if;
  -- Seul le super admin peut verrouiller ou déverrouiller un nom.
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

create or replace function public.admin_set_name(p_user uuid, p_first text, p_last text, p_lock boolean default true)
returns void language plpgsql security definer set search_path = public as $$
declare v_name text := trim(regexp_replace(coalesce(p_first, '') || ' ' || coalesce(p_last, ''), '\s+', ' ', 'g'));
begin
  if not public.is_super_admin() then raise exception 'Réservé au super admin'; end if;
  if coalesce(trim(p_first), '') = '' then raise exception 'Le prénom est obligatoire'; end if;
  if char_length(v_name) > 80 then raise exception 'Nom trop long'; end if;
  update profiles set full_name = v_name, name_locked = p_lock where id = p_user;
  if not found then raise exception 'Compte introuvable'; end if;
  perform public.notify(p_user, null, 'name_set', 'Ton nom a été mis à jour', 'Il apparaît désormais comme « ' || v_name || ' ».', null);
end;
$$;
grant execute on function public.admin_set_name(uuid, text, text, boolean) to authenticated;

-- La liste des comptes indique si le nom est fixé.
drop function if exists public.admin_people();
create function public.admin_people()
returns table (
  user_id uuid, full_name text, email text, created_at timestamptz,
  orgs jsonb, requested_org uuid, requested_org_name text, message text, requested_at timestamptz, name_locked boolean
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_super_admin() then raise exception 'Réservé au super admin'; end if;
  return query
  select p.id, p.full_name, p.email, p.created_at,
    coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'role', om.role) order by o.name)
              from org_members om join organizations o on o.id = om.org_id where om.user_id = p.id), '[]'::jsonb),
    jr.org_id, ro.name, jr.message, jr.created_at, p.name_locked
  from profiles p
  left join join_requests jr on jr.user_id = p.id
  left join organizations ro on ro.id = jr.org_id
  order by jr.created_at desc nulls last, p.created_at desc;
end;
$$;
grant execute on function public.admin_people() to authenticated;

-- ============================================================
-- 6. Mode incognito des notifications
-- Activé dans « Mon compte » : sur le téléphone, la notification dit seulement
-- qu'il y a du nouveau (« Nouvelle mission », « Rappel »…), précédée d'une
-- pastille de la couleur de l'asso. Ni titre de mission, ni nom d'asso.
-- Le détail reste visible une fois l'appli ouverte (compte connecté).
-- ============================================================
alter table public.notification_prefs add column if not exists incognito boolean not null default false;

-- Pastille emoji la plus proche de la couleur de l'asso.
create or replace function public.color_dot(p_hex text)
returns text language plpgsql immutable set search_path = public as $$
declare
  h text := lower(ltrim(coalesce(p_hex, ''), '#'));
  r numeric; g numeric; b numeric; mx numeric; mn numeric; d numeric; hue numeric; sat numeric;
begin
  if h !~ '^[0-9a-f]{6}$' then return '⚪'; end if;
  r := ('x' || substr(h, 1, 2))::bit(8)::int / 255.0;
  g := ('x' || substr(h, 3, 2))::bit(8)::int / 255.0;
  b := ('x' || substr(h, 5, 2))::bit(8)::int / 255.0;
  mx := greatest(r, g, b); mn := least(r, g, b); d := mx - mn;
  if mx < 0.2 then return '⚫'; end if;
  sat := case when mx = 0 then 0 else d / mx end;
  if sat < 0.18 then return case when mx > 0.85 then '⚪' else '⚫' end; end if;
  hue := case when mx = r then 60 * mod(((g - b) / d) + 6, 6)
              when mx = g then 60 * (((b - r) / d) + 2)
              else 60 * (((r - g) / d) + 4) end;
  if hue < 10 or hue >= 340 then return '🔴';
  elsif hue < 30 and mx < 0.65 then return '🟤';
  elsif hue < 45 then return '🟠';
  elsif hue < 70 then return '🟡';
  elsif hue < 170 then return '🟢';
  elsif hue < 255 then return '🔵';
  else return '🟣'; end if;
end;
$$;

create or replace function public.push_on_notification()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url text;
  v_secret text;
  v_title text := new.title;
  v_body text := coalesce(new.body, '');
  v_link text;
  v_color text;
begin
  select value into v_url from app_config where key = 'push_url';
  select value into v_secret from app_config where key = 'push_secret';
  if v_url is null or v_secret is null then return new; end if;
  if not public.wants_push(new.user_id, new.type)
     or not exists (select 1 from push_subscriptions where user_id = new.user_id) then
    return new;
  end if;
  -- Asso en mode discret : sur le téléphone, seulement « nouvelle mission » et « rendu à valider ».
  if new.org_id is not null
     and (select notif_level from organizations where id = new.org_id) = 'discret'
     and new.type not in ('mission_assigned', 'mission_pole', 'submitted') then
    return new;
  end if;

  v_link := case
    when new.mission_id is not null and new.org_id is not null then '/org/' || new.org_id || '/mission/' || new.mission_id
    when new.org_id is not null then '/org/' || new.org_id
    else '/notifications' end;

  if coalesce((select incognito from notification_prefs where user_id = new.user_id), false) then
    select color into v_color from organizations where id = new.org_id;
    v_title := case when new.org_id is null then '' else public.color_dot(v_color) || ' ' end
      || case
           when new.type in ('mission_assigned', 'mission_pole') then 'Nouvelle mission'
           when new.type like 'reminder%' or new.type like 'late%' or new.type = 'due_changed' then 'Rappel'
           when new.type like 'event%' or new.type like 'announcement%' or new.type = 'invitation' then 'Nouvelle annonce'
           else 'Du nouveau' end;
    v_body := 'Ouvre Hermes pour voir le détail.';
    v_link := '/notifications';  -- l'adresse ne trahit pas l'asso
  end if;

  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('user_id', new.user_id, 'title', v_title, 'body', v_body, 'url', v_link),
    params := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hermes-secret', v_secret),
    timeout_milliseconds := 5000
  );
  return new;
exception when others then
  -- Un souci d'envoi ne doit jamais bloquer l'appli.
  return new;
end;
$$;

-- ============================================================
-- 7. Insistance des notifications, réglée par asso
--   discret   : push seulement quand on reçoit une mission ou qu'un rendu attend
--               une validation ; pas de rappels d'échéance.
--   normal    : comme avant (rappels J-2, jour J, puis 3 jours de retard).
--   insistant : rappels J-5, J-2, veille, jour J, puis chaque jour tant que
--               c'est en retard ; le bureau est prévenu 3 jours de suite.
-- Réglé par la présidence de l'asso (Réglages) ou le super admin.
-- Les notifications restent toutes dans l'appli ; le réglage joue sur le téléphone.
-- ============================================================
alter table public.organizations add column if not exists notif_level text not null default 'normal';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'organizations_notif_level_check') then
    alter table public.organizations add constraint organizations_notif_level_check check (notif_level in ('discret', 'normal', 'insistant'));
  end if;
end $$;

alter table public.reminders_sent drop constraint if exists reminders_sent_kind_check;
alter table public.reminders_sent add constraint reminders_sent_kind_check check (kind in ('j5', 'j2', 'j1', 'j0', 'retard'));

create or replace function public.set_org_notif_level(p_org uuid, p_level text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_org_president(p_org) or public.is_super_admin()) then
    raise exception 'Réservé à la présidence de l''asso';
  end if;
  if p_level not in ('discret', 'normal', 'insistant') then raise exception 'Niveau inconnu'; end if;
  update organizations set notif_level = p_level where id = p_org;
end;
$$;
grant execute on function public.set_org_notif_level(uuid, text) to authenticated;

create or replace function public.send_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare
  v_now timestamp := now() at time zone 'Europe/Paris';
  v_today date := (now() at time zone 'Europe/Paris')::date;
  v_count int := 0;
  v_rows int;
  v_due date;
  v_late int;
  v_kind text;
  r record;
  s record;
begin
  if extract(hour from v_now) < 9 or extract(hour from v_now) >= 20 then
    return 0;
  end if;

  -- Personnes assignées qui n'ont pas encore rendu
  for r in
    select m.id, m.org_id, m.title, m.due_at, a.user_id, o.notif_level as lvl
    from missions m
    join mission_assignees a on a.mission_id = m.id
    join organizations o on o.id = m.org_id
    where m.due_at is not null and m.status in ('a_faire', 'en_cours', 'a_revoir') and o.notif_level <> 'discret'
  loop
    v_due := (r.due_at at time zone 'Europe/Paris')::date;
    v_late := v_today - v_due;
    v_kind := case
      when v_due = v_today + 5 and r.lvl = 'insistant' then 'j5'
      when v_due = v_today + 2 then 'j2'
      when v_due = v_today + 1 and r.lvl = 'insistant' then 'j1'
      when v_due = v_today then 'j0'
      when v_late > 0 and (v_late <= 3 or r.lvl = 'insistant') then 'retard'
      else null end;
    continue when v_kind is null;

    insert into reminders_sent (mission_id, user_id, kind, sent_on)
    values (r.id, r.user_id, v_kind, v_today)
    on conflict do nothing;
    get diagnostics v_rows = row_count;
    continue when v_rows = 0;

    perform notify(r.user_id, r.org_id, 'reminder_' || v_kind,
      case v_kind
        when 'j5' then '⏰ Échéance dans 5 jours'
        when 'j2' then '⏰ Échéance dans 2 jours'
        when 'j1' then '⏰ C''est pour demain'
        when 'j0' then '⏰ C''est pour aujourd''hui'
        else case when v_late = 1 then '⚠️ Mission en retard' else '⚠️ Mission en retard depuis ' || v_late || ' jours' end end,
      r.title, r.id);
    v_count := v_count + 1;
  end loop;

  -- Missions en retard : respos (sous-missions) chaque jour pendant 3 jours ;
  -- bureau au premier jour de retard (missions principales), 3 jours de suite en mode insistant.
  for r in
    select m.id, m.org_id, m.title, m.due_at, m.parent_id, m.pole_id, o.notif_level as lvl
    from missions m join organizations o on o.id = m.org_id
    where m.due_at is not null and m.status in ('a_faire', 'en_cours', 'a_revoir', 'rendu')
      and o.notif_level <> 'discret'
      and (m.due_at at time zone 'Europe/Paris')::date < v_today
      and v_today - (m.due_at at time zone 'Europe/Paris')::date <= 3
  loop
    v_late := v_today - (r.due_at at time zone 'Europe/Paris')::date;
    if r.parent_id is not null then
      for s in select pm.user_id from pole_members pm where pm.pole_id = r.pole_id and pm.role = 'respo' loop
        insert into reminders_sent (mission_id, user_id, kind, sent_on)
        values (r.id, s.user_id, 'retard', v_today) on conflict do nothing;
        get diagnostics v_rows = row_count;
        if v_rows > 0 then
          perform notify(s.user_id, r.org_id, 'late_respo', '⚠️ Sous-mission en retard dans ton pôle', r.title, r.id);
          v_count := v_count + 1;
        end if;
      end loop;
    elsif v_late = 1 or r.lvl = 'insistant' then
      for s in select om.user_id from org_members om where om.org_id = r.org_id and om.role in ('president', 'bureau') loop
        insert into reminders_sent (mission_id, user_id, kind, sent_on)
        values (r.id, s.user_id, 'retard', v_today) on conflict do nothing;
        get diagnostics v_rows = row_count;
        if v_rows > 0 then
          perform notify(s.user_id, r.org_id, 'late_bureau', '⚠️ Mission en retard', r.title, r.id);
          v_count := v_count + 1;
        end if;
      end loop;
    end if;
  end loop;

  return v_count;
end;
$$;
revoke execute on function public.send_reminders() from public, anon, authenticated;

-- ============================================================
-- 8. Durcissement : aucune fonction n'est appelable sans être connecté
-- Par défaut PostgreSQL donne le droit d'exécution à tout le monde (PUBLIC),
-- donc aussi aux visiteurs non connectés (anon). Chaque fonction vérifiait déjà
-- la connexion ; on retire en plus ce droit au niveau de la base.
-- Les fonctions déclenchées automatiquement (triggers, tâches planifiées) ne sont pas concernées.
-- ============================================================
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig,
           has_function_privilege('authenticated', p.oid, 'execute') as for_users
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    if f.for_users then execute format('grant execute on function %s to authenticated', f.sig); end if;
    execute format('grant execute on function %s to service_role', f.sig);
    execute format('revoke execute on function %s from public, anon', f.sig);
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public, anon;

notify pgrst, 'reload schema';
