/**
 * LiveKit media engine (web). Connects to the SFU with a token minted by the
 * `voice-token` Edge Function, which encodes the user's Vero voice permissions as grants.
 */
import { getPrefs } from '../stores/useSpacesPrefs';
import {
  Room, RoomEvent, Track, type RemoteParticipant, type Participant,
} from 'livekit-client';
import type { MediaEngine, MediaEngineEvents } from './MediaEngine';

const userIdOf = (p: Participant) => p.identity.split(':')[0];

export class LiveKitEngine implements MediaEngine {
  readonly name = 'livekit';
  private room: Room | null = null;
  private events: MediaEngineEvents = {};
  private audioEls = new Map<string, HTMLMediaElement[]>();
  private deafened = false;
  private volumes = new Map<string, number>();

  async connect(opts: { url: string; token: string; e2eeKey?: string | null } | null, events: MediaEngineEvents) {
    this.events = events;
    if (!opts) return;
    // Voice E2EE (private Spaces) needs livekit's e2ee worker bundled as a separate asset;
    // wired in Phase 6 together with MLS key derivation (CHANNELS_PLAN.md §8.5).
    const e2ee: any = undefined;
    const p = getPrefs();
    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      e2ee,
      audioCaptureDefaults: {
        echoCancellation: p.echoCancellation,
        noiseSuppression: p.noiseSuppression,
        autoGainControl: p.autoGainControl,
        ...(p.inputDeviceId && p.inputDeviceId !== 'default' ? { deviceId: p.inputDeviceId } : {}),
      },
      ...(p.outputDeviceId && p.outputDeviceId !== 'default' ? { audioOutput: { deviceId: p.outputDeviceId } } : {}),
    });
    this.room = room;
    room
      .on(RoomEvent.ActiveSpeakersChanged, (speakers: Participant[]) => {
        const ids = new Set(speakers.map(userIdOf));
        const localId = userIdOf(room.localParticipant);
        this.events.onLocalSpeaking?.(ids.has(localId));
        room.remoteParticipants.forEach((p) => this.events.onRemoteSpeaking?.(userIdOf(p), ids.has(userIdOf(p))));
      })
      .on(RoomEvent.TrackSubscribed, (track, _pub, participant: RemoteParticipant) => {
        if (track.kind === Track.Kind.Audio) {
          const el = track.attach();
          el.muted = this.deafened;
          (el as HTMLAudioElement).volume = Math.min(1, this.volumes.get(userIdOf(participant)) ?? 1);
          document.body.appendChild(el);
          const list = this.audioEls.get(participant.identity) ?? [];
          list.push(el);
          this.audioEls.set(participant.identity, list);
        }
      })
      .on(RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((el) => el.remove());
      })
      .on(RoomEvent.Disconnected, (reason) => this.events.onDisconnected?.(String(reason ?? '')));
    if (e2ee) await room.setE2EEEnabled(true);
    await room.connect(opts.url, opts.token, { autoSubscribe: true });
  }

  async setMicEnabled(enabled: boolean) {
    try {
      await this.room?.localParticipant.setMicrophoneEnabled(enabled);
    } catch (e: any) {
      this.events.onError?.(e?.message ?? 'Microphone unavailable');
    }
  }
  async setDeafened(deafened: boolean) {
    this.deafened = deafened;
    this.audioEls.forEach((els) => els.forEach((el) => (el.muted = deafened)));
  }
  async setCameraEnabled(enabled: boolean) {
    try {
      await this.room?.localParticipant.setCameraEnabled(enabled);
    } catch (e: any) {
      this.events.onError?.(e?.message ?? 'Camera unavailable');
    }
  }
  async setScreenShareEnabled(enabled: boolean) {
    try {
      await this.room?.localParticipant.setScreenShareEnabled(enabled, { audio: true });
    } catch (e: any) {
      this.events.onError?.(e?.message ?? 'Screen share cancelled');
    }
  }
  setUserVolume(userId: string, volume: number) {
    this.volumes.set(userId, volume);
    this.room?.remoteParticipants.forEach((p) => {
      if (userIdOf(p) === userId) p.setVolume(volume);
    });
  }
  async disconnect() {
    await this.room?.disconnect();
    this.audioEls.forEach((els) => els.forEach((el) => el.remove()));
    this.audioEls.clear();
    this.room = null;
  }
}
