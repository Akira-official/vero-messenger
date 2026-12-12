/**
 * Spaces settings — Discord-style user settings for the Spaces app.
 *  - Wide: full-page settings with a left category nav, content column, and a close button (Esc).
 *  - Phone: grouped category list → category page with a back header.
 * Every option here is honoured by the Spaces UI (see useSpacesPrefs consumers).
 */
import React, { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, IconName } from '../../../shared/ui/Icon';
import { useAppearance, ThemePreference } from '../../../shared/theme/appearance';
import { useAuthStore } from '../../auth/useAuthStore';
import { useSpacesStore } from '../stores/useSpacesStore';
import { useSpacesPrefs, SpacesPrefs, PREF_DEFAULTS } from '../stores/useSpacesPrefs';
import { Avatar, Backdrop, Button, Hoverable, SectionLabel, ToggleRow, spacesStyles, useLayout, useS } from '../components/ui';

export type PrefSection = 'account' | 'privacy' | 'notifications' | 'appearance' | 'accessibility' | 'voice' | 'text' | 'keybinds' | 'advanced';

export const PREF_SECTIONS: { key: PrefSection; label: string; hint: string; icon: IconName; group: 'user' | 'app'; wideOnly?: boolean }[] = [
  { key: 'account', label: 'My Account', hint: 'Profile, Spaces you are in', icon: 'user', group: 'user' },
  { key: 'privacy', label: 'Privacy & Safety', hint: 'Typing, encryption, devices', icon: 'shieldCheck', group: 'user' },
  { key: 'notifications', label: 'Notifications', hint: 'Defaults, @everyone, role pings', icon: 'bell', group: 'user' },
  { key: 'appearance', label: 'Appearance', hint: 'Theme, message density, text size', icon: 'moon', group: 'app' },
  { key: 'accessibility', label: 'Accessibility', hint: 'Motion, role colours, spoilers', icon: 'eye', group: 'app' },
  { key: 'voice', label: 'Voice & Video', hint: 'Devices, push to talk, processing', icon: 'mic', group: 'app' },
  { key: 'text', label: 'Text & Media', hint: 'Sending, emoticons, images', icon: 'chat', group: 'app' },
  { key: 'keybinds', label: 'Keybinds', hint: 'Keyboard shortcuts', icon: 'grid', group: 'app', wideOnly: true },
  { key: 'advanced', label: 'Advanced', hint: 'Developer mode, reset', icon: 'sliders', group: 'app' },
];

const isWeb = Platform.OS === 'web';

// ── Controls ────────────────────────────────────────────────────────────────

function usePref<K extends keyof SpacesPrefs>(key: K): [SpacesPrefs[K], (v: SpacesPrefs[K]) => void] {
  const value = useSpacesPrefs((s) => s[key]);
  const set = useSpacesPrefs((s) => s.set);
  return [value, (v) => set(key, v)];
}

function Toggle<K extends keyof SpacesPrefs>({ k, title, description, disabled }: { k: K; title: string; description?: string; disabled?: boolean }) {
  const [v, set] = usePref(k);
  return <ToggleRow title={title} description={description} value={!!v} onChange={(x) => set(x as any)} disabled={disabled} />;
}

function Choice<T extends string | number>({ title, description, value, options, onChange }: {
  title: string;
  description?: string;
  value: T;
  options: { v: T; l: string; d?: string }[];
  onChange: (v: T) => void;
}) {
  const styles = useStyles();
  const S = useS();
  return (
    <View style={styles.choice}>
      <Text style={styles.optTitle}>{title}</Text>
      {description ? <Text style={styles.optHint}>{description}</Text> : null}
      <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel={title}>
        {options.map((o) => {
          const on = o.v === value;
          return (
            <Hoverable
              key={String(o.v)}
              onPress={() => onChange(o.v)}
              style={[styles.segItem, on && styles.segOn]}
              hoverStyle={on ? {} : { backgroundColor: S.hover }}
             
              accessibilityLabel={o.l}
            >
              <Text style={[styles.segText, on && { color: S.text }]}>{o.l}</Text>
              {o.d ? <Text style={styles.segSub} numberOfLines={2}>{o.d}</Text> : null}
            </Hoverable>
          );
        })}
      </View>
    </View>
  );
}

