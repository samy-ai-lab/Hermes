-- ============================================================
-- Hermes V4.2 : onglet « Messages » façon WhatsApp
-- my_chats : les discussions où je participe, avec le dernier message.
-- channel_summary : la dernière annonce du canal et ce qui attend ma réponse.
-- À lancer après 0018. Peut être relancé sans risque.
-- ============================================================

create or replace function public.my_chats(p_org uuid)
returns table (
  mission_id uuid, title text, status text, color text, is_personal boolean,
  participants int, last_at timestamptz, last_author text, last_author_id uuid,
  last_text text, unread int, mentioned boolean
)
language sql stable security definer set search_path = public as $$
  with mine as (
    select m.* from missions m
    where m.org_id = p_org and m.is_collab and m.status <> 'annule'
      and (exists (select 1 from mission_assignees a where a.mission_id = m.id and a.user_id = auth.uid())
           or m.created_by = auth.uid())
  ),
  last_msg as (
    select distinct on (mm.mission_id) mm.mission_id, mm.created_at, mm.author_id, mm.kind, mm.body, mm.file_name, mm.deleted_at
    from mission_messages mm join mine on mine.id = mm.mission_id
    order by mm.mission_id, mm.created_at desc
  ),
  unread as (
    select mm.mission_id, count(*)::int as n, bool_or(auth.uid() = any (mm.mentions)) as men
    from mission_messages mm join mine on mine.id = mm.mission_id
    left join mission_reads r on r.mission_id = mm.mission_id and r.user_id = auth.uid()
    where mm.author_id <> auth.uid() and mm.deleted_at is null and mm.created_at > coalesce(r.last_read_at, '-infinity')
    group by mm.mission_id
  )
  select mine.id, mine.title, mine.status, mine.color, mine.is_personal,
    (select count(*)::int from mission_assignees a where a.mission_id = mine.id),
    coalesce(l.created_at, mine.created_at),
    case when l.author_id is null then null else public.pname(l.author_id) end,
    l.author_id,
    case
      when l.mission_id is null then null
      when l.deleted_at is not null then 'Message supprimé'
      when l.kind = 'vote' then 'Vote : ' || coalesce(l.body, '')
      when l.body is not null then left(l.body, 140)
      else coalesce(l.file_name, 'Fichier')
    end,
    coalesce(u.n, 0), coalesce(u.men, false)
  from mine
  left join last_msg l on l.mission_id = mine.id
  left join unread u on u.mission_id = mine.id
  order by coalesce(l.created_at, mine.created_at) desc;
$$;

create or replace function public.channel_summary(p_org uuid)
returns table (last_title text, last_kind text, last_at timestamptz, last_author text, todo int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_org_member(p_org) then raise exception 'Accès refusé'; end if;
  return query
  select a.title, a.kind, a.created_at, public.pname(a.author_id),
    (
      -- Sondages ouverts sans mon vote + événements à venir sans ma réponse.
      (select count(*)::int from announcements s
       where s.org_id = p_org and s.kind = 'sondage' and (s.closes_at is null or s.closes_at > now())
         and not exists (select 1 from poll_votes v where v.announcement_id = s.id and v.user_id = auth.uid()))
      +
      (select count(*)::int from announcements s join events e on e.id = s.event_id
       where s.org_id = p_org and s.kind = 'evenement' and e.ends_at > now()
         and not exists (select 1 from event_attendees ea where ea.event_id = e.id and ea.user_id = auth.uid() and ea.response in ('oui', 'non')))
    )
  from (select 1) one
  left join lateral (select * from announcements x where x.org_id = p_org order by x.created_at desc limit 1) a on true;
end;
$$;

revoke execute on function public.my_chats(uuid), public.channel_summary(uuid) from public, anon;
grant execute on function public.my_chats(uuid), public.channel_summary(uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
