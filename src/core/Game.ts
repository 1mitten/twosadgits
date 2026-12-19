/**
 * The match itself: the loop, who is in control of which housemate, and what happens between
 * matches. The rules live in sim/, the picture in view/; this joins them up.
 */
import { GameAudio, type MusicState } from '../audio/GameAudio';
import type { Lockstep } from '../net/Lockstep';
import { Online, findLinkPlace, inviteLink, type FailReason, type LinkPlace, type LobbyState, type RoundInfo } from '../net/Online';
import { newRoomCode } from '../net/protocol';
import { Ai } from '../sim/Ai';
import { DT, fmtMoney, idleCmd, type Cmd, type World as WorldT } from '../sim/World';
import { World } from '../sim/World';
import { Hud } from '../ui/Hud';
import type { Who } from '../view/chars/CharacterRig';
import { createStandIn } from '../view/chars/StandInCharacter';
import { Director } from '../view/Director';
import { GameView } from '../view/GameView';
import { Input } from './Input';
import { AdaptiveResolution, QUALITY, isQualityName, loadOptions, saveOptions, type Options } from './Quality';

/** `lobby` is the screen where an online match is arranged; the game plays itself behind it, as behind the menu. */
type State = 'menu' | 'lobby' | 'playing' | 'paused' | 'ending' | 'over';

const NAMES: Record<Who, string> = { kev: 'Kev', baz: 'Baz' };

export interface DebugFlags {
  seed: number | null;
  auto: boolean;
  bot: boolean;
  speed: number;
  noAdapt: boolean;
  quality: string | null;
  /** A room to join, from an invite link. */
  join: string | null;
  /** For tests: a fixed input delay for online play, in steps. */
  delay: number | null;
}

export class Game {
  readonly view: GameView;
  readonly hud = new Hud();
  readonly audio = new GameAudio();
  readonly input = new Input();
  readonly director: Director;
  world: WorldT;
  state: State = 'menu';
  options: Options;
  /** Frames drawn, for tests waiting on the picture. */
  frames = 0;
  private ais: [Ai | null, Ai | null] = [null, null];
  private acc = 0;
  private last = 0;
  private music: MusicState = { intensity: 0, lastOrders: false, dark: false, timeScale: 1, paused: false };
  private adapt = new AdaptiveResolution();
  private endAt = 0;
  private clock = 0;
  private who: [Who, Who] = ['kev', 'baz'];
  private imported: Partial<Record<Who, boolean>> = {};
  private seedCounter = (Date.now() % 100000) + 1;
  private oppScreen = { x: 0, y: 0, on: true };
  /** Which of the two players this machine is. Always 0 except as the guest in an online match. */
  private seat: 0 | 1 = 0;
  private online: Online | null = null;
  /** Keeps an online round in step. It outlives the connection: if the other player leaves, the computer finishes the match. */
  private lock: Lockstep | null = null;
  /** The computer, kept informed so it can take the other seat if they leave. */
  private stand: Ai | null = null;
  /** Seconds the match has been held up waiting for the other player. */
  private stalled = 0;
  /** The "hang on" screen is up over an online match, which carries on underneath. */
  private overlay = false;
  private link = '';
  /** Where the invite link points; null until the server has said (see `findLinkPlace`). */
  private linkPlace: LinkPlace | null = null;
  /** What the lobby last showed, so it can be shown again once the link is known. */
  private lobbyNow: LobbyState | null = null;

  constructor(
    canvas: HTMLCanvasElement,
    private flags: DebugFlags,
  ) {
    this.options = loadOptions();
    // A quality in the address bar is for testing: it is not saved.
    this.view = new GameView(canvas, QUALITY[isQualityName(flags.quality) ? flags.quality : this.options.quality]);
    this.director = new Director(this.view, this.hud, this.audio);
    this.audio.setMuted(this.options.mute);
    this.world = new World(1);
    this.assignCharacters();
    this.loadImported();

    const resize = () => this.view.resize(window.innerWidth, window.innerHeight);
    window.addEventListener('resize', resize);
    resize();
    document.addEventListener('visibilitychange', () => {
      this.audio.setHidden(document.hidden);
      // An online match cannot be stopped from one end; the other player just sees a wait.
      if (document.hidden && this.state === 'playing' && !this.withMate()) this.pause();
    });

    this.attract();
    if (flags.join) this.joinOnline(flags.join);
    else if (flags.auto) this.start();
    else this.menu();
    requestAnimationFrame((t) => {
      this.last = t;
      this.frame(t);
    });
  }