function Group({ title, children, note }: { title?: string; children: React.ReactNode; note?: string }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 8 }}>
      {title ? <SectionLabel>{title}</SectionLabel> : null}
      <View style={styles.group}>{children}</View>
      {note ? <Text style={styles.note}>{note}</Text> : null}
    </View>
  );
}

function LinkRow({ icon, label, hint, onPress, danger }: { icon: IconName; label: string; hint?: string; onPress: () => void; danger?: boolean }) {
  const styles = useStyles();
  const S = useS();
  return (
    <Hoverable onPress={onPress} style={styles.linkRow} hoverStyle={{ backgroundColor: S.hover }} accessibilityLabel={label}>
      <View style={[styles.linkIcon, danger && { backgroundColor: S.dangerTint }]}>
        <Icon name={icon} size={17} color={danger ? S.danger : S.accentLight} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.optTitle, danger && { color: S.danger }]}>{label}</Text>
        {hint ? <Text style={styles.optHint} numberOfLines={2}>{hint}</Text> : null}
      </View>
      <Icon name="forwardChevron" size={17} color={S.text3} />
    </Hoverable>
  );
}

/** A live sample message that reflects the appearance/accessibility settings. */
function Preview() {
  const styles = useStyles();
  const S = useS();
  const p = useSpacesPrefs();
  const me = useSpacesStore((s) => s.me);
  const name = me?.displayName || 'You';
  const compact = p.messageDisplay === 'compact';
  const time = p.timeFormat === '24h' ? '21:42' : '9:42 PM';
  const roleColor = '#D6A657';
  const nameStyle = [styles.pvName, p.roleColors === 'names' && { color: roleColor }];
  const body = (
    <Text style={[styles.pvBody, { fontSize: p.fontSize, lineHeight: Math.round(p.fontSize * 1.45) }]}>
      Movie night at 9? Bring snacks <Text style={p.revealSpoilers ? styles.pvSpoilerOpen : styles.pvSpoiler}>and the remote</Text> 🍿
    </Text>
  );
  return (
    <View style={styles.preview}>
      <Backdrop />
      {compact ? (
        <Text style={{ flexWrap: 'wrap' }}>
          <Text style={styles.pvTime}>{time}  </Text>
          {p.roleColors === 'dot' && <Text style={{ color: roleColor }}>● </Text>}
          <Text style={nameStyle}>{name}</Text>
          <Text style={styles.pvBody}>  </Text>
          {body}
        </Text>
      ) : (
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Avatar id={me?.id ?? 'me'} name={name} url={me?.avatarUrl} size={40} />
          <View style={{ flex: 1, gap: 2 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {p.roleColors === 'dot' && <View style={[styles.pvDot, { backgroundColor: roleColor }]} />}
              <Text style={nameStyle}>{name}</Text>
              <Text style={styles.pvTime}>Today at {time}</Text>
            </View>
            {body}
          </View>
        </View>
      )}
      <Text style={[styles.optHint, { marginTop: 6 }]}>Preview</Text>
    </View>
  );
}

// ── Sections ────────────────────────────────────────────────────────────────

function Account() {
  const styles = useStyles();
  const S = useS();
  const user = useAuthStore((s) => s.user);
  const spaceCount = useSpacesStore((s) => s.spaceOrder.length);
  const me = useSpacesStore((s) => s.me);
  const name = user?.displayName || me?.displayName || 'You';
  return (
    <>
      <View style={styles.profile}>
        <View style={[styles.banner, { backgroundColor: S.mine }]} />
        <View style={styles.profileBody}>
          <View style={styles.profileAvatar}>
            <Avatar id={me?.id ?? 'me'} name={name} url={me?.avatarUrl} size={72} status="online" />
          </View>
          <View style={{ flex: 1, minWidth: 0, paddingTop: 10 }}>
            <Text style={styles.profileName} numberOfLines={1}>{name}</Text>
            <Text style={styles.optHint} numberOfLines={1}>@{user?.username || me?.username || 'you'}</Text>
          </View>
          <Button title="Edit Profile" small kind="secondary" onPress={() => router.push('/(tabs)/settings' as any)} />
        </View>
        <View style={styles.statRow}>
          <View style={styles.stat}>
            <Text style={styles.statNum}>{spaceCount}</Text>
            <Text style={styles.optHint}>{spaceCount === 1 ? 'Space' : 'Spaces'}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statNum}>E2EE</Text>
            <Text style={styles.optHint}>Private Spaces</Text>
          </View>
        </View>
      </View>
      <Text style={styles.note}>Your Spaces profile is your Vero profile, so one name and photo show everywhere. You can set a nickname per Space from its menu → Edit Space Profile.</Text>
      <Group title="Vero account">
        <LinkRow icon="user" label="Profile, theme & language" hint="Open Vero settings" onPress={() => router.push('/(tabs)/settings' as any)} />
        <LinkRow icon="devices" label="Devices" hint="Where you're signed in" onPress={() => router.push('/settings/devices' as any)} />
      </Group>
    </>
  );
}

function Privacy() {
  return (
    <>
      <Group title="Activity">
        <Toggle k="sendTyping" title="Show when I'm typing" description="Others in a channel see “… is typing” while you write." />
      </Group>
      <Group title="Encryption" note="Private Spaces are end-to-end encrypted with a Space key that is sealed to each member's devices. Community Spaces are not end-to-end encrypted, and the badge in each Space header shows which kind you are in.">
        <LinkRow icon="lock" label="Vero privacy" hint="Blocked people, app lock, read receipts" onPress={() => router.push('/settings/privacy' as any)} />
        <LinkRow icon="devices" label="Linked devices" hint="Devices that can read your private Spaces" onPress={() => router.push('/settings/devices' as any)} />
      </Group>
    </>
  );
}

function Notifications() {
  const [def, setDef] = usePref('defaultNotify');
  return (
    <>
      <Group title="New Spaces">
        <Choice
          title="Default notifications"
          description="Used for Spaces you create or join from now on. You can change any Space later from its menu."
          value={def}
          onChange={setDef}
          options={[
            { v: 'all', l: 'All messages' },
            { v: 'mentions', l: 'Only @mentions' },
            { v: 'nothing', l: 'Nothing' },
          ]}
        />
      </Group>
      <Group title="Mentions">
        <Toggle k="suppressEveryone" title="Suppress @everyone and @here" description="These don't highlight messages or add to your mention badges." />
        <Toggle k="suppressRoles" title="Suppress all role @mentions" description="Role pings won't highlight messages for you." />
      </Group>
    </>
  );
}

function Appearance() {
  const theme = useAppearance((s) => s.theme);
  const setTheme = useAppearance((s) => s.setTheme);
  const [display, setDisplay] = usePref('messageDisplay');
  const [size, setSize] = usePref('fontSize');
  const [tf, setTf] = usePref('timeFormat');
  const { isWide } = useLayout();
  return (
    <>
      <Preview />
      <Group title="Theme" note="The theme is shared with the rest of Vero.">
        <Choice<ThemePreference> title="Colour theme" value={theme} onChange={setTheme} options={[{ v: 'system', l: 'System' }, { v: 'dark', l: 'Dark' }, { v: 'light', l: 'Light' }]} />
      </Group>
      <Group title="Messages">
        <Choice
          title="Message display"
          value={display}
          onChange={setDisplay}
          options={[
            { v: 'cozy', l: 'Cozy', d: 'Avatars, names on their own line' },
            { v: 'compact', l: 'Compact', d: 'More messages on screen' },
          ]}
        />
        <Choice title="Chat text size" value={size} onChange={setSize} options={[13, 14, 15, 16, 18].map((n) => ({ v: n, l: `${n}px` }))} />
        <Choice title="Time format" value={tf} onChange={setTf} options={[{ v: '12h', l: '12-hour' }, { v: '24h', l: '24-hour' }]} />
      </Group>
      {isWide && (
        <Group title="Layout">
          <Toggle k="showMemberList" title="Show member list" description="Open the member list beside text channels by default." />
        </Group>
      )}
    </>
  );
}

function Accessibility() {
  const [rc, setRc] = usePref('roleColors');
  return (
    <>
      <Preview />
      <Group title="Motion">
        <Toggle k="reduceMotion" title="Reduce motion" description="Turns off the rail's shape and pill animations and other transitions in Spaces." />
      </Group>
      <Group title="Role colours">
        <Choice
          title="Display role colours"
          value={rc}
          onChange={setRc}
          options={[
            { v: 'names', l: 'In names' },
            { v: 'dot', l: 'Next to names' },
            { v: 'off', l: "Don't show" },
          ]}
        />
      </Group>
      <Group title="Spoilers">
        <Toggle k="revealSpoilers" title="Always show spoiler content" description="Spoilers are revealed without tapping." />
      </Group>
    </>
  );
}

function useDevices() {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [needsPermission, setNeedsPermission] = useState(false);
  const load = async (ask = false) => {
    if (!isWeb || typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      if (ask) (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices(list);
      setNeedsPermission(list.some((d) => d.kind === 'audioinput' && !d.label));
    } catch {
      setNeedsPermission(true);
    }
  };
  useEffect(() => {
    load();
  }, []);
  return { devices, needsPermission, allow: () => load(true) };
}

function KeyRecorder() {
  const styles = useStyles();
  const S = useS();
  const [label, setLabel] = usePref('pttKeyLabel');
  const set = useSpacesPrefs((s) => s.set);
  const [listening, setListening] = useState(false);
  useEffect(() => {
    if (!listening || !isWeb) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      if (e.key === 'Escape') return setListening(false);
      set('pttKey', e.code);
      setLabel(e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key);
      setListening(false);
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true } as any);
  }, [listening]);
  return (
    <View style={styles.keyRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.optTitle}>Push to talk key</Text>
        <Text style={styles.optHint}>Hold it while in a voice channel to talk.</Text>
      </View>
      <Hoverable onPress={() => setListening((l) => !l)} style={[styles.kbdBtn, listening && { borderColor: S.accent }]} accessibilityLabel="Record push to talk key">
        <Text style={styles.kbdText}>{listening ? 'Press a key…' : label}</Text>
      </Hoverable>
    </View>
  );
}

