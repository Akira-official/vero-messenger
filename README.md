# Vero Messenger

A privacy-first messenger for Android, desktop and the web. Messages and attachments are encrypted on your device,
and the server stores and routes ciphertext. Built with Expo, React Native, TypeScript and Supabase.

[Try it](https://atherhost.online) · [Detailed documentation](vero/README.md) · [Privacy](PRIVACY.md)

![Vero chats in demo mode](docs/chats.webp)

## What it does

- One-to-one and group chats with X3DH and Double Ratchet sessions, safety numbers and pinned device keys.
- Encrypted photos, files and voice notes, uploaded in chunks.
- Voice and video calls over WebRTC, with sealed signalling and screen sharing.
- Linked devices, encrypted backup, disappearing messages, stories, channels, communities and bots.
- Six languages, app lock and signed over-the-air updates.

> Vero is in beta and its encryption has **not been independently audited**. Don't rely on it where a failure could
> put someone at risk.

## Architecture

```mermaid
flowchart LR
  A["Sender's device<br/>encrypts"] -->|ciphertext| S["Supabase<br/>Postgres, RLS, Realtime"]
  S -->|ciphertext| B["Recipient's device<br/>decrypts"]
  A -->|encrypted chunks| F["Edge Functions<br/>media-upload"]
  F --> St["Private storage"]
  A <-->|WebRTC media| B
  B --> L["Local SQLite"]
```

| Path | What is there |
|---|---|
| `vero/app` | Screens (Expo Router) |
| `vero/src/core` | Cryptography, storage, network and session code |
| `vero/src/features` | Messages, calls, media, groups, backup, linking and more |
| `vero/supabase` | Schema, row-level security, Edge Functions and database tests |
| `vero/desktop` | Electron shell for Windows, macOS and Linux |
| `vero/bots` | Bot SDK, examples and a mini-app |
| `vero/tests` | Unit tests, including the crypto and session layers |

## Run it

Needs Node.js 22 and your own Supabase project.

```bash
cd vero
npm install
cp .env.example .env     # add your project's URL and anon key
npm run web
```

Set up the database with `vero/supabase/DEPLOY.md`. `npm test` runs the tests and `npm run typecheck` checks the types.
To publish signed updates, create your own key and `vero/certs/certificate.pem`. Neither is included here.

## Author

Rudranshu Ray Chandra ([@Akira-official](https://github.com/Akira-official)), Vyoma Group.

## License

[MIT](LICENSE). The project started from the Expo template, whose notice is kept in
[vero/LICENSE-EXPO-TEMPLATE.txt](vero/LICENSE-EXPO-TEMPLATE.txt).
