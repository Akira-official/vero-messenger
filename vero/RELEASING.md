# Releasing Vero

## Self-hosted releases (atherhost.online) - what the installed apps use

Android and Windows apps check `https://atherhost.online/downloads/` for
updates (`vero-update.json` for Android, `latest.yml` for Windows), and the web
app checks `/version.json`. To ship a new version:

1. `node scripts/set-version.mjs v1.2.0` (bump every release; Android needs a higher versionCode).
2. `npx expo export --platform web --output-dir dist` and write `dist/version.json`.
3. Build `desktop` (`npx electron-builder --win`) **before** step 5, so the installers don't end up inside the desktop app.
4. Build the APK (`npx expo prebuild --platform android`, then `./gradlew assembleRelease` signed with the release keystore).
5. `node scripts/publish-downloads.mjs --notes "What's new"`: copies the installers into `dist/downloads` and writes the manifests.
6. Zip `server/server.js`, `server/package.json` and `dist/`, upload, and start a Node.js build on Hostinger.

`/downloads/Vero.apk` and `/downloads/Vero-Setup.exe` always redirect to the newest version.

## GitHub releases (optional)

`.github/workflows/release.yml` builds every client on GitHub's runners:

| Output | Built on |
|---|---|
| Android APK (`Vero-vX.Y.Z.apk`) | ubuntu-latest (Expo prebuild + Gradle) |
| Web build (`Vero-web-vX.Y.Z.zip`) | ubuntu-latest (`expo export --platform web`) |
| Windows installer (`.exe`) | windows-latest (electron-builder NSIS) |
| macOS disk image (`.dmg`) | macos-latest (unsigned) |
| Linux (`.AppImage`, `.deb`) | ubuntu-latest |

## Publish a release

```bash
git tag v1.0.0 && git push origin v1.0.0
```

The workflow builds everything and attaches it to a GitHub Release for that tag.
Pushing a change to the workflow file on a `claude/**` branch runs a dry run
(builds only, artifacts on the run page, no release).

## One-time: Android signing key (required for in-app updates)

Android only installs an update over an existing app if both are signed with
the same key. Add these repository secrets (Settings → Secrets and variables
→ Actions):

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | base64 of the release keystore |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | `vero` |
| `ANDROID_KEY_PASSWORD` | key password |

Keep the keystore safe and backed up: losing it means users must uninstall to
upgrade. Without the secrets, builds are signed with a throwaway debug key.

## Optional

- Repository variables `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY`
  point builds at another Supabase project.
- Windows/macOS code-signing certificates (`CSC_LINK`, `CSC_KEY_PASSWORD`) remove
  the "unknown publisher" warnings.
