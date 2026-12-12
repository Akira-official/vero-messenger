/**
 * Create-sheets for the attachment menu: poll, event, contact (typed in on
 * web, or picked from the phone's address book and confirmed) and location.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import dayjs from 'dayjs';
import { friendlyError } from '../../../core/network/supabase';
import { useT } from '../../../shared/i18n';
import type { ContactDef, LocationDef } from '../../../shared/models/payloadExtensions';
import { MAX_POLL_OPTION, MAX_POLL_OPTIONS, MAX_POLL_QUESTION } from '../../../shared/models/payloadExtensions';
import { makeStyles, useTheme } from '../../../shared/theme/ThemeProvider';
import { Button, Chip, Icon, IconButton, Pressy, Sheet, Toggle, notify } from '../../../shared/ui';
import type { Message } from '../../../shared/models/Message';
import { attachmentService } from '../AttachmentService';
import { newOptionId } from '../attachmentState';

interface BaseProps {
  visible: boolean;
  onClose: () => void;
  conversationId: string;
  replyTo?: Message | null;
  onSent?: () => void;
}

function Field({ label, ...rest }: React.ComponentProps<typeof TextInput> & { label?: string }) {
  const { c } = useTheme();
  const s = useStyles();
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={s.label}>{label}</Text> : null}
      <TextInput placeholderTextColor={c.faint} selectionColor={c.accent} {...rest} style={[s.input, rest.multiline && { minHeight: 76, textAlignVertical: 'top' }, rest.style]} />
    </View>
  );
}

function ToggleRow({ value, onValueChange, label }: { value: boolean; onValueChange: (v: boolean) => void; label: string }) {
  const s = useStyles();
  return (
    <Pressy onPress={() => onValueChange(!value)} style={s.toggleRow} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={label}>
      <Text style={s.toggleLabel}>{label}</Text>
      <Toggle value={value} onValueChange={onValueChange} label={label} />
    </Pressy>
  );
}

// ── Poll ────────────────────────────────────────────────────────────────────

/** Poll lengths in hours (0 = no limit). 24 h is the default. */
const POLL_DURATIONS = [1, 24, 72, 168, 0];