  // ---- characters ---------------------------------------------------------------------------

  /**
   * Say which housemate player 0 is; player 1 is the other. Against the computer that is the
   * person's choice from the menu. Online it is the host's choice, on both machines.
   */
  private assignCharacters(first: Who = this.options.character) {
    this.who = [first, first === 'kev' ? 'baz' : 'kev'];
    for (let i = 0; i < 2; i++) this.view.setCharacter(i, createStandIn(this.who[i]));
    this.director.names = [NAMES[this.who[0]], NAMES[this.who[1]]];
    this.director.voices = [this.who[0] === 'kev' ? 0 : 1, this.who[1] === 'kev' ? 0 : 1];
    this.hud.names = this.director.names;
    this.swapImported();
  }

  /** Imported models (public/characters/*.glb) replace the stand-ins when they are there. */
  private async loadImported() {
    try {
      const { loadGltfCharacter } = await import('../view/chars/GltfCharacter');
      let any = false;
      for (const who of ['kev', 'baz'] as const) {
        const rig = await loadGltfCharacter(who);
        if (!rig) continue;
        this.imported[who] = true;
        any = true;
        // Straight on to whoever is playing that housemate now; the choice may have changed.
        const i = this.who.indexOf(who);
        if (i >= 0) this.view.setCharacter(i, rig);
        else rig.dispose();
      }
      if (any && this.state === 'menu') this.menu();
    } catch {
      // No models, or the loader would not start: the stand-ins are a complete game.
    }
  }

  private async swapImported() {
    const want = this.who.slice() as [Who, Who];
    if (!want.some((w) => this.imported[w])) return;
    try {
      const { loadGltfCharacter } = await import('../view/chars/GltfCharacter');
      for (let i = 0; i < 2; i++) {
        if (!this.imported[want[i]]) continue;
        const rig = await loadGltfCharacter(want[i]);
        // The choice may have changed while the file was loading.
        if (rig && this.who[i] === want[i]) this.view.setCharacter(i, rig);
        else rig?.dispose();
      }
    } catch {
      // The stand-ins are already in place.
    }
  }

  private modelsNote(): string {
    return (['kev', 'baz'] as const).map((w) => `${NAMES[w]}: ${this.imported[w] ? 'imported model' : 'stand-in model'}`).join(' · ');
  }

  // ---- states -------------------------------------------------------------------------------

  private nextSeed(): number {
    return this.flags.seed ?? this.seedCounter++;
  }

  /** The game plays itself behind the menu. */
  private attract() {
    const seed = this.seedCounter++;
    this.world = new World(seed);
    this.ais = [new Ai(0, 'crafty', seed), new Ai(1, 'crafty', seed + 1)];
    this.lock = null;
    this.director.human = -1;
    this.director.shared = false;
    this.view.human = 0;
    this.director.reset();
    this.view.reset(this.world);
    this.acc = 0;
  }

  menu() {
    this.leaveOnline();
    this.state = 'menu';
    this.hud.hideEnd();
    this.hud.hidePause();
    this.hud.hideLobby();
    this.hud.show(false);
    this.hud.fade(false);
    this.hud.waiting(null);
    if (this.director.human >= 0) this.attract();
    this.setSeat(0, this.options.character);
    this.audio.resumeMusic();
    this.hud.showMenu(this.options, this.modelsNote(), {
      start: () => this.start(),
      online: () => this.hostOnline(),
      unlock: () => this.audio.unlock(),
      change: (o, reload) => {
        const character = o.character !== this.options.character;
        this.options = o;
        saveOptions(o);
        this.audio.setMuted(o.mute);
        if (reload) {
          location.reload();
          return;
        }
        if (character) this.assignCharacters();
        this.audio.sfx('ui');
        this.menu();
      },
    });
  }

