/**
 * Stage channel: speakers on stage, audience below, raise hand, moderator request queue,
 * start/end stage with topic.
 */
import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import dayjs from 'dayjs';
import { useSpacesStore } from '../stores/useSpacesStore';
import { memberDisplay, useChannel, useChannelPerms, useMyId, useMyVoice, useSpaceData, useVoiceMembers } from '../stores/selectors';
import { has, P } from '../permissions/bits';
import type { VoiceState } from '../models';
import { Avatar, Backdrop, Button, Field, Hoverable, Ico, MenuItem, Pill, SectionLabel, Sheet, StatusPill, glass, spacesStyles, useS } from './ui';
import { ChannelHeader } from './ChannelHeader';
import { HeaderBtn } from './TextChannelView';

export function StageRoom({ spaceId, channelId, onBack, onPressUser }: { spaceId: string; channelId: string; onBack?: () => void; onPressUser: (id: string) => void }) {
  const S = useS();
  const styles = useStyles();
  const channel = useChannel(spaceId, channelId);
  const data = useSpaceData(spaceId);
  const users = useSpacesStore((s) => s.users);
  const speaking = useSpacesStore((s) => s.speaking);
  const members = useVoiceMembers(spaceId, channelId);
  const my = useMyVoice();
  const me = useMyId();
  const perms = useChannelPerms(spaceId, channelId);
  const store = useSpacesStore();
  const [topic, setTopic] = useState('');
  const [startOpen, setStartOpen] = useState(false);
  const [queue, setQueue] = useState(false);
  const [target, setTarget] = useState<VoiceState | null>(null);
  if (!channel) return null;
  const stage = data.stages.find((s) => s.channelId === channelId);
  const isMod = has(perms, P.MUTE_MEMBERS) && has(perms, P.MOVE_MEMBERS);
  const connected = my?.channelId === channelId;
  const speakers = members.filter((v) => !v.suppress);
  const audience = members.filter((v) => v.suppress);
  const hands = audience.filter((v) => v.requestToSpeakAt);
  const mine = members.find((v) => v.userId === me);

  const person = (v: VoiceState, size: number) => {
    const d = memberDisplay(v.userId, data, users);
    return (
      <Hoverable key={v.userId} onPress={() => (isMod && v.userId !== me ? setTarget(v) : onPressUser(v.userId))} style={[styles.person, { width: size + 28 }]} accessibilityLabel={d.name}>
        <View>
          <Avatar id={v.userId} name={d.name} url={users[v.userId]?.avatarUrl} size={size} speaking={!!speaking[v.userId]} />
          {v.requestToSpeakAt && <View style={styles.hand}><Text style={{ fontSize: 13 }}>✋</Text></View>}
          {!v.suppress && (v.selfMute || v.serverMute) && <View style={styles.muteBadge}><Ico name="mic-off" size={11} color={S.onDanger} /></View>}
        </View>
        <Text numberOfLines={1} style={[styles.personName, d.color ? { color: d.color } : null]}>{d.name}</Text>
        {!v.suppress && data.stages.find((s) => s.startedBy === v.userId && s.channelId === channelId) && <Pill text="Host" color={S.success} />}
      </Hoverable>
    );
  };

  return (
    <View style={styles.wrap}>
      <ChannelHeader
        spaceId={spaceId}
        channel={channel}
        onBack={onBack}
        right={isMod && stage ? <HeaderBtn icon="hand-left-outline" label="Requests to speak" onPress={() => setQueue(true)} badge={hands.length} /> : null}
      />
      <View style={{ flex: 1 }}>
      <Backdrop tone="emerald" intensity={1.3} />
      <ScrollView contentContainerStyle={styles.body}>
        <View style={styles.topicCard}>
          {stage ? (
            <>
              <View style={styles.liveRow}>
                <StatusPill text="LIVE" />
                <Text style={styles.meta}>· started {dayjs(stage.startedAt).format('h:mm A')} · {members.length} {members.length === 1 ? 'person' : 'people'}</Text>
              </View>
              <Text style={styles.topic}>{stage.topic}</Text>
            </>
          ) : (
            <>
              <Text style={styles.topic}>{channel.name}</Text>
              <Text style={styles.meta}>{isMod ? 'Start a stage to talk to your audience.' : 'This stage isn’t live right now.'}</Text>
            </>
          )}
        </View>

        <SectionLabel>On Stage — {speakers.length}</SectionLabel>
        <View style={styles.row}>
          {speakers.length ? speakers.map((v) => person(v, 72)) : <Text style={styles.meta}>No speakers yet.</Text>}
        </View>
        <SectionLabel>In the Audience — {audience.length}</SectionLabel>
        <View style={styles.row}>
          {audience.length ? audience.map((v) => person(v, 50)) : <Text style={styles.meta}>No listeners yet.</Text>}
        </View>
      </ScrollView>
      </View>

      <View style={styles.footer}>
        {!connected ? (
          <Button title={stage ? 'Join as Listener' : isMod ? 'Join Stage' : 'Join Stage'} icon="radio" kind="success" disabled={!has(perms, P.CONNECT)} onPress={() => store.joinVoice(channelId)} style={{ minWidth: 240 }} />
        ) : (
          <View style={styles.ctrlRow}>
            {mine?.suppress ? (
              <Hoverable onPress={() => store.run((b) => b.updateVoice({ requestToSpeak: !mine.requestToSpeakAt }), mine.requestToSpeakAt ? undefined : 'Hand raised — a moderator will invite you')} style={[styles.ctrl, mine.requestToSpeakAt && styles.ctrlOn]} accessibilityLabel={mine.requestToSpeakAt ? 'Lower hand' : 'Raise hand'}>
                <Text style={{ fontSize: 22 }}>✋</Text>
              </Hoverable>
            ) : (
              <>
                <Hoverable onPress={store.toggleMute} style={[styles.ctrl, !(mine?.selfMute || mine?.serverMute) && styles.ctrlOn]} accessibilityLabel="Toggle mute">
                  <Ico name={mine?.selfMute || mine?.serverMute ? 'mic-off' : 'mic'} size={23} color={!(mine?.selfMute || mine?.serverMute) ? S.accentLight : S.danger} />
                </Hoverable>
                <Hoverable onPress={() => store.run((b) => b.moderateVoice(spaceId, me, { suppress: true }))} style={styles.ctrl} accessibilityLabel="Move to audience">
                  <Ico name="arrow-down" size={22} color={S.text} />
                </Hoverable>
              </>
            )}
            {isMod && !stage && <Button title="Start Stage" icon="radio" onPress={() => setStartOpen(true)} />}
            {isMod && stage && <Button title="End Stage" kind="danger" small onPress={() => store.run((b) => b.endStage(channelId), 'Stage ended')} />}
            {isMod && mine?.suppress && <Hoverable onPress={() => store.run((b) => b.moderateVoice(spaceId, me, { suppress: false }))} style={styles.ctrl} accessibilityLabel="Move to stage"><Ico name="arrow-up" size={22} color={S.text} /></Hoverable>}
            <Hoverable onPress={store.leaveVoice} style={[styles.ctrl, { backgroundColor: S.danger }]} accessibilityLabel="Leave stage">
              <Ico name="exit-outline" size={22} color={S.onDanger} />
            </Hoverable>
          </View>
        )}
      </View>

      <Sheet
        visible={startOpen}
        onClose={() => setStartOpen(false)}
        title="Start a Stage"
        footer={<Button title="Start Stage" small disabled={!topic.trim()} onPress={async () => { if (!connected) await store.joinVoice(channelId); await store.run((b) => b.startStage(channelId, topic), 'You are live!'); setStartOpen(false); setTopic(''); }} />}
      >
        <Field label="Topic" value={topic} onChangeText={setTopic} placeholder="What’s your stage about?" maxLength={120} autoFocus />
        <Text style={styles.meta}>Everyone in the Space can see the topic. Speakers are invited by moderators.</Text>
      </Sheet>

      <Sheet visible={queue} onClose={() => setQueue(false)} title={`Requests to Speak — ${hands.length}`}>
        {hands.length === 0 && <Text style={styles.meta}>No hands raised.</Text>}
        {hands.map((v) => {
          const d = memberDisplay(v.userId, data, users);
          return (
            <View key={v.userId} style={styles.reqRow}>
              <Avatar id={v.userId} name={d.name} size={34} />
              <Text style={[styles.personName, { flex: 1, textAlign: 'left', fontSize: 15 }]}>{d.name}</Text>
              <Button title="Invite" small kind="success" onPress={() => store.run((b) => b.moderateVoice(spaceId, v.userId, { suppress: false }))} />
              <Button title="Dismiss" small kind="secondary" onPress={() => store.run((b) => b.moderateVoice(spaceId, v.userId, { suppress: true }))} />
            </View>
          );
        })}
      </Sheet>

      <Sheet visible={!!target} onClose={() => setTarget(null)} title={target ? memberDisplay(target.userId, data, users).name : ''}>
        {target && (
          <View>
            {target.suppress ? (
              <MenuItem icon="arrow-up-circle-outline" label="Invite to Speak" onPress={() => { store.run((b) => b.moderateVoice(spaceId, target.userId, { suppress: false })); setTarget(null); }} />
            ) : (
              <MenuItem icon="arrow-down-circle-outline" label="Move to Audience" onPress={() => { store.run((b) => b.moderateVoice(spaceId, target.userId, { suppress: true })); setTarget(null); }} />
            )}
            {!target.suppress && <MenuItem icon="mic-off-outline" label={target.serverMute ? 'Unmute' : 'Mute'} onPress={() => { store.run((b) => b.moderateVoice(spaceId, target.userId, { serverMute: !target.serverMute })); setTarget(null); }} />}
            <MenuItem icon="person-outline" label="View Profile" onPress={() => { const id = target.userId; setTarget(null); onPressUser(id); }} />
            <MenuItem icon="log-out-outline" label="Remove from Stage" danger onPress={() => { store.run((b) => b.moderateVoice(spaceId, target.userId, { moveTo: null })); setTarget(null); }} />
          </View>
        )}
      </Sheet>
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  wrap: { flex: 1, backgroundColor: S.bg2 },
  body: { padding: 18, gap: 14, maxWidth: 960, width: '100%', alignSelf: 'center' },
  topicCard: { padding: 20, borderRadius: 22, backgroundColor: S.card, borderWidth: 1, borderColor: S.successLine, gap: 8, ...(glass.glow(S.success, 18, 0.18) as any) },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: S.success },
  liveText: { color: S.success, fontWeight: '900', fontSize: 12, letterSpacing: 0.8 },
  topic: { color: S.text, fontSize: 22, fontWeight: '800', letterSpacing: 0.2 },
  meta: { color: S.text3, fontSize: 13 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  person: { alignItems: 'center', gap: 6, padding: 8, borderRadius: 16 },
  personName: { color: S.text2, fontSize: 12.5, fontWeight: '600', textAlign: 'center' },
  hand: { position: 'absolute', right: -6, top: -6, backgroundColor: S.bg1, borderRadius: 12, padding: 2 },
  muteBadge: { position: 'absolute', right: -2, bottom: -2, width: 20, height: 20, borderRadius: 10, backgroundColor: S.danger, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: S.bg2 },
  footer: { alignItems: 'center', paddingVertical: 16, paddingBottom: 24, borderTopWidth: 1, borderTopColor: S.successTint, backgroundColor: S.header },
  ctrlRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  ctrl: { width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: S.card, borderWidth: 1, borderColor: S.border },
  ctrlOn: { backgroundColor: S.active, borderColor: S.activeBorder, ...(glass.glow(S.accent, 10, 0.35) as any) },
  reqRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
}));
