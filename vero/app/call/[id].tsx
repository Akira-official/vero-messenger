import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StatusBar, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, FadeInUp, FadeOut, ZoomIn, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { callService, ActiveCall, callMediaUnavailableReason } from '../../src/features/calls/CallService';
import { CallButton, CallControls } from '../../src/features/calls/components/CallControls';
import { CallStage, callHasStage } from '../../src/features/calls/components/CallStage';
import { callStatusText } from '../../src/features/calls/components/callText';
import { makeStyles, useTheme } from '../../src/shared/theme/ThemeProvider';
import { useT } from '../../src/shared/i18n';
import { Avatar, Grain, Icon, Pressy, Ripple, useLayout } from '../../src/shared/ui';

// The call screen stays dark in both themes: it's an immersive surface, like the camera.
// Layout follows WhatsApp: video full-screen, name + timer on top, one floating
// row of round controls at the bottom; tap the video to hide / show them.

function Level({ delay }: { delay: number }) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withDelay(delay, withRepeat(withSequence(withTiming(1, { duration: 420 }), withTiming(0, { duration: 420 })), -1));
  }, []);
  const a = useAnimatedStyle(() => ({ height: 4 + v.value * 10 }));
  return <Animated.View style={[{ width: 4, borderRadius: 2, backgroundColor: '#86C09F' }, a]} />;
}

const HIDE_AFTER_MS = 5000;

export default function CallScreen() {
  const insets = useSafeAreaInsets();
  const { isWide } = useLayout();
  const { c, type } = useTheme();
  const s = useStyles();
  const t = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [call, setCall] = useState<ActiveCall | null>(callService.getActiveCall());
  const [chrome, setChrome] = useState(true);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let left = false;
    const leave = () => {
      if (left) return;
      left = true;
      const failed = callService.getActiveCall()?.status === 'failed';
      setTimeout(() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/calls')), failed ? 2500 : 1200);
    };
    const unsub = callService.subscribe((current) => {
      setCall(current);
      if (!current || current.id !== id || ['ended', 'rejected', 'missed', 'failed'].includes(current.status)) leave();
    });
    return () => unsub();
  }, [id]);

  const group = call?.kind === 'group';
  const name = call?.peerName || t('call.contact');
  const ringingIn = call?.status === 'ringing' && !call?.isInitiator;
  const connected = call?.status === 'connected';
  const status =
    group && call?.status === 'ringing' && !call.isInitiator
      ? t('call.groupRinging', { name: call.inviterName ?? t('common.someone') })
      : callStatusText(t, call);
  const stage = callHasStage(call);
  const mediaNote = callMediaUnavailableReason();
  const avatarSize = isWide ? 168 : 132;

  // Video: controls fade away after a few seconds; any tap brings them back.
  const autoHide = stage && connected && !ringingIn;
  const poke = () => {
    setChrome(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (autoHide) hideTimer.current = setTimeout(() => setChrome(false), HIDE_AFTER_MS);
  };
  useEffect(() => {
    poke();
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    };
  }, [autoHide]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/chats'));
  const showChrome = chrome || !autoHide;

  const header = (
    <View style={[s.top, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
      <Pressy onPress={back} style={s.roundIcon} accessibilityLabel={t('call.minimise')}>
        <Icon name={isWide ? 'back' : 'down'} size={20} color={c.onStage} />
      </Pressy>
      <View style={s.titleBlock} pointerEvents="none">
        <Text style={s.title} numberOfLines={1}>
          {group ? call?.groupName || name : name}
        </Text>
        <View style={s.encRow}>
          <Icon name="lock" size={11} color={c.onStageMuted} />
          <Text style={s.encText} numberOfLines={1}>
            {connected ? status : t('call.encrypted')}
          </Text>
        </View>
      </View>
      <View style={{ width: 44 }} />
    </View>
  );

  const dock = (
    <View style={[s.dockWrap, { paddingBottom: insets.bottom + (isWide ? 24 : 18) }]} pointerEvents="box-none">
      {ringingIn ? (
        <View style={s.incoming}>
          <CallButton icon="phone" label={t('call.decline')} big danger onPress={() => void callService.rejectCall()} />
          <View style={s.acceptWrap}>
            <Pressy onPress={() => void callService.acceptCall()} scaleTo={0.88} style={s.accept} accessibilityLabel={group ? t('call.join') : t('call.accept')}>
              <Icon name={call?.callType === 'video' ? 'video' : 'phone'} size={30} color="#FFFFFF" />
            </Pressy>
            <Text style={s.acceptLabel}>{group ? t('call.join') : t('call.accept')}</Text>
          </View>
        </View>
      ) : (
        <View style={{ alignItems: 'center', gap: 12, width: '100%' }}>
          {!!mediaNote && (
            <View style={s.note}>
              <Icon name="info" size={15} color={c.onStageMuted} />
              <Text style={s.noteText}>{mediaNote}</Text>
            </View>
          )}
          {call && <CallControls call={call} />}
        </View>
      )}
    </View>
  );

  if (stage && call) {
    return (
      <View style={s.root}>
        <StatusBar barStyle="light-content" />
        <Pressable style={StyleSheet.absoluteFill} onPress={poke} accessible={false}>
          <CallStage call={call} pipTop={insets.top + 76} />
        </Pressable>
        {showChrome && (
          <>
            <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(220)} style={s.shadeTop} pointerEvents="none" />
            <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(220)} style={s.shadeBottom} pointerEvents="none" />
            <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(220)} style={s.overlayTop} pointerEvents="box-none">
              {header}
            </Animated.View>
            <Animated.View entering={FadeInUp.duration(220)} exiting={FadeOut.duration(220)} style={s.overlayBottom} pointerEvents="box-none">
              {dock}
            </Animated.View>
          </>
        )}
      </View>
    );
  }

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />
      <Grain tone="light" opacity={0.08} />
      {header}
      <View style={s.center}>
        <Animated.View entering={ZoomIn.duration(200)}>
          <Ripple size={avatarSize} duration={2600}>
            <Avatar name={name} size={avatarSize} square={group} icon={group ? 'users' : undefined} />
          </Ripple>
        </Animated.View>
        <Animated.View entering={FadeInDown.delay(100)} style={{ alignItems: 'center', gap: 10 }}>
          <Text style={[type.hero, s.name, { fontSize: isWide ? 40 : 32 }]} numberOfLines={2}>
            {name}
          </Text>
          <View style={s.statusRow} accessibilityLiveRegion="polite">
            {connected && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, height: 14 }}>
                <Level delay={0} />
                <Level delay={150} />
                <Level delay={300} />
              </View>
            )}
            <Animated.Text key={connected ? 'clock' : status} entering={FadeIn} style={s.status}>
              {status}
            </Animated.Text>
          </View>
          {call?.callType === 'video' && !connected && (
            <View style={s.badge}>
              <Icon name="video" size={14} color={c.onStageMuted} />
              <Text style={s.sub}>{t('call.videoCall')}</Text>
            </View>
          )}
          {call?.local.micMuted && connected && (
            <Animated.Text entering={FadeIn} style={[s.sub, { color: '#E7BD72' }]}>
              {t('call.muted')}
            </Animated.Text>
          )}
        </Animated.View>
      </View>
      <Animated.View entering={FadeInUp.delay(200).duration(200)}>{dock}</Animated.View>
    </View>
  );
}

