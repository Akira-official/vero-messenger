/**
 * Composer button + sheet for emoji, stickers, GIFs, payments and (in bot chats)
 * the bot's mini-app. The chat screen renders this next to the attach button.
 */

import React, { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, Text, View, useWindowDimensions } from 'react-native';
import Animated, { FadeIn, SlideInDown } from 'react-native-reanimated';
import { useAuthStore } from '../../auth/useAuthStore';
import { useT } from '../../../shared/i18n';
import { makeStyles, useTheme } from '../../../shared/theme/ThemeProvider';
import { Icon, IconButton, IconName, Pressy, useLayout } from '../../../shared/ui';
import type { Conversation, Message } from '../../../shared/models/Message';
import { useBotInfo } from '../../bots/BotRepository';
import { MiniAppSheet } from '../../bots/components/MiniAppSheet';
import { GifPicker } from '../../gifs/components/GifPicker';
import { gifService } from '../../gifs/GifService';
import { PaymentComposer } from '../../payments/components/PaymentComposer';
import { stickerService } from '../StickerService';
import { StickerPicker } from './StickerPicker';
import { EmojiPicker } from './EmojiPicker';

type Tab = 'emoji' | 'stickers' | 'gifs' | 'pay';

/** The panel reopens on the tab used last. */
let lastTab: Tab = 'emoji';

export function ChatComposerExtras({
  conversation,
  replyTo,
  onSent,
  disabled,
  inline,
  onEmoji,
  draft,
  onBackspace,
}: {
  conversation: Conversation | null;
  replyTo?: Message | null;
  onSent?: () => void;
  disabled?: boolean;
  /** Small icon inside the message field (WhatsApp-style) instead of a filled button. */
  inline?: boolean;
  /** Types an emoji into the message box (the Emoji tab); without it the tab is hidden. */
  onEmoji?: (emoji: string) => void;
  /** The message being typed, previewed in the Emoji tab (the sheet covers the message box). */
  draft?: string;
  onBackspace?: () => void;
}) {
  const { c } = useTheme();
  const { isWide } = useLayout();
  const s = useStyles();
  const t = useT();
  const user = useAuthStore((st) => st.user);
  const isDemo = useAuthStore((st) => st.isDemo);
  const [open, setOpen] = useState(false);
  const { height } = useWindowDimensions();
  const [tab, setTabState] = useState<Tab>(onEmoji || lastTab !== 'emoji' ? lastTab : 'stickers');
  const setTab = (v: Tab) => {
    lastTab = v;
    setTabState(v);
  };
  const [miniApp, setMiniApp] = useState(false);
  const bot = useBotInfo(conversation?.conversationType === 'direct' ? conversation.otherUser?.id : null);

  if (!conversation || !user) return null;
  const close = () => setOpen(false);
  const sent = () => {
    close();
    onSent?.();
  };

  return (
    <>
      {bot?.miniAppUrl ? <IconButton icon="grid" label={t('bots.openApp', { name: bot.name })} variant={inline ? undefined : 'filled'} size={inline ? 40 : 46} color={inline ? c.muted : undefined} onPress={() => setMiniApp(true)} /> : null}
      <IconButton icon="smile" label={t('stickers.extras')} variant={inline ? undefined : 'filled'} size={inline ? 40 : 46} color={inline ? c.muted : undefined} disabled={disabled} onPress={() => setOpen(true)} />

      <Modal visible={open} transparent animationType="none" onRequestClose={close} statusBarTranslucent>
        <Pressable style={[s.backdrop, isWide && s.backdropWide]} onPress={close} accessibilityLabel={t('common.close')}>
          <Animated.View entering={FadeIn.duration(160)} style={StyleFill} pointerEvents="none" />
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.sheetWrap, isWide && { width: 520 }]}>
            <Animated.View entering={SlideInDown.duration(200)}>
              <Pressable style={[s.sheet, !isWide && { height: Math.min(560, Math.max(380, height * 0.56)) }, isWide && s.sheetWide]} onPress={() => undefined}>
                {!isWide && <View style={s.handle} />}
                <View style={s.tabs} accessibilityRole="tablist">
                  {[
                    ...(onEmoji ? [{ value: 'emoji' as Tab, icon: 'smile' as IconName | null, label: t('stickers.emoji', { defaultValue: 'Emoji' }) }] : []),
                    { value: 'stickers' as Tab, icon: 'heart' as IconName | null, label: t('stickers.stickers') },
                    { value: 'gifs' as Tab, icon: null as IconName | null, label: 'GIF' },
                    { value: 'pay' as Tab, icon: 'wallet' as IconName | null, label: t('stickers.pay') },
                  ].map((o) => {
                    const on = tab === o.value;
                    return (
                      <Pressy key={o.value} onPress={() => setTab(o.value)} scaleTo={0.95} style={s.tab} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={o.label}>
                        {o.icon ? (
                          <Icon name={o.icon} size={19} color={on ? c.accentText : c.muted} />
                        ) : (
                          <Text style={[s.gifBadge, on && s.gifBadgeOn]}>GIF</Text>
                        )}
                        <Text style={[s.tabText, on && s.tabTextOn]} numberOfLines={1}>
                          {o.label}
                        </Text>
                        <View style={[s.tabBar, on && s.tabBarOn]} />
                      </Pressy>
                    );
                  })}
                </View>
                <View style={s.body}>
                  {tab === 'emoji' && onEmoji ? (
                    <EmojiPicker onPick={onEmoji} draft={draft} onBackspace={onBackspace} />
                  ) : tab === 'stickers' || tab === 'emoji' ? (
                    <StickerPicker
                      userId={user.id}
                      isDemo={isDemo}
                      onSend={async (item) => {
                        await stickerService.send(conversation.id, item, replyTo);
                        sent();
                      }}
                      onSendKlipy={
                        isDemo
                          ? undefined
                          : async (item, query) => {
                              await gifService.sendSticker(conversation.id, item, replyTo, query);
                              sent();
                            }
                      }
                    />
                  ) : tab === 'gifs' ? (
                    <GifPicker
                      isDemo={isDemo}
                      onSend={async (gif, query) => {
                        await gifService.send(conversation.id, gif, replyTo, query);
                        sent();
                      }}
                    />
                  ) : (
                    <PaymentComposer conversation={conversation} isDemo={isDemo} onDone={sent} />
                  )}
                </View>
              </Pressable>
            </Animated.View>
          </KeyboardAvoidingView>
        </Pressable>
      </Modal>

      {bot?.miniAppUrl ? <MiniAppSheet bot={bot} conversationId={conversation.id} visible={miniApp} onClose={() => setMiniApp(false)} /> : null}
    </>
  );
}

