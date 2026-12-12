/**
 * Spaces UI kit, built on Vero's "Ink & Brass" design system.
 *  - Colors come from the active palette (dark/light) via useS() / spacesStyles().
 *  - Fonts follow the active script (Geist / Bricolage / Noto) automatically.
 *  - One brass accent, pine for "mine", film grain — no neon, no glows.
 */
import React, { ReactNode, useMemo } from 'react';
import {
  ActivityIndicator, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleProp,
  StyleSheet, Switch, Text, TextInput, TextInputProps, TextStyle, View, ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { FontSet, Palette } from '../../../shared/theme/theme';
import { initialsOf, toneFor } from '../../../shared/theme/theme';
import { makeStyles, useTheme } from '../../../shared/theme/ThemeProvider';
import { Icon, IconName } from '../../../shared/ui/Icon';
import { Grain } from '../../../shared/ui/Brand';
import { useLayout as useVeroLayout } from '../../../shared/ui/primitives';
import { useSpacesStore } from '../stores/useSpacesStore';

// ── Tokens ──────────────────────────────────────────────────────────────────

export interface SpaceTokens {
  bg0: string; bg1: string; bg2: string; bg3: string; card: string; card2: string; header: string;
  hover: string; active: string; activeBorder: string;
  accent: string; accentLight: string; accentDark: string; onAccent: string; glow: string;
  violet: string; violetLight: string; mine: string; onMine: string;
  text: string; text2: string; text3: string; border: string; borderLight: string;
  danger: string; dangerFill: string; onDanger: string; dangerTint: string;
  success: string; successLight: string; successTint: string; successLine: string;
  warning: string; mention: string; mentionBar: string; overlay: string;
  stage: string; onStage: string; field: string;
  font: FontSet; isDark: boolean;
}

export function tokens(c: Palette, f: FontSet): SpaceTokens {
  const dark = c.name === 'dark';
  return {
    bg0: dark ? c.black : c.field, // server rail
    bg1: c.panel, // sidebars
    bg2: c.bg, // canvas
    bg3: c.raised, // inputs, chips
    card: c.raised,
    card2: c.panel,
    header: c.panel,
    hover: c.tint,
    active: c.accentTint,
    activeBorder: c.accentLine,
    accent: c.accent,
    accentLight: c.accentText,
    accentDark: c.accentHover,
    onAccent: c.onAccent,
    glow: c.accentTint2,
    violet: c.mine,
    violetLight: c.successInk,
    mine: c.mine,
    onMine: c.onMine,
    text: c.text,
    text2: c.muted,
    text3: c.faint,
    border: c.line,
    borderLight: c.line2,
    danger: c.danger,
    dangerFill: c.dangerFill,
    onDanger: c.onDanger,
    dangerTint: c.dangerTint,
    success: c.success,
    successLight: c.successInk,
    successTint: c.successTint,
    successLine: c.successLine,
    warning: c.accentText,
    mention: c.accentTint,
    mentionBar: c.accent,
    overlay: c.overlay,
    stage: c.stage,
    onStage: c.onStage,
    field: c.field,
    font: f,
    isDark: dark,
  };
}

/** Current Spaces tokens (re-renders on theme / language change). */
export function useS(): SpaceTokens {
  const { c, f, key } = useTheme();
  return useMemo(() => tokens(c, f), [key]);
}

/** Map fontWeight → the matching font family for the active script (keeps brand type everywhere). */
function applyFonts<T extends Record<string, any>>(styles: T, f: FontSet): T {
  for (const k of Object.keys(styles)) {
    const st = styles[k];
    if (!st || typeof st !== 'object' || st.fontFamily) continue;
    if (st.fontSize === undefined && st.fontWeight === undefined) continue;
    const w = String(st.fontWeight ?? '400');
    const big = (st.fontSize ?? 0) >= 19;
    st.fontFamily =
      w === '900' || w === '800' || w === '700' ? (big ? f.display : f.bold)
        : w === '600' ? f.semibold
          : w === '500' ? f.medium
            : f.body;
    delete st.fontWeight;
    if (f.script !== 'latin') delete st.letterSpacing;
  }
  return styles;
}

/** Theme-aware StyleSheet for Spaces: `const useStyles = spacesStyles((S) => ({...}))`. */
export function spacesStyles<T extends StyleSheet.NamedStyles<T>>(build: (S: SpaceTokens) => T) {
  return makeStyles((c, _t, f) => applyFonts(build(tokens(c, f)) as any, f) as T);
}

/** Inline text font for a weight (for styles written in JSX). */
export function fontFor(S: SpaceTokens, weight: '400' | '500' | '600' | '700' | '800' = '400'): TextStyle {
  const f = S.font;
  return { fontFamily: weight === '800' || weight === '700' ? f.bold : weight === '600' ? f.semibold : weight === '500' ? f.medium : f.body };
}

/** Surface recipes. Vero has no neon: "glow" is a no-op kept for API compatibility. */
export const glass = {
  glow: (_color?: string, _radius?: number, _opacity?: number): ViewStyle => ({}),
  lift: (Platform.OS === 'web'
    ? { boxShadow: '0 12px 32px rgba(0,0,0,0.28)' }
    : { shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.22, shadowRadius: 18, elevation: 8 }) as ViewStyle,
};

export function useLayout() {
  return useVeroLayout();
}

/** Film-grain backdrop (Vero's signature texture). */
export function Backdrop(_p: { tone?: string; grid?: boolean; intensity?: number }) {
  return <Grain />;
}

// ── Icons: prototype names → Vero's stroke icon set ─────────────────────────

const ICON_MAP: Record<string, IconName> = {
  add: 'plus', 'add-circle': 'plus', 'add-circle-outline': 'plus', close: 'close', 'close-circle': 'close',
  'arrow-back': 'back', 'chevron-forward': 'forwardChevron', 'chevron-down': 'down', 'chevron-up': 'chevronUp',
  send: 'send', 'happy-outline': 'smile', mic: 'mic', 'mic-off': 'micOff', 'mic-off-outline': 'micOff',
  headset: 'speaker', 'volume-mute': 'speakerOff', 'volume-mute-outline': 'speakerOff', 'volume-high': 'speaker', 'volume-high-outline': 'speaker',
  videocam: 'video', 'videocam-outline': 'video', 'videocam-off': 'videoOff', 'desktop-outline': 'screen',
  call: 'phone', people: 'users', 'people-outline': 'users', person: 'user', 'person-outline': 'user', 'person-add': 'userPlus', 'person-add-outline': 'userPlus',
  search: 'search', 'settings-sharp': 'sliders', 'settings-outline': 'sliders', 'notifications-outline': 'bell',
  'lock-closed': 'lock', 'lock-closed-outline': 'lock', 'shield-checkmark': 'shieldCheck', 'shield-checkmark-outline': 'shieldCheck',
  shield: 'shield', 'shield-outline': 'shield', 'shield-half-outline': 'shield', 'globe-outline': 'globe', globe: 'globe',
  'megaphone-outline': 'megaphone', 'chatbox-outline': 'chat', 'chatbubbles-outline': 'chat', chatbubbles: 'chat', 'chatbubble-outline': 'chat',
  'chatbubble-ellipses-outline': 'chat', chatbubble: 'chat', 'chatbox-ellipses-outline': 'chat',
  'radio-outline': 'speaker', radio: 'speaker', 'pin-outline': 'pin', pin: 'pin', 'git-branch-outline': 'reply',
  'arrow-undo': 'reply', 'arrow-undo-outline': 'reply', 'ellipsis-horizontal': 'more', 'create-outline': 'edit',
  'trash-outline': 'trash', 'copy-outline': 'copy', 'link-outline': 'link', link: 'link', 'checkmark-done-outline': 'checks',
  checkmark: 'check', 'checkmark-circle': 'checkCircle', 'alert-circle': 'info', 'information-circle': 'info', 'information-circle-outline': 'info',
  'exit-outline': 'logout', 'log-out-outline': 'logout', 'hammer-outline': 'ban', 'time-outline': 'clock', time: 'clock', 'timer-outline': 'timer',
  'mail-unread-outline': 'mail', image: 'image', 'document-attach': 'file', 'list-outline': 'grid',
  'folder-outline': 'grid', 'folder-open-outline': 'grid', 'planet-outline': 'spaces', planet: 'spaces', compass: 'navigate',
  'swap-vertical': 'refresh', 'share-outline': 'share', ban: 'ban', 'arrow-up-circle-outline': 'chevronUp', 'arrow-down-circle-outline': 'down',
  'arrow-up': 'chevronUp', 'arrow-down': 'down', 'arrow-forward': 'arrowRight', 'text-outline': 'edit', 'at-outline': 'at',
  ribbon: 'starFilled', cellular: 'speaker', sync: 'refresh', 'git-compare-outline': 'refresh', remove: 'close',
};

export function Ico({ name, size = 20, color, style }: { name: string; size?: number; color?: string; style?: any; accessibilityLabel?: string }) {
  const S = useS();
  const mapped = ICON_MAP[name];
  if (mapped) return <Icon name={mapped} size={size} color={color ?? S.text2} style={style} />;
  return <Ionicons name={name as any} size={size} color={color ?? S.text2} style={style} />;
}

// ── Pressable with hover ────────────────────────────────────────────────────

type PState = { pressed: boolean; hovered?: boolean };
export function Hoverable({
  onPress, onLongPress, style, hoverStyle, children, disabled, accessibilityLabel, hitSlop, delayLongPress, container,
}: {
  onPress?: () => void;
  onLongPress?: () => void;
  style?: StyleProp<ViewStyle>;
  hoverStyle?: StyleProp<ViewStyle>;
  children?: ReactNode | ((s: PState) => ReactNode);
  disabled?: boolean;
  accessibilityLabel?: string;
  hitSlop?: number;
  delayLongPress?: number;
  /** Set when this pressable contains other pressables (avoids nested <button> on web). */
  container?: boolean;
}) {
  const S = useS();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={delayLongPress ?? 350}
      disabled={disabled}
      accessibilityRole={container ? undefined : 'button'}
      accessibilityLabel={accessibilityLabel}
      hitSlop={hitSlop}
      style={(st) => {
        const s = st as unknown as PState;
        return [style, (s.hovered || s.pressed) && !disabled && (hoverStyle ?? { backgroundColor: S.hover }), disabled && { opacity: 0.45 }];
      }}
    >
      {children as any}
    </Pressable>
  );
}