const useStyles = makeStyles((c, t, f) => ({
  root: { flex: 1, backgroundColor: c.stage },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, gap: 10 },
  roundIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(12,14,13,0.45)' },
  titleBlock: { flex: 1, alignItems: 'center', gap: 3 },
  title: { fontFamily: f.semibold, fontSize: 18, color: c.onStage, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 6 },
  encRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  encText: { fontFamily: f.script === 'latin' ? f.mono : f.medium, fontSize: 12.5, color: c.onStageMuted, textShadowColor: 'rgba(0,0,0,0.5)', textShadowRadius: 6 },
  overlayTop: { position: 'absolute', top: 0, left: 0, right: 0 },
  overlayBottom: { position: 'absolute', bottom: 0, left: 0, right: 0 },
  shadeTop: { position: 'absolute', top: 0, left: 0, right: 0, height: 140, backgroundColor: 'rgba(0,0,0,0.28)' },
  shadeBottom: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 160, backgroundColor: 'rgba(0,0,0,0.22)' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 28, paddingHorizontal: 24 },
  name: { color: c.onStage, textAlign: 'center' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  status: { fontFamily: f.script === 'latin' ? f.mono : f.medium, fontSize: 17, color: c.onStageMuted },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sub: { fontFamily: f.medium, fontSize: 13, color: c.onStageMuted },
  dockWrap: { paddingHorizontal: 12, alignItems: 'center' },
  incoming: { flexDirection: 'row', justifyContent: 'space-around', width: '100%', maxWidth: 420, paddingBottom: 8 },
  acceptWrap: { alignItems: 'center', gap: 8 },
  accept: { width: 68, height: 68, borderRadius: 34, backgroundColor: '#25A55F', alignItems: 'center', justifyContent: 'center' },
  acceptLabel: { fontFamily: f.medium, fontSize: 12, color: c.onStageMuted },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, maxWidth: 520 },
  noteText: { fontFamily: f.body, fontSize: 13, color: c.onStageMuted, textAlign: 'center', flexShrink: 1 },
}));
