import React, { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { makeStyles, useTheme } from '../../shared/theme/ThemeProvider';
import { useT } from '../../shared/i18n';
import { Icon } from '../../shared/ui/Icon';
import { closePrompt, installUpdate, startUpdates, useUpdateStore } from './updateStore';

/**
 * Updates download quietly in the background (updateStore). Nothing shows while that happens.
 * When the update is ready: one popup. Closing it leaves a small pill at the top of the screen,
 * so installing later is always one tap away. On the web a new deploy shows only the pill.
 */
export function UpdateBanner() {
  const t = useT();
  const { c, type } = useTheme();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  const phase = useUpdateStore((st) => st.phase);
  const version = useUpdateStore((st) => st.version);
  const notes = useUpdateStore((st) => st.notes);
  const promptClosed = useUpdateStore((st) => st.promptClosed);
  const error = useUpdateStore((st) => st.error);

  useEffect(() => startUpdates(), []);

  const showPrompt = phase === 'ready' && !promptClosed;
  const showPill = (phase === 'ready' && promptClosed) || phase === 'web';

  return (
    <>
      {showPill && (
        <Animated.View entering={FadeInUp} exiting={FadeOut} style={[s.pillWrap, { top: insets.top + 6 }]} pointerEvents="box-none">
          <Pressable onPress={() => void installUpdate()} style={s.pill} accessibilityRole="button" hitSlop={6}>
            <Icon name={phase === 'web' ? 'refresh' : 'download'} size={14} color={c.onAccent} />
            <Text style={[type.caption, s.pillText]} numberOfLines={1}>
              {phase === 'web'
                ? t('updates.pillReload', { defaultValue: 'New version · Reload' })
                : t('updates.pillInstall', { version, defaultValue: 'Vero {{version}} ready · Install' })}
            </Text>
          </Pressable>
        </Animated.View>
      )}

      {showPrompt && (
        <Animated.View entering={FadeIn} exiting={FadeOut} style={s.backdrop}>
          <Pressable style={{ flex: 1 }} onPress={closePrompt} accessibilityLabel={t('updates.later', { defaultValue: 'Later' })} />
          <Animated.View entering={FadeInDown} style={[s.card, { marginBottom: insets.bottom + 16 }]} accessibilityRole="alert">
            <View style={s.badge}>
              <Icon name="checkCircle" size={26} color={c.accentText} />
            </View>
            <Text style={[type.title, s.title]}>{t('updates.readyTitle', { version, defaultValue: 'Vero {{version}} is ready' })}</Text>
            <Text style={[type.body, s.sub]}>
              {t('updates.readyBody', { defaultValue: 'It downloaded in the background. Install now — it takes a few seconds and your chats stay as they are.' })}
            </Text>
            {notes ? (
              <Text style={[type.caption, s.notes]} numberOfLines={6}>
                {notes}
              </Text>
            ) : null}
            {error ? <Text style={[type.caption, { color: c.danger }]}>{error}</Text> : null}
            <Pressable onPress={() => void installUpdate()} style={s.primary} accessibilityRole="button">
              <Text style={[type.body, s.primaryText]}>{t('updates.installNow', { defaultValue: 'Install now' })}</Text>
            </Pressable>
            <Pressable onPress={closePrompt} style={s.secondary} accessibilityRole="button">
              <Text style={[type.body, s.secondaryText]}>{t('updates.laterTop', { defaultValue: 'Later (it stays at the top)' })}</Text>
            </Pressable>
          </Animated.View>
        </Animated.View>
      )}
    </>
  );
}

const useStyles = makeStyles((c, _t, f) => ({
  pillWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 50 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.accent, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, maxWidth: 300, shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 10, shadowOffset: { width: 0, height: 3 }, elevation: 8 },
  pillText: { color: c.onAccent, fontFamily: f.semibold },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(8,10,9,0.55)', justifyContent: 'flex-end', zIndex: 60 },
  card: { marginHorizontal: 14, maxWidth: 480, width: '92%', alignSelf: 'center', backgroundColor: c.raised, borderRadius: 24, padding: 20, gap: 10, borderWidth: 1, borderColor: c.accentLine },
  badge: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentTint },
  title: { color: c.text },
  sub: { color: c.muted },
  notes: { color: c.faint },
  primary: { marginTop: 6, backgroundColor: c.accent, borderRadius: 999, paddingVertical: 13, alignItems: 'center' },
  primaryText: { color: c.onAccent, fontFamily: f.semibold },
  secondary: { paddingVertical: 10, alignItems: 'center' },
  secondaryText: { color: c.muted },
}));