const StyleFill = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

const useStyles = makeStyles((c, t, f) => ({
  backdrop: { flex: 1, backgroundColor: c.overlay, justifyContent: 'flex-end' },
  backdropWide: { justifyContent: 'center', alignItems: 'center' },
  sheetWrap: { width: '100%' },
  sheet: { height: 480, maxHeight: '88%', backgroundColor: c.panel, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', width: '100%', maxWidth: 640, alignSelf: 'center', borderWidth: 1, borderColor: c.line },
  sheetWide: { borderRadius: 28, height: 520 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: c.line3, alignSelf: 'center', marginTop: 10 },
  tabs: { flexDirection: 'row', paddingHorizontal: 8, paddingTop: 6, borderBottomWidth: 1, borderBottomColor: c.line },
  tab: { flex: 1, alignItems: 'center', gap: 3, paddingTop: 8 },
  tabText: { fontFamily: f.medium, fontSize: 12, color: c.muted },
  tabTextOn: { color: c.accentText, fontFamily: f.semibold },
  tabBar: { height: 3, width: 28, borderRadius: 2, marginTop: 5, backgroundColor: 'transparent' },
  tabBarOn: { backgroundColor: c.accent },
  gifBadge: { fontFamily: f.semibold, fontSize: 10.5, color: c.muted, borderWidth: 1.5, borderColor: c.muted, borderRadius: 5, paddingHorizontal: 3, lineHeight: 15, height: 19, textAlignVertical: 'center' },
  gifBadgeOn: { color: c.accentText, borderColor: c.accentText },
  body: { flex: 1 },
}));
