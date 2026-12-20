import { Howl, Howler } from 'howler';

export type SoundEffectId =
  | 'card-deal'
  | 'card-play'
  | 'house-flip'
  | 'phase-drum'
  | 'kill-slash'
  | 'standee-fall'
  | 'react-bell'
  | 'honor-chime'
  | 'reveal-gong'
  | 'victory';

const MUTE_KEY = 'notn_audio_muted';
const VOLUME_KEY = 'notn_audio_volume';

const SFX_VOLUMES: Record<SoundEffectId, number> = {
  'card-deal': 0.35,
  'card-play': 0.45,
  'house-flip': 0.4,
  'phase-drum': 0.5,
  'kill-slash': 0.45,
  'standee-fall': 0.5,
  'react-bell': 0.45,
  'honor-chime': 0.45,
  'reveal-gong': 0.45,
  victory: 0.5,
};

class SoundManager {
  private muted: boolean;
  private masterVolume: number;
  private cache = new Map<SoundEffectId, Howl>();

  constructor() {
    let savedMute = false;
    let savedVol = 0.85;
    try {
      savedMute = window.localStorage.getItem(MUTE_KEY) === '1';
      const rawVol = window.localStorage.getItem(VOLUME_KEY);
      if (rawVol !== null) {
        const parsed = Number.parseFloat(rawVol);
        if (Number.isFinite(parsed)) {
          savedVol = Math.max(0, Math.min(1, parsed));
        }
      }
    } catch {
      savedMute = false;
      savedVol = 0.85;
    }
    this.muted = savedMute;
    this.masterVolume = savedVol;
    Howler.mute(savedMute);
    Howler.volume(savedVol);
  }

  isMuted(): boolean {
    return this.muted;
  }

  getVolume(): number {
    return this.masterVolume;
  }

  setMuted(next: boolean): void {
    this.muted = next;
    Howler.mute(next);
    try {
      window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    } catch {
      // ignore storage failure
    }
  }

  setVolume(next: number): void {
    const clamped = Math.max(0, Math.min(1, next));
    this.masterVolume = clamped;
    Howler.volume(clamped);
    if (clamped === 0 && !this.muted) {
      this.setMuted(true);
    } else if (clamped > 0 && this.muted) {
      this.setMuted(false);
    }
    try {
      window.localStorage.setItem(VOLUME_KEY, String(clamped));
    } catch {
      // ignore storage failure
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  play(id: SoundEffectId): void {
    if (this.muted || this.masterVolume <= 0) return;
    if (typeof window === 'undefined') return;
    try {
      let howl = this.cache.get(id);
      if (!howl) {
        howl = new Howl({
          src: [`/audio/${id}.wav`],
          volume: SFX_VOLUMES[id],
          preload: true,
        });
        this.cache.set(id, howl);
      }
      howl.play();
    } catch {
      // Ignore autoplay blocks until first user gesture
    }
  }
}

export const soundManager = new SoundManager();