export function useStatusColors(): Record<string, string> {
  const S = useS();
  return { online: S.success, idle: S.accent, dnd: S.danger, offline: S.text3 };
}

export function Avatar({
  id, name, url, size = 36, status, speaking, ring, style,
}: {
  id: string;
  name: string;
  url?: string | null;
  size?: number;
  status?: string;
  speaking?: boolean;
  ring?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const S = useS();
  const STATUS = useStatusColors();
  const dot = Math.max(10, Math.round(size * 0.3));
  return (
    <View style={[{ width: size, height: size }, style]}>
      <View
        style={[
          { width: size, height: size, borderRadius: size / 2, overflow: 'hidden', backgroundColor: toneFor(id), alignItems: 'center', justifyContent: 'center' },
          speaking && { borderWidth: 2.5, borderColor: S.success },
          !speaking && ring ? { borderWidth: 2, borderColor: ring } : null,
        ]}
      >
        {url ? (
          <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} />
        ) : (
          <Text style={{ color: '#F4EEE1', fontFamily: S.font.semibold, fontSize: size * 0.36 }}>{initialsOf(name)}</Text>
        )}
      </View>
      {status ? (
        <View
          style={{
            position: 'absolute', right: -1, bottom: -1, width: dot, height: dot, borderRadius: dot / 2,
            backgroundColor: STATUS[status] ?? STATUS.offline, borderWidth: 2.5, borderColor: S.bg1,
          }}
        />
      ) : null}
    </View>
  );
}