export function PollComposer({ visible, onClose, conversationId, replyTo, onSent }: BaseProps) {
  const t = useT();
  const s = useStyles();
  const [q, setQ] = useState('');
  const [opts, setOpts] = useState<string[]>(['', '']);
  const [multi, setMulti] = useState(false);
  const [hours, setHours] = useState<number>(24);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (visible) {
      setQ('');
      setOpts(['', '']);
      setMulti(false);
      setHours(24);
    }
  }, [visible]);

  const filled = opts.map((o) => o.trim()).filter(Boolean);
  const unique = new Set(filled.map((o) => o.toLowerCase())).size === filled.length;
  const ok = q.trim().length > 0 && filled.length >= 2 && unique;

  const setOpt = (i: number, v: string) => {
    const next = [...opts];
    next[i] = v;
    // WhatsApp-style: a new empty row appears once the last one is used.
    if (i === next.length - 1 && v.trim() && next.length < MAX_POLL_OPTIONS) next.push('');
    setOpts(next);
  };

  const send = async () => {
    if (!ok) return;
    setSending(true);
    try {
      const ends = hours > 0 ? new Date(Date.now() + hours * 3600_000).toISOString() : undefined;
      await attachmentService.sendPoll(conversationId, { q: q.trim(), multi, ends, opts: filled.map((text, i) => ({ id: newOptionId(i), text })) }, replyTo);
      onSent?.();
      onClose();
    } catch (e) {
      notify(t('attach.sendFailed'), friendlyError(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('attach.createPoll')} scroll>
      <View style={{ gap: 14, paddingBottom: 8 }}>
        <Field label={t('attach.question')} placeholder={t('attach.questionPlaceholder')} value={q} onChangeText={setQ} maxLength={MAX_POLL_QUESTION} autoFocus />
        <Text style={s.label}>{t('attach.options')}</Text>
        {opts.map((o, i) => (
          <View key={i} style={s.optRow}>
            <Field placeholder={t('attach.optionN', { n: i + 1 })} value={o} onChangeText={(v) => setOpt(i, v)} maxLength={MAX_POLL_OPTION} style={{ flex: 1 }} />
            {opts.length > 2 ? <IconButton icon="close" label={t('common.delete')} size={36} onPress={() => setOpts(opts.filter((_, j) => j !== i))} /> : null}
          </View>
        ))}
        {!unique ? <Text style={s.error}>{t('attach.optionsUnique')}</Text> : null}
        <ToggleRow value={multi} onValueChange={setMulti} label={t('attach.allowMultiple')} />
        <Text style={s.label}>{t('attach.pollDuration')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {POLL_DURATIONS.map((h) => (
            <Chip key={h} label={h === 0 ? t('attach.pollNoLimit') : h < 24 ? t('timer.1h') : h === 24 ? t('timer.24h') : t('attach.pollDays', { count: h / 24 })} active={hours === h} onPress={() => setHours(h)} />
          ))}
        </View>
        <Button label={t('thread.send')} icon="send" onPress={() => void send()} disabled={!ok} loading={sending} />
      </View>
    </Sheet>
  );
}

// ── Event ───────────────────────────────────────────────────────────────────

const TIMES = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);

export function EventComposer({ visible, onClose, conversationId, replyTo, onSent }: BaseProps) {
  const t = useT();
  const s = useStyles();
  const days = useMemo(() => Array.from({ length: 60 }, (_, i) => dayjs().startOf('day').add(i, 'day')), [visible]);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [place, setPlace] = useState('');
  const [day, setDay] = useState(0);
  const [time, setTime] = useState('18:00');
  const [hours, setHours] = useState(1);
  const [allDay, setAllDay] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setTitle('');
    setDesc('');
    setPlace('');
    setDay(0);
    const next = dayjs().add(1, 'hour');
    setTime(`${String(next.hour()).padStart(2, '0')}:${next.minute() < 30 ? '00' : '30'}`);
    setHours(1);
    setAllDay(false);
  }, [visible]);

  const start = useMemo(() => {
    const [h, m] = time.split(':').map(Number);
    return allDay ? days[day] : days[day].hour(h).minute(m);
  }, [day, time, allDay, days]);
  const isPast = !allDay && start.isBefore(dayjs());

  const send = async () => {
    if (!title.trim() || isPast) return;
    setSending(true);
    try {
      await attachmentService.sendEvent(
        conversationId,
        {
          title: title.trim(),
          desc: desc.trim() || undefined,
          place: place.trim() || undefined,
          start: start.toISOString(),
          end: allDay ? undefined : start.add(hours, 'hour').toISOString(),
          allDay: allDay || undefined,
        },
        replyTo
      );
      onSent?.();
      onClose();
    } catch (e) {
      notify(t('attach.sendFailed'), friendlyError(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('attach.createEvent')} scroll>
      <View style={{ gap: 14, paddingBottom: 8 }}>
        <Field label={t('attach.eventName')} placeholder={t('attach.eventNamePlaceholder')} value={title} onChangeText={setTitle} maxLength={128} autoFocus />
        <Text style={s.label}>{t('attach.date')}</Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {days.map((d, i) => (
            <Chip key={i} label={i === 0 ? t('attach.today') : i === 1 ? t('attach.tomorrow') : d.format('ddd D MMM')} active={day === i} onPress={() => setDay(i)} />
          ))}
        </ScrollView>
        <ToggleRow value={allDay} onValueChange={setAllDay} label={t('attach.allDay')} />
        {!allDay && (
          <>
            <Text style={s.label}>{t('attach.time')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {TIMES.map((tm) => (
                <Chip key={tm} label={dayjs(`2000-01-01T${tm}`).format('h:mm A')} active={time === tm} onPress={() => setTime(tm)} />
              ))}
            </ScrollView>
            <Text style={s.label}>{t('attach.duration')}</Text>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {[0.5, 1, 2, 3, 4].map((h) => (
                <Chip key={h} label={h < 1 ? '30 min' : `${h} h`} active={hours === h} onPress={() => setHours(h)} />
              ))}
            </View>
          </>
        )}
        <Text style={s.hint}>{allDay ? start.format('dddd, D MMMM YYYY') : `${start.format('dddd, D MMMM · h:mm A')} – ${start.add(hours, 'hour').format('h:mm A')}`}</Text>
        {isPast ? <Text style={s.error}>{t('attach.eventInPast')}</Text> : null}
        <Field label={t('attach.place')} placeholder={t('attach.placePlaceholder')} value={place} onChangeText={setPlace} maxLength={200} />
        <Field label={t('attach.description')} placeholder={t('attach.descriptionPlaceholder')} value={desc} onChangeText={setDesc} maxLength={1000} multiline />
        <Button label={t('thread.send')} icon="send" onPress={() => void send()} disabled={!title.trim() || isPast} loading={sending} />
      </View>
    </Sheet>
  );
}

// ── Contact ─────────────────────────────────────────────────────────────────

export function ContactComposer({ visible, onClose, conversationId, replyTo, onSent, initial }: BaseProps & { initial?: ContactDef | null }) {
  const t = useT();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setName(initial?.name ?? '');
    setPhone(initial?.phones.join(', ') ?? '');
    setEmail(initial?.emails.join(', ') ?? '');
  }, [visible, initial]);

  const split = (v: string) => v.split(',').map((x) => x.trim()).filter(Boolean);
  const ok = name.trim() && (split(phone).length || split(email).length);

  const send = async () => {
    if (!ok) return;
    setSending(true);
    try {
      await attachmentService.sendContact(conversationId, { name: name.trim(), phones: split(phone), emails: split(email), org: initial?.org }, replyTo);
      onSent?.();
      onClose();
    } catch (e) {
      notify(t('attach.sendFailed'), friendlyError(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('attach.shareContact')} scroll>
      <View style={{ gap: 14, paddingBottom: 8 }}>
        <Field label={t('attach.contactName')} value={name} onChangeText={setName} maxLength={128} autoFocus={!initial} />
        <Field label={t('attach.phone')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="+91 98765 43210" />
        <Field label={t('attach.emailLabel')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" placeholder="name@example.com" />
        <Button label={t('thread.send')} icon="send" onPress={() => void send()} disabled={!ok} loading={sending} />
      </View>
    </Sheet>
  );
}

// ── Location ────────────────────────────────────────────────────────────────

export function LocationComposer({ visible, onClose, conversationId, replyTo, onSent }: BaseProps) {
  const t = useT();
  const s = useStyles();
  const { c } = useTheme();
  const [loc, setLoc] = useState<LocationDef | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);

  const locate = () => {
    setLoc(null);
    setError(null);
    attachmentService
      .currentLocation()
      .then(setLoc)
      .catch((e) => setError(friendlyError(e)));
  };

  useEffect(() => {
    if (!visible) return;
    setName('');
    locate();
  }, [visible]);

  const send = async () => {
    if (!loc) return;
    setSending(true);
    try {
      await attachmentService.sendLocation(conversationId, { ...loc, name: name.trim() || undefined }, replyTo);
      onSent?.();
      onClose();
    } catch (e) {
      notify(t('attach.sendFailed'), friendlyError(e));
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('attach.sendLocation')}>
      <View style={{ gap: 14, paddingBottom: 8 }}>
        <View style={s.locBox}>
          <Icon name="mapPin" size={26} color={c.accentText} />
          <View style={{ flex: 1, gap: 2 }}>
            {loc ? (
              <>
                <Text style={s.locTitle}>{t('attach.currentLocation')}</Text>
                {loc.address ? <Text style={s.hint}>{loc.address}</Text> : null}
                <Text style={s.mono}>
                  {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                  {loc.acc ? `  ·  ±${loc.acc} m` : ''}
                </Text>
              </>
            ) : error ? (
              <Text style={s.error}>{error}</Text>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <ActivityIndicator color={c.accent} />
                <Text style={s.hint}>{t('attach.locating')}</Text>
              </View>
            )}
          </View>
          {error ? <IconButton icon="refresh" label={t('common.retry')} size={40} onPress={locate} /> : null}
        </View>
        <Field label={t('attach.placeName')} placeholder={t('attach.placeNamePlaceholder')} value={name} onChangeText={setName} maxLength={128} />
        <View style={s.noteRow}>
          <Icon name="lock" size={13} color={c.success} />
          <Text style={[s.hint, { flex: 1 }]}>{t('attach.locationPrivacy')}</Text>
        </View>
        <Pressy onPress={() => void send()} disabled={!loc || sending} style={[s.sendLoc, (!loc || sending) && { opacity: 0.5 }]} accessibilityRole="button">
          {sending ? <ActivityIndicator color="#1A1406" /> : <Icon name="send" size={18} color="#1A1406" />}
          <Text style={s.sendLocText}>{t('attach.sendCurrent')}</Text>
        </Pressy>
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((c, t, f) => ({
  label: { fontFamily: f.semibold, fontSize: 13, color: c.muted },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 48 },
  toggleLabel: { flex: 1, fontFamily: f.medium, fontSize: 15, color: c.text },
  input: { minHeight: 48, borderRadius: 14, backgroundColor: c.field, borderWidth: 1, borderColor: c.line, paddingHorizontal: 14, paddingVertical: 10, fontFamily: f.body, fontSize: 16, color: c.text, outlineStyle: 'none' } as any,
  optRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  error: { fontFamily: f.medium, fontSize: 13, color: c.danger },
  hint: { fontFamily: f.body, fontSize: 13, color: c.muted },
  mono: { fontFamily: f.mono, fontSize: 11.5, color: c.faint },
  locBox: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, backgroundColor: c.raised, borderWidth: 1, borderColor: c.line },
  locTitle: { fontFamily: f.semibold, fontSize: 15, color: c.text },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sendLoc: { height: 52, borderRadius: 16, backgroundColor: c.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  sendLocText: { fontFamily: f.semibold, fontSize: 15, color: '#1A1406' },
}));
