-- ============================================================
-- Hermes V4 : tâches collaboratives
-- Une mission (ou une mission perso) peut être « collaborative » : plusieurs
-- participants et une discussion (messages, réponses, mentions @, images et
-- fichiers, votes rapides, décisions épinglées).
--   Écrire : participants, qui gère la mission (créateur, respo, bureau).
--   Lire : en plus, le bureau et les respos du pôle, sans être notifiés.
--   Décisions : qui gère la mission.
--   Corriger / supprimer : l'auteur pendant 15 minutes ; le bureau peut retirer un message.
--   Après validation (ou annulation) : lecture seule.
-- À lancer après 0017. Peut être relancé sans risque.
-- ============================================================

alter table public.missions add column if not exists is_collab boolean not null default false;

-- ---------- Tables ----------
create table if not exists public.mission_messages (
  id uuid primary key default gen_random_uuid(),
  mission_id uuid not null references public.missions(id) on delete cascade,
  org_id uuid not null references public.organizations(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null default 'texte' check (kind in ('texte', 'vote')),
  body text check (body is null or char_length(body) <= 4000),
  reply_to uuid references public.mission_messages(id) on delete set null,
  mentions uuid[] not null default '{}',
  file_path text,
  file_name text,
  mime text,
  size_bytes int check (size_bytes is null or size_bytes between 0 and 10485760),
  decision boolean not null default false,
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists mission_messages_mission_idx on public.mission_messages (mission_id, created_at);
create index if not exists mission_messages_org_idx on public.mission_messages (org_id, created_at);

create table if not exists public.mission_vote_options (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.mission_messages(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 80),
  position int not null default 0
);
create index if not exists mission_vote_options_msg_idx on public.mission_vote_options (message_id, position);

create table if not exists public.mission_votes (
  message_id uuid not null references public.mission_messages(id) on delete cascade,
  mission_id uuid not null references public.missions(id) on delete cascade,
  option_id uuid not null references public.mission_vote_options(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create table if not exists public.mission_reads (
  mission_id uuid not null references public.missions(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (mission_id, user_id)
);

-- ---------- Droits ----------
-- Participant : assigné à la mission, ou créateur d'une mission perso.
create or replace function public.is_chat_participant(p_mission uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_assignee(p_mission)
      or exists (select 1 from missions m where m.id = p_mission and m.created_by = auth.uid());
$$;

create or replace function public.can_read_chat(p_mission uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from missions m where m.id = p_mission and m.is_collab)
     and (public.is_chat_participant(p_mission) or public.can_manage_mission(p_mission) or public.can_see_mission(p_mission));
$$;

create or replace function public.can_write_chat(p_mission uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from missions m where m.id = p_mission and m.is_collab and m.status not in ('valide', 'annule'))
     and (public.is_chat_participant(p_mission) or public.can_manage_mission(p_mission));
$$;
grant execute on function public.is_chat_participant(uuid), public.can_read_chat(uuid), public.can_write_chat(uuid) to authenticated;

-- Une mission perso collaborative : son créateur peut y ajouter des membres de l'asso.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.guard_assignee'::regproc);
  if position('collab_perso_ok' in v_def) = 0 then
    v_def := replace(v_def,
      '  else
    raise exception ''Accès refusé'';',
      '  elsif m.is_personal and m.created_by = auth.uid() then /* collab_perso_ok */
    if not exists (select 1 from org_members where org_id = m.org_id and user_id = new.user_id) then
      raise exception ''Cette personne n''''est pas dans l''''asso'';
    end if;
  else
    raise exception ''Accès refusé'';');
    if position('collab_perso_ok' in v_def) = 0 then
      raise exception 'Le garde-fou des assignations n''a pas la forme attendue : migration non appliquée';
    end if;
    execute v_def;
  end if;
end $$;

alter table public.mission_messages enable row level security;
alter table public.mission_vote_options enable row level security;
alter table public.mission_votes enable row level security;
alter table public.mission_reads enable row level security;

drop policy if exists mm_select on public.mission_messages;
create policy mm_select on public.mission_messages for select to authenticated using (public.can_read_chat(mission_id));
drop policy if exists mvo_select on public.mission_vote_options;
create policy mvo_select on public.mission_vote_options for select to authenticated
  using (exists (select 1 from mission_messages mm where mm.id = message_id and public.can_read_chat(mm.mission_id)));
drop policy if exists mv_select on public.mission_votes;
create policy mv_select on public.mission_votes for select to authenticated using (public.can_read_chat(mission_id));
drop policy if exists mr_select on public.mission_reads;
create policy mr_select on public.mission_reads for select to authenticated using (user_id = auth.uid());
-- Toutes les écritures passent par les fonctions ci-dessous.
grant select on public.mission_messages, public.mission_vote_options, public.mission_votes, public.mission_reads to authenticated;

-- ---------- Notifications regroupées ----------
-- Une seule notification « nouveaux messages » non lue par personne et par mission :
-- les messages suivants la mettent à jour (sans nouveau push) au lieu d'en créer une autre.
create or replace function public.notify_chat(p_mission uuid, p_author uuid, p_mentions uuid[], p_preview text)
returns void language plpgsql security definer set search_path = public as $$
declare
  m missions;
  u uuid;
  v_name text := public.pname(p_author);
  v_count int;
  v_existing uuid;
begin
  select * into m from missions where id = p_mission;
  for u in
    select distinct x from (
      select user_id as x from mission_assignees where mission_id = p_mission
      union select m.created_by
      union select unnest(coalesce(p_mentions, '{}'))
    ) s
    where x is not null and x <> p_author
      and exists (select 1 from org_members om where om.org_id = m.org_id and om.user_id = x)
  loop
    if u = any (coalesce(p_mentions, '{}')) then
      perform public.notify(u, m.org_id, 'chat_mention', v_name || ' t''a mentionné : ' || m.title, left(p_preview, 140), p_mission);
      continue;
    end if;
    -- Les lecteurs non participants (bureau, respos) ne sont pas notifiés.
    if not (exists (select 1 from mission_assignees where mission_id = p_mission and user_id = u) or u = m.created_by) then
      continue;
    end if;
    select id into v_existing from notifications
    where user_id = u and mission_id = p_mission and type = 'chat_message' and read_at is null
    order by created_at desc limit 1;
    if v_existing is null then
      perform public.notify(u, m.org_id, 'chat_message', 'Nouveau message : ' || m.title, v_name || ' : ' || left(p_preview, 120), p_mission);
    else
      select count(*) into v_count from mission_messages mm
      where mm.mission_id = p_mission and mm.author_id <> u and mm.deleted_at is null
        and mm.created_at > coalesce((select last_read_at from mission_reads r where r.mission_id = p_mission and r.user_id = u), '-infinity');
      update notifications set title = greatest(v_count, 2) || ' nouveaux messages : ' || m.title,
                               body = v_name || ' : ' || left(p_preview, 120), created_at = now()
      where id = v_existing;
    end if;
  end loop;
end;
$$;
revoke execute on function public.notify_chat(uuid, uuid, uuid[], text) from public, anon, authenticated;

-- ---------- Écrire ----------
create or replace function public.post_message(
  p_mission uuid, p_body text default null, p_reply uuid default null, p_mentions uuid[] default '{}',
  p_file_path text default null, p_file_name text default null, p_mime text default null, p_size int default null,
  p_vote_options text[] default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  m missions;
  v_id uuid;
  v_body text := nullif(trim(coalesce(p_body, '')), '');
  v_opts text[];
  v_mentions uuid[];
  i int;
begin
  select * into m from missions where id = p_mission;
  if m.id is null or not public.can_write_chat(p_mission) then
    raise exception 'Tu ne peux pas écrire dans cette discussion';
  end if;
  if p_file_path is not null and split_part(p_file_path, '/', 1) <> p_mission::text then
    raise exception 'Fichier invalide';
  end if;
  if p_reply is not null and not exists (select 1 from mission_messages where id = p_reply and mission_id = p_mission) then
    raise exception 'Message introuvable';
  end if;
  v_opts := array(select left(trim(x), 80) from unnest(coalesce(p_vote_options, '{}')) x where trim(x) <> '');
  if p_vote_options is not null then
    if v_body is null then raise exception 'Écris la question du vote'; end if;
    if cardinality(v_opts) < 2 or cardinality(v_opts) > 6 then raise exception 'Un vote a entre 2 et 6 choix'; end if;
  elsif v_body is null and p_file_path is null then
    raise exception 'Message vide';
  end if;
  -- Mentions : seulement des personnes qui peuvent lire la discussion.
  v_mentions := array(select distinct x from unnest(coalesce(p_mentions, '{}')) x
                      where x <> auth.uid() and exists (select 1 from org_members om where om.org_id = m.org_id and om.user_id = x));

  insert into mission_messages (mission_id, org_id, author_id, kind, body, reply_to, mentions, file_path, file_name, mime, size_bytes)
  values (p_mission, m.org_id, auth.uid(), case when p_vote_options is not null then 'vote' else 'texte' end,
          v_body, p_reply, v_mentions, p_file_path, left(p_file_name, 120), p_mime, p_size)
  returning id into v_id;
  if p_vote_options is not null then
    for i in 1 .. cardinality(v_opts) loop
      insert into mission_vote_options (message_id, label, position) values (v_id, v_opts[i], i);
    end loop;
  end if;

  insert into mission_reads (mission_id, user_id, last_read_at) values (p_mission, auth.uid(), now())
  on conflict (mission_id, user_id) do update set last_read_at = now();
  perform public.notify_chat(p_mission, auth.uid(), v_mentions,
    coalesce(case when p_vote_options is not null then 'Vote : ' || v_body end, v_body, 'a envoyé ' || coalesce(p_file_name, 'un fichier')));
  return v_id;
end;
$$;

create or replace function public.edit_message(p_message uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
declare mm mission_messages;
begin
  select * into mm from mission_messages where id = p_message;
  if mm.id is null or mm.author_id <> auth.uid() or mm.deleted_at is not null then raise exception 'Message introuvable'; end if;
  if now() - mm.created_at > interval '15 minutes' then raise exception 'Un message se corrige pendant 15 minutes après son envoi'; end if;
  if not public.can_write_chat(mm.mission_id) then raise exception 'La discussion est fermée'; end if;
  if nullif(trim(coalesce(p_body, '')), '') is null and mm.file_path is null then raise exception 'Message vide'; end if;
  update mission_messages set body = nullif(trim(coalesce(p_body, '')), ''), edited_at = now() where id = p_message;
end;
$$;

-- L'auteur pendant 15 minutes, ou le bureau à tout moment (« retiré par le bureau »).
create or replace function public.delete_message(p_message uuid)
returns text language plpgsql security definer set search_path = public as $$
declare mm mission_messages; v_by_staff boolean; v_path text;
begin
  select * into mm from mission_messages where id = p_message;
  if mm.id is null or mm.deleted_at is not null then raise exception 'Message introuvable'; end if;
  v_by_staff := public.is_org_staff(mm.org_id) and not (mm.author_id = auth.uid() and now() - mm.created_at <= interval '15 minutes');
  if not (v_by_staff or (mm.author_id = auth.uid() and now() - mm.created_at <= interval '15 minutes')) then
    raise exception 'Un message se supprime pendant 15 minutes après son envoi';
  end if;
  v_path := mm.file_path;
  update mission_messages set body = null, file_path = null, file_name = null, mime = null, size_bytes = null,
    decision = false, deleted_at = now(), deleted_by = case when v_by_staff then auth.uid() end
  where id = p_message;
  delete from mission_vote_options where message_id = p_message;
  return v_path;  -- l'appli efface le fichier de l'espace de stockage
end;
$$;

create or replace function public.set_decision(p_message uuid, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
declare mm mission_messages;
begin
  select * into mm from mission_messages where id = p_message;
  if mm.id is null or mm.deleted_at is not null then raise exception 'Message introuvable'; end if;
  if not public.can_manage_mission(mm.mission_id) then
    raise exception 'Seuls le créateur de la mission, le respo et le bureau marquent les décisions';
  end if;
  if not public.can_write_chat(mm.mission_id) then raise exception 'La discussion est fermée'; end if;
  update mission_messages set decision = coalesce(p_on, false),
    decided_by = case when p_on then auth.uid() end, decided_at = case when p_on then now() end
  where id = p_message;
end;
$$;

create or replace function public.vote_message(p_option uuid)
returns void language plpgsql security definer set search_path = public as $$
declare o mission_vote_options; mm mission_messages;
begin
  select * into o from mission_vote_options where id = p_option;
  select * into mm from mission_messages where id = o.message_id;
  if mm.id is null or mm.deleted_at is not null then raise exception 'Vote introuvable'; end if;
  if not public.can_write_chat(mm.mission_id) then raise exception 'Tu ne peux pas voter ici'; end if;
  insert into mission_votes (message_id, mission_id, option_id, user_id) values (mm.id, mm.mission_id, p_option, auth.uid())
  on conflict (message_id, user_id) do update set option_id = excluded.option_id, created_at = now();
end;
$$;

create or replace function public.mark_chat_read(p_mission uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.can_read_chat(p_mission) then return; end if;
  insert into mission_reads (mission_id, user_id, last_read_at) values (p_mission, auth.uid(), now())
  on conflict (mission_id, user_id) do update set last_read_at = now();
  update notifications set read_at = now()
  where user_id = auth.uid() and mission_id = p_mission and type in ('chat_message', 'chat_mention') and read_at is null;
end;
$$;

-- ---------- Lire ----------
create or replace function public.chat_feed(p_mission uuid)
returns table (
  id uuid, kind text, body text, author_id uuid, author_name text, created_at timestamptz, edited_at timestamptz,
  reply_to uuid, reply_author text, reply_body text, mentions uuid[],
  file_path text, file_name text, mime text, size_bytes int,
  decision boolean, decided_by_name text, decided_at timestamptz,
  deleted boolean, deleted_by_staff boolean,
  options jsonb, my_vote uuid, total_votes int
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_read_chat(p_mission) then raise exception 'Discussion introuvable'; end if;
  return query
  select mm.id, mm.kind, mm.body, mm.author_id, public.pname(mm.author_id), mm.created_at, mm.edited_at,
    mm.reply_to, public.pname(r.author_id), case when r.deleted_at is not null then null else left(coalesce(r.body, r.file_name), 140) end,
    mm.mentions, mm.file_path, mm.file_name, mm.mime, mm.size_bytes,
    mm.decision, public.pname(mm.decided_by), mm.decided_at,
    mm.deleted_at is not null, mm.deleted_by is not null,
    case when mm.kind = 'vote' then (
      select jsonb_agg(jsonb_build_object('id', o.id, 'label', o.label,
        'votes', (select count(*) from mission_votes v where v.option_id = o.id),
        'voters', (select coalesce(jsonb_agg(public.pname(v.user_id)), '[]'::jsonb) from mission_votes v where v.option_id = o.id)) order by o.position)
      from mission_vote_options o where o.message_id = mm.id) end,
    (select v.option_id from mission_votes v where v.message_id = mm.id and v.user_id = auth.uid()),
    (select count(*)::int from mission_votes v where v.message_id = mm.id)
  from mission_messages mm
  left join mission_messages r on r.id = mm.reply_to
  where mm.mission_id = p_mission
  order by mm.created_at;
end;
$$;

-- Messages non lus par mission (pour les pastilles).
create or replace function public.my_unread_chats(p_org uuid)
returns table (mission_id uuid, unread int, mentioned boolean)
language sql stable security definer set search_path = public as $$
  select mm.mission_id, count(*)::int, bool_or(auth.uid() = any (mm.mentions))
  from mission_messages mm
  join missions m on m.id = mm.mission_id and m.is_collab
  left join mission_reads r on r.mission_id = mm.mission_id and r.user_id = auth.uid()
  where mm.org_id = p_org and mm.author_id <> auth.uid() and mm.deleted_at is null
    and mm.created_at > coalesce(r.last_read_at, '-infinity')
    and (public.is_assignee(mm.mission_id) or m.created_by = auth.uid() or auth.uid() = any (mm.mentions))
  group by mm.mission_id;
$$;

revoke execute on function
  public.post_message(uuid, text, uuid, uuid[], text, text, text, int, text[]), public.edit_message(uuid, text),
  public.delete_message(uuid), public.set_decision(uuid, boolean), public.vote_message(uuid), public.mark_chat_read(uuid),
  public.chat_feed(uuid), public.my_unread_chats(uuid)
from public, anon;
grant execute on function
  public.post_message(uuid, text, uuid, uuid[], text, text, text, int, text[]), public.edit_message(uuid, text),
  public.delete_message(uuid), public.set_decision(uuid, boolean), public.vote_message(uuid), public.mark_chat_read(uuid),
  public.chat_feed(uuid), public.my_unread_chats(uuid)
to authenticated, service_role;

-- ---------- Push : mentions en mode discret, texte neutre en incognito ----------
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.push_on_notification'::regproc);
  if position('chat_mention' in v_def) = 0 then
    v_def := replace(v_def, 'new.type not in (''mission_assigned'', ''mission_pole'', ''submitted'')',
                            'new.type not in (''mission_assigned'', ''mission_pole'', ''submitted'', ''chat_mention'')');
    v_def := replace(v_def, 'else ''Du nouveau'' end',
                            'when new.type like ''chat%'' then ''Nouveau message'' else ''Du nouveau'' end');
    if position('chat_mention' in v_def) = 0 or position('Nouveau message' in v_def) = 0 then
      raise exception 'La fonction des notifications push n''a pas la forme attendue : migration non appliquée';
    end if;
    execute v_def;
  end if;
end $$;

-- Les notifications de discussion ouvrent directement l'onglet Discussion.
do $$
declare v_def text;
begin
  v_def := pg_get_functiondef('public.push_on_notification'::regproc);
  if position('#discussion' in v_def) = 0 then
    v_def := replace(v_def,
      'then ''/org/'' || new.org_id || ''/mission/'' || new.mission_id',
      'then ''/org/'' || new.org_id || ''/mission/'' || new.mission_id || case when new.type like ''chat%'' then ''#discussion'' else '''' end');
    if position('#discussion' in v_def) > 0 then execute v_def; end if;
  end if;
end $$;

-- Temps réel : nouveaux messages et votes.
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'mission_messages') then
    alter publication supabase_realtime add table public.mission_messages;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'mission_votes') then
    alter publication supabase_realtime add table public.mission_votes;
  end if;
exception when undefined_object then null;
end $$;

notify pgrst, 'reload schema';