function Voice() {
  const styles = useStyles();
  const S = useS();
  const [mode, setMode] = usePref('inputMode');
  const [input, setInput] = usePref('inputDeviceId');
  const [output, setOutput] = usePref('outputDeviceId');
  const { devices, needsPermission, allow } = useDevices();
  const inputs = devices.filter((d) => d.kind === 'audioinput');
  const outputs = devices.filter((d) => d.kind === 'audiooutput');
  const devOpts = (list: MediaDeviceInfo[]) => [{ v: 'default', l: 'Default' }, ...list.filter((d) => d.deviceId && d.deviceId !== 'default').map((d) => ({ v: d.deviceId, l: d.label || 'Device' }))];
  return (
    <>
      {isWeb ? (
        <Group title="Devices" note={needsPermission ? undefined : 'Changes apply the next time you join a voice channel.'}>
          {needsPermission ? (
            <View style={styles.choice}>
              <Text style={styles.optHint}>Allow microphone access so Vero can list your devices.</Text>
              <Button title="Allow microphone" small icon="mic" onPress={allow} style={{ alignSelf: 'flex-start', marginTop: 8 }} />
            </View>
          ) : (
            <>
              <Choice title="Input device" value={input} onChange={setInput} options={devOpts(inputs)} />
              {outputs.length > 0 && <Choice title="Output device" value={output} onChange={setOutput} options={devOpts(outputs)} />}
            </>
          )}
        </Group>
      ) : (
        <Text style={styles.note}>On phones, Vero uses the current audio route (speaker, earpiece, Bluetooth or headphones).</Text>
      )}
      <Group title="Input mode">
        <Choice
          title="How you talk"
          value={mode}
          onChange={setMode}
          options={[
            { v: 'voice', l: 'Voice activity', d: 'Your mic is live while unmuted' },
            ...(isWeb ? [{ v: 'ptt' as const, l: 'Push to talk', d: 'Hold a key to talk' }] : []),
          ]}
        />
        {isWeb && mode === 'ptt' && <KeyRecorder />}
      </Group>
      <Group title="Voice processing">
        <Toggle k="noiseSuppression" title="Noise suppression" description="Filters background noise like fans and typing." />
        <Toggle k="echoCancellation" title="Echo cancellation" description="Stops others hearing themselves through your speakers." />
        <Toggle k="autoGainControl" title="Automatic gain control" description="Keeps your volume steady." />
      </Group>
      <Group title="Joining">
        <Toggle k="joinMuted" title="Join voice channels muted" description="Your mic starts off; unmute when you're ready." />
      </Group>
      <Text style={[styles.note, { color: S.text3 }]}>Voice in private Spaces is end-to-end encrypted with the Space key.</Text>
    </>
  );
}

