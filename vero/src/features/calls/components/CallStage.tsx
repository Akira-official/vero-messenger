/**
 * The video area of the call screen: the participant grid for group calls,
 * or, for 1:1 video calls, WhatsApp-style full-screen video with the other
 * picture in a small rounded window (tap it to swap the two). A shared screen
 * is shown uncropped.
 */

import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ActiveCall } from '../CallService';
import { CallVideoView } from './CallVideoView';
import { videoTrackKey } from './callVideoTypes';
import { GroupCallGrid } from './GroupCallGrid';
import { ParticipantTile } from './ParticipantTile';

const LIVE = ['calling', 'connecting', 'connected', 'reconnecting'];

/** Whether the call screen should show the stage instead of the avatar view. */
export function callHasStage(call: ActiveCall | null): boolean {
  if (!call || !LIVE.includes(call.status)) return false;
  if (call.kind === 'group') return call.status !== 'calling';
  const remote = call.participants[0];
  return call.local.cameraOn || call.local.screenSharing || !!remote?.videoEnabled || !!remote?.screenSharing;
}

export function CallStage({ call, pipTop = 12, pipBottom }: { call: ActiveCall; pipTop?: number; pipBottom?: number }) {
  const [swapped, setSwapped] = useState(false);

  if (call.kind === 'group') {
    return (
      <View style={[styles.fill, { paddingTop: pipTop, paddingBottom: pipBottom }]}>
        <GroupCallGrid call={call} />
      </View>
    );
  }

  const remote = call.participants[0] ?? null;
  const remoteHasVideo = !!remote && remote.videoEnabled && !!videoTrackKey(remote.stream) && remote.connection === 'connected';
  const localPreview = call.local.cameraOn && !call.local.screenSharing && !!videoTrackKey(call.local.stream);
  const mirror = call.local.facing === 'user';

  const remoteView = (style: any, zOrder?: number) =>
    remoteHasVideo ? (
      <CallVideoView stream={remote!.stream} objectFit={remote!.screenSharing ? 'contain' : 'cover'} style={style} zOrder={zOrder} />
    ) : remote ? (
      <ParticipantTile name={remote.name} stream={null} videoEnabled={false} audioMuted={remote.audioMuted} connection={remote.connection} style={style} />
    ) : null;
  const localView = (style: any, zOrder?: number) => <CallVideoView stream={call.local.stream} mirror={mirror} style={style} zOrder={zOrder} />;

  // Ringing a video call: yourself full-size until they answer.
  if (!remote) return <View style={styles.fill}>{localPreview ? localView(StyleSheet.absoluteFill) : null}</View>;

  const canSwap = localPreview;
  const big = swapped && canSwap ? localView(StyleSheet.absoluteFill) : remoteView(StyleSheet.absoluteFill);
  const small = canSwap ? (swapped ? remoteView(StyleSheet.absoluteFill, 1) : localView(StyleSheet.absoluteFill, 1)) : null;

  return (
    <View style={styles.fill}>
      {big}
      {small && (
        <Pressable onPress={() => setSwapped((v) => !v)} style={[styles.pip, { top: pipTop }]} accessibilityRole="button" accessibilityLabel="Swap videos">
          {small}
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#070808' },
  pip: {
    position: 'absolute',
    right: 14,
    width: 108,
    height: 156,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(237,231,217,0.35)',
    backgroundColor: '#0C0E0D',
  },
});