export function SpaceIcon({ name, url, accent, size = 48, active }: { name: string; url?: string | null; accent: string; size?: number; active?: boolean }) {
  const S = useS();
  return (
    <View
      style={{
        width: size, height: size, borderRadius: active ? size * 0.32 : size / 2, overflow: 'hidden',
        backgroundColor: active ? accent : S.card, alignItems: 'center', justifyContent: 'center',
        borderWidth: 1, borderColor: active ? 'transparent' : S.border,
        ...(Platform.OS === 'web' ? ({ transition: 'border-radius 180ms ease, background-color 180ms ease' } as any) : {}),
      }}
    >
      {url ? (
        <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} />
      ) : (
        <Text style={{ color: active ? (accent === '#D6A657' ? '#1A1406' : '#F4EEE1') : S.text, fontFamily: S.font.display, fontSize: size * 0.34 }}>{initialsOf(name)}</Text>
      )}
    </View>
  );
}

export function IconBtn({
  name, onPress, color, size = 20, label, active, danger, style, disabled, badge,
}: {
  name: string;
  onPress?: () => void;
  color?: string;
  size?: number;
  label: string;
  active?: boolean;
  danger?: boolean;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  badge?: number;
}) {
  const S = useS();
  const s = useUiStyles();
  return (
    <Hoverable
      onPress={onPress}
      disabled={disabled}
      accessibilityLabel={label}
      hitSlop={6}
      style={[s.iconBtn, active && { backgroundColor: S.active, borderColor: S.activeBorder }, danger && { backgroundColor: S.dangerFill, borderColor: S.dangerFill }, style]}
      hoverStyle={{ backgroundColor: danger ? S.danger : S.field }}
    >
      <Ico name={name} size={size} color={danger ? S.onDanger : active ? S.accentLight : color ?? S.text2} />
      {badge ? (
        <View style={s.badge}>
          <Text style={s.badgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      ) : null}
    </Hoverable>
  );
}

export function Badge({ count, style }: { count: number; style?: StyleProp<ViewStyle> }) {
  const s = useUiStyles();
  if (!count) return null;
  return (
    <View style={[s.badgeInline, style]}>
      <Text style={s.badgeText}>{count > 99 ? '99+' : count}</Text>
    </View>
  );
}

export function Button({
  title, onPress, kind = 'primary', icon, loading, disabled, style, small,
}: {
  title: string;
  onPress?: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'ghost' | 'success';
  icon?: string;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  small?: boolean;
}) {
  const S = useS();
  const s = useUiStyles();
  const v = {
    primary: { bg: S.accent, fg: S.onAccent, border: 'transparent', hover: S.accentDark },
    secondary: { bg: 'transparent', fg: S.text, border: S.borderLight, hover: S.card },
    ghost: { bg: 'transparent', fg: S.text2, border: 'transparent', hover: S.hover },
    danger: { bg: S.dangerFill, fg: S.onDanger, border: 'transparent', hover: S.danger },
    success: { bg: S.mine, fg: S.onMine, border: 'transparent', hover: S.mine },
  }[kind];
  return (
    <Hoverable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityLabel={title}
      style={[s.btn, small && s.btnSmall, { backgroundColor: v.bg, borderColor: v.border, borderWidth: 1 }, style]}
      hoverStyle={{ backgroundColor: v.hover }}
    >
      {loading ? <ActivityIndicator color={v.fg} size="small" /> : icon ? <Ico name={icon} size={small ? 15 : 18} color={v.fg} /> : null}
      <Text numberOfLines={1} style={[s.btnText, small && { fontSize: 13 }, { color: v.fg }]}>{title}</Text>
    </Hoverable>
  );
}

export function Field({ label, hint, style, ...props }: TextInputProps & { label?: string; hint?: string }) {
  const S = useS();
  const s = useUiStyles();
  return (
    <View style={{ gap: 6 }}>
      {label ? <Text style={s.label}>{S.font.script === 'latin' ? label.toUpperCase() : label}</Text> : null}
      <TextInput placeholderTextColor={S.text3} style={[s.input, props.multiline && { minHeight: 84, textAlignVertical: 'top' }, style]} {...props} />
      {hint ? <Text style={s.hint}>{hint}</Text> : null}
    </View>
  );
}

export function ToggleRow({
  title, description, value, onChange, disabled, danger,
}: {
  title: string;
  description?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  const S = useS();
  const s = useUiStyles();
  return (
    <Hoverable onPress={() => !disabled && onChange(!value)} style={s.toggleRow} disabled={disabled} accessibilityLabel={title || 'Toggle'}>
      {title || description ? (
        <View style={{ flex: 1, gap: 2 }}>
          {title ? <Text style={[s.toggleTitle, danger && { color: S.danger }]}>{title}</Text> : null}
          {description ? <Text style={s.hint}>{description}</Text> : null}
        </View>
      ) : null}
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: S.accent, false: S.field }}
        thumbColor={value ? S.onAccent : S.text2}
        {...(Platform.OS === 'web' ? ({ activeThumbColor: S.onAccent } as any) : {})}
      />
    </Hoverable>
  );
}