function TextMedia() {
  const { isWide } = useLayout();
  return (
    <>
      <Group title="Sending">
        {(isWide || isWeb) && <Toggle k="enterToSend" title="Send with Enter" description="On: Enter sends, Shift + Enter adds a line. Off: Ctrl + Enter sends." />}
        <Toggle k="convertEmoticons" title="Convert emoticons to emoji" description="Typing :) sends 🙂. Code blocks are left alone." />
      </Group>
      <Group title="Media">
        <Toggle k="inlineImages" title="Show images in chat" description="Off: images show as a file you tap to open." />
      </Group>
    </>
  );
}

const KEYBINDS: [string, string][] = [
  ['Previous / next channel', 'Alt + ↑ / ↓'],
  ['Previous / next Space', 'Ctrl + Alt + ↑ / ↓'],
  ['Search this Space', 'Ctrl + K'],
  ['Toggle mute (in voice)', 'Ctrl + Shift + M'],
  ['Toggle deafen (in voice)', 'Ctrl + Shift + D'],
  ['Mark channel as read', 'Esc'],
  ['Spaces settings', 'Ctrl + ,'],
  ['Back to Vero chats', 'Ctrl + Shift + H'],
  ['New line in message', 'Shift + Enter'],
  ['Close settings', 'Esc'],
];

