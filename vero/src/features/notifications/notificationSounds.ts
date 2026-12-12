/**
 * Custom notification sounds (Android).
 *
 * Android 8+ ties sounds to notification channels, and the system channel screen lets people pick
 * ANY sound on the phone — ringtones or files they downloaded. So:
 *   - All chats: open the "Messages" channel settings.
 *   - One chat:  create a channel just for that chat ("chat_<id>"), tell our server to deliver that
 *                chat's pushes on it (push_chat_channels, migration 015), then open its settings.
 * The server only learns that a chat has its own channel on this device — never message content.
 * iPhone can't use downloaded sounds for notifications, and browsers have no notification sounds API.
 */

import { Linking, Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Notifications from 'expo-notifications';
import { supabase } from '../../core/network/supabase';
import { requireSession } from '../../core/session';

export const customSoundsSupported = Platform.OS === 'android';

export function chatChannelId(conversationId: string): string {
  return `chat_${conversationId}`;
}

async function openChannelSettings(channelId: string): Promise<void> {
  const pkg = Application.applicationId ?? 'com.vero.messenger';
  try {
    await Linking.sendIntent('android.settings.CHANNEL_NOTIFICATION_SETTINGS', [
      { key: 'android.provider.extra.APP_PACKAGE', value: pkg },
      { key: 'android.provider.extra.CHANNEL_ID', value: channelId },
    ]);
  } catch {
    await Linking.openSettings();
  }
}

/** Opens the system screen where the sound for all Vero messages is chosen. */
export function openMessageSoundSettings(): Promise<void> {
  return openChannelSettings('messages');
}

/** Gives one chat its own sound: creates its channel, registers it with the server, opens its settings. */
export async function enableChatSound(conversationId: string, chatName: string): Promise<void> {
  const channelId = chatChannelId(conversationId);
  await Notifications.setNotificationChannelAsync(channelId, {
    name: chatName.slice(0, 40) || 'Chat',
    description: 'Messages from this chat. Never includes message content.',
    importance: Notifications.AndroidImportance.HIGH,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PRIVATE,
    sound: 'default',
  });
  const { deviceId } = requireSession();
  const { error } = await supabase.from('push_chat_channels').upsert({ device_id: deviceId, conversation_id: conversationId });
  if (error) {
    // Server not updated yet (migration 015): don't leave a channel that pushes would never use.
    await Notifications.deleteNotificationChannelAsync(channelId).catch(() => {});
    throw new Error('Custom sounds for single chats are coming soon. You can still change the sound for all messages in Settings.');
  }
  await openChannelSettings(channelId);
}

/** Back to the normal "Messages" sound for this chat. */
export async function disableChatSound(conversationId: string): Promise<void> {
  const { deviceId } = requireSession();
  const { error } = await supabase.from('push_chat_channels').delete().eq('device_id', deviceId).eq('conversation_id', conversationId);
  if (error) throw error;
  await Notifications.deleteNotificationChannelAsync(chatChannelId(conversationId)).catch(() => {});
}

export async function hasChatSound(conversationId: string): Promise<boolean> {
  if (!customSoundsSupported) return false;
  const channel = await Notifications.getNotificationChannelAsync(chatChannelId(conversationId)).catch(() => null);
  return !!channel;
}
