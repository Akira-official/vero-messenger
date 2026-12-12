// Where Vero's installers and update manifests are published: the web host's
// /downloads folder (served by server/server.js, see scripts/publish-downloads.mjs).
//   vero-update.json   Android manifest (version, notes, APK url + sha256 + size)
//   latest.yml         Windows manifest for electron-updater (generic provider)
//   Vero.apk           -> redirects to the newest Vero-<version>.apk
//   Vero-Setup.exe     -> redirects to the newest Vero-Setup-<version>.exe
export const WEB_URL = (process.env.EXPO_PUBLIC_WEB_URL || 'https://atherhost.online').trim().replace(/\/+$/, '');
export const DOWNLOADS_URL = `${WEB_URL}/downloads`;
export const DOWNLOADS_PAGE_URL = `${DOWNLOADS_URL}/`;
export const ANDROID_APK_URL = `${DOWNLOADS_URL}/Vero.apk`;
export const WINDOWS_SETUP_URL = `${DOWNLOADS_URL}/Vero-Setup.exe`;
export const ANDROID_MANIFEST_URL = `${DOWNLOADS_URL}/vero-update.json`;
