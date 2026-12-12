-- ============================================================================
-- Vero Messenger - per-chat notification sounds on Android (Vyoma Help #025)
-- ============================================================================
-- Android picks a notification's sound from its channel. A device that gave a
-- chat its own sound creates the channel "chat_<conversation id>" locally and
-- adds a row here; send-push then uses that channel for that device + chat.
-- The server learns only "this device customised this chat" — no content.
-- ============================================================================

create table if not exists public.push_chat_channels (
  device_id       uuid not null references public.devices (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  created_at      timestamptz not null default now(),
  primary key (device_id, conversation_id)
);

alter table public.push_chat_channels enable row level security;

-- A user manages rows for their own active devices, in chats they belong to.
create policy "users manage chat channels for their own devices"
  on public.push_chat_channels for all to authenticated
  using (exists (
    select 1 from public.devices d
    where d.id = device_id and d.user_id = (select auth.uid())
  ))
  with check (
    exists (
      select 1 from public.devices d
      where d.id = device_id and d.user_id = (select auth.uid()) and d.revoked_at is null
    )
    and exists (
      select 1 from public.conversation_members cm
      where cm.conversation_id = push_chat_channels.conversation_id
        and cm.user_id = (select auth.uid()) and cm.left_at is null
    )
  );

revoke all on public.push_chat_channels from anon, authenticated;
grant select, insert, update, delete on public.push_chat_channels to authenticated;
grant select on public.push_chat_channels to service_role;
