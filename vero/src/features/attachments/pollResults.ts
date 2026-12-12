/**
 * When a timed poll closes, the creator's app posts the result into the chat as a normal
 * (end-to-end encrypted) message, so every member sees it without scrolling back to the poll.
 * Posted once per poll on this device; remembered in AsyncStorage.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import i18n from '../../shared/i18n';
import type { Message } from '../../shared/models/Message';
import type { PollDef } from '../../shared/models/payloadExtensions';
import { useMessagesStore } from '../messages/useMessagesStore';
import { PollTally, pollWinners } from './attachmentState';

const KEY = 'vero-poll-results-posted';
const inFlight = new Set<string>();

async function posted(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function pollResultText(poll: PollDef, tally: PollTally): string {
  const t = i18n.t.bind(i18n);
  const lines = [t('attach.pollResultTitle', { question: poll.q })];
  const winners = pollWinners(poll, tally);
  lines.push(
    winners.length === 0
      ? t('attach.pollNoVotes')
      : t(winners.length > 1 ? 'attach.pollTie' : 'attach.pollWinner', { option: winners.map((w) => w.text).join(', '), count: tally.max })
  );
  for (const o of poll.opts) lines.push(`• ${o.text} — ${t('attach.votes', { count: tally.voters[o.id]?.length ?? 0 })}`);
  return lines.join('\n');
}

export async function postPollResultOnce(message: Message, poll: PollDef, tally: PollTally): Promise<void> {
  if (inFlight.has(message.id)) return;
  inFlight.add(message.id);
  try {
    const done = await posted();
    if (done.includes(message.id)) return;
    const sent = await useMessagesStore.getState().send(message.conversationId, { t: 'text', body: pollResultText(poll, tally) });
    if (sent && sent.status !== 'failed') {
      await AsyncStorage.setItem(KEY, JSON.stringify([...done, message.id].slice(-500)));
    }
  } catch {
    // Not posted; it will be tried again next time the poll is on screen.
  } finally {
    inFlight.delete(message.id);
  }
}
