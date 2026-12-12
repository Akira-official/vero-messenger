import React from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import * as Updates from 'expo-updates';
import { makeStyles, useTheme } from '../../src/shared/theme/ThemeProvider';
import { useT } from '../../src/shared/i18n';
import { Toggle } from '../../src/shared/ui';
import { checkNow, download, installUpdate, setAutoDownload, useUpdateStore } from '../../src/features/updates/updateStore';
import { installedVersion, RELEASES_URL } from '../../src/features/updates/UpdateService';

const mb = (bytes: number | null) => (bytes ? `${Math.max(1, Math.round(bytes / 1048576))} MB` : '');

export default function UpdatesScreen() {
  const t = useT();
  const theme = useTheme();
  const s = useStyles();
  const { phase, version, notes, size, progress, error, autoDownload } = useUpdateStore();

  const status =
    phase === 'checking'
      ? t('updates.checking', { defaultValue: 'Checking…' })
      : phase === 'downloading'
        ? t('updates.downloadingBg', { version, pct: Math.round(progress * 100), defaultValue: 'Downloading Vero {{version}} in the background… {{pct}}%' })
        : phase === 'ready'
          ? t('updates.readyTitle', { version, defaultValue: 'Vero {{version}} is ready' })
          : phase === 'available' || phase === 'error'
            ? t('updates.available', { version, defaultValue: 'Vero {{version}} is available' })
            : phase === 'web'
              ? t('updates.reloadHint', { defaultValue: 'Reload to get the latest version.' })
              : t('updates.upToDate', { defaultValue: 'You have the latest version.' });

  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.c.bg }} contentContainerStyle={s.body}>
      <Stack.Screen options={{ title: t('updates.title', { defaultValue: 'App updates' }) }} />
      <Text style={[theme.type.caption, s.muted]}>{t('updates.installed', { version: installedVersion(), defaultValue: 'Installed version {{version}}' })}</Text>
      {Platform.OS === 'android' && Updates.isEnabled ? (
        <Text style={[theme.type.caption, s.muted]}>
          {Updates.isEmbeddedLaunch
            ? t('updates.otaEmbedded', { defaultValue: 'Running the code that came with this install.' })
            : t('updates.otaRunning', { id: (Updates.updateId ?? '').slice(0, 8), defaultValue: 'Running over-the-air update {{id}}.' })}
        </Text>
      ) : null}
      <Text style={[theme.type.body, s.text]}>{status}</Text>
      {phase === 'downloading' && (
        <View style={s.track}>
          <View style={[s.fill, { width: `${Math.round(progress * 100)}%` }]} />
        </View>
      )}
      {size && phase !== 'idle' && phase !== 'web' ? (
        <Text style={[theme.type.caption, s.muted]}>{t('updates.size', { size: mb(size), defaultValue: 'Download size {{size}} (made for your phone)' })}</Text>
      ) : null}
      {notes && phase !== 'idle' ? <Text style={[theme.type.caption, s.muted]}>{notes}</Text> : null}
      {error ? <Text style={[theme.type.caption, { color: theme.c.danger }]}>{error}</Text> : null}
      <View style={s.row}>
        <Pressable style={s.btn} onPress={() => void checkNow(true)} disabled={phase === 'checking' || phase === 'downloading'}>
          <Text style={[theme.type.caption, s.btnText]}>{t('updates.checkNow', { defaultValue: 'Check for updates' })}</Text>
        </Pressable>
        {(phase === 'ready' || phase === 'web') && (
          <Pressable style={s.btn} onPress={() => void installUpdate()}>
            <Text style={[theme.type.caption, s.btnText]}>
              {phase === 'web' ? t('updates.reload', { defaultValue: 'Reload' }) : t('updates.installNow', { defaultValue: 'Install now' })}
            </Text>
          </Pressable>
        )}
        {(phase === 'available' || phase === 'error') && (
          <Pressable style={s.btn} onPress={() => void download()}>
            <Text style={[theme.type.caption, s.btnText]}>{t('updates.downloadNow', { defaultValue: 'Download' })}</Text>
          </Pressable>
        )}
      </View>
      {Platform.OS === 'android' && (
        <Toggle
          label={t('updates.auto', { defaultValue: 'Download updates automatically' })}
          value={autoDownload}
          onValueChange={(v: boolean) => void setAutoDownload(v)}
        />
      )}
      {Platform.OS === 'ios' && <Text style={[theme.type.caption, s.muted]}>{t('updates.ios', { defaultValue: 'On iPhone, updates arrive through the App Store or TestFlight.' })}</Text>}
      <Pressable onPress={() => Linking.openURL(RELEASES_URL)}>
        <Text style={[theme.type.caption, { color: theme.c.accentText }]}>{t('updates.allReleases', { defaultValue: 'All downloads (Android, Windows, macOS, Linux, web)' })}</Text>
      </Pressable>
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  body: { padding: 16, gap: 12 },
  text: { color: c.text },
  muted: { color: c.muted },
  row: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  btn: { backgroundColor: c.accent, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 },
  btnText: { color: c.onAccent },
  track: { height: 6, borderRadius: 3, backgroundColor: c.raised, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: c.accent },
}));
