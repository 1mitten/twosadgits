export type QualityName = 'low' | 'medium' | 'high' | 'ultra';

export interface QualitySettings {
  name: QualityName;
  maxPixelRatio: number;
  msaa: number;
  /** Shadow map size for the sun; 0 turns shadows off. */
  shadows: number;
  /** The lamp in the room you are in casts shadows too. */
  lampShadows: boolean;
  ao: boolean;
  aoSamples: number;
  bloom: boolean;
  /** Strength of the miniature blur at the top and bottom of the picture. */
  tiltShift: number;
  particles: number;
  /** How many room lamps may be lit at once (nearest first). */
  lamps: number;
}

export const QUALITY: Record<QualityName, QualitySettings> = {
  low: { name: 'low', maxPixelRatio: 1, msaa: 0, shadows: 1024, lampShadows: false, ao: false, aoSamples: 8, bloom: true, tiltShift: 0.006, particles: 200, lamps: 5 },
  medium: { name: 'medium', maxPixelRatio: 1.25, msaa: 2, shadows: 2048, lampShadows: false, ao: true, aoSamples: 8, bloom: true, tiltShift: 0.01, particles: 400, lamps: 7 },
  high: { name: 'high', maxPixelRatio: 1.75, msaa: 4, shadows: 2048, lampShadows: true, ao: true, aoSamples: 12, bloom: true, tiltShift: 0.012, particles: 700, lamps: 10 },
  ultra: { name: 'ultra', maxPixelRatio: 2, msaa: 4, shadows: 4096, lampShadows: true, ao: true, aoSamples: 16, bloom: true, tiltShift: 0.013, particles: 1000, lamps: 14 },
};

export type DifficultyName = 'daft' | 'crafty' | 'git';

export interface Options {
  quality: QualityName;
  mute: boolean;
  difficulty: DifficultyName;
  /** Which housemate you play: the other one is the computer. */
  character: 'kev' | 'baz';
}

const KEY = 'two-sad-gits-options-v1';

export function isQualityName(v: unknown): v is QualityName {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(QUALITY, v);
}

/**
 * Saved options can be stale (a preset renamed between versions) or hand-edited, so every field is
 * checked and anything unusable falls back to its default instead of breaking start-up.
 */
export function loadOptions(): Options {
  const def: Options = { quality: guessQuality(), mute: false, difficulty: 'crafty', character: 'kev' };
  try {
    const raw = localStorage.getItem(KEY);
    const o: unknown = raw ? JSON.parse(raw) : null;
    if (o && typeof o === 'object') {
      const s = o as Record<string, unknown>;
      if (isQualityName(s.quality)) def.quality = s.quality;
      if (typeof s.mute === 'boolean') def.mute = s.mute;
      if (s.difficulty === 'daft' || s.difficulty === 'crafty' || s.difficulty === 'git') def.difficulty = s.difficulty;
      if (s.character === 'kev' || s.character === 'baz') def.character = s.character;
    }
  } catch {
    // Private browsing or a mangled entry: defaults will do.
  }
  return def;
}

export function saveOptions(o: Options) {
  try {
    localStorage.setItem(KEY, JSON.stringify(o));
  } catch {
    // Nothing to be done; the options still apply for this visit.
  }
}

function guessQuality(): QualityName {
  const cores = navigator.hardwareConcurrency || 4;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  if (mobile) return 'low';
  if (cores >= 12) return 'high';
  if (cores >= 6) return 'medium';
  return 'low';
}

/**
 * Lowers the render resolution when frames run slow and raises it again when there is headroom,
 * so the game stays smooth on whatever it finds itself running on.
 */
export class AdaptiveResolution {
  scale = 1;
  private acc = 0;
  private frames = 0;
  private cool = 0;

  constructor(
    private min = 0.6,
    private max = 1,
  ) {}

  /** Feed the real frame time; returns the scale to use. */
  update(dt: number): number {
    this.acc += dt;
    this.frames++;
    this.cool -= dt;
    if (this.acc < 0.75) return this.scale;
    const avg = this.acc / this.frames;
    this.acc = 0;
    this.frames = 0;
    if (this.cool > 0) return this.scale;
    if (avg > 1 / 48 && this.scale > this.min) {
      this.scale = Math.max(this.min, this.scale - 0.1);
      this.cool = 1.5;
    } else if (avg < 1 / 58 && this.scale < this.max) {
      this.scale = Math.min(this.max, this.scale + 0.05);
      this.cool = 3;
    }
    return this.scale;
  }
}
