/**
 * Polls, shared locations, contact cards and events (WhatsApp-style
 * attachments). Each is an end-to-end encrypted extension payload
 * (shared/models/payloadExtensions.ts); votes and RSVPs are encrypted control
 * messages applied by payments/paymentControl.ts with the rules in
 * attachmentState.ts.
 */

import { Platform } from 'react-native';
import { requireSession } from '../../core/session';
import { databaseService } from '../../core/storage/DatabaseService';
import type { Message } from '../../shared/models/Message';
import type { ContactDef, EventDef, LocationDef, PollDef, RsvpResponse } from '../../shared/models/payloadExtensions';
import { parseContact, parseEvent, parseLocation, parsePoll } from '../../shared/models/payloadExtensions';
import { messageRepository } from '../messages/MessageRepository';
import { useMessagesStore } from '../messages/useMessagesStore';
import { applyAttachmentUpdate } from '../payments/paymentControl';

async function sendVisible(conversationId: string, payload: any, replyTo?: Message | null): Promise<void> {
  const result = await useMessagesStore.getState().send(conversationId, payload, { replyTo: replyTo ?? null });
  if (result?.status === 'failed') throw new Error('Not sent. Check your connection and try again.');
}

async function sendControl(message: Message, payload: { t: 'poll_vote'; target: string; opts: string[] } | { t: 'event_rsvp'; target: string; r: RsvpResponse | null }): Promise<void> {
  const session = requireSession();
  // Send first: if it fails, nothing changes locally and the user can retry.
  const sent = await messageRepository.send(session, message.conversationId, payload);
  if (!message.ext) return;
  const ext = applyAttachmentUpdate(message.ext, payload, session.userId, sent.createdAt ?? new Date().toISOString());
  if (!ext) return;
  await databaseService.updateMessageExt(message.id, ext);
  useMessagesStore.getState().upsert(message.conversationId, { ...message, ext });
}

export const attachmentService = {
  async sendPoll(conversationId: string, poll: PollDef, replyTo?: Message | null): Promise<void> {
    const clean = parsePoll(poll);
    if (!clean) throw new Error('A poll needs a question and at least two different options.');
    await sendVisible(conversationId, { t: 'poll', poll: clean }, replyTo);
  },

  async sendLocation(conversationId: string, loc: LocationDef, replyTo?: Message | null): Promise<void> {
    const clean = parseLocation(loc);
    if (!clean) throw new Error('That location is not valid.');
    await sendVisible(conversationId, { t: 'location', loc: clean }, replyTo);
  },

  async sendContact(conversationId: string, contact: ContactDef, replyTo?: Message | null): Promise<void> {
    const clean = parseContact(contact);
    if (!clean) throw new Error('A contact needs a name and a phone number or e-mail address.');
    await sendVisible(conversationId, { t: 'contact', contact: clean }, replyTo);
  },

  async sendEvent(conversationId: string, event: EventDef, replyTo?: Message | null): Promise<void> {
    const clean = parseEvent(event);
    if (!clean) throw new Error('An event needs a name and a start time.');
    await sendVisible(conversationId, { t: 'event', event: clean }, replyTo);
  },

  /** Votes (or, with an empty list, retracts the vote) on a poll. */
  vote(message: Message, opts: string[]): Promise<void> {
    return sendControl(message, { t: 'poll_vote', target: message.id, opts });
  },

  rsvp(message: Message, r: RsvpResponse | null): Promise<void> {
    return sendControl(message, { t: 'event_rsvp', target: message.id, r });
  },

  /** The device's current position (asks for permission). */
  async currentLocation(): Promise<LocationDef> {
    const Location = await import('expo-location');
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') throw new Error('Allow location access to share where you are.');
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    const loc: LocationDef = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy ?? undefined };
    if (Platform.OS !== 'web') {
      // Street address from the phone's own geocoder (not available on web).
      try {
        const [place] = await Location.reverseGeocodeAsync({ latitude: loc.lat, longitude: loc.lng });
        if (place) {
          const address = [place.name, place.street, place.district ?? place.subregion, place.city, place.region].filter(Boolean);
          const unique = [...new Set(address)].join(', ');
          if (unique) loc.address = unique.slice(0, 256);
        }
      } catch {
        // optional
      }
    }
    return loc;
  },

  /** Native contact picker; null when cancelled or unavailable (web). */
  async pickContact(): Promise<ContactDef | null> {
    if (Platform.OS === 'web') return null;
    const Contacts = await import('expo-contacts/legacy');
    const c = await Contacts.presentContactPickerAsync();
    if (!c) return null;
    const name = (c.name || [c.firstName, c.lastName].filter(Boolean).join(' ') || '').trim();
    return {
      name: name || (c.phoneNumbers?.[0]?.number ?? 'Contact'),
      phones: (c.phoneNumbers ?? []).map((p) => p.number ?? '').filter(Boolean),
      emails: (c.emails ?? []).map((e) => e.email ?? '').filter(Boolean),
      org: c.company || undefined,
    };
  },
};