  /** Which seat this machine plays, and who is who. */
  private setSeat(seat: 0 | 1, first: Who) {
    this.seat = seat;
    if (this.who[0] !== first) this.assignCharacters(first);
  }

  /** Against the computer. */
  start() {
    this.leaveOnline();
    this.setSeat(0, this.options.character);
    const seed = this.nextSeed();
    this.world = new World(seed);
    this.ais = [this.flags.bot ? new Ai(0, 'git', seed + 7) : null, new Ai(1, this.options.difficulty, seed)];
    this.director.shared = false;
    this.enter(`A pint is ${fmtMoney(580)}. Start with the sofa.`);
  }

  /** Put a fresh match on screen and hand over the controls. */
  private enter(sub: string) {
    this.director.human = this.seat;
    this.view.human = this.seat;
    this.director.reset();
    this.view.reset(this.world);
    this.acc = 0;
    this.stalled = 0;
    this.overlay = false;
    this.state = 'playing';
    this.hud.hideMenu();
    this.hud.hideLobby();
    this.hud.hideEnd();
    this.hud.hidePause();
    this.hud.fade(false);
    this.hud.waiting(null);
    this.hud.show(true);
    this.audio.unlock();
    this.audio.resumeMusic();
    this.audio.sfx('doorSlam', 0, 0.5);
    this.hud.banner('SKINT', sub);
    this.canvasFocus();
  }

  // ---- online -------------------------------------------------------------------------------

  /** Open a room and show the link to send. */
  private hostOnline() {
    this.leaveOnline();
    const code = newRoomCode();
    this.link = inviteLink(code);
    this.linkPlace = null;
    this.openRoom(code, 'host');
    // A page at localhost would send the other player to their own computer: find out where
    // they can reach this one. The link is not shown until then, so the wrong one is never copied.
    const room = this.online;
    void findLinkPlace().then((place) => {
      if (this.online !== room || room === null) return;
      this.linkPlace = place;
      this.link = inviteLink(code, place.origin);
      if (this.lobbyNow) this.showLobby('host', this.lobbyNow);
    });
  }

  /** Arrive by an invite link. */
  private joinOnline(code: string) {
    this.leaveOnline();
    this.openRoom(code, 'guest');
  }

  private openRoom(code: string, role: 'host' | 'guest') {
    this.state = 'lobby';
    this.hud.hideMenu();
    this.hud.hideEnd();
    this.hud.hidePause();
    this.hud.show(false);
    if (this.director.human >= 0) this.attract();
    let room: Online | null = null;
    // Anything a room says after it has been left for another, or for the menu, is ignored.
    const mine = () => room !== null && this.online === room;
    room = this.online = new Online(
      code,
      role,
      {
        lobby: (st) => {
          // The constructor reports "connecting" before there is a room to compare with.
          if (room === null || mine()) this.showLobby(role, st);
        },
        start: (info) => {
          if (mine()) this.startOnline(info);
        },
        peerLeft: (lost) => {
          if (mine()) this.peerLeft(lost);
        },
        wantsAgain: () => {
          if (mine() && this.state === 'over') this.showResult();
        },
      },
      { hostWho: this.options.character, seed: this.flags.seed, delay: this.flags.delay },
    );
  }

