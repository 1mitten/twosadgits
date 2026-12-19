/**
 * Comic timing. The sim says what happened; this decides how it lands: the freeze, the zoom, the
 * noise, the word on the screen, who laughs, and when to cut to the other room.
 */
import * as THREE from 'three';
import type { GameAudio, MusicState, Sfx, Voice } from '../audio/GameAudio';
import { BAR_X, PUB_DOOR_X, SPOTS, STOREY } from '../sim/House';
import { PINT, fmtMoney, trapName, type SimEvent, type StunKind, type World } from '../sim/World';
import type { Hud } from '../ui/Hud';
import type { GameView } from './GameView';

export interface Tally {
  found: number;
  hits: number;
  landed: number;
  own: number;
}

const HIT_WORD: Record<StunKind, string[]> = {
  bonk: ['BONK!', 'DONG!', 'CLANG!'],
  soaked: ['SPLOOSH!', 'SOAKED!', 'DRENCHED!'],
  weed: ['MINGING!', 'OH, THAT IS WARM', 'EURGH!'],
  face: ['THWACK!', 'SMACK!', 'RIGHT IN THE FACE'],
  slip: ['WHOOPS!', 'WAHEY!', 'UPSADAISY!'],
  tumble: ['AAAARGH!', 'ALL THE WAY DOWN'],
  nuts: ['RIGHT IN THE VEGETABLES', 'THE CROWN JEWELS', 'MIND THE PLUMS'],
  glued: ['STUCK!', 'IT IS GLUED, YOU PLUM'],
  trip: ['OOF!', 'WALLOP!'],
  bounced: ['SLING YER HOOK', 'NOT TONIGHT'],
  fall: ['TIMBER!', 'GRAVITY, THAT IS', 'MIND THE BEGONIAS'],
  crash: ['CRASH!', 'WRITE-OFF!', 'NO CLAIMS BONUS'],
};

const HIT_SFX: Record<StunKind, Sfx> = {
  bonk: 'bonk',
  soaked: 'splash',
  weed: 'splashWee',
  face: 'thwack',
  slip: 'slip',
  tumble: 'tumble',
  nuts: 'nuts',
  glued: 'glue',
  trip: 'trip',
  bounced: 'bounced',
  fall: 'tumble',
  crash: 'tumble',
};

export class Director {
  /** Multiplier on game time: 0 during a hit-stop, low during slow motion. */
  timeScale = 1;
  tally: [Tally, Tally] = [blank(), blank()];
  /** Which player is the person at the keyboard; -1 while the game plays itself behind the menu. */
  human = 0;
  /**
   * Two machines are playing this match. Freezes and slow motion then apply to every hit, seen
   * or not, so that both machines slow down together and neither is left waiting for the other.
   */
  shared = false;
  /** Voice set for each player: 0 = Kev, 1 = Baz. */
  voices: [0 | 1, 0 | 1] = [0, 1];
  names: [string, string] = ['Kev', 'Baz'];
  private clock = 0;
  private freeze = 0;
  private slowUntil = 0;
  private slowTo = 1;
  private timers: { at: number; fn: () => void }[] = [];
  private ringing = false;
  private ringT = 0;
  private camUntil = 0;
  private rummageT = 0;
  private wordSeed = 0;
  private scr = { x: 0, y: 0, on: false };
  private at = new THREE.Vector3();
  private ended = false;

  constructor(
    private view: GameView,
    private hud: Hud,
    private audio: GameAudio,
  ) {
    view.onStep = (p, surface, creeping, wet) => {
      if (this.human < 0) return;
      const s = this.view.screenOf(p, this.scr);
      if (!s.on && p !== this.human) return;
      this.audio.step(surface, this.panOf(s.x), creeping, wet);
    };
  }

  reset() {
    this.tally = [blank(), blank()];
    this.timers = [];
    this.freeze = 0;
    this.slowUntil = 0;
    this.timeScale = 1;
    this.camUntil = 0;
    this.ended = false;
    this.view.shot = null;
    this.view.trapCam.on = false;
    this.hud.clear();
  }

  private after(seconds: number, fn: () => void) {
    this.timers.push({ at: this.clock + seconds, fn });
  }

  private panOf(x: number): number {
    return Math.max(-1, Math.min(1, (x - 0.5) * 1.7));
  }

