/**
 * Native LiveKit engine.
 *
 * Real voice on iOS/Android needs native WebRTC, which Expo Go cannot load. To enable:
 *   1. npx expo install @livekit/react-native @livekit/react-native-webrtc @config-plugins/react-native-webrtc
 *   2. add "@config-plugins/react-native-webrtc" + "@livekit/react-native-expo-plugin" to app.json plugins
 *   3. call registerGlobals() from @livekit/react-native at app start
 *   4. build a dev client: npx expo run:android / run:ios (or EAS)
 * After that, LiveKitEngine.web.ts works unchanged on native (livekit-client runs on top of
 * react-native-webrtc globals) — swap this file's body for `export * from './LiveKitEngine.web'`.
 */
import type { MediaEngine, MediaEngineEvents } from './MediaEngine';

export class LiveKitEngine implements MediaEngine {
  readonly name = 'livekit-native-unavailable';
  async connect(_opts: unknown, events: MediaEngineEvents) {
    events.onError?.('Voice media needs the Vero dev build on mobile. You are shown in the channel, but audio is disabled in Expo Go.');
  }
  async setMicEnabled() {}
  async setDeafened() {}
  async setCameraEnabled() {}
  async setScreenShareEnabled() {}
  setUserVolume() {}
  async disconnect() {}
}
