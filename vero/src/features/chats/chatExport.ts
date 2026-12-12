/**
 * "Export chat": a plain-text transcript of the messages stored on this device, shared through the
 * system share sheet (phones) or downloaded (web / desktop). Nothing leaves the device unless the
 * user chooses where to send the file. Attachments are listed by type, not included.
 */

import { Platform } from 'react-native';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import dayjs from 'dayjs';
import { databaseService } from '../../core/storage/DatabaseService';
import i18n from '../../shared/i18n';
import { typeLabel } from '../../shared/i18n/format';
import { sanitizeFileName } from '../../shared/models/payload';

const MAX_MESSAGES = 100_000;

export async function exportChat(conversationId: string, title: string): Promise<void> {
  const t = i18n.t.bind(i18n);
  const messages = await databaseService.getMessages(conversationId, MAX_MESSAGES);
  const lines = [
    t('chats.exportHeader', { name: title, date: dayjs().format('D MMM YYYY, HH:mm') }),
    '',
    ...messages.map((m) => {
      const who = m.messageType === 'system' ? '' : `${m.isOwn ? t('common.you') : m.senderName || title}: `;
      const body = m.revokedAt ? t('chats.exportDeleted') : m.messageType === 'text' ? m.content : typeLabel(t, m.messageType, m.content).text;
      return `[${dayjs(m.createdAt).format('D/M/YYYY, HH:mm')}] ${who}${body}`;
    }),
  ];
  const text = lines.join('\n') + '\n';
  const name = `${sanitizeFileName(`Vero chat - ${title}`) || 'Vero chat'}.txt`;

  if (Platform.OS === 'web') {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error(t('chats.exportUnavailable'));
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/plain', dialogTitle: name });
}
