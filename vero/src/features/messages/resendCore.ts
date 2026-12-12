/**
 * "Sync now": recover messages a device couldn't decrypt.
 *
 * A message that failed (session out of sync, or sent before this device was linked) can't be
 * recovered from its own ciphertext: those keys are gone by design (forward secrecy). But the
 * SENDER's devices still have it readable. So:
 *   1. The device that failed sends `{ t: 'resend_req', ids }` into the chat (control row, no push).
 *   2. The sender's devices answer with `{ t: 'resend', of, ps }`: the original payload, encrypted
 *      again over the current session.
 *   3. Devices that still show "couldn't be decrypted" for `of` fill that bubble in place (same id,
 *      time and position). Only the original sender can fill it; everything else is ignored.
 *
 * This file has no dependency on MessageRepository (which calls into it); resend.ts holds the
 * user-facing "Sync now" action.
 */

import { supabase } from '../../core/network/supabase';
import type { SessionContext } from '../../core/session';
import { databaseService } from '../../core/storage/DatabaseService';
import type { Message } from '../../shared/models/Message';
import { MessagePayload, toMessageMedia } from '../../shared/models/payload';
import { extensionPayloadFromMessage } from '../../shared/models/payloadExtensions';

/** One answer per asking device and chat in this window. */
const ANSWER_EVERY_MS = 30 * 60 * 1000;
/** Requests older than this (e.g. found in a backlog) are not answered. */
const MAX_REQUEST_AGE_MS = 7 * 86400 * 1000;

const lastAnswered = new Map<string, number>();
const answeredRows = new Set<string>();

/** The payload to send again for one of MY stored messages, or null if it can't be resent. */
export function payloadForResend(m: Message): MessagePayload | null {
  if (m.revokedAt || m.deletedAt || m.messageType === 'unavailable' || m.messageType === 'system') return null;
  if (m.messageType === 'text') {
    if (!m.content) return null;
    return m.forwardCount ? { t: 'text', body: m.content, fwd: m.forwardCount } : { t: 'text', body: m.content };
  }
  if ((m.messageType === 'image' || m.messageType === 'video' || m.messageType === 'voice' || m.messageType === 'document') && m.media) {
    const kind = m.messageType;
    return { t: 'media', kind, caption: kind === 'document' ? undefined : m.content || undefined, media: toMessageMedia(m.media) };
  }
  return extensionPayloadFromMessage(m) as MessagePayload | null;
}

/** The broken bubble a `resend` row may fill, or null if it must be ignored. */
export async function resendTarget(row: { conversation_id: string; sender_user_id: string }, of: string): Promise<Message | null> {
  const target = await databaseService.getMessage(of);
  if (!target || target.messageType !== 'unavailable' || target.revokedAt || target.deletedAt) return null;
  if (target.conversationId !== row.conversation_id || target.senderUserId !== row.sender_user_id) return null;
  return target;
}

/** When the asking user joined (null = not a current member: answer nothing). */
async function memberSince(conversationId: string, userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('conversation_members')
    .select('joined_at, left_at')
    .eq('conversation_id', conversationId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error || !data || data.left_at) return null;
  return data.joined_at as string;
}

/**
 * Someone in the chat asked for messages again. Sends back the ones I wrote that I still have,
 * that were sent while the asker was a member and haven't expired. Never throws.
 */
export async function answerResendRequest(
  session: SessionContext,
  row: { id: string; conversation_id: string; sender_user_id: string; sender_device_id: string; created_at: string },
  ids: string[],
  send: (payload: MessagePayload) => Promise<unknown>
): Promise<number> {
  try {
    if (session.isDemo || row.sender_device_id === session.deviceId || answeredRows.has(row.id)) return 0;
    answeredRows.add(row.id);
    if (Date.now() - Date.parse(row.created_at) > MAX_REQUEST_AGE_MS) return 0;
    const key = `${row.sender_device_id}:${row.conversation_id}`;
    if (Date.now() - (lastAnswered.get(key) ?? 0) < ANSWER_EVERY_MS) return 0;

    const since = await memberSince(row.conversation_id, row.sender_user_id);
    if (!since) return 0;
    lastAnswered.set(key, Date.now());

    const now = new Date().toISOString();
    let sent = 0;
    for (const id of ids) {
      const m = await databaseService.getMessage(id);
      if (!m || m.conversationId !== row.conversation_id || m.senderUserId !== session.userId) continue;
      if (m.createdAt < since || (m.expiresAt && m.expiresAt <= now)) continue;
      const p = payloadForResend(m);
      if (!p) continue;
      try {
        await send({ t: 'resend', of: m.id, ps: JSON.stringify(p) });
        sent++;
      } catch (e) {
        console.warn('[resend] answer failed:', (e as Error)?.message);
      }
    }
    return sent;
  } catch (e) {
    console.warn('[resend] request failed:', (e as Error)?.message);
    return 0;
  }
}

/** Test hook. */
export function resetResendState(): void {
  lastAnswered.clear();
  answeredRows.clear();
}