  /** Play a sound where a player is; quieter if they are out of shot. */
  private sfxAt(p: number, name: Sfx, gain = 1) {
    const s = this.view.screenOf(p, this.scr);
    this.audio.sfx(name, this.panOf(s.x), s.on ? gain : gain * 0.4);
  }

  private say(p: number, kind: Voice) {
    const s = this.view.screenOf(p, this.scr);
    if (!s.on && p !== this.human) return;
    this.audio.voice(this.voices[p], kind, this.panOf(s.x));
  }

  private word(list: string[]): string {
    return list[this.wordSeed++ % list.length];
  }

  private slow(scale: number, seconds: number) {
    this.slowTo = scale;
    this.slowUntil = this.clock + seconds;
  }

  /** Above a player's head. */
  private over(p: number, lift = 0.35): THREE.Vector3 {
    return this.at.copy(this.view.headOf(p)).setY(this.view.headOf(p).y + lift);
  }

  onEvents(w: World, events: readonly SimEvent[]) {
    const me = this.human;
    for (const e of events) {
      switch (e.type) {
        case 'found': {
          this.view.rummaged(e.spot);
          this.tally[e.p].found += e.total;
          if (me < 0) break;
          const spot = SPOTS.find((s) => s.id === e.spot);
          if (e.total > 0) {
            this.sfxAt(e.p, e.total >= 100 ? 'coinBig' : 'coin');
            this.view.sparkle(this.over(e.p, -0.5), e.total >= 100 ? 16 : 7);
            if (e.p === me) {
              this.hud.pop(`+${fmtMoney(e.total)}`, this.over(e.p), 'money');
              if (e.total >= 100) this.say(e.p, 'ooh');
            } else if (e.total >= 50) this.hud.feed(`${this.names[e.p]} found ${fmtMoney(e.total)} in the ${spot?.name ?? 'house'}`);
          } else if (e.p === me) {
            this.audio.sfx('empty', 0, 0.8);
            this.hud.pop(this.word(['NOWT', 'FLUFF', 'A BUTTON', 'ZILCH', 'AN OLD CHIP']), this.over(e.p), 'small');
            if (this.wordSeed % 3 === 0) this.say(e.p, 'groan');
          }
          break;
        }
        case 'coin':
          if (me < 0) break;
          this.sfxAt(e.p, e.value >= 100 ? 'coinBig' : 'coin', 0.8);
          if (e.p === me) this.hud.pop(`+${fmtMoney(e.value)}`, this.over(e.p), 'money', 1.1);
          break;
        case 'pickup':
          if (me >= 0) this.sfxAt(e.p, 'pickup', 0.8);
          break;
        case 'drop':
          if (me >= 0) this.sfxAt(e.p, 'drop', 0.7);
          break;
        case 'actionStart':
          if (me < 0) break;
          if (e.kind === 'fill') this.sfxAt(e.p, 'fill');
          else if (e.kind === 'wee') {
            this.sfxAt(e.p, 'wee');
            if (e.p === me) this.say(e.p, 'ahh');
          } else if (e.kind === 'wash') this.sfxAt(e.p, 'wash');
          else if (e.kind === 'drink') this.sfxAt(e.p, 'drink');
          else if (e.kind === 'set' || e.kind === 'arm') this.sfxAt(e.p, 'set', 0.6);
          break;
        case 'set':
          if (me < 0) break;
          this.sfxAt(e.p, 'set', 0.9);
          if (e.p === me && this.wordSeed++ % 2 === 0) this.say(e.p, 'cackle');
          break;
        case 'sprung':
          this.sprung(w, e);
          break;
        case 'snapped':
          this.tally[e.p].hits++;
          if (e.owner >= 0 && e.owner !== e.p) this.tally[e.owner].landed++;
          if (me < 0) break;
          this.sfxAt(e.p, 'snap');
          this.say(e.p, 'yelp');
          this.hud.pop('SNAP!', this.over(e.p), 'big');
          this.view.stars(this.over(e.p, -0.5), 6);
          if (this.view.screenOf(e.p, this.scr).on) this.view.cam.addShake(0.5);
          if (e.p !== me) this.hud.feed(`${this.names[e.p]} found your mousetrap. With his fingers.`);
          else this.hud.feed('Mousetrap. No searching or carrying until the throbbing stops.', true);
          break;
        case 'scatter':
          if (me >= 0) this.sfxAt(e.p, 'scatter');
          break;
        case 'disarm':
          if (me < 0) break;
          this.sfxAt(e.p, 'disarm');
          if (e.p === me) this.hud.pop('PINCHED', this.over(e.p), 'small');
          break;
        case 'spotted':
          if (e.p !== me) break;
          this.audio.sfx('spot');
          this.hud.pop('!', this.over(e.p), 'big', 1);
          break;
        case 'shove':
          if (me < 0) break;
          this.view.emote(e.p, 'shove', 0.35);
          this.sfxAt(e.p, 'shove');
          if (e.target >= 0) {
            this.say(e.target, 'oi');
            this.view.dust(this.at.copy(this.view.headOf(e.target)).setY(this.view.headOf(e.target).y - 1.5), 5);
            if (this.view.screenOf(e.target, this.scr).on) this.view.cam.addShake(0.25);
          }
          break;
        case 'filled':
          if (e.p === me && e.fill === 'wee') this.hud.pop('LOVELY', this.over(e.p), 'small');
          break;
        case 'washed':
          if (me < 0) break;
          this.view.sparkle(this.over(e.p, -0.6), 14, 0xbfe8ff);
          if (e.p === me) this.hud.pop('FRESH AS A DAISY', this.over(e.p), 'small');
          break;
        case 'drank':
          if (me < 0) break;
          this.say(e.p, 'ahh');
          if (e.p === me) this.hud.pop('BURP', this.over(e.p), 'small');
          break;
        case 'lights':
          if (me < 0) break;
          this.audio.sfx(e.on ? 'fuseOn' : 'fuseOff');
          if (!e.on) {
            if (e.p < 0) this.hud.banner('POWER CUT', 'The whole street is out. Nobody can see a thing.', true);
            else this.hud.banner('LIGHTS OUT', e.p === me ? 'He cannot see a thing. Nor, admittedly, can you.' : `${this.names[e.p]} has been at the fuse box in the cellar.`, e.p !== me);
            if (e.p !== me) this.say(me, 'oi');
          }
          break;
        case 'water':
          if (me < 0) break;
          this.sfxAt(e.p, e.on ? 'fill' : 'disarm');
          if (e.on) this.hud.feed(e.p === me ? 'Water back on.' : `${this.names[e.p]} has turned the water back on.`);
          else this.hud.feed(e.p === me ? 'Water off. No filling buckets, no washing, for anybody.' : `${this.names[e.p]} has turned the water off at the stopcock. It is in the cellar.`, e.p !== me);
          break;
        case 'post':
          if (me < 0) break;
          this.audio.sfx('doorSlam', 0, 0.5);
          this.hud.banner('THE POST!', `Something from your nan has landed on the doormat. It rattles.`);
          break;
        case 'ring':
          if (me < 0) break;
          this.ringing = e.on;
          if (e.on) this.hud.banner('THE PHONE!', 'In the hall. Answer it: it might be about money.');
          break;
        case 'tip': {
          if (me < 0) break;
          const spot = SPOTS.find((s) => s.id === e.spot);
          if (e.p === me) {
            this.audio.sfx('funded', 0, 0.6);
            this.hud.banner(spot ? `"TRY THE ${spot.name.toUpperCase()}"` : '"THERE IS NOWT LEFT, LOVE"', spot ? 'Click. Whoever it was, they sounded sure.' : 'Click.');
          } else this.hud.feed(`${this.names[e.p]} got to the phone first. He looks pleased with himself.`, true);
          break;
        }
        case 'fell': {
          this.tally[e.p].hits++;
          if (e.by >= 0) this.tally[e.by].landed++;
          if (me < 0) break;
          this.sfxAt(e.p, 'tumble');
          this.say(e.p, 'yelp');
          this.hud.pop(this.word(HIT_WORD.fall), this.over(e.p), 'big', 1.6);
          this.view.dust(this.at.copy(this.view.headOf(e.p)).setY(0.1), 10);
          if (this.view.screenOf(e.p, this.scr).on) this.view.cam.addShake(0.4 + e.height * 0.15);
          this.hud.feed(e.p === me ? `${this.names[e.by]} shook you off the drainpipe.` : `${this.names[e.p]} came off the drainpipe. You may have helped.`, e.p === me);
          break;
        }
        case 'chute':
          if (me < 0) break;
          this.sfxAt(e.p, 'tumble', 0.7);
          if (e.p === me) this.hud.pop('WHEEE— OOF', this.over(e.p), 'big', 1.2);
          this.view.dust(this.at.copy(this.view.headOf(e.p)).setY(this.view.headOf(e.p).y - 1.3), 12);
          break;
        case 'ride':
          if (me < 0) break;
          if (e.on) {
            this.sfxAt(e.p, 'swing');
            this.say(e.p, 'cackle');
            if (e.p === me) this.hud.pop('NO BRAKES', this.over(e.p), 'big', 1.4);
            else this.hud.feed(`${this.names[e.p]} is in the shopping trolley. Put something in his way.`, true);
          } else this.sfxAt(e.p, 'drop');
          break;
        case 'funded':
          if (me < 0) break;
          if (e.p === me) {
            this.audio.sfx('funded');
            this.hud.banner('PINT MONEY!', 'Front door. Down the road. Go.');
            this.view.emote(e.p, 'cheer', 1.1);
            this.view.sparkle(this.over(e.p, -0.4), 20);
          } else {
            this.audio.sting('drama');
            this.hud.banner(`${this.names[e.p].toUpperCase()} HAS ENOUGH`, 'Stop him before he gets to the bar.', true);
          }
          break;
        case 'bounced': {
          this.tally[e.p].hits++;
          if (me < 0) break;
          this.sfxAt(e.p, 'bounced');
          this.say(e.p, 'groan');
          this.hud.pop(e.reason === 'minging' ? 'NOT SMELLING LIKE THAT' : 'COME BACK WITH £5.80', this.over(e.p), 'big', 2);
          this.view.dust(this.at.copy(this.view.headOf(e.p)).setY(0.1), 8);
          if (e.p === me) this.hud.feed(e.reason === 'minging' ? 'The landlord has a nose. Wash at the bath or the garden hose.' : `You need ${fmtMoney(PINT)}.`, true);
          break;
        }
        case 'warning':
          if (me < 0) break;
          this.audio.sfx('bellWarn');
          this.hud.banner('NEARLY TIME', 'Last orders in thirty seconds.');
          break;
        case 'lastOrders':
          if (me < 0) break;
          this.audio.sfx('bell');
          this.hud.banner('LAST ORDERS!', 'Thirty seconds to get to the bar.', true);
          break;
        case 'over':
          break;
      }
    }
  }

