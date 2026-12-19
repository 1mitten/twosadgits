/**
 * Every sound in Two Sad Gits is synthesised with WebAudio — no audio files. One-shot slapstick
 * effects built from noise bursts, tones and pitch sweeps; gibberish voices from formant
 * synthesis; a plodding honky-tonk pub piano that is scheduled a little ahead of the audio clock
 * and gets busier as somebody closes in on a pint.
 */

export type Sfx =
  | 'coin' // one small coin picked up: bright short clink
  | 'coinBig' // a pound or two: richer double clink
  | 'scatter' // a pocketful of change hitting the floor and rolling
  | 'rummage' // searching: cloth/drawer rustle, ~0.3 s (called repeatedly while searching)
  | 'empty' // searched and found nothing: deflated two-note "wah-wah"
  | 'pickup'
  | 'drop'
  | 'set' // a trap being rigged: ratchet/creak click
  | 'bonk' // empty metal bucket on a skull: hollow metallic bonk with a ring
  | 'splash' // bucket of water: big splash
  | 'splashWee' // same but with a comedy descending "squelch" tail
  | 'thwack' // broom handle to the face: wooden crack
  | 'slip' // feet going: rising slide-whistle then thud
  | 'tumble' // falling down a whole staircase: a run of ~8 thuds getting faster, then a crash
  | 'swing' // the Nutcracker winding up: whoosh
  | 'nuts' // impact: dull thud + a cartoon cracked-walnut click
  | 'choir' // a single pure boy-soprano "aaah" note, ~2.2 s, slightly rising, with reverb-ish tail
  | 'birds' // tweeting birds circling a head, ~1.5 s
  | 'ting' // cricket box deflecting: bright metallic ting with long ring
  | 'snap' // mousetrap: sharp snap
  | 'umbrella' // umbrella taking a hit: fwump + fabric rip
  | 'glue' // straining at a stuck coin then pinging off: creaky stretch + boing
  | 'trip' // tripping over a bin: plastic clatter
  | 'shove' // "oof" push: short air whoosh + thump
  | 'disarm' // trap made safe: two soft clicks
  | 'spot' // noticed a trap: quick rising "!" blip
  | 'fill' // tap running into a bucket ~1.2 s
  | 'wee' // a thin stream into a metal bucket ~2 s (comic, pitch slowly rising as it fills)
  | 'wash' // shower/hose spray ~1.5 s
  | 'drink' // glug glug glug + can crush
  | 'fuseOff' // clunk + power-down whine
  | 'fuseOn' // clunk + fluorescent flicker hum up
  | 'bell' // pub last-orders hand bell: 3 loud rings
  | 'bellWarn' // one distant ring
  | 'doorSlam'
  | 'bounced' // being thrown out: thud + sad trombone 3 notes
  | 'funded' // "enough for a pint!": cash-register ka-ching + triumphant 3-note rise
  | 'pour' // a pint being poured ~2.5 s
  | 'static' // telly static, ~3 s
  | 'ui'
  | 'whoosh'
  | 'impact'; // generic heavy cinematic hit used with slow motion

export type Voice = 'mutter' | 'yelp' | 'wheeze' | 'cackle' | 'ooh' | 'groan' | 'ahh' | 'sigh' | 'oi' | 'squeak';

export type Surface = 'wood' | 'carpet' | 'tile' | 'grass' | 'stone';
export type Sting = 'win' | 'lose' | 'nobody' | 'drama';

export interface MusicState {
  /** 0 = menu or between matches (quiet, relaxed loop), 1 = match under way, 2 = someone is close to a pint, 3 = someone has enough: double time. */
  intensity: 0 | 1 | 2 | 3;
  /** After last orders: add a ticking urgency layer. */
  lastOrders: boolean;
  /** Lights are out in the house: duck and low-pass the music. */
  dark: boolean;
  /** Slow motion factor 0..1 (1 = normal speed). Pitch/slow everything a little when < 1. */
  timeScale: number;
  paused: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const rnd = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)];
const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

// Bus levels. The music sits about 14 dB under the effects so a bonk always reads over the piano.
const MASTER = 0.85;
const SFX = 0.9;
const MUSIC = 0.075;
const STING = 0.6;
const VOICE = 2.6;

// Partial ratios for struck metal: a hand bell, a galvanised bucket, a coin.
const BELL = [1, 2.01, 2.76, 4.1, 5.43];
const BUCKET = [1, 1.52, 2.53, 3.61];
const COIN = [1, 1.47, 2.09, 2.56];

/** How much of each effect goes to the shared room; anything not listed gets a touch. */
const ROOM: Partial<Record<Sfx, number>> = {
  choir: 0.9,
  bell: 0.4,
  bellWarn: 1,
  impact: 0.5,
  doorSlam: 0.35,
  tumble: 0.25,
  bonk: 0.25,
  ting: 0.3,
  static: 0,
  ui: 0,
};

// -------------------------------------------------------------------------------------------
// the tune: 16 bars of music hall in C, two chords a bar, eight quavers a bar
// -------------------------------------------------------------------------------------------
interface Chord {
  root: number;
  /** The other bass note of the oom-pah. */
  alt: number;
  third: number;
  /** Dominant sevenths walk down through the flat seventh. */
  dom: boolean;
  pah: number[];
}
const C: Chord = { root: 48, alt: 43, third: 4, dom: false, pah: [55, 60, 64] };
const C7: Chord = { root: 48, alt: 52, third: 4, dom: true, pah: [58, 60, 64] };
const F: Chord = { root: 41, alt: 48, third: 4, dom: false, pah: [57, 60, 65] };
const Fm: Chord = { root: 41, alt: 48, third: 3, dom: false, pah: [56, 60, 65] };
const A7: Chord = { root: 45, alt: 52, third: 4, dom: true, pah: [55, 61, 64] };
const D7: Chord = { root: 50, alt: 45, third: 4, dom: true, pah: [57, 60, 66] };
const G7: Chord = { root: 43, alt: 50, third: 4, dom: true, pah: [55, 59, 65] };

const BARS = 16;
// prettier-ignore
const PROG: Chord[] = [
  C, C,   C, C,   F, F,   C, C,
  C, C,   A7, A7, D7, D7, G7, G7,
  C, C,   C7, C7, F, F,   Fm, Fm,
  C, C,   A7, A7, D7, G7, C, G7,
];
// prettier-ignore
const MELODY: number[] = [
  67, 72, 76, 79, 76, 0, 72, 0,
  81, 0, 79, 76, 79, 0, 0, 0,
  69, 72, 77, 81, 77, 0, 72, 0,
  79, 0, 76, 72, 76, 0, 0, 0,
  67, 72, 76, 79, 76, 0, 72, 0,
  81, 0, 79, 76, 73, 0, 76, 0,
  78, 0, 81, 78, 74, 0, 78, 0,
  79, 0, 77, 74, 71, 0, 67, 0,
  72, 0, 76, 0, 79, 76, 72, 76,
  79, 0, 82, 0, 79, 0, 76, 0,
  81, 0, 81, 79, 77, 0, 81, 0,
  80, 0, 80, 79, 77, 0, 80, 0,
  79, 0, 76, 79, 84, 0, 79, 0,
  81, 0, 79, 76, 73, 0, 69, 0,
  74, 78, 81, 0, 79, 77, 74, 71,
  72, 0, 84, 0, 79, 0, 74, 0,
];
/** A crotchet bass line per bar that walks to the next bar's root, for when things hot up. */
const WALK: number[][] = [];
for (let b = 0; b < BARS; b++) {
  const a = PROG[b * 2];
  const c = PROG[b * 2 + 1];
  const n = PROG[((b + 1) % BARS) * 2];
  const r = a.root;
  if (a !== c) WALK.push([r, r + a.third, c.root, n.root - 1]);
  else if (n.root === r) WALK.push([r, r + a.third, r + 7, r + 9]);
  else if (n.root > r) WALK.push([r, r + a.third, r + 7, n.root - 1]);
  else WALK.push([r, r - (a.dom ? 2 : 1), r - 3, r - 5]);
}
const TEMPO = [92, 104, 112, 150];