function Keybinds() {
  const styles = useStyles();
  const ptt = useSpacesPrefs((s) => (s.inputMode === 'ptt' ? s.pttKeyLabel : null));
  return (
    <Group title="Shortcuts" note="Shortcuts work in the web and desktop apps while Spaces is open.">
      {[...KEYBINDS, ...(ptt ? [['Push to talk (hold)', ptt] as [string, string]] : [])].map(([what, keys]) => (
        <View key={what} style={styles.keyRow}>
          <Text style={[styles.optTitle, { flex: 1 }]}>{what}</Text>
          <View style={styles.kbdBtn}>
            <Text style={styles.kbdText}>{keys}</Text>
          </View>
        </View>
      ))}
    </Group>
  );
}

function Advanced() {
  const reset = useSpacesPrefs((s) => s.reset);
  const toast = useSpacesStore((s) => s.toast);
  return (
    <>
      <Group title="Developer">
        <Toggle k="developerMode" title="Developer mode" description="Adds “Copy ID” to Space, channel, message and member menus for building bots and integrations." />
      </Group>
      <Group title="Reset">
        <LinkRow icon="refresh" label="Reset Spaces settings" hint="Puts every option on this page back to its default" onPress={() => { reset(); toast('Spaces settings reset', 'success'); }} danger />
      </Group>
    </>
  );
}

const BODIES: Record<PrefSection, () => React.JSX.Element> = {
  account: Account,
  privacy: Privacy,
  notifications: Notifications,
  appearance: Appearance,
  accessibility: Accessibility,
  voice: Voice,
  text: TextMedia,
  keybinds: Keybinds,
  advanced: Advanced,
};

// ── Screen ──────────────────────────────────────────────────────────────────