  private sprung(w: World, e: Extract<SimEvent, { type: 'sprung' }>) {
    const me = this.human;
    const vic = e.victim;
    const own = e.owner;
    if (!e.blocked) {
      this.tally[vic].hits++;
      if (own >= 0 && own !== vic) this.tally[own].landed++;
      if (own === vic) this.tally[vic].own++;
    }
    const view = this.view;
    const head = view.headOf(vic);
    const body = this.at.copy(head).setY(head.y - 0.6).clone();
    const onScreen = view.screenOf(vic, this.scr).on;

    // The bucket stays on the head for the empty one.
    if (e.kind === 'bucket' && !e.blocked) {
      if (e.fill === 'empty') {
        view.bucketOnHead(vic, true);
        view.hideItemNear(w, 'bucket', e.floor, e.x, e.stun - 0.3);
      } else view.splash(head, e.fill === 'wee');
    }
    if (me < 0) return;

    if (e.blocked) {
      if (e.blocked === 'umbrella') {
        this.sfxAt(vic, 'umbrella');
        view.umbrellaUp(vic);
        if (e.fill !== 'empty') view.splash(this.at.copy(head).setY(head.y + 0.4), e.fill === 'wee');
        this.hud.pop(vic === me ? 'BROLLY!' : 'HE HAD A BROLLY', this.over(vic), 'big');
      } else {
        view.swingClub(e.x, e.floor);
        this.sfxAt(vic, 'swing');
        this.after(0.12, () => {
          this.sfxAt(vic, 'ting');
          view.stars(body, 6);
          this.hud.pop('TING!', this.over(vic), 'big');
          view.emote(vic, 'cheer', 1.2);
        });
        this.hud.feed(vic === me ? 'The cricket box. Worth every penny.' : `${this.names[vic]} was wearing a cricket box.`);
      }
      return;
    }

    const name = trapName({ kind: e.kind, fill: e.fill, skin: e.skin } as Parameters<typeof trapName>[0]);
    if (own === vic) this.hud.feed(vic === me ? `You walked into your own ${name}.` : `${this.names[vic]} walked into his own ${name}.`, vic === me);
    else if (vic === me) this.hud.feed(own >= 0 ? `${this.names[own]}'s ${name} got you.` : `You went over on a ${name}.`, true);
    else this.hud.feed(own === me ? `${this.names[vic]} walked into your ${name}!` : `${this.names[vic]} went over on a ${name}.`);
    if (e.dropped > 0) {
      this.after(0.15, () => {
        this.sfxAt(vic, 'scatter');
        view.coinSpray(body, Math.ceil(e.dropped / 20) + 4);
        this.hud.pop(`-${fmtMoney(e.dropped)}`, this.over(vic, 0.1), 'loss', 1.6);
      });
    }

    if (e.stunKind === 'nuts') {
      this.nutcracker(w, e, body);
      return;
    }

    // Everything else: a beat of freeze, the bang, then a breath of slow motion.
    this.sfxAt(vic, HIT_SFX[e.stunKind]);
    this.hud.pop(this.word(own === vic ? ['OWN GOAL', ...HIT_WORD[e.stunKind]] : HIT_WORD[e.stunKind]), this.over(vic), 'big');
    this.say(vic, e.stunKind === 'weed' ? 'groan' : 'yelp');
    if (e.stunKind === 'face' || e.stunKind === 'tumble') this.after(0.5, () => this.sfxAt(vic, 'birds', 0.8));
    if (e.stunKind === 'slip' || e.stunKind === 'trip' || e.stunKind === 'tumble' || e.stunKind === 'glued') view.dust(this.at.copy(head).setY(e.floor * STOREY + 0.1), 10);
    if (e.stunKind !== 'soaked' && e.stunKind !== 'weed') view.stars(body, e.stunKind === 'tumble' ? 16 : 9);
    if (onScreen || this.shared) {
      this.freeze = 0.07;
      this.slow(0.3, 0.45);
    }
    if (onScreen) {
      view.cam.addShake(e.stunKind === 'tumble' ? 1.3 : 0.8);
      view.cam.addPunch(0.07);
      view.flashWhite(0.22);
      this.audio.sfx('impact', this.panOf(this.scr.x), 0.5);
    } else if (vic !== me) {
      // You would never otherwise see your best work.
      view.trapCam.x = head.x;
      view.trapCam.y = e.floor * STOREY;
      view.trapCam.who = vic;
      view.trapCam.on = true;
      this.camUntil = this.clock + 3.0;
    }
    this.gloat(w, own, vic);
  }

