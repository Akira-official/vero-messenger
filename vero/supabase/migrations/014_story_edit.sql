-- ============================================================================
-- Vero Messenger - edit a story after posting (beta feedback, Vyoma Help #013)
-- ============================================================================
--   * hide_story_from(): the author removes people from a live story's audience.
--     Their key-slot rows are deleted (so they can no longer decrypt or even read
--     the row under RLS) and their apps are told to drop it, like delete_story.
--   * stories.allow_replies + set_story_replies(): the author turns replies on
--     or off. Recipients' apps hide the reply box when it is off. (A boolean of
--     metadata only; the story content stays end-to-end encrypted.)
-- Additive and backward compatible: older apps ignore both.
-- ============================================================================

alter table public.stories add column if not exists allow_replies boolean not null default true;

create or replace function public.hide_story_from(p_story_id uuid, p_user_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_removed uuid[];
begin
  if p_user_ids is null or cardinality(p_user_ids) = 0 then
    return 0;
  end if;
  if cardinality(p_user_ids) > 2000 then
    raise exception 'too many people' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.stories
    where id = p_story_id and author_id = auth.uid() and expires_at > now()
  ) then
    raise exception 'story not found' using errcode = 'P0002';
  end if;

  with gone as (
    delete from public.story_recipients
    where story_id = p_story_id and recipient_id = any (p_user_ids)
    returning recipient_id
  )
  select coalesce(array_agg(recipient_id), '{}') into v_removed from gone;

  perform realtime.send(jsonb_build_object('story_id', p_story_id),
                        'story.deleted', 'user:' || r::text, true)
  from unnest(v_removed) as r;

  return cardinality(v_removed);
end;
$$;

create or replace function public.set_story_replies(p_story_id uuid, p_allow boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.stories
  set allow_replies = coalesce(p_allow, true)
  where id = p_story_id and author_id = auth.uid() and expires_at > now();
  if not found then
    raise exception 'story not found' using errcode = 'P0002';
  end if;
end;
$$;

revoke execute on function public.hide_story_from(uuid, uuid[]) from public, anon, authenticated;
revoke execute on function public.set_story_replies(uuid, boolean) from public, anon, authenticated;
grant execute on function public.hide_story_from(uuid, uuid[]) to authenticated;
grant execute on function public.set_story_replies(uuid, boolean) to authenticated;
