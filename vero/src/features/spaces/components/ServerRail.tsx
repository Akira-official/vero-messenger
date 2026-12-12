/**
 * Space rail (Discord-style): icons morph circle → rounded square on hover/active,
 * a brass pill marks the active / unread Space, tooltips name each Space on desktop.
 */
import React, { useState } from 'react';
import { Platform, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSpacesStore } from '../stores/useSpacesStore';
import { useUnread } from '../stores/selectors';
import { Hoverable, Ico, SpaceIcon, spacesStyles, useLayout, useS } from './ui';
import type { Space } from '../models';
import { VeroMark } from '../../../shared/ui/Brand';
import { useTotalUnread } from '../../chats/useChatsStore';
import { useSpacesPrefs } from '../stores/useSpacesPrefs';

const NO_MOTION = Platform.OS === 'web' ? ({ transition: 'none' } as any) : null;

/** Top of the rail: the way back to Vero chats (like Discord's Home button), with Vero's unread count. */
function HomeButton() {
  const styles = useStyles();
  const S = useS();
  const [hover, setHover] = useState(false);
  const unread = useTotalUnread();
  return (
    <View
      style={[styles.itemWrap, hover && { zIndex: 20 }]}
      // @ts-ignore web-only hover events
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <View style={[styles.pip, hover ? styles.pipHover : null]} />
      <Hoverable
        onPress={() => router.navigate('/(tabs)/chats' as any)}
        accessibilityLabel={unread ? `Back to Vero, ${unread} unread chats` : 'Back to Vero'}
        style={[styles.home, hover && { borderRadius: 16, borderColor: S.accent }]}
        hoverStyle={{}}
      >
        <VeroMark size={30} />
        {unread > 0 && (
          <View style={styles.mention}>
            <Text style={styles.mentionText}>{unread > 99 ? '99+' : unread}</Text>
          </View>
        )}
      </Hoverable>
      <Tip label="Back to Vero chats" visible={hover} />
    </View>
  );
}

