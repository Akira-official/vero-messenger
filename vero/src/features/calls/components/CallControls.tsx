/**
 * In-call controls, each wired to the real media (CallService -> LocalMedia):
 * flip camera, camera on/off, mute, speaker (phones: loudspeaker/earpiece;
 * browsers: call sound on/off), screen share, hang up. WhatsApp-style: one
 * row of round buttons on a floating bar, drawn for the dark call stage.
 */

import React from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { makeStyles, useTheme } from '../../../shared/theme/ThemeProvider';
import { useT } from '../../../shared/i18n';
import { Icon, IconName, Pressy } from '../../../shared/ui';
import { callService, type ActiveCall } from '../CallService';
import { IosScreenSharePicker } from './IosScreenSharePicker';

export function CallButton({
  icon,
  label,
  active,
  disabled,
  danger,
  big,
  showLabel = true,
  onPress,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  big?: boolean;
  showLabel?: boolean;
  onPress: () => void;
}) {
  const { c } = useTheme();
  const s = useStyles();
  const size = big ? 68 : 54;
  return (
    <View style={s.item}>
      <Pressy
        onPress={onPress}
        disabled={disabled}
        scaleTo={0.88}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: !!active, disabled: !!disabled }}
        hoverStyle={!active && !danger ? { backgroundColor: 'rgba(237,231,217,0.22)' } : undefined}
        style={[
          s.btn,
          { width: size, height: size, borderRadius: size / 2 },
          active && { backgroundColor: c.onStage },
          danger && { backgroundColor: '#E5483B' },
          disabled && { opacity: 0.35 },
        ]}
      >
        <Icon
          name={icon}
          size={big ? 30 : 24}
          color={active ? '#0C0E0D' : danger ? '#FFFFFF' : c.onStage}
          style={icon === 'phone' && danger ? { transform: [{ rotate: '135deg' }] } : undefined}
        />
      </Pressy>
      {showLabel && (
        <Text style={s.label} numberOfLines={1}>
          {label}
        </Text>
      )}
    </View>
  );
}

export function CallControls({ call }: { call: ActiveCall }) {
  const s = useStyles();
  const t = useT();
  const { local } = call;
  const live = ['calling', 'connecting', 'connected', 'reconnecting'].includes(call.status);
  const endLabel = call.kind === 'group' ? t('call.leave') : t('call.end');
  const end = () => void callService.endCall();
  const speakerMode = local.speakerToggleSupported ? 'route' : local.outputMuteSupported ? 'mute' : null;

  return (
    <View style={s.container}>
      <IosScreenSharePicker />
      {!!call.notice && (
        <Animated.Text entering={FadeIn} style={s.notice}>
          {call.notice}
        </Animated.Text>
      )}
      <View style={s.bar}>
        {live && local.cameraOn && <CallButton icon="cameraFlip" label={t('call.flip')} showLabel={false} onPress={() => void callService.flipCamera()} />}
        {live && (
          <CallButton
            icon={local.cameraOn ? 'video' : 'videoOff'}
            label={local.cameraOn ? t('call.cameraOff') : t('call.cameraOn')}
            showLabel={false}
            active={!local.cameraOn}
            onPress={() => void callService.toggleCamera()}
          />
        )}
        {live && (
          <CallButton icon={local.micMuted ? 'micOff' : 'mic'} label={local.micMuted ? t('call.unmute') : t('call.mute')} showLabel={false} active={local.micMuted} onPress={() => callService.toggleMute()} />
        )}
        {live && speakerMode === 'route' && (
          <CallButton icon="speaker" label={local.speakerOn ? t('call.speakerOff') : t('call.speakerOn')} showLabel={false} active={local.speakerOn} onPress={() => callService.toggleSpeaker()} />
        )}
        {live && speakerMode === 'mute' && (
          <CallButton
            icon={local.outputMuted ? 'speakerOff' : 'speaker'}
            label={local.outputMuted ? t('call.soundOn') : t('call.soundOff')}
            showLabel={false}
            active={local.outputMuted}
            onPress={() => callService.toggleSpeaker()}
          />
        )}
        {live && local.canScreenShare && (
          <CallButton
            icon="screen"
            label={local.screenSharing ? t('call.stopSharing') : t('call.shareScreen')}
            showLabel={false}
            active={local.screenSharing}
            onPress={() => void callService.toggleScreenShare()}
          />
        )}
        <CallButton icon="phone" label={endLabel} danger showLabel={false} onPress={end} />
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, t, f) => ({
  container: { gap: 12, alignItems: 'center', width: '100%' },
  notice: { fontFamily: f.medium, color: '#E7BD72', fontSize: 13, textAlign: 'center', paddingHorizontal: 16 },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 40,
    backgroundColor: 'rgba(18,22,20,0.82)',
    borderWidth: 1,
    borderColor: 'rgba(237,231,217,0.1)',
    maxWidth: '100%',
    flexWrap: 'wrap',
  },
  item: { alignItems: 'center', gap: 8 },
  btn: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(237,231,217,0.12)' },
  label: { fontFamily: f.medium, fontSize: 12, color: c.onStageMuted, maxWidth: 84, textAlign: 'center' },
}));
