-- Hermes : où en est ta base de données ?
-- Colle tout ce fichier dans Supabase > SQL Editor > New query, puis clique sur Run.
-- Il ne modifie rien dans tes données : il regarde ce qui existe et te dit quoi lancer.
-- Les lignes « A FAIRE » indiquent, dans l'ordre, le fichier de supabase/migrations/ à exécuter
-- (ou la commande à coller). Fais-les de haut en bas, puis relance ce fichier : tout doit être OK.
-- Attention : ne relance pas une migration déjà marquée OK (sauf les 0009 à 0019, qui peuvent être relancées).

-- Lit une valeur sans planter si la table n'existe pas encore.
create or replace function pg_temp.hermes_q(q text)
returns boolean language plpgsql as $$
declare v boolean;
begin
  execute q into v;
  return coalesce(v, false);
exception when undefined_table or undefined_column or invalid_schema_name then
  return false;
end;
$$;

create or replace function pg_temp.hermes_verifier()
returns table ("N°" int, "Étape" text, "État" text, "Que faire" text)
language plpgsql as $$
declare
  r record;
  ok boolean;
begin
  for r in
    select * from (values
      (1, '0001 Schéma de base', 'table', 'public.missions', 'Exécute 0001_schema.sql'),
      (2, '0002 Nom à l''inscription', 'func', 'public.set_my_name(text)', 'Exécute 0002_set_my_name.sql'),
      (3, '0003 Missions (confier, valider, clôturer)', 'func', 'public.close_mission(uuid)', 'Exécute 0003_workflow.sql'),
      (4, '0004 Rendus et notifications push', 'func', 'public.submit_mission(uuid,text,text,text)', 'Exécute 0004_v1.sql'),
      (5, '0005 V2 : agenda et calendriers', 'table', 'public.calendar_feeds', 'Exécute 0005_v2.sql'),
      (6, '0006 V2 : réattribuer, découpage IA', 'func', 'public.reassign_mission(uuid,uuid)', 'Exécute 0006_v2_interface.sql'),
      (7, '0007 Comptes en attente (administration)', 'table', 'public.join_requests', 'Exécute 0007_comptes_en_attente.sql'),
      (8, '0008 Alternance', 'table', 'public.work_study', 'Exécute 0008_alternance.sql'),
      (9, '0009 Annonces, sondages, indisponibilités, vacances', 'table', 'public.announcements', 'Exécute 0009_annonces_agenda.sql'),
      (10, '0010 Missions perso, semaines en entreprise repérées', 'table', 'public.feed_holidays', 'Exécute 0010_missions_perso_vacances_auto.sql'),
      (11, '0011 Le bureau voit les réponses aux sondages', 'func', 'public.poll_voters(uuid)', 'Exécute 0011_sondages_bureau.sql'),
      (12, '0012 V3 : inscription discrète, nom officiel, incognito, insistance', 'func', 'public.set_org_notif_level(uuid,text)', 'Exécute 0012_inscription_discrete.sql'),
      (13, '0013 Nom modifiable par la présidence et le super admin', 'func', 'public.set_member_name(uuid,text,text)', 'Exécute 0013_nom_par_presidence.sql'),
      (14, '0014 Ressources des missions et réunions des respos', 'func', 'public.is_org_respo(uuid)', 'Exécute 0014_ressources_reunions.sql'),
      (15, '0015 Réunions modifiables', 'func', 'public.can_edit_event(uuid)', 'Exécute 0015_reunions_modifiables.sql'),
      (16, '0016 Réunions ciblées sur un pôle', 'func', 'public.check_event_poles(uuid,uuid[])', 'Exécute 0016_reunions_pole.sql'),
      (17, '0017 Les respos créent des missions pour leur pôle', 'funcdef', 'respo_root_ok', 'Exécute 0017_respo_missions.sql'),
      (18, '0018 V4 : tâches collaboratives', 'func', 'public.post_message(uuid,text,uuid,uuid[],text,text,text,integer,text[])', 'Exécute 0018_taches_collaboratives.sql'),
      (19, '0019 Onglet Messages', 'func', 'public.my_chats(uuid)', 'Exécute 0019_messages.sql')
    ) as t(n, etape, kind, obj, todo)
  loop
    ok := case when r.kind = 'table' then to_regclass(r.obj) is not null
                when r.kind = 'funcdef' then to_regproc('public.guard_mission_write') is not null and position(r.obj in pg_get_functiondef('public.guard_mission_write'::regproc)) > 0
                else to_regprocedure(r.obj) is not null end;
    "N°" := r.n; "Étape" := r.etape; "État" := case when ok then 'OK' else 'A FAIRE' end; "Que faire" := case when ok then '' else r.todo end;
    return next;
  end loop;

  -- Réglages
  ok := pg_temp.hermes_q($q$select count(*) > 0 from public.app_config where key = 'push_url' and value like 'https://%'$q$);
  "N°" := 20; "Étape" := 'Réglage : adresse des notifications push'; "État" := case when ok then 'OK' else 'A FAIRE' end;
  "Que faire" := case when ok then '' else 'Ajoute push_url dans app_config (voir le README, section Configuration des push)' end;
  return next;

  ok := pg_temp.hermes_q($q$select count(*) > 0 from public.app_config where key = 'push_secret' and length(value) >= 16$q$);
  "N°" := 21; "Étape" := 'Réglage : secret des notifications push'; "État" := case when ok then 'OK' else 'A FAIRE' end;
  "Que faire" := case when ok then '' else 'Ajoute push_secret dans app_config (même valeur que PUSH_WEBHOOK_SECRET sur Vercel)' end;
  return next;

  ok := pg_temp.hermes_q($q$select count(*) > 0 from public.app_config where key = 'calendar_sync_url' and value like 'https://%'$q$);
  "N°" := 22; "Étape" := 'Réglage : relecture des calendriers toutes les 2 h'; "État" := case when ok then 'OK' else 'A FAIRE' end;
  "Que faire" := case when ok then '' else 'Exécute : insert into app_config (key, value) values (''calendar_sync_url'', ''https://hermes-q4eh.vercel.app/api/calendar/sync'') on conflict (key) do update set value = excluded.value;' end;
  return next;

  -- Tâches programmées
  ok := pg_temp.hermes_q($q$select count(*) > 0 from cron.job where jobname = 'hermes-reminders'$q$);
  "N°" := 22; "Étape" := 'Rappels automatiques (toutes les heures)'; "État" := case when ok then 'OK' else 'A FAIRE' end;
  "Que faire" := case when ok then '' else 'Exécute : select cron.schedule(''hermes-reminders'', ''0 * * * *'', ''select public.send_reminders()'');' end;
  return next;

  ok := pg_temp.hermes_q($q$select count(*) > 0 from cron.job where jobname = 'hermes-calendar-sync'$q$);
  "N°" := 22; "Étape" := 'Relecture automatique des calendriers'; "État" := case when ok then 'OK' else 'A FAIRE' end;
  "Que faire" := case when ok then '' else 'Exécute : select cron.schedule(''hermes-calendar-sync'', ''15 */2 * * *'', ''select public.request_calendar_sync()'');' end;
  return next;

  -- Comptes
  ok := pg_temp.hermes_q($q$select count(*) > 0 from public.profiles where is_super_admin$q$);
  "N°" := 22; "Étape" := 'Super admin connecté au moins une fois'; "État" := case when ok then 'OK' else 'A FAIRE' end;
  "Que faire" := case when ok then '' else 'Connecte-toi à Hermes avec l''adresse super admin (table app_settings)' end;
  return next;
end;
$$;

select * from pg_temp.hermes_verifier();
