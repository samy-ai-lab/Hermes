-- Hermes — V1 : notifications push, relances automatiques, rendu de fichiers.
-- À exécuter une fois dans Supabase > SQL Editor, APRÈS 0001, 0002 et 0003.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- ============================================================
-- 1. Configuration serveur (adresse et secret du webhook push)
-- ============================================================
create table if not exists public.app_config (
  key text primary key,
  value text not null
);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

-- ============================================================
-- 2. Push : chaque notification créée déclenche un envoi vers /api/push
-- ============================================================
create or replace function public.push_on_notification()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
declare
  v_url text;
  v_secret text;
begin
  select value into v_url from app_config where key = 'push_url';
  select value into v_secret from app_config where key = 'push_secret';
  if v_url is null or v_secret is null then
    return new;
  end if;
  if not exists (select 1 from push_subscriptions where user_id = new.user_id) then
    return new;
  end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object(
      'user_id', new.user_id,
      'title', new.title,
      'body', coalesce(new.body, ''),
      'url', case
        when new.mission_id is not null and new.org_id is not null then '/org/' || new.org_id || '/mission/' || new.mission_id
        when new.org_id is not null then '/org/' || new.org_id
        else '/notifications' end
    ),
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

drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push
  after insert on public.notifications
  for each row execute function public.push_on_notification();

-- ============================================================
-- 3. Relances automatiques (J-2, jour J, en retard), entre 9 h et 20 h
-- ============================================================
create or replace function public.send_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare
  v_now timestamp := now() at time zone 'Europe/Paris';
  v_today date := (now() at time zone 'Europe/Paris')::date;
  v_count int := 0;
  v_rows int;
  v_due date;
  v_kind text;
  r record;
  s record;
begin
  if extract(hour from v_now) < 9 or extract(hour from v_now) >= 20 then
    return 0;
  end if;

  -- Personnes assignées qui n'ont pas encore rendu
  for r in
    select m.id, m.org_id, m.title, m.due_at, m.parent_id, m.pole_id, a.user_id
    from missions m join mission_assignees a on a.mission_id = m.id
    where m.due_at is not null and m.status in ('a_faire', 'en_cours', 'a_revoir')
  loop
    v_due := (r.due_at at time zone 'Europe/Paris')::date;
    v_kind := case
      when v_due = v_today + 2 then 'j2'
      when v_due = v_today then 'j0'
      when v_due < v_today and v_today - v_due <= 3 then 'retard'
      else null end;
    continue when v_kind is null;

    insert into reminders_sent (mission_id, user_id, kind, sent_on)
    values (r.id, r.user_id, v_kind, v_today)
    on conflict do nothing;
    get diagnostics v_rows = row_count;
    continue when v_rows = 0;

    perform notify(r.user_id, r.org_id, 'reminder_' || v_kind,
      case v_kind
        when 'j2' then '⏰ Échéance dans 2 jours'
        when 'j0' then '⏰ C''est pour aujourd''hui'
        else '⚠️ Mission en retard' end,
      r.title, r.id);
    v_count := v_count + 1;
  end loop;

  -- Missions en retard : prévenir les respos (sous-missions) chaque jour pendant 3 jours,
  -- et le bureau au premier jour de retard (missions principales).
  for r in
    select m.id, m.org_id, m.title, m.due_at, m.parent_id, m.pole_id
    from missions m
    where m.due_at is not null and m.status in ('a_faire', 'en_cours', 'a_revoir', 'rendu')
      and (m.due_at at time zone 'Europe/Paris')::date < v_today
      and v_today - (m.due_at at time zone 'Europe/Paris')::date <= 3
  loop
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
    elsif v_today - (r.due_at at time zone 'Europe/Paris')::date = 1 then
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

-- Toutes les heures (sert aussi à garder le projet Supabase gratuit actif).
select cron.schedule('hermes-reminders', '0 * * * *', $cron$select public.send_reminders()$cron$);

-- ============================================================
-- 4. Rendu de fichiers (bucket privé « livrables », chemin = <mission_id>/<fichier>)
-- ============================================================
drop function if exists public.submit_mission(uuid, text, text);

create or replace function public.submit_mission(p_mission uuid, p_url text default null, p_comment text default null, p_file_path text default null)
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
  if coalesce(trim(p_url), '') = '' and coalesce(trim(p_file_path), '') = '' then
    raise exception 'Ajoute un lien ou un fichier';
  end if;

  insert into submissions (mission_id, user_id, url, file_path, comment)
  values (p_mission, auth.uid(), nullif(trim(coalesce(p_url, '')), ''), nullif(trim(coalesce(p_file_path, '')), ''),
          nullif(trim(coalesce(p_comment, '')), ''));
  update missions set status = 'rendu' where id = p_mission;

  if m.parent_id is not null then
    for r in select pm.user_id from pole_members pm where pm.pole_id = m.pole_id and pm.role = 'respo' loop
      perform public.notify(r.user_id, m.org_id, 'submitted', v_who || ' a rendu une mission', m.title, p_mission);
    end loop;
  else
    perform public.notify(m.created_by, m.org_id, 'submitted', v_who || ' a rendu une mission', m.title, p_mission);
  end if;
  perform public.log_activity(m.org_id, p_mission, 'submit', jsonb_build_object('url', p_url, 'file', p_file_path));
end;
$$;
grant execute on function public.submit_mission(uuid, text, text, text) to authenticated;

create or replace function public.safe_uuid(p text)
returns uuid language plpgsql immutable as $$
begin
  return p::uuid;
exception when others then
  return null;
end;
$$;

drop policy if exists livrables_insert on storage.objects;
create policy livrables_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'livrables' and public.is_assignee(public.safe_uuid((storage.foldername(name))[1])));

drop policy if exists livrables_select on storage.objects;
create policy livrables_select on storage.objects for select to authenticated
  using (bucket_id = 'livrables' and public.can_see_mission(public.safe_uuid((storage.foldername(name))[1])));