export function SpacesPreferencesScreen() {
  const S = useS();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { isWide } = useLayout();
  const params = useLocalSearchParams<{ section?: string }>();
  const initial = PREF_SECTIONS.find((s) => s.key === params.section)?.key;
  const [section, setSection] = useState<PrefSection | null>(initial ?? (isWide ? 'account' : null));
  const sections = useMemo(() => PREF_SECTIONS.filter((s) => !s.wideOnly || isWide || isWeb), [isWide]);
  const current = section ?? (isWide ? 'account' : null);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/spaces' as any));

  useEffect(() => {
    if (!isWeb) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (!isWide && section) setSection(null);
      else close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isWide, section]);

  const meta = PREF_SECTIONS.find((s) => s.key === current);
  const Body = current ? BODIES[current] : null;

  const nav = (group: 'user' | 'app', title: string) => (
    <View style={{ gap: 2 }}>
      <Text style={styles.navGroup}>{title}</Text>
      {sections.filter((s) => s.group === group).map((s) => {
        const on = current === s.key;
        return (
          <Hoverable key={s.key} onPress={() => setSection(s.key)} style={[styles.navItem, on && styles.navOn]} hoverStyle={on ? {} : { backgroundColor: S.hover }} accessibilityLabel={s.label}>
            <Icon name={s.icon} size={17} color={on ? S.accentLight : S.text3} />
            <Text style={[styles.navText, on && { color: S.text }]}>{s.label}</Text>
          </Hoverable>
        );
      })}
    </View>
  );

  if (isWide) {
    return (
      <View style={styles.root}>
        <View style={styles.navCol}>
          <ScrollView contentContainerStyle={styles.navScroll} showsVerticalScrollIndicator={false}>
            <Text style={styles.navTitle}>Spaces settings</Text>
            {nav('user', 'User settings')}
            {nav('app', 'App settings')}
            <View style={{ gap: 2 }}>
              <Text style={styles.navGroup}>Vero</Text>
              <Hoverable onPress={() => router.push('/(tabs)/settings' as any)} style={styles.navItem} hoverStyle={{ backgroundColor: S.hover }} accessibilityLabel="All Vero settings">
                <Icon name="sliders" size={17} color={S.text3} />
                <Text style={styles.navText}>All Vero settings</Text>
              </Hoverable>
              <Hoverable onPress={() => router.navigate('/(tabs)/chats' as any)} style={styles.navItem} hoverStyle={{ backgroundColor: S.hover }} accessibilityLabel="Back to Vero chats">
                <Icon name="chat" size={17} color={S.text3} />
                <Text style={styles.navText}>Back to Vero chats</Text>
              </Hoverable>
            </View>
          </ScrollView>
        </View>
        <View style={{ flex: 1 }}>
          <Backdrop />
          <ScrollView contentContainerStyle={styles.contentScroll}>
            <View style={styles.content}>
              <Text style={styles.h1}>{meta?.label}</Text>
              {Body && <Body key={current} />}
            </View>
          </ScrollView>
        </View>
        <View style={styles.closeCol}>
          <Hoverable onPress={close} style={styles.closeBtn} hoverStyle={{ borderColor: S.text2 }} accessibilityLabel="Close settings">
            <Icon name="close" size={18} color={S.text2} />
          </Hoverable>
          {isWeb && <Text style={styles.esc}>ESC</Text>}
        </View>
      </View>
    );
  }

  // Phone
  return (
    <View style={[styles.root, { flexDirection: 'column', paddingTop: insets.top }]}>
      <Backdrop />
      <View style={styles.mHeader}>
        <Hoverable onPress={() => (section ? setSection(null) : close())} style={styles.mBack} accessibilityLabel="Back">
          <Icon name="back" size={22} color={S.text} />
        </Hoverable>
        <Text style={styles.mTitle} numberOfLines={1}>{section ? meta?.label : 'Spaces settings'}</Text>
      </View>
      <ScrollView contentContainerStyle={[styles.mScroll, { paddingBottom: 32 + insets.bottom }]} showsVerticalScrollIndicator={false}>
        {section && Body ? (
          <Body key={section} />
        ) : (
          <>
            <Group title="User settings">
              {sections.filter((s) => s.group === 'user').map((s) => <LinkRow key={s.key} icon={s.icon} label={s.label} hint={s.hint} onPress={() => setSection(s.key)} />)}
            </Group>
            <Group title="App settings">
              {sections.filter((s) => s.group === 'app').map((s) => <LinkRow key={s.key} icon={s.icon} label={s.label} hint={s.hint} onPress={() => setSection(s.key)} />)}
            </Group>
            <Group title="Vero">
              <LinkRow icon="sliders" label="All Vero settings" hint="Theme, language, privacy, security" onPress={() => router.push('/(tabs)/settings' as any)} />
              <LinkRow icon="chat" label="Back to Vero chats" onPress={() => router.navigate('/(tabs)/chats' as any)} />
            </Group>
          </>
        )}
      </ScrollView>
    </View>
  );
}

export const defaultsFor = PREF_DEFAULTS;

