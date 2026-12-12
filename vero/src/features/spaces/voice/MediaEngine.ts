/**
 * Media engine abstraction for voice/video/stage.
 *  - LiveKitEngine (web: livekit-client; native: requires an Expo dev build with
 *    @livekit/react-native — see LiveKitEngine.ts)
 *  - SimulatedEngine (demo mode): no network media; on web it still analyses your real
 *    microphone so your own speaking ring lights up.
 */

export interface MediaEngineEvents {
  onLocalSpeaking?: (speaking: boolean) => void;
  onRemoteSpeaking?: (userId: string, speaking: boolean) => void;
  onDisconnected?: (reason?: string) => void;
  onError?: (message: string) => void;
}

export interface MediaEngine {
  readonly name: string;
  connect(opts: { url: string; token: string; e2eeKey?: string | null } | null, events: MediaEngineEvents): Promise<void>;
  setMicEnabled(enabled: boolean): Promise<void>;
  setDeafened(deafened: boolean): Promise<void>;
  setCameraEnabled(enabled: boolean): Promise<void>;
  setScreenShareEnabled(enabled: boolean): Promise<void>;
  setUserVolume(userId: string, volume: number): void;
  disconnect(): Promise<void>;
}

export class SimulatedEngine implements MediaEngine {
  readonly name = 'simulated';
  private events: MediaEngineEvents = {};
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private raf: any = null;
  private micOn = false;
  private speaking = false;

  async connect(_opts: unknown, events: MediaEngineEvents) {
    this.events = events;
  }

  private async ensureAnalyser() {
    const g: any = globalThis as any;
    if (this.stream || !g.navigator?.mediaDevices?.getUserMedia || !g.AudioContext) return;
    try {
      this.stream = await g.navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      this.ctx = new g.AudioContext();
      const src = this.ctx!.createMediaStreamSource(this.stream!);
      const analyser = this.ctx!.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      let quietFrames = 0;
      const loop = () => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const level = sum / data.length;
        const loud = this.micOn && level > 18;
        if (loud) quietFrames = 0;
        else quietFrames++;
        const next = loud || (this.speaking && quietFrames < 12);
        if (next !== this.speaking) {
          this.speaking = next;
          this.events.onLocalSpeaking?.(next);
        }
        this.raf = g.requestAnimationFrame(loop);
      };
      loop();
    } catch {
      // permission denied / no mic — fine in demo mode
    }
  }

  async setMicEnabled(enabled: boolean) {
    this.micOn = enabled;
    if (enabled) await this.ensureAnalyser();
    if (!enabled && this.speaking) {
      this.speaking = false;
      this.events.onLocalSpeaking?.(false);
    }
  }
  async setDeafened() {}
  async setCameraEnabled() {}
  async setScreenShareEnabled() {}
  setUserVolume() {}
  async disconnect() {
    const g: any = globalThis as any;
    if (this.raf) g.cancelAnimationFrame?.(this.raf);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.stream = null;
    this.ctx = null;
    this.micOn = false;
    if (this.speaking) this.events.onLocalSpeaking?.(false);
    this.speaking = false;
  }
}
