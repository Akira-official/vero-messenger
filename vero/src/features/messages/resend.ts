/** "Sync now": ask the senders to send again what this device couldn't decrypt (see resendCore.ts). */

import { requireSession } from '../../core/session';
import { databaseService } from '../../core/storage/DatabaseService';
import { MAX_RESEND_IDS } from '../../shared/models/payload';
import { messageRepository } from './MessageRepository';

/** Messages in one chat (or all chats) that couldn't be decrypted on this device. */
export async function countUnreadable(conversationId?: string): Promise<number> {
  return (await databaseService.getUnavailableMessages(conversationId)).length;
}

/** Sends the requests. Returns how many messages were asked for. Throws if a request can't be sent. */
export async function requestResends(conversationId?: string): Promise<number> {
  const session = requireSession();
  if (session.isDemo) return 0;
  const missing = await databaseService.getUnavailableMessages(conversationId);
  const byChat = new Map<string, string[]>();
  for (const m of missing) byChat.set(m.conversationId, [...(byChat.get(m.conversationId) ?? []), m.id]);
  let asked = 0;
  for (const [chat, ids] of byChat) {
    for (let i = 0; i < ids.length; i += MAX_RESEND_IDS) {
      const chunk = ids.slice(i, i + MAX_RESEND_IDS);
      await messageRepository.send(session, chat, { t: 'resend_req', ids: chunk });
      asked += chunk.length;
    }
  }
  return asked;
}
