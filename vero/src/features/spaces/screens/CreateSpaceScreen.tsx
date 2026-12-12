/**
 * Create a Space: template → privacy mode → name & color. Three quick steps.
 */
import React, { useState } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSpacesStore } from '../stores/useSpacesStore';
import { SPACE_ACCENTS, SPACE_TEMPLATES } from '../templates';
import type { SpaceMode } from '../models';
import { Backdrop, Button, Field, Hoverable, Ico, IconBtn, SpaceIcon, StatusPill, Toasts, glass, spacesStyles, useS } from '../components/ui';

export function CreateSpaceScreen() {
  const S = useS();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const run = useSpacesStore((s) => s.run);
  const openSpace = useSpacesStore((s) => s.openSpace);
  const me = useSpacesStore((s) => s.me);
  const [step, setStep] = useState(0);
  const [template, setTemplate] = useState('friends');
  const [mode, setMode] = useState<SpaceMode>('private');
  const [name, setName] = useState(me ? `${me.displayName.split(' ')[0]}'s Space` : 'My Space');
  const [accent, setAccent] = useState(SPACE_ACCENTS[0]);
  const [busy, setBusy] = useState(false);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/spaces' as any));

  const create = async () => {
    setBusy(true);
    const s = await run((b) => b.createSpace({ name, mode, templateId: template, accent }), 'Space created 🎉');
    if (s) await useSpacesStore.getState().applyDefaultNotify(s.id);
    setBusy(false);
    if (s) {
      await openSpace(s.id);
      router.replace('/(tabs)/spaces' as any);
    }
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <Backdrop intensity={1.4} />
      <View style={styles.top}>
        {step > 0 ? <IconBtn name="arrow-back" label="Back" onPress={() => setStep(step - 1)} color={S.text} /> : <View style={{ width: 36 }} />}
        <View style={styles.dots}>{[0, 1, 2].map((i) => <View key={i} style={[styles.dot, i <= step && styles.dotOn]} />)}</View>
        <IconBtn name="close" label="Close" onPress={close} color={S.text} />
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {step === 0 && (
          <>
            <View style={styles.brandIcon}><Ico name="planet" size={30} color={S.accentLight} /></View>
            <Text style={styles.h1}>Create Your Space</Text>
            <Text style={styles.sub}>Your Space is where you and your people hang out. Start from a template — you can change everything later.</Text>
            <View style={styles.grid}>
              {SPACE_TEMPLATES.map((t) => (
                <Hoverable key={t.id} onPress={() => { setTemplate(t.id); setMode(t.defaultMode); setStep(1); }} style={[styles.tpl, template === t.id && styles.tplOn]} hoverStyle={{ borderColor: S.activeBorder }} accessibilityLabel={t.name}>
                  <Text style={styles.tplEmoji}>{t.emoji}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.tplName}>{t.name}</Text>
                    <Text style={styles.tplDesc}>{t.description}</Text>
                  </View>
                  <Ico name="chevron-forward" size={18} color={S.text3} />
                </Hoverable>
              ))}
            </View>
            <View style={styles.joinCard}>
              <Text style={styles.tplName}>Have an invite already?</Text>
              <Button title="Join a Space" kind="secondary" onPress={() => router.replace('/space/discover' as any)} />
            </View>
          </>
        )}
        {step === 1 && (
          <>
            <Text style={styles.h1}>Who is it for?</Text>
            <Text style={styles.sub}>This decides how messages are protected. Choose carefully — a private Space can become a community later, but not the other way round.</Text>
            {([
              { m: 'private' as const, icon: 'lock-closed' as const, color: S.success, t: 'Private — for me and my friends', d: 'Invite-only. Messages and voice are end-to-end encrypted: not even Vero can read them. Up to 1,000 members.' },
              { m: 'community' as const, icon: 'globe-outline' as const, color: S.accentLight, t: 'Community — for a club or audience', d: 'Can be listed in Discover. Enables server-side search, Guardian auto-moderation and full history. Not end-to-end encrypted.' },
            ]).map((o) => (
              <Hoverable key={o.m} onPress={() => setMode(o.m)} style={[styles.mode, mode === o.m && [{ borderColor: o.color, backgroundColor: o.color + '14' }, glass.glow(o.color, 14, 0.25)]]} accessibilityLabel={o.t}>
                <View style={[styles.modeIcon, { backgroundColor: o.color + '22' }]}>
                  <Ico name={o.icon} size={24} color={o.color} />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.tplName}>{o.t}</Text>
                  <Text style={styles.tplDesc}>{o.d}</Text>
                </View>
                <Ico name={mode === o.m ? 'radio-button-on' : 'radio-button-off'} size={22} color={mode === o.m ? o.color : S.text3} />
              </Hoverable>
            ))}
            <Button title="Next" onPress={() => setStep(2)} style={{ marginTop: 8 }} />
          </>
        )}
        {step === 2 && (
          <>
            <Text style={styles.h1}>Customize Your Space</Text>
            <Text style={styles.sub}>Give it a name and a color. You can add an icon in settings.</Text>
            <View style={{ alignItems: 'center', marginVertical: 8 }}>
              <SpaceIcon name={name || '?'} accent={accent} size={88} active />
            </View>
            <View style={styles.colors}>
              {SPACE_ACCENTS.map((c) => (
                <Hoverable key={c} onPress={() => setAccent(c)} style={[styles.color, { backgroundColor: c }, accent === c && styles.colorOn]} accessibilityLabel={`Color ${c}`}>
                  {accent === c ? <Ico name="checkmark" size={18} color={S.onDanger} /> : null}
                </Hoverable>
              ))}
            </View>
            <Field label="Space name" value={name} onChangeText={setName} maxLength={100} autoFocus={Platform.OS === 'web'} onSubmitEditing={create} />
            <Text style={styles.small}>By creating a Space you agree to Vero’s Community Guidelines.</Text>
            <Button title="Create Space" onPress={create} loading={busy} disabled={name.trim().length < 2} />
          </>
        )}
      </ScrollView>
      <Toasts />
    </View>
  );
}

