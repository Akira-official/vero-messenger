/**
 * Applies encrypted control messages to the message they target, in the local
 * database (called by MessageRepository.applyRows):
 *   payment_status -> payment cards
 *   poll_vote      -> polls   (features/attachments/attachmentState.ts)
 *   event_rsvp     -> events
 *
 * Updates can arrive before their card (e.g. paging history backwards), so
 * they're parked and replayed when the card is decrypted.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { databaseService } from '../../core/storage/DatabaseService';
import type { Message } from '../../shared/models/Message';
import type { ExtensionPayload, MessageExt } from '../../shared/models/payloadExtensions';
import { applyPaymentUpdate } from './paymentCard';
import { applyPollVote, applyRsvp } from '../attachments/attachmentState';

interface ControlRow {
  id: string;
  conversation_id: string;
  sender_user_id: string;
  created_at: string;
}

interface ParkedUpdate {
  conversationId: string;
  actorId: string;
  at: string;
  status: Extract<ExtensionPayload, { t: 'payment_status' }>['status'];
  txnRef?: string;
  verified?: boolean;
}

const PARKED_KEY = 'vero.payments.parked';
const MAX_PARKED = 200;

/** Poll votes / RSVPs that arrived before their poll or event. */
interface ParkedAttachmentUpdate {
  conversationId: string;
  actorId: string;
  at: string;
  payload: Extract<ExtensionPayload, { t: 'poll_vote' | 'event_rsvp' }>;
}
const PARKED_ATT_KEY = 'vero.attachments.parked';

async function readParkedAtt(): Promise<Record<string, ParkedAttachmentUpdate[]>> {
  try {
    const raw = await AsyncStorage.getItem(PARKED_ATT_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function writeParkedAtt(map: Record<string, ParkedAttachmentUpdate[]>): Promise<void> {
  const keys = Object.keys(map);
  if (keys.length > MAX_PARKED) for (const k of keys.slice(0, keys.length - MAX_PARKED)) delete map[k];
  try {
    await AsyncStorage.setItem(PARKED_ATT_KEY, JSON.stringify(map));
  } catch {
    // best effort
  }
}

/** Applies one vote / RSVP to a poll or event ext; null when it doesn't apply. */
export function applyAttachmentUpdate(
  ext: MessageExt,
  p: Extract<ExtensionPayload, { t: 'poll_vote' | 'event_rsvp' }>,
  actorId: string,
  at: string
): MessageExt | null {
  if (p.t === 'poll_vote' && ext.t === 'poll') {
    const votes = applyPollVote(ext.poll, ext.votes ?? {}, p.opts, actorId, at);
    return votes ? { ...ext, votes } : null;
  }
  if (p.t === 'event_rsvp' && ext.t === 'event') {
    const rsvps = applyRsvp(ext.rsvps ?? {}, p.r, actorId, at);
    return rsvps ? { ...ext, rsvps } : null;
  }
  return null;
}

async function applyAttachmentControl(row: ControlRow, p: Extract<ExtensionPayload, { t: 'poll_vote' | 'event_rsvp' }>): Promise<Message | null> {
  const target = await databaseService.getMessage(p.target);
  if (!target) {
    const parked = await readParkedAtt();
    const list = parked[p.target] ?? [];
    if (!list.some((u) => u.at === row.created_at && u.actorId === row.sender_user_id)) {
      list.push({ conversationId: row.conversation_id, actorId: row.sender_user_id, at: row.created_at, payload: p });
      parked[p.target] = list;
      await writeParkedAtt(parked);
    }
    return null;
  }
  if (target.conversationId !== row.conversation_id || !target.ext) return null;
  const ext = applyAttachmentUpdate(target.ext, p, row.sender_user_id, row.created_at);
  if (!ext) return null;
  await databaseService.updateMessageExt(target.id, ext);
  return { ...target, ext };
}

async function readParked(): Promise<Record<string, ParkedUpdate[]>> {
  try {
    const raw = await AsyncStorage.getItem(PARKED_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

async function writeParked(map: Record<string, ParkedUpdate[]>): Promise<void> {
  const keys = Object.keys(map);
  if (keys.length > MAX_PARKED) for (const k of keys.slice(0, keys.length - MAX_PARKED)) delete map[k];
  try {
    await AsyncStorage.setItem(PARKED_KEY, JSON.stringify(map));
  } catch {
    // best effort
  }
}

/** Returns the updated card message, or null if the update was ignored/parked. */
export async function applyExtensionControl(row: ControlRow, payload: { t: string }): Promise<Message | null> {
  const p = payload as ExtensionPayload;
  if (p.t === 'poll_vote' || p.t === 'event_rsvp') return applyAttachmentControl(row, p);
  if (p.t !== 'payment_status') return null;

  const target = await databaseService.getMessage(p.target);
  if (!target) {
    const parked = await readParked();
    const list = parked[p.target] ?? [];
    if (!list.some((u) => u.at === row.created_at && u.actorId === row.sender_user_id)) {
      list.push({
        conversationId: row.conversation_id,
        actorId: row.sender_user_id,
        at: row.created_at,
        status: p.status,
        txnRef: p.txnRef,
        verified: p.verified,
      });
      parked[p.target] = list;
      await writeParked(parked);
    }
    return null;
  }

  if (target.conversationId !== row.conversation_id || target.ext?.t !== 'payment') return null;
  const next = applyPaymentUpdate(target.ext.card, target.ext.state, p, {
    userId: row.sender_user_id,
    isCreator: row.sender_user_id === target.senderUserId,
    at: row.created_at,
  });
  if (!next) return null;
  const ext: MessageExt = { ...target.ext, state: next };
  await databaseService.updateMessageExt(target.id, ext);
  return { ...target, ext };
}

/** Applies parked status updates to a freshly decrypted card. */
export async function finalizeExtensionMessage(
  row: { id: string; conversation_id: string; sender_user_id: string },
  ext: MessageExt
): Promise<MessageExt> {
  if (ext.t === 'poll' || ext.t === 'event') {
    const parkedAtt = await readParkedAtt();
    const pending = parkedAtt[row.id];
    if (!pending?.length) return ext;
    delete parkedAtt[row.id];
    await writeParkedAtt(parkedAtt);
    let next: MessageExt = ext;
    for (const u of [...pending].sort((a, b) => a.at.localeCompare(b.at))) {
      if (u.conversationId !== row.conversation_id) continue;
      next = applyAttachmentUpdate(next, u.payload, u.actorId, u.at) ?? next;
    }
    return next;
  }
  if (ext.t !== 'payment') return ext;
  const parked = await readParked();
  const list = parked[row.id];
  if (!list?.length) return ext;
  delete parked[row.id];
  await writeParked(parked);

  let state = ext.state;
  for (const u of [...list].sort((a, b) => a.at.localeCompare(b.at))) {
    if (u.conversationId !== row.conversation_id) continue;
    const next = applyPaymentUpdate(ext.card, state, u, {
      userId: u.actorId,
      isCreator: u.actorId === row.sender_user_id,
      at: u.at,
    });
    if (next) state = next;
  }
  return { ...ext, state };
}
