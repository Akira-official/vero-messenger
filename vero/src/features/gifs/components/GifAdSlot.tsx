/**
 * One KLIPY sponsored slot in the GIF picker.
 *
 * The ad is self-contained HTML from KLIPY. It runs isolated from the app:
 *   web          <iframe srcDoc sandbox> without allow-same-origin, so it can't read Vero's
 *                storage, cookies or keys; clicks open in a new browser tab.
 *   desktop      the same sandbox, but loading /ad-frame.html (the only page the app's strict
 *                security policy lets run third-party scripts); clicks open in the browser.
 *   Android/iOS  WebView in incognito mode with no bridge to the app; any navigation (a tap
 *                on the ad) is cancelled in place and opened in the system browser instead.
 * Nothing about the chat, the user or the account is ever passed to it.
 */

import React, { useRef } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { useT } from '../../../shared/i18n';
import { makeStyles } from '../../../shared/theme/ThemeProvider';
import type { GifAd } from '../GifService';

const NativeWebView: React.ComponentType<any> | null =
  Platform.OS === 'web' ? null : (require('react-native-webview').WebView as React.ComponentType<any>);

const isDesktop = Platform.OS === 'web' && typeof window !== 'undefined' && !!(window as any).veroDesktop?.isDesktop;

/** UTF-8 → base64url, for the desktop ad page's URL fragment (fragments never reach a server). */
function toFragment(html: string): string {
  const bytes = new TextEncoder().encode(html);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function openExternal(url: string) {
  if (/^https?:\/\//i.test(url)) void Linking.openURL(url).catch(() => undefined);
}

export function GifAdSlot({ ad, maxWidth }: { ad: GifAd; maxWidth: number }) {
  const s = useStyles();
  const t = useT();
  // After the first load, any top-level navigation is a tap on the ad.
  const loaded = useRef(false);
  // KLIPY allows shrinking an ad a little to fit; beyond that it isn't shown.
  const scale = Math.min(1, maxWidth / ad.width);
  if (scale < 0.9) return null;
  const width = Math.floor(ad.width * scale);
  const height = Math.floor(ad.height * scale);

  return (
    <View style={s.wrap} accessibilityLabel={t('gifs.adLabel')}>
      <Text style={s.label}>{t('gifs.sponsored')}</Text>
      <View style={[s.frame, { width, height }]}>
        {Platform.OS === 'web' ? (
          React.createElement('iframe', {
            title: t('gifs.adLabel'),
            ...(isDesktop ? { src: `/ad-frame.html#${toFragment(ad.html)}` } : { srcDoc: ad.html }),
            sandbox: 'allow-scripts allow-popups allow-popups-to-escape-sandbox',
            referrerPolicy: 'no-referrer',
            scrolling: 'no',
            width: ad.width,
            height: ad.height,
            style: { border: 0, display: 'block', transform: `scale(${scale})`, transformOrigin: 'top left' },
          })
        ) : NativeWebView ? (
          <NativeWebView
            source={{ html: ad.html, baseUrl: 'https://api.klipy.com/' }}
            style={{ width: ad.width, height: ad.height, backgroundColor: 'transparent', transform: [{ scale }] }}
            originWhitelist={['*']}
            incognito
            javaScriptEnabled
            scrollEnabled={false}
            setSupportMultipleWindows={false}
            allowFileAccess={false}
            allowsLinkPreview={false}
            mediaPlaybackRequiresUserAction
            onLoadEnd={() => {
              loaded.current = true;
            }}
            onShouldStartLoadWithRequest={(req: { url: string; isTopFrame?: boolean; navigationType?: string }) => {
              if ((!loaded.current && req.navigationType !== 'click') || req.isTopFrame === false) return true;
              openExternal(req.url);
              return false;
            }}
            onOpenWindow={(e: { nativeEvent: { targetUrl: string } }) => openExternal(e.nativeEvent.targetUrl)}
          />
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles((c, _t, f) => ({
  wrap: { alignItems: 'center', paddingVertical: 6, paddingHorizontal: 4 },
  label: { fontFamily: f.mono, fontSize: 9.5, letterSpacing: 0.6, color: c.faint, textTransform: 'uppercase', marginBottom: 4 },
  frame: { overflow: 'hidden', borderRadius: 12, backgroundColor: c.raised },
}));