export function SectionLabel({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  const S = useS();
  const s = useUiStyles();
  const text = typeof children === 'string' && S.font.script === 'latin' ? children.toUpperCase() : children;
  return <Text style={[s.section, style]}>{text}</Text>;
}

/** Vero status pill, e.g. "END-TO-END ENCRYPTED". */
export function StatusPill({ text, color, dot = true }: { text: string; color?: string; dot?: boolean }) {
  const S = useS();
  const col = color ?? S.success;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
      {dot ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: col }} /> : null}
      <Text style={{ fontSize: 10, fontFamily: S.font.mono, color: col, letterSpacing: S.font.script === 'latin' ? 1 : 0 }}>{text}</Text>
    </View>
  );
}

export function Sheet({
  visible, onClose, title, children, footer, wide, scroll = true,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
  scroll?: boolean;
}) {
  const { isWide, height } = useLayout();
  const insets = useSafeAreaInsets();
  const s = useUiStyles();
  const Body = scroll ? ScrollView : View;
  return (
    <Modal visible={visible} transparent animationType={isWide ? 'fade' : 'slide'} onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.backdrop, isWide && { justifyContent: 'center', alignItems: 'center' }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View
          style={[
            s.sheet,
            isWide ? { width: wide ? 640 : 460, maxHeight: height * 0.85, borderRadius: 20 } : { maxHeight: height * 0.9, paddingBottom: insets.bottom + 8 },
          ]}
        >
          <Grain />
          {!isWide && <View style={s.grabber} />}
          {title ? (
            <View style={s.sheetHeader}>
              <Text style={s.sheetTitle}>{title}</Text>
              <IconBtn name="close" label="Close" onPress={onClose} />
            </View>
          ) : null}
          <Body {...(scroll ? { contentContainerStyle: { padding: 16, gap: 14 }, keyboardShouldPersistTaps: 'handled' } : { style: { padding: 16, gap: 14, flexShrink: 1 } })}>
            {children}
          </Body>
          {footer ? <View style={s.sheetFooter}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function MenuItem({
  icon, label, onPress, danger, right, hint,
}: {
  icon?: string;
  label: string;
  onPress?: () => void;
  danger?: boolean;
  right?: ReactNode;
  hint?: string;
}) {
  const S = useS();
  const s = useUiStyles();
  return (
    <Hoverable onPress={onPress} style={s.menuItem} accessibilityLabel={label}>
      {icon ? <Ico name={icon} size={19} color={danger ? S.danger : S.text2} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={[s.menuText, danger && { color: S.danger }]}>{label}</Text>
        {hint ? <Text style={s.hint}>{hint}</Text> : null}
      </View>
      {right}
    </Hoverable>
  );
}

export function Toasts() {
  const toasts = useSpacesStore((s) => s.toasts);
  const dismiss = useSpacesStore((s) => s.dismissToast);
  const insets = useSafeAreaInsets();
  const S = useS();
  const s = useUiStyles();
  if (!toasts.length) return null;
  return (
    <View pointerEvents="box-none" style={[s.toastWrap, { top: insets.top + 10 }]}>
      {toasts.map((t) => (
        <Pressable key={t.id} onPress={() => dismiss(t.id)} style={[s.toast, t.kind === 'error' && { borderColor: S.danger }, t.kind === 'success' && { borderColor: S.successLine }]}>
          <Ico name={t.kind === 'error' ? 'alert-circle' : t.kind === 'success' ? 'checkmark-circle' : 'information-circle'} size={18} color={t.kind === 'error' ? S.danger : t.kind === 'success' ? S.success : S.accentLight} />
          <Text style={s.toastText}>{t.text}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: string; title: string; text?: string; action?: ReactNode }) {
  const S = useS();
  const s = useUiStyles();
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}>
        <Ico name={icon} size={32} color={S.accentLight} />
      </View>
      <Text style={s.emptyTitle}>{title}</Text>
      {text ? <Text style={s.emptyText}>{text}</Text> : null}
      {action}
    </View>
  );
}

export function ChannelIcon({ type, isPrivate, size = 18, color }: { type: string; isPrivate?: boolean; size?: number; color?: string }) {
  const S = useS();
  const col = color ?? S.text3;
  const map: Record<string, IconName> = {
    announcement: 'megaphone', forum: 'chat', voice: 'speaker', stage: 'speaker', public_thread: 'reply', private_thread: 'reply', category: 'grid',
  };
  return (
    <View style={{ width: size + 2, alignItems: 'center' }}>
      {type === 'text' ? (
        <Text style={{ color: col, fontSize: size + 1, fontFamily: S.font.medium, lineHeight: size + 4 }}>#</Text>
      ) : (
        <Icon name={map[type] ?? 'chat'} size={size} color={col} />
      )}
      {isPrivate ? (
        <View style={{ position: 'absolute', right: -5, top: -2 }}>
          <Icon name="lock" size={10} color={col} />
        </View>
      ) : null}
    </View>
  );
}

export function Pill({ text, color, icon }: { text: string; color?: string; icon?: string }) {
  const S = useS();
  const s = useUiStyles();
  const col = color ?? S.accentLight;
  return (
    <View style={[s.pill, { borderColor: S.border, backgroundColor: S.hover }]}>
      {icon ? <Ico name={icon} size={11} color={col} /> : null}
      <Text style={[s.pillText, { color: col }]}>{text}</Text>
    </View>
  );
}

const useUiStyles = spacesStyles((S) => ({
  iconBtn: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
  badge: { position: 'absolute', top: 1, right: -1, minWidth: 16, height: 16, borderRadius: 8, backgroundColor: S.dangerFill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  badgeInline: { minWidth: 19, height: 19, borderRadius: 10, backgroundColor: S.dangerFill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5 },
  badgeText: { color: S.onDanger, fontSize: 10, fontWeight: '700' },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 44, paddingHorizontal: 20, borderRadius: 13 },
  btnSmall: { height: 34, paddingHorizontal: 12, borderRadius: 10 },
  btnText: { fontSize: 14, fontWeight: '600' },
  label: { color: S.text3, fontSize: 11, letterSpacing: 1.1, fontFamily: S.font.mono },
  hint: { color: S.text3, fontSize: 12.5, lineHeight: 17 },
  input: { backgroundColor: S.bg3, borderWidth: 1, borderColor: S.border, borderRadius: 13, color: S.text, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15, fontFamily: S.font.body, ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}) },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 4, borderRadius: 10 },
  toggleTitle: { color: S.text, fontSize: 15, fontWeight: '500' },
  section: { color: S.text3, fontSize: 11, letterSpacing: 1.1, fontFamily: S.font.mono },
  backdrop: { flex: 1, backgroundColor: S.overlay, justifyContent: 'flex-end' },
  sheet: { backgroundColor: S.bg1, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, borderColor: S.border, overflow: 'hidden', ...(glass.lift as any) },
  grabber: { alignSelf: 'center', width: 40, height: 4.5, borderRadius: 3, backgroundColor: S.borderLight, marginTop: 8 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4 },
  sheetTitle: { color: S.text, fontSize: 19, fontWeight: '700' },
  sheetFooter: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, padding: 14, borderTopWidth: 1, borderTopColor: S.border, backgroundColor: S.bg2 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 12, borderRadius: 12 },
  menuText: { color: S.text, fontSize: 15, fontWeight: '500' },
  toastWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 8, zIndex: 1000 },
  toast: { flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 480, marginHorizontal: 16, paddingHorizontal: 14, paddingVertical: 11, borderRadius: 14, backgroundColor: S.card, borderWidth: 1, borderColor: S.border, ...(glass.lift as any) },
  toastText: { color: S.text, fontSize: 14, fontWeight: '500', flexShrink: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  emptyIcon: { width: 76, height: 76, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: S.active, borderWidth: 1, borderColor: S.activeBorder, marginBottom: 6 },
  emptyTitle: { color: S.text, fontSize: 22, fontWeight: '700', textAlign: 'center' },
  emptyText: { color: S.text2, fontSize: 14, textAlign: 'center', lineHeight: 20, maxWidth: 340 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  pillText: { fontSize: 10.5, fontWeight: '600' },
}));
