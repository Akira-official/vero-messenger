-- ============================================================================
-- Vero Messenger - 013: profiles for Google (OAuth) sign-ups.
-- Google sends full_name / name / email instead of username / display_name:
-- use the Google name as display name and derive a free username from the
-- e-mail's local part (falling back to user_<id>).
-- ============================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta     jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_username text := lower(btrim(coalesce(v_meta ->> 'username', '')));
  v_display  text := btrim(coalesce(nullif(v_meta ->> 'display_name', ''), nullif(v_meta ->> 'full_name', ''), nullif(v_meta ->> 'name', ''), ''));
  v_base     text;
begin
  if v_username = '' or v_username !~ '^[a-z0-9_]{3,30}$' then
    v_base := left(regexp_replace(lower(split_part(coalesce(new.email, ''), '@', 1)), '[^a-z0-9_]', '', 'g'), 20);
    if char_length(v_base) >= 3 and not exists (select 1 from public.profiles where username = v_base) then
      v_username := v_base;
    elsif char_length(v_base) >= 3 then
      v_username := v_base || '_' || substr(replace(new.id::text, '-', ''), 1, 6);
    else
      v_username := 'user_' || substr(replace(new.id::text, '-', ''), 1, 12);
    end if;
  end if;
  if v_display = '' then
    v_display := v_username;
  end if;
  insert into public.profiles (id, username, display_name) values (new.id, v_username, left(v_display, 64));
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