function Tip({ label, visible }: { label: string; visible: boolean }) {
  const styles = useStyles();
  if (!visible || Platform.OS !== 'web') return null;
  return (
    <View pointerEvents="none" style={styles.tip}>
      <Text style={styles.tipText} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function RailItem({ space, active, onPress }: { space: Space; active: boolean; onPress: () => void }) {
  const S = useS();
  const styles = useStyles();
  const [hover, setHover] = useState(false);
  const { unread, mentions } = useUnread(space.id);
  const still = useSpacesPrefs((p) => p.reduceMotion);
  const hasVoice = useSpacesStore((s) => {
    const me = s.me?.id;
    return !!s.data[space.id]?.voiceStates.some((v) => v.userId === me);
  });
  return (
    <View style={[styles.itemWrap, hover && { zIndex: 20 }]}>
      <View style={[styles.pip, active ? styles.pipActive : hover ? styles.pipHover : unread ? styles.pipUnread : null, still && NO_MOTION]} />
      <View
        // @ts-ignore web-only hover events
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
      >
        <Hoverable onPress={onPress} accessibilityLabel={`${space.name}${mentions ? `, ${mentions} mentions` : unread ? ', unread' : ''}`} style={styles.item} hoverStyle={{}}>
          <SpaceIcon name={space.name} url={space.iconUrl} accent={space.accent} active={active || hover} />
          {mentions > 0 && (
            <View style={styles.mention}>
              <Text style={styles.mentionText}>{mentions > 99 ? '99+' : mentions}</Text>
            </View>
          )}
          {hasVoice && (
            <View style={styles.voiceDot}>
              <Ico name="volume-high" size={9} color={S.bg2} />
            </View>
          )}
        </Hoverable>
        <Tip label={space.name} visible={hover} />
      </View>
    </View>
  );
}

function RailAction({ icon, label, onPress, tone }: { icon: string; label: string; onPress: () => void; tone: 'accent' | 'success' }) {
  const S = useS();
  const styles = useStyles();
  const [hover, setHover] = useState(false);
  const fill = tone === 'accent' ? S.accent : S.success;
  return (
    <View
      style={[styles.itemWrap, hover && { zIndex: 20 }]}
      // @ts-ignore web-only hover events
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <Hoverable onPress={onPress} accessibilityLabel={label} style={[styles.action, hover && { backgroundColor: fill, borderColor: fill, borderRadius: 16 }]} hoverStyle={{}}>
        <Ico name={icon} size={22} color={hover ? (tone === 'accent' ? S.onAccent : S.bg2) : fill} />
      </Hoverable>
      <Tip label={label} visible={hover} />
    </View>
  );
}

export function ServerRail({ onSelect }: { onSelect?: (spaceId: string) => void }) {
  const styles = useStyles();
  const order = useSpacesStore((s) => s.spaceOrder);
  const spaces = useSpacesStore((s) => s.spaces);
  const active = useSpacesStore((s) => s.activeSpaceId);
  const openSpace = useSpacesStore((s) => s.openSpace);
  const insets = useSafeAreaInsets();
  const { isWide } = useLayout();
  const S = useS();

  return (
    <View style={[styles.rail, { paddingTop: isWide ? 12 : insets.top + 8, paddingBottom: isWide ? 0 : insets.bottom }]}>
      <HomeButton />
      <View style={[styles.sep, { alignSelf: 'center', marginVertical: 8 }]} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} style={{ flex: 1, overflow: 'visible' as any }}>
        {order.map((id) =>
          spaces[id] ? (
            <RailItem
              key={id}
              space={spaces[id]}
              active={active === id}
              onPress={() => {
                openSpace(id);
                onSelect?.(id);
              }}
            />
          ) : null,
        )}
        {order.length > 0 && <View style={styles.sep} />}
        <RailAction icon="add" label="Create a Space" tone="accent" onPress={() => router.push('/space/create' as any)} />
        <RailAction icon="compass" label="Join or discover" tone="success" onPress={() => router.push('/space/discover' as any)} />
      </ScrollView>
      {!isWide && (
        <Hoverable onPress={() => router.push('/space/preferences' as any)} accessibilityLabel="Spaces settings" style={styles.railFoot}>
          <Ico name="settings-sharp" size={21} color={S.text2} />
        </Hoverable>
      )}
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  rail: { width: 68, backgroundColor: S.bg2, zIndex: 10, ...(Platform.OS === 'web' ? ({ overflow: 'visible' } as any) : {}) },
  scroll: { alignItems: 'center', gap: 8, paddingBottom: 20 },
  home: { width: 48, height: 48, borderRadius: 24, backgroundColor: S.card, borderWidth: 1, borderColor: S.border, alignItems: 'center', justifyContent: 'center', ...(Platform.OS === 'web' ? ({ transition: 'border-radius 160ms ease, border-color 160ms ease' } as any) : {}) },
  railFoot: { alignSelf: 'center', width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginVertical: 8, backgroundColor: S.card, borderWidth: 1, borderColor: S.border },
  sep: { width: 28, height: 2, borderRadius: 1, backgroundColor: S.border, marginVertical: 2 },
  itemWrap: { width: 68, alignItems: 'center', justifyContent: 'center' },
  item: { borderRadius: 24 },
  pip: { position: 'absolute', left: 0, width: 4, height: 0, borderTopRightRadius: 4, borderBottomRightRadius: 4, backgroundColor: S.text, ...(Platform.OS === 'web' ? ({ transition: 'height 160ms ease' } as any) : {}) },
  pipUnread: { height: 8 },
  pipHover: { height: 20 },
  pipActive: { height: 38, backgroundColor: S.accent },
  mention: { position: 'absolute', right: -4, bottom: -4, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: S.dangerFill, borderWidth: 3, borderColor: S.bg2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  mentionText: { color: S.onDanger, fontSize: 10, fontWeight: '700' },
  voiceDot: { position: 'absolute', right: -3, top: -3, width: 18, height: 18, borderRadius: 9, backgroundColor: S.success, borderWidth: 2.5, borderColor: S.bg2, alignItems: 'center', justifyContent: 'center' },
  action: { width: 48, height: 48, borderRadius: 24, backgroundColor: S.card, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: S.border, ...(Platform.OS === 'web' ? ({ transition: 'border-radius 160ms ease, background-color 160ms ease' } as any) : {}) },
  tip: {
    position: 'absolute', left: 60, top: 10, paddingHorizontal: 11, paddingVertical: 7, borderRadius: 10,
    backgroundColor: S.card, borderWidth: 1, borderColor: S.borderLight, zIndex: 100,
    ...(Platform.OS === 'web' ? ({ boxShadow: '0 10px 24px rgba(0,0,0,0.32)', whiteSpace: 'nowrap' } as any) : {}),
  },
  tipText: { color: S.text, fontSize: 13.5, fontWeight: '600' },
}));