  /** Whoever laid it enjoys it; if nobody did, the other one does. */
  private gloat(w: World, own: number, vic: number) {
    const who = own >= 0 && own !== vic ? own : 1 - vic;
    if (w.players[who].stun > 0) return;
    this.after(0.45, () => {
      if (w.players[who].stun > 0 || w.players[who].action) return;
      this.view.emote(who, 'laugh', 1.5);
      this.say(who, 'cackle');
    });
  }

  private nutcracker(w: World, e: Extract<SimEvent, { type: 'sprung' }>, body: THREE.Vector3) {
    const view = this.view;
    const vic = e.victim;
    view.swingClub(e.x, e.floor);
    this.audio.sfx('swing');
    this.hud.letterbox(true);
    view.shot = { x: body.x, y: e.floor * STOREY + 1.05, height: 3.1 };
    this.freeze = 0.1;
    this.after(0.1, () => {
      this.audio.sfx('nuts');
      this.audio.sfx('impact', 0, 0.8);
      view.flashWhite(0.5);
      view.cam.addShake(1.4);
      view.stars(body.clone().setY(body.y - 0.25), 12);
      this.slow(0.16, 2.5);
    });
    this.after(0.5, () => {
      this.audio.sfx('choir');
      this.say(vic, 'squeak');
    });
    this.after(1.25, () => this.hud.shout(this.word(HIT_WORD.nuts)));
    this.after(2.6, () => {
      this.hud.letterbox(false);
      view.shot = null;
      this.audio.sfx('birds', 0, 0.8);
      this.say(vic, 'wheeze');
    });
    this.after(2.7, () => this.gloat(w, e.owner, vic));
  }