// -------------------------------------------------------------------------------------------
// voices
// -------------------------------------------------------------------------------------------
/** First three formants of each vowel for a grown man; scaled per character. `y` is the "uh" of a grunt. */
const VOWELS = {
  a: [800, 1250, 2600],
  e: [520, 1850, 2550],
  i: [300, 2250, 3000],
  o: [480, 880, 2500],
  u: [340, 780, 2300],
  y: [620, 1250, 2450],
};
type Vowel = keyof typeof VOWELS;
const MUMBLE: Vowel[] = ['y', 'o', 'u', 'a', 'e', 'y'];

interface Syl {
  /** Start, seconds from the top of the utterance. */
  s: number;
  dur: number;
  /** Pitch contour as multiples of the speaker's base pitch, spread evenly over the syllable. */
  p: number[];
  v: Vowel;
  /** Glide to a second vowel ("oi"). */
  v2?: Vowel;
  vol: number;
  /** Breath noise through the same mouth: an "h", a wheeze, a sigh. */
  air?: number;
  /** Fade over the whole syllable instead of holding it. */
  die?: boolean;
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private musicLp!: BiquadFilterNode;
  private stingBus!: GainNode;
  private roomIn!: GainNode;
  private noiseBuf!: AudioBuffer;
  private pianoWave!: PeriodicWave;
  private muted = false;
  private hidden = false;
  private retryT = 0;
  private graceUntil = 0;
  private asleep = false;
  /** When each effect last fired, so a doubled event does not double the volume. */
  private last = new Map<string, number>();

  // Where the helpers below write: every one-shot sets these once, then describes itself in
  // seconds from its own start. Slow motion stretches the times and drops the pitch for free.
  private dst!: AudioNode;
  private t0 = 0;
  private k = 1;
  private p = 1;
  private rate = 1;

  private musicOn = true;
  private duckUntil = 0;
  private nextStep = 0;
  private mStep = 0;
  private barLevel = 0;
  private barBeat = 60 / TEMPO[0];
  private barTick = false;

  /**
   * Creates the audio graph, or wakes it. Browsers only let audio start from a user gesture, so a
   * context that comes up suspended is woken again by the next call and by a slow retry in `update()`.
   */
  unlock(): void {
    if (this.ctx) {
      this.wake(true);
      return;
    }
    if (typeof window === 'undefined') return;
    try {
      const AC = window.AudioContext ?? (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;

      // Everything meets at a limiter so a staircase, a bucket and a bell at once never clip. The
      // master gain comes after it: mute is then a hard zero whatever the limiter is doing.
      const limiter = ctx.createDynamicsCompressor();
      limiter.threshold.value = -9;
      limiter.knee.value = 5;
      limiter.ratio.value = 16;
      limiter.attack.value = 0.002;
      limiter.release.value = 0.14;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER;
      limiter.connect(this.master).connect(ctx.destination);

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = SFX;
      this.sfxBus.connect(limiter);
      this.stingBus = ctx.createGain();
      this.stingBus.gain.value = STING;
      this.stingBus.connect(limiter);
      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = 0;
      this.musicLp = ctx.createBiquadFilter();
      this.musicLp.type = 'lowpass';
      this.musicLp.frequency.value = 14000;
      this.musicBus.connect(this.musicLp).connect(limiter);

      // The room: two delay lines feeding each other through a damping filter. Not a reverb, but
      // enough of a tail to put the bell down the road and the choir in a church.
      this.roomIn = ctx.createGain();
      const damp = ctx.createBiquadFilter();
      damp.type = 'lowpass';
      damp.frequency.value = 2600;
      const back = ctx.createGain();
      back.gain.value = 0.34;
      const wet = ctx.createGain();
      wet.gain.value = 0.55;
      for (const time of [0.067, 0.113]) {
        const d = ctx.createDelay(0.25);
        d.delayTime.value = time;
        this.roomIn.connect(d);
        back.connect(d);
        d.connect(damp);
      }
      damp.connect(back);
      damp.connect(wet).connect(limiter);

      // shared white-noise buffer
      const len = ctx.sampleRate * 2;
      this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      // a struck string: strong low harmonics, a long thin tail of high ones
      const harm = [0, 1, 0.52, 0.34, 0.2, 0.15, 0.09, 0.07, 0.045, 0.03, 0.02, 0.012];
      this.pianoWave = ctx.createPeriodicWave(new Float32Array(harm.length), new Float32Array(harm));

      this.wake(true);
    } catch {
      this.ctx = null; // audio is optional — the game runs silent
    }
  }

  private wake(gesture = false): void {
    const ctx = this.ctx;
    if (!ctx || this.hidden || ctx.state === 'closed') return;
    // a suspend we asked for may not have landed yet, in which case the state still reads 'running'
    if (ctx.state === 'running' && !this.asleep) return;
    this.asleep = false;
    this.retryT = 1;
    if (gesture) this.graceUntil = performance.now() + 300;
    ctx.resume().catch(() => {});
  }

  /**
   * The context, but only while it is producing sound, so nothing queues up behind a locked or
   * hidden tab. The one exception is the moment after a gesture: a context takes a few milliseconds
   * to start, and the click that unlocked it deserves its own blip.
   */
  private live(): AudioContext | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    if (ctx.state === 'running') return ctx;
    return ctx.state === 'suspended' && !this.hidden && performance.now() < this.graceUntil ? ctx : null;
  }