  private showLobby(role: 'host' | 'guest', st: LobbyState) {
    if (this.state !== 'lobby') return;
    this.lobbyNow = st;
    const me = NAMES[this.options.character];
    const them = NAMES[this.options.character === 'kev' ? 'baz' : 'kev'];
    const back = { label: 'Back to the menu', quiet: true, fn: () => this.menu() };
    const failed: Record<FailReason, string> = {
      left: 'Your mate has gone. Ask them for a fresh link.',
      unreachable: 'Could not reach the game’s server. Online play needs it; the game against the computer does not.',
      nobody: 'Nobody is in. That link has gone stale: ask for a fresh one.',
      full: 'They have already got company.',
      taken: 'That room is already open somewhere else.',
      version: 'One of you has an older copy of the game. Both refresh the page and try again.',
    };
    if (st.kind === 'failed') {
      this.online = null;
      this.hud.showLobby({ title: 'NO ANSWER', strap: failed[st.why], status: '', buttons: [{ label: 'BACK TO THE MENU', fn: () => this.menu() }] });
      return;
    }
    if (role === 'host') {
      const place = this.linkPlace;
      const status = { connecting: 'Opening the room', waiting: 'Waiting for them to turn up', door: 'They are at the door, reading the instructions', joined: 'They are in. Starting' }[st.kind];
      this.hud.showLobby({
        title: 'GET A MATE ROUND',
        strap: `Send them this link. The match starts when they open it and say they are in. You are ${me}; they will be ${them}.`,
        link: st.kind === 'connecting' || place === null ? undefined : this.link,
        warning: place ? linkNote(place) : undefined,
        status: place === null && st.kind === 'waiting' ? 'Opening the room' : status,
        busy: true,
        buttons: [{ label: 'Never mind', quiet: true, fn: () => this.menu() }],
      });
      return;
    }
    if (st.kind === 'door') {
      // Straight in from a link: nothing starts until they have seen the keys and said so.
      if (this.flags.bot) {
        this.online?.ready();
        return;
      }
      this.hud.showLobby({
        title: 'TWO SAD GITS',
        strap: 'You have been invited round. First to find £5.80 and get to the pub wins.',
        status: 'Your mate is waiting.',
        keys: true,
        buttons: [
          {
            label: 'I’M IN',
            fn: () => {
              this.audio.unlock();
              this.online?.ready();
            },
          },
          back,
        ],
      });
      return;
    }
    this.hud.showLobby({ title: 'TWO SAD GITS', strap: 'You have been invited round.', status: st.kind === 'connecting' ? 'Knocking' : 'In. Starting', busy: true, buttons: [back] });
  }

  private startOnline(info: RoundInfo) {
    const room = this.online;
    if (!room) return;
    this.setSeat(room.seat, info.hostWho);
    this.world = new World(info.seed);
    this.ais = [null, null];
    // For tests: the computer presses this machine's buttons.
    if (this.flags.bot) this.ais[this.seat] = new Ai(this.seat, 'git', info.seed + 7 + this.seat);
    this.stand = new Ai(this.seat === 0 ? 1 : 0, 'crafty', info.seed);
    const stand = this.stand;
    this.lock = room.attach(this.world, info.delay, (w) => stand.update(w));
    this.lock.onResync = () => this.hud.feed('Lost the thread for a moment. Back in step.');
    // Both machines slow down for the same hits, or one would fall behind the other.
    this.director.shared = true;
    // A reload should bring up the menu, not knock on a room that has moved on.
    const here = new URL(location.href);
    if (here.searchParams.has('join')) {
      here.searchParams.delete('join');
      history.replaceState(null, '', here);
    }
    const names = this.director.names;
    this.enter(`You are ${names[this.seat]}. ${names[1 - this.seat]} is your mate. A pint is ${fmtMoney(580)}.`);
  }

  /** The other player has gone, or the connection has. The computer sees the match out. */
  private peerLeft(lost: boolean) {
    const name = this.director.names[1 - this.seat];
    this.online?.close();
    this.online = null;
    this.hud.waiting(null);
    if (this.state === 'playing') {
      this.hud.banner(lost ? 'CONNECTION LOST' : `${name.toUpperCase()} HAS LEGGED IT`, `The computer has taken ${name}’s place.`, true);
    } else if (this.state === 'over') this.showResult();
  }

  /** Playing a person over the network right now (not the computer standing in for one who left). */
  private withMate(): boolean {
    return this.lock !== null && !this.lock.gone;
  }

  /** Drop the connection, if there is one. The match on screen is not touched. */
  private leaveOnline() {
    this.online?.close();
    this.online = null;
    this.lock = null;
    this.stand = null;
    this.overlay = false;
    this.lobbyNow = null;
  }