  /** Staged endings. Returns how long to wait before showing the result card. */
  ending(w: World, winner: number | null): number {
    if (this.ended) return 0;
    this.ended = true;
    const view = this.view;
    const me = this.human;
    this.timers = [];
    this.slowUntil = 0;
    this.freeze = 0;
    view.trapCam.on = false;
    this.hud.letterbox(false);
    this.hud.fade(true);
    this.audio.stopMusic();
    this.after(0.45, () => {
      this.hud.show(false);
      this.hud.fade(false);
      if (winner === null) {
        // Nobody made it. Back on the sofa, in front of nothing.
        view.stage(0, 11.55, 0, 1.75, 0, 'slump');
        view.stage(1, 12.5, 0, 1.75, 0, 'slump');
        view.shot = { x: 12.6, y: 2.25, height: 4.7 };
        view.cam.snap();
        this.audio.sfx('static');
        this.audio.sting('nobody');
        this.after(1.6, () => {
          this.audio.voice(this.voices[0], 'sigh', -0.2);
          this.after(0.7, () => this.audio.voice(this.voices[1], 'sigh', 0.2));
        });
      } else {
        const loser = 1 - winner;
        view.stage(winner, BAR_X + 0.25, 0, 1.75, -Math.PI / 2, 'drink');
        view.givePint(winner);
        view.stage(loser, PUB_DOOR_X - 0.62, 0, 2.2, 0, 'pressed');
        view.shot = { x: 42.0, y: 2.35, height: 5.2 };
        view.cam.snap();
        this.audio.sfx('pour');
        this.audio.sting(winner === me ? 'win' : 'lose');
        this.after(2.4, () => {
          this.audio.voice(this.voices[winner as 0 | 1], 'ahh', 0.2);
          view.sparkle(this.at.copy(view.headOf(winner)).setY(1.5), 14);
        });
        this.after(3.2, () => this.audio.voice(this.voices[loser as 0 | 1], 'groan', -0.4));
      }
    });
    return winner === null ? 4.6 : 4.4;
  }