const useStyles = spacesStyles((S) => ({
  root: { flex: 1, flexDirection: 'row', backgroundColor: S.bg2 },
  navCol: { width: 260, backgroundColor: S.bg1, borderRightWidth: 1, borderRightColor: S.border },
  navScroll: { paddingTop: 40, paddingBottom: 40, paddingHorizontal: 14, gap: 18 },
  navTitle: { color: S.text, fontSize: 20, paddingHorizontal: 10, fontFamily: S.font.display },
  navGroup: { color: S.text3, fontSize: 11, letterSpacing: 1.1, textTransform: 'uppercase', paddingHorizontal: 10, marginBottom: 4, fontFamily: S.font.mono },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 36, paddingHorizontal: 10, borderRadius: 9 },
  navOn: { backgroundColor: S.active },
  navText: { color: S.text2, fontSize: 14.5, fontWeight: '600' },
  contentScroll: { paddingTop: 40, paddingBottom: 80, paddingHorizontal: 40 },
  content: { width: '100%', maxWidth: 720, gap: 26 },
  h1: { color: S.text, fontSize: 28, fontFamily: S.font.display },
  closeCol: { width: 88, paddingTop: 40, alignItems: 'center', gap: 6 },
  closeBtn: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: S.borderLight, alignItems: 'center', justifyContent: 'center' },
  esc: { color: S.text3, fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  group: { borderRadius: 16, backgroundColor: S.card, borderWidth: 1, borderColor: S.border, overflow: 'hidden' },
  note: { color: S.text3, fontSize: 12.5, lineHeight: 18, paddingHorizontal: 4 },
  choice: { padding: 14, gap: 4 },
  optTitle: { color: S.text, fontSize: 15, fontWeight: '600' },
  optHint: { color: S.text3, fontSize: 12.5, lineHeight: 17 },
  seg: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  segItem: { flexGrow: 1, flexBasis: 90, minHeight: 40, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 12, backgroundColor: S.bg3, borderWidth: 1, borderColor: S.border, justifyContent: 'center' },
  segOn: { backgroundColor: S.active, borderColor: S.accent },
  segText: { color: S.text2, fontSize: 13.5, fontWeight: '700' },
  segSub: { color: S.text3, fontSize: 11.5, marginTop: 2 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: S.border, marginTop: -1 },
  linkIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: S.active, alignItems: 'center', justifyContent: 'center' },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: S.border, marginTop: -1 },
  kbdBtn: { minWidth: 44, paddingHorizontal: 10, height: 30, borderRadius: 8, backgroundColor: S.bg3, borderWidth: 1, borderColor: S.borderLight, alignItems: 'center', justifyContent: 'center' },
  kbdText: { color: S.text, fontSize: 12.5, fontFamily: S.font.monoMedium },
  preview: { padding: 16, borderRadius: 16, backgroundColor: S.bg1, borderWidth: 1, borderColor: S.border, overflow: 'hidden' },
  pvName: { color: S.text, fontSize: 15, fontWeight: '700' },
  pvTime: { color: S.text3, fontSize: 11.5 },
  pvBody: { color: S.text, fontSize: 15 },
  pvDot: { width: 8, height: 8, borderRadius: 4 },
  pvSpoiler: { backgroundColor: S.field, color: S.field, borderRadius: 4 },
  pvSpoilerOpen: { backgroundColor: S.border, color: S.text, borderRadius: 4 },
  profile: { borderRadius: 18, backgroundColor: S.card, borderWidth: 1, borderColor: S.border, overflow: 'hidden' },
  banner: { height: 84 },
  profileBody: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingHorizontal: 16 },
  profileAvatar: { marginTop: -36, borderRadius: 44, borderWidth: 5, borderColor: S.card },
  profileName: { color: S.text, fontSize: 20, fontFamily: S.font.display },
  statRow: { flexDirection: 'row', gap: 10, padding: 16 },
  stat: { flex: 1, padding: 12, borderRadius: 12, backgroundColor: S.bg3, gap: 2 },
  statNum: { color: S.text, fontSize: 18, fontWeight: '800' },
  mHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, height: 54, borderBottomWidth: 1, borderBottomColor: S.border },
  mBack: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  mTitle: { flex: 1, color: S.text, fontSize: 18, fontFamily: S.font.display },
  mScroll: { padding: 16, gap: 22 },
}));