const useStyles = spacesStyles((S) => ({
  root: { flex: 1, backgroundColor: S.bg2 },
  brandIcon: { alignSelf: 'center', width: 68, height: 68, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: S.active, borderWidth: 1, borderColor: S.activeBorder, ...(glass.glow(S.accent, 22, 0.35) as any) },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, height: 52 },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 24, height: 4, borderRadius: 2, backgroundColor: S.border },
  dotOn: { backgroundColor: S.accent, ...(glass.glow(S.accent, 6, 0.8) as any) },
  body: { padding: 20, gap: 14, maxWidth: 560, width: '100%', alignSelf: 'center', paddingBottom: 40 },
  h1: { color: S.text, fontSize: 26, fontWeight: '800', textAlign: 'center', letterSpacing: 0.3 },
  sub: { color: S.text2, fontSize: 14.5, textAlign: 'center', lineHeight: 21 },
  grid: { gap: 10, marginTop: 6 },
  tpl: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 15, borderRadius: 18, backgroundColor: S.card, borderWidth: 1, borderColor: S.border },
  tplOn: { borderColor: S.activeBorder },
  tplEmoji: { fontSize: 30 },
  tplName: { color: S.text, fontSize: 16, fontWeight: '800' },
  tplDesc: { color: S.text2, fontSize: 13, lineHeight: 18 },
  joinCard: { alignItems: 'center', gap: 10, padding: 18, borderRadius: 18, backgroundColor: S.card, borderWidth: 1, borderColor: S.activeBorder, marginTop: 8 },
  mode: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20, backgroundColor: S.card, borderWidth: 1.5, borderColor: S.border },
  modeIcon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
  colors: { flexDirection: 'row', justifyContent: 'center', gap: 10, flexWrap: 'wrap' },
  color: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: S.borderLight },
  colorOn: { borderWidth: 2.5, borderColor: S.text },
  small: { color: S.text3, fontSize: 12, textAlign: 'center' },
}));