  /** Real time. Runs timers and eases the clock. */
  update(realDt: number, w: World, music: MusicState) {
    this.clock += realDt;
    // The phone: two rings and a rest, for as long as nobody picks it up.
    if (this.ringing && w.phoneRing > 0 && this.human >= 0) {
      this.ringT -= realDt;
      if (this.ringT <= 0) {
        this.ringT = 1.25;
        for (const d of [0, 0.09, 0.18, 0.27, 0.45, 0.54, 0.63, 0.72]) this.timers.push({ at: this.clock + d, fn: () => this.audio.sfx('ting', 0, 0.55) });
      }
    } else this.ringT = 0;
    for (let i = 0; i < this.timers.length; i++) {
      if (this.timers[i].at <= this.clock) {
        const t = this.timers[i];
        this.timers.splice(i--, 1);
        t.fn();
      }
    }
    if (this.freeze > 0) {
      this.freeze -= realDt;
      this.timeScale = 0;
    } else if (this.clock < this.slowUntil) {
      this.timeScale = this.slowTo;
    } else {
      this.timeScale = Math.min(1, this.timeScale + realDt * 3.2);
      if (this.timeScale < 0.05) this.timeScale = 0.05;
    }

    if (this.view.trapCam.on && this.clock > this.camUntil) this.view.trapCam.on = false;
    this.hud.trapCam(this.view.trapCam.on, this.view.insetRect());

    // Rummaging noises while anyone in earshot is searching.
    if (this.human >= 0) {
      this.rummageT -= realDt * this.timeScale;
      if (this.rummageT <= 0) {
        this.rummageT = 0.34;
        for (const p of w.players) {
          if (p.action?.kind !== 'search') continue;
          const s = this.view.screenOf(p.id, this.scr);
          if (s.on || p.id === this.human) this.audio.sfx('rummage', this.panOf(s.x), p.id === this.human ? 0.7 : 0.35);
        }
      }
    }

    const best = Math.max(w.players[0].money, w.players[1].money);
    music.intensity = this.human < 0 ? 0 : best >= PINT ? 3 : best >= PINT * 0.65 ? 2 : 1;
    music.lastOrders = this.human >= 0 && w.called;
    music.dark = w.lightsOut > 0;
    music.timeScale = this.timeScale;
  }
}

function blank(): Tally {
  return { found: 0, hits: 0, landed: 0, own: 0 };
}
