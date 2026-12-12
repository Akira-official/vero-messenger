/** Renders a GIF / sticker message in a Space (loaded through Vero's privacy proxy). */
import React, { memo, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useVideoPlayer, VideoView } from 'expo-video';
import { BUNDLED_STICKER_ASSETS } from '../../stickers/bundledAssets';
import { Ico, spacesStyles, useS } from '../components/ui';
import { useSpacesPrefs } from '../stores/useSpacesPrefs';
import type { SpaceMedia } from './spaceMedia';
import { useSignedMedia } from './spaceMedia';

const isMp4 = (url: string) => /\.mp4(\?|$)/i.test(url);

export function fitBox(w: number, h: number, maxW: number, maxH: number) {
  const r = Math.min(maxW / (w || 1), maxH / (h || 1), 1.6);
  return { width: Math.max(60, Math.round((w || 1) * r)), height: Math.max(60, Math.round((h || 1) * r)) };
}

export function LoopVideo({ uri, width, height, paused }: { uri: string; width: number; height: number; paused: boolean }) {
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    if (!paused) p.play();
  });
  React.useEffect(() => {
    if (paused) player.pause();
    else player.play();
  }, [paused, player]);
  return <VideoView player={player} style={{ width, height }} nativeControls={false} contentFit="cover" pointerEvents="none" />;
}

export const SpaceMediaView = memo(function SpaceMediaView({ media, maxWidth = 320 }: { media: SpaceMedia; maxWidth?: number }) {
  const S = useS();
  const styles = useStyles();
  const reduceMotion = useSpacesPrefs((p) => p.reduceMotion);
  const [hover, setHover] = useState(false);
  const remoteUrl = media.kind === 'vero-sticker' ? null : media.url;
  const uri = useSignedMedia(remoteUrl);
  const paused = reduceMotion && !hover;
  const hoverProps = Platform.OS === 'web' ? ({ onMouseEnter: () => setHover(true), onMouseLeave: () => setHover(false) } as any) : {};

  if (media.kind === 'vero-sticker') {
    const src = BUNDLED_STICKER_ASSETS[`${media.pack}/${media.id}`];
    if (!src) return <Text style={styles.missing}>Sticker</Text>;
    return <Image source={src} style={styles.sticker} contentFit="contain" autoplay={!paused} accessibilityLabel="Sticker" {...hoverProps} />;
  }

  const sticker = media.kind === 'sticker';
  const box = sticker ? { width: 160, height: 160 } : fitBox(media.width, media.height, Math.min(maxWidth, 360), 300);

  if (uri === null) {
    return (
      <View style={styles.unavailable}>
        <Ico name="image-outline" size={16} color={S.text3} />
        <Text style={styles.missing}>{sticker ? 'Sticker' : 'GIF'} unavailable</Text>
      </View>
    );
  }
  return (
    <View style={[box, !sticker && styles.gifFrame]} accessibilityLabel={sticker ? 'Sticker' : 'GIF'} {...hoverProps}>
      {uri === undefined ? (
        <View style={[box, styles.skeleton, sticker && { backgroundColor: 'transparent' }]} />
      ) : isMp4(media.url) ? (
        <LoopVideo uri={uri} width={box.width} height={box.height} paused={paused} />
      ) : (
        <Image source={{ uri }} style={box} contentFit={sticker ? 'contain' : 'cover'} autoplay={!paused} transition={120} />
      )}
      {!sticker && uri && paused ? (
        <View style={styles.gifBadge} pointerEvents="none">
          <Text style={styles.gifBadgeText}>GIF</Text>
        </View>
      ) : null}
    </View>
  );
});

const useStyles = spacesStyles((S) => ({
  sticker: { width: 160, height: 160 },
  gifFrame: { borderRadius: 10, overflow: 'hidden', backgroundColor: S.bg3 },
  skeleton: { backgroundColor: S.bg3, borderRadius: 10 },
  unavailable: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: S.border, alignSelf: 'flex-start' },
  missing: { color: S.text3, fontSize: 13 },
  gifBadge: { position: 'absolute', left: 8, bottom: 8, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  gifBadgeText: { color: '#fff', fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
}));
