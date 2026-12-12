/**
 * Chat bubbles for polls, shared locations, contact cards and events
 * (rendered through stickers/components/ExtensionMessage.tsx).
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import dayjs from 'dayjs';
import { friendlyError } from '../../../core/network/supabase';
import { useT } from '../../../shared/i18n';
import type { Message } from '../../../shared/models/Message';
import type { RsvpResponse } from '../../../shared/models/payloadExtensions';
import { makeStyles, useTheme } from '../../../shared/theme/ThemeProvider';
import { Avatar, Icon, Pressy, Sheet, notify } from '../../../shared/ui';
import { useAuthStore } from '../../auth/useAuthStore';
import { useMessagesStore } from '../../messages/useMessagesStore';
import { attachmentService } from '../AttachmentService';
import { countRsvps, googleCalendarUrl, mapsUrl, pollEnded, pollWinners, tallyPoll } from '../attachmentState';
import { postPollResultOnce } from '../pollResults';

const CARD_WIDTH = 284;

function usePalette(own: boolean) {
  const { c } = useTheme();
  return own
    ? { bg: c.mine, text: c.onMine, muted: c.mineMeta, line: 'rgba(237,231,217,0.16)', track: 'rgba(237,231,217,0.14)', bar: c.accent, chip: 'rgba(237,231,217,0.12)' }
    : { bg: c.theirs, text: c.text, muted: c.muted, line: c.line, track: c.field, bar: c.accent, chip: c.field };
}

function useMemberName() {
  const t = useT();
  const me = useAuthStore((st) => st.user?.id);
  const chats = useMessagesStore((st) => st.chats);
  return (conversationId: string, userId: string) => {
    if (userId === me) return t('attach.you');
    const members = chats[conversationId]?.conversation?.members ?? [];
    return members.find((m) => m.id === userId)?.displayName ?? t('common.someone');
  };
}

// ── Poll ────────────────────────────────────────────────────────────────────

export function PollBubble({ message }: { message: Message }) {
  const own = message.isOwn;
  const p = usePalette(own);
  const s = useStyles();
  const t = useT();
  const me = useAuthStore((st) => st.user?.id);
  const isDemo = useAuthStore((st) => st.isDemo);
  const nameOf = useMemberName();
  const [busy, setBusy] = useState(false);
  const [showVotes, setShowVotes] = useState(false);
  const ext = message.ext?.t === 'poll' ? message.ext : null;
  const tally = useMemo(() => (ext ? tallyPoll(ext.poll, ext.votes ?? {}) : null), [ext]);
  // Re-render when the poll closes while the chat is open.
  const [now, setNow] = useState(() => Date.now());
  const endsAt = ext?.poll.ends ? Date.parse(ext.poll.ends) : null;
  useEffect(() => {
    if (!endsAt || endsAt <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(endsAt - now + 500, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [endsAt, now]);
  const ended = !!ext && pollEnded(ext.poll, now);
  // The creator's app posts the final result into the chat once, so everyone sees it.
  useEffect(() => {
    if (ended && ext && tally && message.isOwn && !isDemo && message.status !== 'sending' && message.status !== 'failed') {
      void postPollResultOnce(message, ext.poll, tally);
    }
  }, [ended]);
  if (!ext || !tally) return null;
  const mine = me ? ext.votes?.[me]?.opts ?? [] : [];
  const winners = ended ? pollWinners(ext.poll, tally) : [];

  const toggle = async (id: string) => {
    if (busy || isDemo || ended || message.status === 'sending' || message.status === 'failed') return;
    const next = ext.poll.multi ? (mine.includes(id) ? mine.filter((x) => x !== id) : [...mine, id]) : mine.includes(id) ? [] : [id];
    setBusy(true);
    try {
      await attachmentService.vote(message, next);
    } catch (e) {
      notify(t('attach.voteFailed'), friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[s.card, { backgroundColor: p.bg, borderColor: p.line }]}>
      <View style={s.headRow}>
        <Icon name="poll" size={15} color={p.muted} />
        <Text style={[s.eyebrow, { color: p.muted }]}>{t('attach.poll')}</Text>
      </View>
      <Text style={[s.title, { color: p.text }]}>{ext.poll.q}</Text>
      <Text style={[s.small, { color: p.muted }]}>
        {ended
          ? t('attach.pollEnded')
          : `${ext.poll.multi ? t('attach.selectMany') : t('attach.selectOne')}${endsAt ? ` · ${t('attach.pollEndsAt', { time: dayjs(endsAt).format('D MMM, HH:mm') })}` : ''}`}
      </Text>
      {ended && (
        <Text style={[s.small, { color: p.text, fontWeight: '600' }]}>
          {winners.length === 0
            ? t('attach.pollNoVotes')
            : t(winners.length > 1 ? 'attach.pollTie' : 'attach.pollWinner', { option: winners.map((w) => w.text).join(', '), count: tally.max })}
        </Text>
      )}
      <View style={{ gap: 12, marginTop: 6 }}>
        {ext.poll.opts.map((o) => {
          const n = tally.voters[o.id]?.length ?? 0;
          const picked = mine.includes(o.id);
          const pct = tally.totalVoters ? n / tally.totalVoters : 0;
          return (
            <Pressable key={o.id} onPress={() => void toggle(o.id)} disabled={ended} accessibilityRole={ext.poll.multi ? 'checkbox' : 'radio'} accessibilityState={{ checked: picked }} accessibilityLabel={`${o.text}, ${t('attach.votes', { count: n })}`} style={{ gap: 6 }}>
              <View style={s.optRow}>
                <View style={[ext.poll.multi ? s.checkSquare : s.checkRound, { borderColor: picked ? p.bar : p.muted }, picked && { backgroundColor: p.bar }]}>
                  {picked ? <Icon name="check" size={13} color="#1A1406" strokeWidth={2.6} /> : null}
                </View>
                <Text style={[s.optText, { color: p.text }]}>{o.text}</Text>
                <Text style={[s.count, { color: p.muted }]}>{n}</Text>
              </View>
              <View style={[s.track, { backgroundColor: p.track }]}>
                <View style={[s.bar, { width: `${Math.round(pct * 100)}%`, backgroundColor: p.bar }]} />
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={[s.divider, { backgroundColor: p.line }]} />
      <Pressy onPress={() => setShowVotes(true)} style={s.linkBtn} accessibilityRole="button">
        <Text style={[s.linkText, { color: own ? p.text : undefined }]}>{t('attach.viewVotes', { count: tally.totalVoters })}</Text>
      </Pressy>

      <Sheet visible={showVotes} onClose={() => setShowVotes(false)} title={ext.poll.q} scroll>
        <View style={{ gap: 16, paddingBottom: 8 }}>
          {ext.poll.opts.map((o) => (
            <View key={o.id} style={{ gap: 8 }}>
              <View style={s.optRow}>
                <Text style={[s.optTextSheet]}>{o.text}</Text>
                <Text style={s.countSheet}>{t('attach.votes', { count: tally.voters[o.id]?.length ?? 0 })}</Text>
              </View>
              {(tally.voters[o.id] ?? []).map((uid) => (
                <View key={uid} style={s.voterRow}>
                  <Avatar name={nameOf(message.conversationId, uid)} size={28} />
                  <Text style={s.voterName}>{nameOf(message.conversationId, uid)}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>
      </Sheet>
    </View>
  );
}

// ── Location ────────────────────────────────────────────────────────────────

function MapArt({ color, bg }: { color: string; bg: string }) {
  // A stylised map (no third-party map tiles: nobody else learns the location).
  return (
    <Svg width="100%" height="100%" viewBox="0 0 284 140" preserveAspectRatio="xMidYMid slice">
      <Rect x="0" y="0" width="284" height="140" fill={bg} />
      <Path d="M-10 40 Q80 20 150 60 T300 50" stroke={color} strokeOpacity={0.35} strokeWidth={10} fill="none" />
      <Path d="M40 -10 L70 150 M200 -10 Q190 70 230 150 M-10 105 L300 95" stroke={color} strokeOpacity={0.22} strokeWidth={6} fill="none" />
      <Path d="M110 -10 L120 150 M-10 75 L300 80" stroke={color} strokeOpacity={0.14} strokeWidth={3} fill="none" />
      <Circle cx="142" cy="66" r="22" fill="#D6A657" fillOpacity={0.22} />
      <Path d="M142 84s-14-12.4-14-23a14 14 0 0 1 28 0c0 10.6-14 23-14 23z" fill="#D6A657" stroke="#1A1406" strokeWidth={2} />
      <Circle cx="142" cy="61" r="5" fill="#1A1406" />
    </Svg>
  );
}

export function LocationBubble({ message }: { message: Message }) {
  const own = message.isOwn;
  const p = usePalette(own);
  const s = useStyles();
  const t = useT();
  const ext = message.ext?.t === 'location' ? message.ext : null;
  if (!ext) return null;
  const { loc } = ext;
  const open = () => void Linking.openURL(mapsUrl(loc.lat, loc.lng));
  return (
    <Pressy onPress={open} scaleTo={0.98} style={[s.card, { backgroundColor: p.bg, borderColor: p.line, padding: 0, overflow: 'hidden' }]} accessibilityRole="link" accessibilityLabel={t('attach.openMaps')}>
      <View style={{ height: 140 }}>
        <MapArt color={p.text} bg={p.chip} />
      </View>
      <View style={{ padding: 14, gap: 4 }}>
        <View style={s.headRow}>
          <Icon name="mapPin" size={15} color={p.muted} />
          <Text style={[s.eyebrow, { color: p.muted }]}>{t('attach.location')}</Text>
        </View>
        <Text style={[s.title, { color: p.text, fontSize: 15.5 }]} numberOfLines={2}>
          {loc.name || loc.address || t('attach.sharedLocation')}
        </Text>
        {loc.name && loc.address ? (
          <Text style={[s.small, { color: p.muted }]} numberOfLines={2}>
            {loc.address}
          </Text>
        ) : null}
        <Text style={[s.mono, { color: p.muted }]}>
          {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
          {loc.acc ? `  ·  ±${loc.acc} m` : ''}
        </Text>
        <View style={[s.actionBtn, { backgroundColor: p.chip }]}>
          <Icon name="navigate" size={15} color={p.text} />
          <Text style={[s.actionText, { color: p.text }]}>{t('attach.openMaps')}</Text>
        </View>
      </View>
    </Pressy>
  );
}

// ── Contact ─────────────────────────────────────────────────────────────────

function vcard(c: { name: string; phones: string[]; emails: string[]; org?: string }): string {
  const esc = (x: string) => x.replace(/([,;\\])/g, '\\$1');
  return ['BEGIN:VCARD', 'VERSION:3.0', `FN:${esc(c.name)}`, ...(c.org ? [`ORG:${esc(c.org)}`] : []), ...c.phones.map((n) => `TEL;TYPE=CELL:${n}`), ...c.emails.map((e) => `EMAIL:${e}`), 'END:VCARD'].join('\r\n');
}

async function saveContact(c: { name: string; phones: string[]; emails: string[]; org?: string }): Promise<void> {
  if (Platform.OS === 'web') {
    const blob = new Blob([vcard(c)], { type: 'text/vcard' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${c.name.replace(/[^\w -]/g, '').trim() || 'contact'}.vcf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return;
  }
  const Contacts = await import('expo-contacts/legacy');
  const perm = await Contacts.requestPermissionsAsync();
  if (perm.status !== 'granted') throw new Error('Allow contacts access to save this contact.');
  const [firstName, ...rest] = c.name.split(' ');
  await Contacts.presentFormAsync(null, {
    contactType: Contacts.ContactTypes.Person,
    name: c.name,
    firstName,
    lastName: rest.join(' ') || undefined,
    company: c.org,
    phoneNumbers: c.phones.map((number, i) => ({ number, label: 'mobile', id: String(i) })),
    emails: c.emails.map((email, i) => ({ email, label: 'home', id: String(i) })),
  } as any);
}

export function ContactBubble({ message }: { message: Message }) {
  const own = message.isOwn;
  const p = usePalette(own);
  const s = useStyles();
  const t = useT();
  const ext = message.ext?.t === 'contact' ? message.ext : null;
  if (!ext) return null;
  const { contact } = ext;
  const phone = contact.phones[0];
  const email = contact.emails[0];
  return (
    <View style={[s.card, { backgroundColor: p.bg, borderColor: p.line }]}>
      <View style={s.contactRow}>
        <Avatar name={contact.name} size={46} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[s.title, { color: p.text, fontSize: 16 }]} numberOfLines={1}>
            {contact.name}
          </Text>
          {contact.org ? (
            <Text style={[s.small, { color: p.muted }]} numberOfLines={1}>
              {contact.org}
            </Text>
          ) : null}
          <Text style={[s.small, { color: p.muted }]} numberOfLines={1}>
            {phone ?? email}
          </Text>
        </View>
      </View>
      <View style={[s.divider, { backgroundColor: p.line }]} />
      <View style={s.btnRow}>
        {phone ? (
          <Pressy onPress={() => void Linking.openURL(`tel:${phone.replace(/[^\d+]/g, '')}`)} style={s.flexBtn} accessibilityRole="button">
            <Icon name="phone" size={16} color={p.text} />
            <Text style={[s.actionText, { color: p.text }]}>{t('attach.call')}</Text>
          </Pressy>
        ) : email ? (
          <Pressy onPress={() => void Linking.openURL(`mailto:${email}`)} style={s.flexBtn} accessibilityRole="button">
            <Icon name="mail" size={16} color={p.text} />
            <Text style={[s.actionText, { color: p.text }]}>{t('attach.email')}</Text>
          </Pressy>
        ) : null}
        <View style={[s.vline, { backgroundColor: p.line }]} />
        <Pressy onPress={() => void saveContact(contact).catch((e) => notify(t('attach.saveFailed'), friendlyError(e)))} style={s.flexBtn} accessibilityRole="button">
          <Icon name="userPlus" size={16} color={p.text} />
          <Text style={[s.actionText, { color: p.text }]}>{t('attach.saveContact')}</Text>
        </Pressy>
      </View>
    </View>
  );
}

// ── Event ───────────────────────────────────────────────────────────────────

export function EventBubble({ message }: { message: Message }) {
  const own = message.isOwn;
  const p = usePalette(own);
  const s = useStyles();
  const t = useT();
  const me = useAuthStore((st) => st.user?.id);
  const isDemo = useAuthStore((st) => st.isDemo);
  const nameOf = useMemberName();
  const [busy, setBusy] = useState(false);
  const [showList, setShowList] = useState(false);
  const ext = message.ext?.t === 'event' ? message.ext : null;
  if (!ext) return null;
  const { event } = ext;
  const counts = countRsvps(ext.rsvps ?? {});
  const mine = me ? ext.rsvps?.[me]?.r ?? null : null;
  const start = dayjs(event.start);
  const end = event.end ? dayjs(event.end) : null;
  const when = event.allDay
    ? start.format('ddd, D MMM YYYY')
    : `${start.format('ddd, D MMM · h:mm A')}${end ? ` – ${end.isSame(start, 'day') ? end.format('h:mm A') : end.format('D MMM, h:mm A')}` : ''}`;
  const past = (end ?? start).isBefore(dayjs());

  const answer = async (r: RsvpResponse) => {
    if (busy || isDemo || message.status === 'sending' || message.status === 'failed') return;
    setBusy(true);
    try {
      await attachmentService.rsvp(message, mine === r ? null : r);
    } catch (e) {
      notify(t('attach.rsvpFailed'), friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const options: [RsvpResponse, string][] = [
    ['going', t('attach.going')],
    ['maybe', t('attach.maybe')],
    ['no', t('attach.notGoing')],
  ];

  return (
    <View style={[s.card, { backgroundColor: p.bg, borderColor: p.line }]}>
      <View style={s.eventHead}>
        <View style={[s.dateBlock, { backgroundColor: p.chip }]}>
          <Text style={[s.dateMonth, { color: '#D6A657' }]}>{start.format('MMM').toUpperCase()}</Text>
          <Text style={[s.dateDay, { color: p.text }]}>{start.format('D')}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <View style={s.headRow}>
            <Icon name="calendar" size={14} color={p.muted} />
            <Text style={[s.eyebrow, { color: p.muted }]}>{past ? t('attach.eventPast') : t('attach.event')}</Text>
          </View>
          <Text style={[s.title, { color: p.text }]} numberOfLines={2}>
            {event.title}
          </Text>
        </View>
      </View>
      <View style={s.infoRow}>
        <Icon name="clock" size={15} color={p.muted} />
        <Text style={[s.small, { color: p.text, flex: 1 }]}>{when}</Text>
      </View>
      {event.place ? (
        <Pressy onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.place!)}`)} style={s.infoRow} accessibilityRole="link">
          <Icon name="mapPin" size={15} color={p.muted} />
          <Text style={[s.small, { color: p.text, flex: 1, textDecorationLine: 'underline' }]}>{event.place}</Text>
        </Pressy>
      ) : null}
      {event.desc ? <Text style={[s.small, { color: p.muted, marginTop: 4 }]}>{event.desc}</Text> : null}

      <View style={[s.rsvpRow, { marginTop: 10 }]}>
        {options.map(([r, label]) => {
          const on = mine === r;
          return (
            <Pressy key={r} onPress={() => void answer(r)} disabled={past} style={[s.rsvpBtn, { backgroundColor: on ? '#D6A657' : p.chip }, past && { opacity: 0.5 }]} accessibilityRole="button" accessibilityState={{ selected: on }}>
              <Text style={[s.rsvpText, { color: on ? '#1A1406' : p.text }]} numberOfLines={1}>
                {label}
              </Text>
              <Text style={[s.rsvpCount, { color: on ? '#1A1406' : p.muted }]}>{counts[r].length}</Text>
            </Pressy>
          );
        })}
      </View>
      <View style={[s.divider, { backgroundColor: p.line }]} />
      <View style={s.btnRow}>
        <Pressy onPress={() => setShowList(true)} style={s.flexBtn} accessibilityRole="button">
          <Icon name="users" size={16} color={p.text} />
          <Text style={[s.actionText, { color: p.text }]}>{t('attach.guests')}</Text>
        </Pressy>
        <View style={[s.vline, { backgroundColor: p.line }]} />
        <Pressy onPress={() => void Linking.openURL(googleCalendarUrl(event))} style={s.flexBtn} accessibilityRole="button">
          <Icon name="calendar" size={16} color={p.text} />
          <Text style={[s.actionText, { color: p.text }]}>{t('attach.addCalendar')}</Text>
        </Pressy>
      </View>

      <Sheet visible={showList} onClose={() => setShowList(false)} title={event.title} scroll>
        <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: 8 }}>
          {options.map(([r, label]) => (
            <View key={r} style={{ gap: 8 }}>
              <Text style={s.optTextSheet}>
                {label} · {counts[r].length}
              </Text>
              {counts[r].map((uid) => (
                <View key={uid} style={s.voterRow}>
                  <Avatar name={nameOf(message.conversationId, uid)} size={28} />
                  <Text style={s.voterName}>{nameOf(message.conversationId, uid)}</Text>
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((c, t, f) => ({
  card: { width: CARD_WIDTH, maxWidth: '100%', borderRadius: 20, borderWidth: 1, padding: 14, gap: 4 },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  eyebrow: { fontFamily: f.semibold, fontSize: 11, letterSpacing: 0.8, textTransform: 'uppercase' },
  title: { fontFamily: f.semibold, fontSize: 16.5, lineHeight: 22 },
  small: { fontFamily: f.body, fontSize: 13, lineHeight: 18 },
  mono: { fontFamily: f.mono, fontSize: 11, marginTop: 2 },
  optRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkRound: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  checkSquare: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  optText: { flex: 1, fontFamily: f.medium, fontSize: 14.5 },
  count: { fontFamily: f.mono, fontSize: 13 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden', marginLeft: 32 },
  bar: { height: 6, borderRadius: 3 },
  divider: { height: 1, marginVertical: 10, marginHorizontal: -14 },
  linkBtn: { alignItems: 'center', paddingVertical: 2 },
  linkText: { fontFamily: f.semibold, fontSize: 14, color: c.accentText },
  optTextSheet: { flex: 1, fontFamily: f.semibold, fontSize: 15, color: c.text },
  countSheet: { fontFamily: f.mono, fontSize: 12.5, color: c.muted },
  voterRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 4 },
  voterName: { fontFamily: f.body, fontSize: 14, color: c.text },
  actionBtn: { marginTop: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 40, borderRadius: 12 },
  actionText: { fontFamily: f.semibold, fontSize: 13.5 },
  contactRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  btnRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -6 },
  flexBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minHeight: 40 },
  vline: { width: 1, height: 24 },
  eventHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6 },
  dateBlock: { width: 52, height: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dateMonth: { fontFamily: f.semibold, fontSize: 11, letterSpacing: 1 },
  dateDay: { fontFamily: f.display, fontSize: 22, lineHeight: 26 },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginTop: 4 },
  rsvpRow: { flexDirection: 'row', gap: 6 },
  rsvpBtn: { flex: 1, minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  rsvpText: { fontFamily: f.semibold, fontSize: 12.5 },
  rsvpCount: { fontFamily: f.mono, fontSize: 11 },
}));
