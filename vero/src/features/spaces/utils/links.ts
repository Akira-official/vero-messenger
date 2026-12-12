/** Public links for Spaces, served from Vero's own web domain (atherhost.online by default). */
import { WEB_URL } from '../../updates/downloads';

export const WEB_HOST = WEB_URL.replace(/^https?:\/\//, '');

export function inviteUrl(code: string): string {
  return `${WEB_URL}/s/${code}`;
}

export function channelUrl(spaceId: string, channelId: string): string {
  return `${WEB_URL}/space/${spaceId}/${channelId}`;
}