  private canvasFocus() {
    (document.getElementById('game') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  pause() {
    if (this.state !== 'playing') return;
    if (this.withMate()) {
      // An online match does not stop: this is a way out, and a rest for the hands.
      this.overlay = true;
      this.hud.showPause(
        () => this.resume(),
        null,
        () => this.menu(),
      );
      return;
    }
    this.state = 'paused';
    this.hud.showPause(
      () => this.resume(),
      () => this.start(),
      () => this.menu(),
    );
  }

  resume() {
    if (this.overlay) {
      this.overlay = false;
      this.hud.hidePause();
      this.canvasFocus();
      return;
    }
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.hud.hidePause();
    this.canvasFocus();
  }

  private finish() {
    const r = this.world.result;
    if (!r) return;
    this.state = 'ending';
    if (this.overlay) {
      this.overlay = false;
      this.hud.hidePause();
    }
    this.hud.waiting(null);
    this.endAt = this.clock + this.director.ending(this.world, r.winner);
  }

  private showResult() {
    this.state = 'over';
    const w = this.world;
    const r = w.result;
    const names = this.director.names;
    const t = this.director.tally;
    const me = this.seat;
    const you = me === 0 ? 1 : 0;
    const mins = Math.floor(w.t / 60);
    const secs = Math.floor(w.t % 60);
    const took = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
    let title: string;
    let line: string;
    if (!r || r.winner === null) {
      title = 'TIME, GENTLEMEN';
      line = 'Nobody got a pint. There is nothing on the telly either.';
    } else if (r.winner === me) {
      title = 'GET IN!';
      line = `At the bar in ${took}. ${names[you]} is watching through the door.`;
    } else {
      title = 'SKINT';
      line = `${names[you]} got to the bar in ${took}. You can watch him drink it.`;
    }
    // Online: another round needs both to ask. If the other one has gone, it is the computer again.
    const room = this.online;
    const wasOnline = this.lock !== null;
    let againLabel: string | undefined;
    let againOff = false;
    let note: string | undefined;
    if (room && room.peerHere) {
      if (room.iWantAgain) {
        againLabel = `WAITING FOR ${names[you].toUpperCase()}`;
        againOff = true;
      } else if (room.theyWantAgain) note = `${names[you]} wants another go.`;
    } else if (wasOnline) {
      note = `${names[you]} has gone home. Another go would be against the computer.`;
    }
    this.hud.showEnd(
      {
        title,
        line,
        names: [names[me], names[you]],
        rows: [
          [fmtMoney(w.players[me].money), 'In pocket', fmtMoney(w.players[you].money)],
          [fmtMoney(t[me].found), 'Found', fmtMoney(t[you].found)],
          [String(t[me].landed), 'Traps landed', String(t[you].landed)],
          [String(t[me].hits), 'Times flattened', String(t[you].hits)],
          [String(t[me].own), 'Own goals', String(t[you].own)],
        ],
        againLabel,
        againOff,
        note,
      },
      () => {
        if (this.online && this.online.peerHere) {
          this.online.again();
          // If that was the second "go on then", the next round has already started.
          if (this.state === 'over') this.showResult();
        } else this.start();
      },
      () => this.menu(),
    );
  }

  // ---- loop ---------------------------------------------------------------------------------

  private frame(now: number) {
    const realDt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.clock += realDt;
    const input = this.input;
    input.poll();
    if (input.takeAny()) this.audio.unlock();
    if (input.takePause()) {
      if (this.overlay || this.state === 'paused') this.resume();
      else if (this.state === 'playing') this.pause();
    }
    // Keys are the game's during a match and the page's (buttons, Tab, Enter) on every screen.
    input.setPlaying(this.state === 'playing' && !this.overlay);
    const nav = input.takeMenu();
    if ((this.state !== 'playing' && this.state !== 'ending') || this.overlay) {
      if (nav.move !== 0) this.hud.menuMove(nav.move);
      if (nav.accept) {
        this.audio.unlock();
        this.hud.menuAccept();
      }
    }

    const paused = this.state === 'paused';
    const w = this.world;
    this.director.update(paused ? 0 : realDt, w, this.music);
    const scale = paused ? 0 : this.director.timeScale;
    const idle = this.state === 'menu' || this.state === 'lobby';
    const stepping = (this.state === 'playing' || idle) && !w.result;
    const lock = this.state === 'playing' ? this.lock : null;
    if (stepping && lock) {
      // Online: a step is only taken once both players' commands for it are here.
      this.acc += realDt * scale * this.flags.speed;
      // Well behind the other machine: an extra step a frame until level.
      if (lock.lead > lock.delay + 3) this.acc += DT;
      let steps = 0;
      let held = false;
      const limit = Math.max(8, Math.ceil(this.flags.speed * 8));
      const bot = this.ais[this.seat];
      while (this.acc >= DT && steps++ < limit && !w.result) {
        const ev = lock.step(() => (this.overlay ? idleCmd() : bot ? bot.update(w) : input.cmd()));
        if (ev === null) {
          held = true;
          break;
        }
        this.acc -= DT;
        if (ev.length) {
          bot?.observe(w, ev);
          this.stand?.observe(w, ev);
          this.director.onEvents(w, ev);
        }
      }
      lock.flush();
      if (held) {
        // Time spent waiting is not owed: the match picks up where it was.
        this.acc = Math.min(this.acc, DT);
        this.stalled += realDt;
      } else this.stalled = 0;
      if (this.acc > DT * 4) this.acc = 0;
      const mate = this.director.names[1 - this.seat];
      // A short hold-up is a blip; a long one may be a tab left in the background, or a mate who has wandered off.
      this.hud.waiting(this.stalled > 8 ? `Still waiting for ${mate}. Esc if you have had enough.` : this.stalled > 0.7 ? `Waiting for ${mate}…` : null);
    } else if (stepping) {
      this.acc += realDt * scale * (this.state === 'playing' ? this.flags.speed : 1);
      let steps = 0;
      const limit = Math.max(8, Math.ceil(this.flags.speed * 8));
      while (this.acc >= DT && steps++ < limit && !w.result) {
        this.acc -= DT;
        const c0: Cmd = this.ais[0] ? this.ais[0].update(w) : this.state === 'playing' ? input.cmd() : idleCmd();
        const c1: Cmd = this.ais[1] ? this.ais[1].update(w) : idleCmd();
        w.step([c0, c1]);
        const ev = w.events;
        w.events = [];
        if (ev.length) {
          this.ais[0]?.observe(w, ev);
          this.ais[1]?.observe(w, ev);
          this.director.onEvents(w, ev);
        }
      }
      if (this.acc > DT * 4) this.acc = 0;
      if (w.result && idle) this.endAt = this.clock + 4;
    }
    // Checked every frame, not only after a step, so a match can never sit finished but unnoticed.
    if (w.result && this.state === 'playing') this.finish();
    else if (idle && w.result && this.clock > this.endAt) {
      this.attract();
    }
    if (this.state === 'ending' && this.clock > this.endAt) this.showResult();

    this.view.overview = this.state === 'playing' && input.overview;
    const alpha = stepping ? Math.min(1, this.acc / DT) : 1;
    this.view.update(this.world, alpha, realDt * scale, paused ? 0 : realDt);
    if (this.director.human >= 0) {
      this.view.screenOf(1 - this.seat, this.oppScreen);
      this.hud.update(this.world, this.seat, realDt, input.usingPad, (p, out) => this.view.project(p, out), this.oppScreen);
    }
    this.music.paused = paused;
    this.audio.update(realDt, this.music);
    if (!this.flags.noAdapt) this.view.gfx.setScale(this.adapt.update(realDt));
    this.view.render(realDt);
    this.frames++;
    requestAnimationFrame((t) => this.frame(t));
  }
}

/** A line under the invite link saying who it will work for. */
function linkNote(place: LinkPlace): string | undefined {
  const host = (o: string) => new URL(o).host;
  switch (place.kind) {
    case 'here':
      return undefined;
    case 'public':
      return 'This link reaches your computer through the share tunnel: keep npm run share running while you play.';
    case 'network':
      return (
        'Anyone on your Wi-Fi can open this link. For a mate somewhere else, start the game with npm run share.' +
        (place.others.length ? ` Not working? Try ${place.others.map(host).join(' or ')} in place of ${host(place.origin as string)}.` : '')
      );
    case 'local':
      return 'This link only works on this computer. For a mate anywhere, start the game with npm run share; for one on your Wi-Fi, npm run preview.';
  }
}