  /** The limiter fades in over the context's first tenth of a second; nothing starts before that. */
  private now(ctx: AudioContext): number {
    return Math.max(ctx.currentTime, 0.1);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.ctx) this.master.gain.setTargetAtTime(muted ? 0 : MASTER, this.ctx.currentTime, 0.05);
  }

  /** Silence everything while the page is in the background, where no frame runs to turn it down. */
  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    const ctx = this.ctx;
    if (!ctx) return;
    if (hidden) {
      if (ctx.state === 'running') {
        this.asleep = true;
        ctx.suspend().catch(() => {});
      }
    } else {
      this.wake();
    }
  }

  /** Per-frame: follow the match with the music bus and schedule the piano a little ahead of the clock. */
  update(dt: number, music: MusicState): void {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state !== 'running') {
      // still locked: a browser may allow it later without telling us, so ask again now and then
      this.retryT -= dt;
      if (this.retryT <= 0) this.wake();
      return;
    }
    try {
      const t = ctx.currentTime;
      const ts = Number.isFinite(music.timeScale) ? clamp(music.timeScale, 0, 1) : 1;
      this.rate = 0.62 + 0.38 * ts;
      const playing = this.musicOn && !music.paused;
      const level = playing ? (t < this.duckUntil ? 0.15 : 1) * (music.dark ? 0.5 : 1) : 0;
      this.musicBus.gain.setTargetAtTime(MUSIC * level, t, 0.1);
      this.musicLp.frequency.setTargetAtTime(music.dark ? 520 : 14000, t, 0.25);
      if (playing) this.schedule(t, music);
    } catch {
      // a sound must never take the frame down with it
    }
  }

  /** One-shot sound effect. A no-op before `unlock()`. */
  sfx(name: Sfx, pan = 0, gain = 1): void {
    const ctx = this.live();
    if (!ctx || !this.fresh(name, ctx.currentTime)) return;
    try {
      this.begin(this.bus(pan, gain, ROOM[name] ?? 0.12), this.now(ctx));
      this.play(name);
    } catch {
      // as above
    }
  }

  /** Gibberish voice. who 0 = Kev (younger, higher, nasal), 1 = Baz (lower, gruffer). */
  voice(who: 0 | 1, kind: Voice, pan = 0): void {
    const ctx = this.live();
    if (!ctx || !this.fresh(kind + who, ctx.currentTime)) return;
    try {
      this.begin(this.bus(pan, VOICE, 0.14), this.now(ctx));
      this.speak(who === 1 ? 1 : 0, this.script(kind));
    } catch {
      // as above
    }
  }

  /** Footstep. Quiet when creeping, squelchy when wet. */
  step(surface: Surface, pan: number, creeping: boolean, wet: boolean): void {
    const ctx = this.live();
    if (!ctx) return;
    try {
      this.begin(this.bus(pan, creeping ? 0.25 : 0.8, 0.08), this.now(ctx));
      const v = rnd(0.85, 1.12); // no two steps the same
      switch (surface) {
        case 'wood':
          this.tone(0, 125 * v, 0.07, 'sine', 0.32, 70);
          this.noise(0, 0.035, 0.2, 'bandpass', 850 * v, 600, 1.4);
          // the one loose floorboard, always when you least want it
          if (Math.random() < 0.07) this.creak(0.03, 0.2, 0.5, 48, 72);
          break;
        case 'carpet':
          this.noise(0, 0.08, 0.75, 'lowpass', 520 * v, 240, 0.7, 0.008);
          break;
        case 'tile':
          this.noise(0, 0.025, 0.4, 'bandpass', 2600 * v, 2000, 2);
          this.tone(0, 640 * v, 0.025, 'triangle', 0.16, 420);
          break;
        case 'grass':
          this.noise(0, 0.1, 0.16, 'highpass', 2800 * v, 4400, 0.7, 0.02);
          this.noise(0, 0.05, 0.16, 'lowpass', 400, 250);
          break;
        case 'stone':
          this.noise(0, 0.035, 0.26, 'bandpass', 1400 * v, 1000, 1);
          this.tone(0, 190 * v, 0.045, 'sine', 0.2, 110);
          break;
      }
      if (wet) {
        this.noise(0.01, 0.11, 0.4, 'bandpass', 500, 1600, 6, 0.03);
        this.drip(0.04, rnd(300, 520), 0.14);
      }
    } catch {
      // as above
    }
  }

  /** One-off musical stings that duck the loop while they play. */
  sting(kind: Sting): void {
    const ctx = this.live();
    if (!ctx) return;
    try {
      const t = this.now(ctx) + 0.04;
      this.begin(this.bus(0, 1, 0.3, this.stingBus), t, false);
      this.duckUntil = t + this.playSting(kind);
    } catch {
      // as above
    }
  }

  /** Stop the music loop (used when an ending starts). `resumeMusic()` starts it again from the top. */
  stopMusic(): void {
    this.musicOn = false;
  }

  resumeMusic(): void {
    if (this.musicOn) return;
    this.musicOn = true;
    this.mStep = 0;
    this.nextStep = 0;
  }

  /** False if the same sound fired within the last 30 ms. */
  private fresh(key: string, t: number): boolean {
    const was = this.last.get(key);
    if (was !== undefined && t >= was && t - was < 0.03) return false;
    this.last.set(key, t);
    return true;
  }

  // -----------------------------------------------------------------------------------------
  // building blocks
  // -----------------------------------------------------------------------------------------
  /** Point the helpers at an output and a start time. */
  private begin(dst: AudioNode, t0: number, slow = true): void {
    this.dst = dst;
    this.t0 = t0;
    this.p = slow ? this.rate : 1;
    this.k = 1 / this.p;
  }

  /** A private output for one sound: level, pan, and a send to the room. Dropped when its sources end. */
  private bus(pan: number, gain: number, room: number, dest: AudioNode = this.sfxBus): GainNode {
    const ctx = this.ctx!;
    const g = ctx.createGain();
    g.gain.value = Number.isFinite(gain) ? clamp(gain, 0, 4) : 1;
    const pn = ctx.createStereoPanner();
    pn.pan.value = Number.isFinite(pan) ? clamp(pan, -1, 1) : 0;
    g.connect(pn).connect(dest);
    if (room > 0) {
      const send = ctx.createGain();
      send.gain.value = room;
      pn.connect(send).connect(this.roomIn);
    }
    return g;
  }

  /** Percussive by default (fast in, exponential out); with `rel` it holds its level and lets go at the end. */
  private env(g: AudioParam, t: number, d: number, vol: number, attack: number, rel: number): void {
    const a = Math.min(attack, d * 0.8);
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(vol, t + a);
    if (rel > 0) {
      g.setValueAtTime(vol, t + d - Math.min(rel, (d - a) * 0.9));
      g.linearRampToValueAtTime(0.0001, t + d);
    } else {
      g.exponentialRampToValueAtTime(0.0001, t + d);
    }
  }

  private tone(s: number, f0: number, dur: number, type: OscillatorType, vol: number, f1 = f0, attack = 0.003, rel = 0): void {
    const ctx = this.ctx!;
    const t = this.t0 + s * this.k;
    const d = dur * this.k;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0 * this.p, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * this.p), t + d);
    const g = ctx.createGain();
    this.env(g.gain, t, d, vol, attack, rel);
    o.connect(g).connect(this.dst);
    o.start(t);
    o.stop(t + d + 0.02);
  }

  private noise(s: number, dur: number, vol: number, type: BiquadFilterType, f0: number, f1 = f0, q = 0.8, attack = 0.003, rel = 0): void {
    const ctx = this.ctx!;
    const t = this.t0 + s * this.k;
    const d = dur * this.k;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(clamp(f0 * this.p, 20, 16000), t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(clamp(f1 * this.p, 20, 16000), t + d);
    const g = ctx.createGain();
    this.env(g.gain, t, d, vol, attack, rel);
    src.connect(f).connect(g).connect(this.dst);
    src.start(t, Math.random() * 1.9);
    src.stop(t + d + 0.02);
  }

  /** A pitched voice following a breakpoint contour [seconds, hz, seconds, hz, …]: slide whistles, whines, boings. `rel` 0 = plucked. */
  private glide(s: number, pts: number[], type: OscillatorType, vol: number, attack = 0.02, rel = 0.06, vibHz = 0, vibDepth = 0): void {
    const ctx = this.ctx!;
    const t = this.t0 + s * this.k;
    const d = pts[pts.length - 2] * this.k;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(pts[1] * this.p, t);
    for (let i = 2; i < pts.length; i += 2) o.frequency.exponentialRampToValueAtTime(Math.max(20, pts[i + 1] * this.p), t + pts[i] * this.k);
    const g = ctx.createGain();
    this.env(g.gain, t, d, vol, attack, rel);
    if (vibHz > 0) {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = vibHz;
      const depth = ctx.createGain();
      depth.gain.value = vibDepth * this.p;
      lfo.connect(depth).connect(o.frequency);
      lfo.start(t);
      lfo.stop(t + d + 0.02);
    }
    o.connect(g).connect(this.dst);
    o.start(t);
    o.stop(t + d + 0.02);
  }

  /**
   * Two detuned saws through a low-pass that opens with the note: trombones, tubas, a fanfare.
   * With `f1` the note sags after a third of its length; `wah` waggles a plunger mute over the bell.
   */
  private brass(s: number, f0: number, dur: number, vol: number, f1 = f0, wah = false): void {
    const ctx = this.ctx!;
    const t = this.t0 + s * this.k;
    const d = dur * this.k;
    const f = f0 * this.p;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = wah ? 6 : 1.2;
    lp.frequency.setValueAtTime(f * (wah ? 1.1 : 1.5), t);
    lp.frequency.exponentialRampToValueAtTime(f * (wah ? 4.5 : 6), t + (wah ? d * 0.3 : Math.min(0.08, d * 0.3)));
    lp.frequency.exponentialRampToValueAtTime(f * (wah ? 1.2 : 2.4), t + d);
    const g = ctx.createGain();
    this.env(g.gain, t, d, vol, 0.03, 0.07);
    for (const cents of [-6, 7]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = cents;
      o.frequency.setValueAtTime(f, t);
      if (f1 !== f0) {
        o.frequency.setValueAtTime(f, t + d * 0.35);
        o.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * this.p), t + d);
      }
      o.connect(lp);
      o.start(t);
      o.stop(t + d + 0.02);
    }
    lp.connect(g).connect(this.dst);
  }

  /** A slow saw is a train of clicks; through a narrow band-pass that is a dry hinge, a floorboard, a rope under strain. */
  private creak(s: number, dur: number, vol: number, f0: number, f1: number): void {
    const ctx = this.ctx!;
    const t = this.t0 + s * this.k;
    const d = dur * this.k;
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(f0 * this.p, t);
    o.frequency.linearRampToValueAtTime(f1 * this.p, t + d);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1700 * this.p;
    f.Q.value = 7;
    const g = ctx.createGain();
    this.env(g.gain, t, d, vol * 3, 0.03, 0.05); // the filter throws nearly all of it away
    o.connect(f).connect(g).connect(this.dst);
    o.start(t);
    o.stop(t + d + 0.02);
  }

  /** Struck metal: a few inharmonic partials, the higher ones quieter and dying first. */
  private ring(s: number, f: number, dur: number, vol: number, ratios: readonly number[] = BELL): void {
    ratios.forEach((r, i) => this.tone(s, f * r, dur / (1 + i * 0.6), 'sine', vol / (1 + i * 0.8), f * r, 0.002));
  }

  private click(s: number, f: number, vol: number, q = 3): void {
    this.noise(s, 0.018, vol, 'bandpass', f, f, q, 0.001);
  }

  /** Something soft and heavy meeting something hard. */
  private thud(s: number, f: number, vol: number, dur = 0.14): void {
    this.tone(s, f, dur, 'sine', vol, f * 0.45);
    this.noise(s, dur * 0.6, vol * 0.5, 'lowpass', f * 5, f * 2);
  }

  /** A water drop is a sine that chirps upward. */
  private drip(s: number, f: number, vol: number): void {
    this.tone(s, f, 0.05, 'sine', vol, f * 1.7, 0.004);
  }

  /**
   * A neglected upright: two strings per note that never quite agree, and every key out by its own
   * fixed amount, so the same notes are sour every time round — like the real thing.
   */
  private piano(s: number, notes: readonly number[], dur: number, vol: number): void {
    const ctx = this.ctx!;
    const t = this.t0 + s * this.k;
    const d = dur * this.k;
    const peak = (vol * 0.5) / Math.sqrt(notes.length);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.exponentialRampToValueAtTime(peak * 0.38, t + Math.min(0.09, d * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    const top = hz(notes[notes.length - 1]) * this.p;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(Math.min(9000, top * 7), t);
    lp.frequency.exponentialRampToValueAtTime(Math.min(4200, top * 2.5), t + d);
    for (const n of notes) {
      const sour = (((n * 7) % 5) - 2) * 2.5;
      for (const cents of [sour, sour + 9 + (n % 3) * 2.5]) {
        const o = ctx.createOscillator();
        o.setPeriodicWave(this.pianoWave);
        o.frequency.value = hz(n) * this.p;
        o.detune.value = cents;
        o.connect(lp);
        o.start(t);
        o.stop(t + d + 0.02);
      }
    }
    lp.connect(g).connect(this.dst);
  }

  // -----------------------------------------------------------------------------------------
  // one-shots
  // -----------------------------------------------------------------------------------------
  private play(name: Sfx): void {
    switch (name) {
      case 'coin':
        this.click(0, 6500, 0.14);
        this.ring(0, rnd(3700, 4300), 0.3, 0.2, COIN);
        break;
      case 'coinBig':
        this.click(0, 5000, 0.16);
        this.ring(0, 2550, 0.42, 0.2, COIN);
        this.ring(0.09, 3050, 0.6, 0.22, COIN);
        this.tone(0.09, 1525, 0.3, 'sine', 0.06);
        break;
      case 'scatter': {
        this.noise(0, 0.12, 0.25, 'bandpass', 3000, 1500, 1);
        for (let i = 0; i < 9; i++) this.ring(i * 0.06 + rnd(0, 0.04), rnd(2600, 5200), 0.22, 0.13, COIN);
        // the last one rolls off on its edge and rattles flat, faster and faster
        let s = 0.62;
        let gap = 0.11;
        for (let i = 0; i < 10; i++) {
          this.ring(s, 3300 + i * 40, 0.07, 0.09 - i * 0.005, COIN);
          s += gap;
          gap *= 0.8;
        }
        break;
      }
      case 'rummage': {
        let s = 0;
        for (let i = 0; i < 4; i++) {
          this.noise(s, rnd(0.05, 0.09), rnd(0.35, 0.55), 'bandpass', rnd(1200, 3800), rnd(900, 3000), 0.9, 0.015);
          s += rnd(0.05, 0.085);
        }
        if (Math.random() < 0.5) this.tone(rnd(0.04, 0.2), rnd(120, 170), 0.05, 'triangle', 0.2, 90);
        break;
      }
      case 'empty':
        this.brass(0, 233, 0.26, 0.14, 233, true);
        this.brass(0.3, 196, 0.62, 0.14, 160, true);
        break;
      case 'pickup':
        this.tone(0, 330, 0.07, 'triangle', 0.2, 560);
        this.click(0, 2600, 0.08);
        break;
      case 'drop':
        this.thud(0, 150, 0.35, 0.12);
        this.click(0, 1200, 0.1, 1.5);
        break;
      case 'set':
        for (let i = 0; i < 4; i++) this.click(i * 0.045, 2000 + i * 350, 0.45, 5);
        this.creak(0.2, 0.17, 0.7, 45, 85);
        this.tone(0.39, 240, 0.05, 'square', 0.14, 120);
        this.click(0.39, 1800, 0.45, 2);
        break;
      case 'bonk':
        this.tone(0, 210, 0.16, 'triangle', 0.55, 140);
        this.noise(0, 0.04, 0.35, 'bandpass', 900, 900, 1.2);
        this.ring(0, 560, 1.1, 0.24, BUCKET);
        this.tone(0, 568, 1, 'sine', 0.13); // a hair sharp of the bucket, so the ring wobbles
        break;
      case 'splash':
        this.splash();
        break;
      case 'splashWee':
        this.splash();
        this.noise(0.4, 0.55, 0.3, 'bandpass', 2200, 280, 7, 0.03);
        this.brass(0.4, 420, 0.55, 0.1, 105, true);
        break;
      case 'thwack':
        this.noise(0, 0.05, 0.9, 'bandpass', 1900, 1200, 1.4, 0.001);
        this.click(0, 5000, 0.4, 1);
        this.tone(0, 950, 0.04, 'triangle', 0.4, 300);
        this.tone(0, 260, 0.09, 'square', 0.12, 200);
        break;
      case 'slip':
        this.glide(0, [0, 480, 0.36, 2000], 'sine', 0.2, 0.02, 0.03, 7, 14);
        this.noise(0, 0.36, 0.04, 'bandpass', 1500, 4000, 2, 0.1);
        this.thud(0.5, 120, 0.6, 0.22);
        this.click(0.5, 900, 0.2, 1);
        break;
      case 'tumble': {
        let s = 0;
        let gap = 0.2;
        for (let i = 0; i < 8; i++) {
          this.thud(s, rnd(95, 150), 0.45, 0.12);
          this.click(s, rnd(700, 1300), 0.15, 1.5);
          s += gap;
          gap *= 0.86;
        }
        this.noise(s, 0.7, 0.55, 'lowpass', 5000, 200, 0.7);
        this.tone(s, 85, 0.45, 'sine', 0.6, 35);
        for (const d of [0.09, 0.19, 0.33, 0.52]) this.click(s + d, rnd(1800, 3200), 0.25, 2);
        this.ring(s + 0.05, 740, 0.7, 0.08, BUCKET);
        break;
      }
      case 'swing':
        this.noise(0, 0.32, 0.85, 'bandpass', 350, 2600, 2.2, 0.22);
        this.tone(0, 180, 0.3, 'sine', 0.12, 430, 0.2);
        break;
      case 'nuts':
        this.thud(0, 150, 0.65, 0.18);
        this.click(0.015, 3200, 0.5, 4);
        this.tone(0.015, 1500, 0.03, 'triangle', 0.22, 600);
        this.click(0.055, 2400, 0.4, 5);
        this.tone(0.055, 2100, 0.02, 'square', 0.06, 1500);
        break;
      case 'choir':
        // two boys a few cents apart, a little vibrato, and nearly all of it sent to the room
        this.glide(0, [0, 872, 0.5, 880, 2.2, 902], 'triangle', 0.1, 0.3, 0.7, 5.2, 6);
        this.glide(0, [0, 878, 0.5, 884, 2.2, 905], 'sine', 0.08, 0.35, 0.7, 5.6, 5);
        this.glide(0, [0, 1744, 0.5, 1760, 2.2, 1804], 'sine', 0.012, 0.4, 0.7);
        this.noise(0, 2.2, 0.012, 'bandpass', 1100, 1100, 3, 0.3, 0.7);
        break;
      case 'birds': {
        let s = 0;
        for (let i = 0; i < 10; i++) {
          const f = (i % 3 === 2 ? 3400 : 2700) + rnd(-200, 200);
          this.glide(s, [0, f, 0.035, f * 1.5, 0.08, f * 1.1], 'sine', 0.2, 0.008, 0.02);
          s += i % 3 === 2 ? 0.24 : 0.11;
        }
        break;
      }
      case 'ting':
        this.click(0, 7000, 0.25, 1);
        this.ring(0, 2150, 1.8, 0.22, BELL);
        this.tone(0, 2163, 1.6, 'sine', 0.1);
        break;
      case 'snap':
        this.click(0, 4000, 0.8, 0.8);
        this.tone(0, 1900, 0.03, 'square', 0.2, 350);
        this.tone(0.005, 320, 0.05, 'triangle', 0.3, 180);
        this.glide(0.02, [0, 640, 0.05, 760, 0.22, 600], 'triangle', 0.09, 0.003, 0, 38, 30); // the spring
        break;
      case 'umbrella':
        this.noise(0, 0.2, 0.6, 'lowpass', 700, 250, 0.8, 0.025);
        this.tone(0, 140, 0.16, 'sine', 0.4, 65);
        for (let i = 0; i < 9; i++) this.noise(0.14 + i * 0.024, 0.02, 0.26, 'bandpass', 1600 + i * 380, 1600 + i * 380, 1.5, 0.002);
        break;
      case 'glue':
        this.creak(0, 0.7, 0.9, 28, 85);
        this.glide(0, [0, 140, 0.7, 320], 'triangle', 0.06);
        this.ring(0.74, 3300, 0.35, 0.14, COIN);
        this.glide(0.74, [0, 240, 0.08, 420, 0.6, 300], 'sine', 0.3, 0.004, 0, 13, 70);
        break;
      case 'trip':
        this.tone(0, 190, 0.1, 'sine', 0.4, 90);
        [0, 0.09, 0.17, 0.29, 0.36].forEach((s, i) => {
          this.noise(s, 0.05, 0.4 - i * 0.06, 'bandpass', rnd(700, 1100), 600, 2.5);
          this.tone(s, rnd(240, 330), 0.06, 'triangle', 0.16 - i * 0.02, 210);
        });
        break;
      case 'shove':
        this.noise(0, 0.13, 0.3, 'bandpass', 500, 1700, 1.2, 0.05);
        this.thud(0.07, 135, 0.5, 0.13);
        break;
      case 'disarm':
        this.click(0, 2300, 0.4, 4);
        this.tone(0, 1250, 0.025, 'sine', 0.12);
        this.click(0.12, 1800, 0.4, 4);
        this.tone(0.12, 940, 0.03, 'sine', 0.12);
        break;
      case 'spot':
        this.tone(0, 880, 0.05, 'triangle', 0.26);
        this.tone(0.06, 1320, 0.14, 'triangle', 0.32, 1480);
        break;
      case 'fill':
        this.tone(0, 1700, 0.06, 'sine', 0.03, 2300); // the tap squeaks
        this.noise(0, 1.2, 0.26, 'bandpass', 2200, 1500, 0.6, 0.05, 0.15);
        this.noise(0, 1.2, 0.4, 'bandpass', 280, 720, 7, 0.08, 0.2); // the note of the bucket climbs as it fills
        for (let i = 0; i < 7; i++) this.drip(rnd(0.1, 1.1), rnd(350, 800), 0.07);
        break;
      case 'wee':
        this.noise(0, 2, 0.2, 'bandpass', 4200, 3600, 2.5, 0.06, 0.2);
        this.noise(0, 2, 0.6, 'bandpass', 480, 1250, 11, 0.1, 0.25);
        this.glide(0, [0, 480, 2, 1250], 'sine', 0.05, 0.1, 0.25);
        this.drip(2.1, 1500, 0.16);
        this.drip(2.28, 1800, 0.14);
        this.drip(2.55, 2100, 0.1);
        break;
      case 'wash':
        this.noise(0, 1.5, 0.22, 'highpass', 3000, 3000, 0.7, 0.08, 0.3);
        this.noise(0, 1.5, 0.12, 'bandpass', 900, 1100, 0.5, 0.08, 0.3);
        for (let i = 0; i < 8; i++) this.drip(rnd(0.1, 1.4), rnd(900, 2400), 0.04);
        break;
      case 'drink':
        for (let i = 0; i < 4; i++) {
          this.tone(i * 0.19, 115 + i * 12, 0.11, 'sine', 0.45, 270 + i * 25, 0.01);
          this.noise(i * 0.19, 0.08, 0.08, 'lowpass', 500);
        }
        this.noise(0.85, 0.16, 0.3, 'bandpass', 3200, 1800, 1.2);
        this.tone(0.85, 950, 0.1, 'square', 0.05, 520);
        for (const s of [0.86, 0.9, 0.93, 0.99]) this.click(s, rnd(3500, 6000), 0.35, 2);
        break;
      case 'fuseOff':
        this.thud(0, 110, 0.5, 0.1);
        this.click(0, 1500, 0.4, 1.5);
        this.glide(0.05, [0, 950, 0.9, 55], 'sawtooth', 0.06, 0.01, 0.25);
        this.tone(0.05, 100, 0.8, 'sine', 0.16, 30);
        break;
      case 'fuseOn':
        this.thud(0, 110, 0.5, 0.1);
        this.click(0, 1500, 0.4, 1.5);
        for (const s of [0.12, 0.2, 0.34]) {
          this.noise(s, 0.04, 0.16, 'bandpass', 2500, 2500, 3);
          this.tone(s, 4800, 0.03, 'sine', 0.06);
          this.tone(s, 100, 0.05, 'sawtooth', 0.06);
        }
        this.glide(0.45, [0, 60, 0.3, 100, 0.85, 100], 'sawtooth', 0.045, 0.1, 0.35);
        this.tone(0.48, 3900, 0.5, 'sine', 0.03);
        break;
      case 'bell':
        for (let i = 0; i < 3; i++) this.bell(i * 0.4, 0.3);
        break;
      case 'bellWarn':
        this.ring(0, 1320, 1.5, 0.08, [1, 2.01, 2.76]);
        break;
      case 'doorSlam':
        this.click(0, 3000, 0.5, 0.8);
        this.noise(0, 0.25, 0.8, 'lowpass', 2500, 180, 0.8);
        this.tone(0, 95, 0.28, 'sine', 0.7, 42);
        for (const s of [0.07, 0.12, 0.2]) this.click(s, 2200, 0.14, 3); // the letterbox
        break;
      case 'bounced':
        this.thud(0, 110, 0.65, 0.2);
        this.noise(0, 0.12, 0.35, 'lowpass', 1500, 300);
        this.brass(0.32, 233, 0.32, 0.2);
        this.brass(0.68, 220, 0.32, 0.2);
        this.brass(1.04, 208, 1.1, 0.22, 150, true);
        break;
      case 'funded':
        this.click(0, 1800, 0.45, 2);
        this.tone(0, 300, 0.05, 'square', 0.1, 150);
        this.noise(0.02, 0.1, 0.12, 'bandpass', 900, 2000, 1.5, 0.03); // the drawer
        this.ring(0.1, 2350, 0.9, 0.2, BELL);
        this.ring(0.1, 3140, 0.7, 0.12, COIN);
        this.brass(0.42, 523, 0.14, 0.13);
        this.brass(0.58, 659, 0.14, 0.13);
        this.brass(0.74, 784, 0.65, 0.15);
        this.brass(0.74, 392, 0.65, 0.1);
        this.tone(0.74, 1568, 0.65, 'triangle', 0.06);
        break;
      case 'pour':
        this.click(0, 900, 0.25, 1.5);
        this.tone(0, 180, 0.06, 'sine', 0.2, 110);
        this.noise(0.08, 2.4, 0.25, 'bandpass', 900, 1500, 0.7, 0.1, 0.3);
        this.noise(0.08, 2.4, 0.42, 'bandpass', 330, 1150, 9, 0.15, 0.3); // the glass sings higher as it fills
        this.noise(1.2, 1.4, 0.07, 'highpass', 5000, 6500, 0.7, 0.8, 0.4); // the head
        for (let i = 0; i < 8; i++) this.drip(0.2 + i * 0.27 + rnd(0, 0.1), 500 + i * 110 + rnd(0, 80), 0.06);
        break;
      case 'static':
        this.noise(0, 3, 0.14, 'highpass', 1200, 1200, 0.5, 0.02, 0.25);
        this.noise(0, 3, 0.1, 'bandpass', 3200, 2600, 0.8, 0.02, 0.25);
        this.tone(0, 50, 3, 'sawtooth', 0.025, 50, 0.02, 0.25);
        for (let i = 0; i < 10; i++) this.click(rnd(0, 2.9), rnd(2000, 6000), rnd(0.12, 0.3), 1);
        break;
      case 'ui':
        this.tone(0, 880, 0.07, 'triangle', 0.2, 1320);
        break;
      case 'whoosh':
        this.noise(0, 0.36, 0.7, 'bandpass', 2600, 240, 1.3, 0.08);
        break;
      case 'impact':
        this.tone(0, 72, 1.2, 'sine', 0.9, 26);
        this.tone(0, 144, 0.5, 'triangle', 0.3, 48);
        this.noise(0, 1, 0.6, 'lowpass', 3200, 60, 0.7);
        this.click(0, 2000, 0.35, 0.7);
        break;
    }
  }

  private splash(): void {
    this.noise(0, 0.55, 0.6, 'lowpass', 3500, 350, 0.7, 0.01);
    this.noise(0.03, 0.8, 0.18, 'highpass', 4500, 7000, 0.7, 0.05);
    this.tone(0, 110, 0.2, 'sine', 0.35, 50);
    for (let i = 0; i < 6; i++) this.drip(rnd(0.3, 1), rnd(700, 2000), 0.08);
  }

  private bell(s: number, vol: number): void {
    this.click(s, 3000, vol, 1);
    this.ring(s, 1320, 1.3, vol, BELL);
    this.tone(s, 1331, 1.1, 'sine', vol * 0.4);
  }

  // -----------------------------------------------------------------------------------------
  // stings — each returns how long the loop should stay ducked
  // -----------------------------------------------------------------------------------------
  private playSting(kind: Sting): number {
    switch (kind) {
      case 'win': {
        // a pub-singalong cadence: C, F, C over G, G7, and everybody lands on the last chord
        const b = 0.34;
        const tune: [number, number][] = [[0, 76], [0.5, 79], [1, 84], [2, 81], [2.5, 84], [3, 81], [4, 79], [4.5, 76], [5, 79], [6, 86], [6.5, 83], [7, 86]];
        for (const [at, n] of tune) this.piano(at * b, [n, n + 12], b * 1.6, 0.6);
        const left: [number, number[]][] = [[0, [36, 48]], [1, C.pah], [2, [41, 53]], [3, F.pah], [4, [43, 55]], [5, C.pah], [6, [43, 50]], [7, G7.pah]];
        for (const [at, ns] of left) this.piano(at * b, ns, b * (ns.length > 2 ? 0.9 : 1.6), ns.length > 2 ? 0.5 : 0.8);
        for (let i = 1; i < 8; i += 2) this.tamb(i * b, 0.16);
        this.piano(8 * b, [36, 48, 55, 60, 64, 67, 72, 84], 1.5, 1.6);
        for (let i = 0; i < 9; i++) this.tamb(8 * b + i * 0.065, 0.06 + i * 0.012);
        // and the "cha-cha" that every pub pianist finishes on
        this.piano(9.7 * b, [43, 55, 59, 65], 0.25, 0.9);
        this.piano(10.4 * b, [36, 48, 60, 64, 72], 1.2, 1.3);
        this.tamb(10.4 * b, 0.2);
        return 10.4 * b + 1;
      }
      case 'lose': {
        const tune: [number, number, number][] = [[0, 392, 0.5], [0.55, 311, 0.5], [1.1, 294, 0.5]];
        for (const [at, f, d] of tune) this.brass(at, f, d, 0.16, f, true);
        this.brass(1.65, 262, 1.5, 0.18, 220, true);
        this.piano(0, [48, 55, 63], 1.2, 0.7);
        this.piano(0.55, [44, 51, 60], 1.2, 0.7);
        this.piano(1.1, [43, 50, 59, 65], 1.2, 0.7);
        this.piano(1.65, [36, 43, 51, 60], 2, 0.9);
        return 3.4;
      }
      case 'nobody':
        // a tuba that runs out of puff, then lets the last of it go
        this.brass(0, 87.3, 0.36, 0.32);
        this.brass(0.44, 82.4, 0.36, 0.32);
        this.brass(0.88, 77.8, 1.7, 0.34, 36);
        this.glide(0.88, [0, 155.6, 0.6, 150, 1.7, 62], 'triangle', 0.09, 0.03, 0.3, 8, 9);
        this.noise(1.3, 1.3, 0.07, 'bandpass', 2500, 400, 3, 0.3);
        this.noise(2.7, 0.14, 0.2, 'bandpass', 600, 200, 2);
        this.tone(2.7, 70, 0.12, 'sawtooth', 0.12, 40);
        return 3.1;
      case 'drama': {
        // D minor in the low brass over a drum that will not wait
        const stab = (s: number, d: number, v: number) => [73.4, 110, 146.8, 174.6].forEach((f, i) => this.brass(s, f, d, v / (1 + i * 0.35)));
        const timp = (s: number, v: number, d = 0.28) => {
          this.tone(s, 73.4, d, 'sine', v, 66);
          this.noise(s, 0.04, v * 0.3, 'lowpass', 400);
        };
        stab(0, 1.7, 0.26);
        this.tone(0, 60, 0.9, 'sine', 0.6, 30);
        let s = 0.3;
        let gap = 0.12;
        while (s < 1.72) {
          timp(s, 0.1 + 0.3 * ((s - 0.3) / 1.4));
          s += gap;
          gap = Math.max(0.05, gap * 0.94);
        }
        timp(1.8, 0.75, 1);
        stab(1.8, 0.7, 0.3);
        this.noise(1.8, 1.1, 0.14, 'highpass', 5000, 7000);
        return 2.9;
      }
    }
  }

  // -----------------------------------------------------------------------------------------
  // voices: a buzzing larynx through three moving formants, with a random script each time
  // -----------------------------------------------------------------------------------------
  private script(kind: Voice): Syl[] {
    switch (kind) {
      case 'mutter': {
        const out: Syl[] = [];
        const n = 3 + Math.floor(Math.random() * 3);
        let s = 0;
        for (let i = 0; i < n; i++) {
          const dur = rnd(0.09, 0.17);
          const p = rnd(0.82, 1.02);
          const v2 = Math.random() < 0.4 ? pick(MUMBLE) : undefined;
          out.push({ s, dur, p: [p, p * (i === n - 1 ? 0.78 : rnd(0.92, 1.06))], v: pick(MUMBLE), v2, vol: 0.3, air: 0.06 });
          s += dur + rnd(0.02, 0.06);
        }
        return out;
      }
      case 'yelp':
        return [{ s: 0, dur: 0.3, p: [2.2, 3.2, 3, 2.1], v: 'a', vol: 1, air: 0.15 }];
      case 'wheeze':
        // a sharp intake, then all the air a man has, leaving slowly and at altitude
        return [
          { s: 0, dur: 0.07, p: [4.2, 5], v: 'i', vol: 0.5 },
          { s: 0.14, dur: 1.7, p: [3.5, 3.7, 3.3, 3.4, 2.9, 3, 2.3, 1.5], v: 'i', v2: 'u', vol: 0.6, air: 0.35, die: true },
        ];
      case 'cackle': {
        const out: Syl[] = [];
        const n = 5 + Math.floor(Math.random() * 3);
        for (let i = 0; i < n; i++) {
          const top = 2.4 - i * 0.17;
          out.push({ s: i * 0.105, dur: 0.075, p: [top, top * 0.86], v: i ? 'e' : 'a', vol: 0.9 - i * 0.06, air: 0.4 });
        }
        return out;
      }
      case 'ooh':
        return [{ s: 0, dur: 0.62, p: [1, 1.1, 1.75, 1.65], v: 'u', v2: 'o', vol: 0.8, air: 0.08 }];
      case 'groan':
        return [{ s: 0, dur: 0.95, p: [1.05, 0.98, 0.82, 0.6], v: 'y', v2: 'o', vol: 0.8, air: 0.12 }];
      case 'ahh':
        return [{ s: 0, dur: 1.25, p: [1.4, 1.25, 1.05, 0.85], v: 'a', vol: 0.55, air: 0.3, die: true }];
      case 'sigh':
        return [{ s: 0, dur: 0.9, p: [1.45, 1.1, 0.8], v: 'y', v2: 'u', vol: 0.2, air: 0.5, die: true }];
      case 'oi':
        return [{ s: 0, dur: 0.34, p: [1.5, 1.7, 2.35, 2.1], v: 'o', v2: 'i', vol: 1, air: 0.1 }];
      case 'squeak':
        return [{ s: 0, dur: 0.1, p: [5, 6.6, 6.2], v: 'i', vol: 0.7 }];
    }
  }

  private speak(who: 0 | 1, syls: Syl[]): void {
    const ctx = this.ctx!;
    const k = this.k;
    const base = (who === 0 ? 165 : 105) * this.p;
    const size = (who === 0 ? 1.14 : 0.92) * this.p; // Kev has the smaller head
    const jit = who === 0 ? 0.012 : 0.035; // Baz's pitch is never quite steady
    const start = this.t0 + syls[0].s * k;
    const lastSyl = syls[syls.length - 1];
    const end = this.t0 + (lastSyl.s + lastSyl.dur) * k + 0.05;
    const voiced = ctx.createGain();
    voiced.gain.value = 0;
    const air = ctx.createGain();
    air.gain.value = 0;
    const pitch = syls.map((sy) => sy.p.map((m) => base * m * (1 + rnd(-jit, jit))));

    // Kev: saw plus a hollow square for the adenoids. Baz: saw plus a growl an octave down.
    const larynx: [OscillatorType, number, number][] =
      who === 0
        ? [['sawtooth', 1, 0.75], ['square', 1, 0.3]]
        : [['sawtooth', 1, 0.75], ['sawtooth', 0.5, 0.5], ['square', 1.012, 0.14]];
    for (const [type, mult, level] of larynx) {
      const o = ctx.createOscillator();
      o.type = type;
      syls.forEach((sy, i) => {
        const ts = this.t0 + sy.s * k;
        const span = (sy.dur * k) / (sy.p.length - 1);
        o.frequency.setValueAtTime(pitch[i][0] * mult, ts);
        for (let j = 1; j < sy.p.length; j++) o.frequency.linearRampToValueAtTime(pitch[i][j] * mult, ts + j * span);
      });
      const g = ctx.createGain();
      g.gain.value = level;
      o.connect(g).connect(voiced);
      o.start(start);
      o.stop(end);
    }
    const breath = ctx.createBufferSource();
    breath.buffer = this.noiseBuf;
    breath.loop = true;
    breath.connect(air);
    breath.start(start, Math.random() * 1.9);
    breath.stop(end);

    [5, 9, 10].forEach((q, i) => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = q;
      for (const sy of syls) {
        const ts = this.t0 + sy.s * k;
        f.frequency.setValueAtTime(VOWELS[sy.v][i] * size, ts);
        if (sy.v2) f.frequency.linearRampToValueAtTime(VOWELS[sy.v2][i] * size, ts + sy.dur * k);
      }
      const g = ctx.createGain();
      g.gain.value = [1, who === 0 ? 0.8 : 0.5, 0.28][i];
      voiced.connect(f);
      air.connect(f);
      f.connect(g).connect(this.dst);
    });

    for (const sy of syls) {
      const ts = this.t0 + sy.s * k;
      const d = sy.dur * k;
      const te = ts + d;
      const a = Math.min(0.02, d * 0.3);
      const r = Math.min(0.06, d * 0.4);
      voiced.gain.setValueAtTime(0, ts);
      voiced.gain.linearRampToValueAtTime(sy.vol, ts + a);
      if (!sy.die) voiced.gain.setValueAtTime(sy.vol, te - r);
      voiced.gain.linearRampToValueAtTime(0, te);
      if (sy.air) {
        // loudest at the front, so every syllable starts with an "h"
        air.gain.setValueAtTime(0, ts);
        air.gain.linearRampToValueAtTime(sy.air, ts + a * 0.5);
        if (!sy.die) {
          air.gain.linearRampToValueAtTime(sy.air * 0.4, ts + Math.min(0.05, d * 0.5));
          air.gain.setValueAtTime(sy.air * 0.4, te - r);
        }
        air.gain.linearRampToValueAtTime(0, te);
      }
    }
  }

  // -----------------------------------------------------------------------------------------
  // music: quaver steps, scheduled ~150 ms ahead; level and tempo are latched on the bar line
  // -----------------------------------------------------------------------------------------
  private schedule(now: number, m: MusicState): void {
    if (this.nextStep < now + 0.01) this.nextStep = Math.max(now + 0.04, 0.1); // first run, a hitch, or back from a hidden tab
    while (this.nextStep < now + 0.15) {
      if (this.mStep % 8 === 0) {
        const lvl = clamp(Math.round(m.intensity) || 0, 0, 3);
        this.barLevel = lvl;
        this.barBeat = 60 / TEMPO[lvl];
        this.barTick = m.lastOrders;
      }
      const sd = this.barBeat / 2;
      this.playStep(this.nextStep, this.mStep, sd);
      this.mStep = (this.mStep + 1) % (BARS * 8);
      this.nextStep += sd / this.rate;
    }
  }

  private playStep(t: number, step: number, sd: number): void {
    const lvl = this.barLevel;
    const bar = step >> 3;
    const st = step & 7;
    const ch = PROG[bar * 2 + (st >> 2)];
    const off = st & 1;
    // off-beat quavers drag, the way a pub pianist does, until there is no time left to
    const swing = off && lvl < 3 ? sd * 0.24 : 0;
    this.begin(this.musicBus, t);

    // left hand
    if (lvl === 0) {
      if (st === 0) this.piano(0, [ch.root], sd * 5, 0.5);
      if (st === 4) this.piano(0, ch.pah, sd * 2.5, 0.26);
    } else if (lvl === 3) {
      // double time: an oom-pah on every beat instead of every two
      if (off) this.piano(0, ch.pah, sd * 0.9, 0.3);
      else this.piano(0, [st & 2 ? ch.alt : ch.root], sd * 1.6, 0.62);
    } else {
      if (lvl === 2 && !off) {
        const n = WALK[bar][st >> 1];
        this.piano(0, [n], sd * 1.9, 0.6);
        this.tone(0, hz(n), sd * 1.5, 'triangle', 0.1);
      } else if (lvl === 1 && (st === 0 || st === 4)) {
        const second = st === 4 && PROG[bar * 2] === ch;
        this.piano(0, [second ? ch.alt : ch.root], sd * 3, 0.62);
      }
      if (st === 2 || st === 6) this.piano(0, ch.pah, sd * 1.2, 0.32);
    }

    // right hand
    const n = MELODY[step];
    if (n && (lvl > 0 || !off)) {
      let len = 1;
      while (len < 4 && !MELODY[(step + len) % MELODY.length]) len++;
      // crush a semitone into the first note of every other bar
      const grace = st === 0 && !(bar & 1) && lvl > 0 ? 0.04 : 0;
      if (grace) this.piano(0, [n - 1], 0.09, 0.2);
      this.piano(swing + grace, [n], sd * (len + 0.6), lvl === 0 ? 0.38 : 0.52);
      if (lvl >= 2) this.piano(swing + grace, [n + 12], sd * len, 0.17);
    }

    // spoons, tambourine and the clock behind the bar
    if (lvl >= 2) {
      if (st === 0 || st === 4) this.block(0, 0.2);
      else if (st !== 1 && st !== 5) this.spoons(swing, off ? 0.1 : 0.16);
    }
    if (lvl === 3) this.tamb(0, off ? 0.15 : 0.07);
    if (this.barTick && !off) this.tick(0, !(st & 2));
  }

  private block(s: number, vol: number): void {
    this.tone(s, 1100, 0.05, 'sine', vol, 900, 0.001);
    this.noise(s, 0.015, vol * 0.5, 'bandpass', 1500, 1500, 3, 0.001);
  }

  private spoons(s: number, vol: number): void {
    this.noise(s, 0.02, vol, 'bandpass', 3200, 3200, 4, 0.001);
    this.tone(s, 2300, 0.02, 'triangle', vol * 0.5, 2300, 0.001);
  }

  private tamb(s: number, vol: number): void {
    this.noise(s, 0.09, vol, 'highpass', 7000, 7000, 0.7, 0.002);
    this.tone(s, 6200, 0.05, 'square', vol * 0.12, 6200, 0.002);
  }

  private tick(s: number, tock: boolean): void {
    this.tone(s, tock ? 1900 : 2400, 0.025, 'square', 0.07, tock ? 1900 : 2400, 0.001);
    this.noise(s, 0.008, 0.1, 'highpass', 4000, 4000, 0.7, 0.001);
  }
}
