/**
 * The match itself: the loop, who is in control of which housemate, and what happens between
 * matches. The rules live in sim/, the picture in view/; this joins them up.
 */
import { GameAudio, type MusicState } from '../audio/GameAudio';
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

type State = 'menu' | 'playing' | 'paused' | 'ending' | 'over';

const NAMES: Record<Who, string> = { kev: 'Kev', baz: 'Baz' };

export interface DebugFlags {
  seed: number | null;
  auto: boolean;
  bot: boolean;
  speed: number;
  noAdapt: boolean;
  quality: string | null;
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
      if (document.hidden && this.state === 'playing') this.pause();
    });

    this.attract();
    if (flags.auto) this.start();
    else this.menu();
    requestAnimationFrame((t) => {
      this.last = t;
      this.frame(t);
    });
  }

  // ---- characters ---------------------------------------------------------------------------

  /** Player 0 is always the person; the option says which housemate that is. */
  private assignCharacters() {
    const mine = this.options.character;
    this.who = [mine, mine === 'kev' ? 'baz' : 'kev'];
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
    this.director.human = -1;
    this.view.human = 0;
    this.director.reset();
    this.view.reset(this.world);
    this.acc = 0;
  }

  menu() {
    this.state = 'menu';
    this.hud.hideEnd();
    this.hud.hidePause();
    this.hud.show(false);
    this.hud.fade(false);
    if (this.director.human >= 0) this.attract();
    this.audio.resumeMusic();
    this.hud.showMenu(this.options, this.modelsNote(), {
      start: () => this.start(),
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

  start() {
    const seed = this.nextSeed();
    this.world = new World(seed);
    this.ais = [this.flags.bot ? new Ai(0, 'git', seed + 7) : null, new Ai(1, this.options.difficulty, seed)];
    this.director.human = 0;
    this.view.human = 0;
    this.director.reset();
    this.view.reset(this.world);
    this.acc = 0;
    this.state = 'playing';
    this.hud.hideMenu();
    this.hud.hideEnd();
    this.hud.hidePause();
    this.hud.fade(false);
    this.hud.show(true);
    this.audio.unlock();
    this.audio.resumeMusic();
    this.audio.sfx('doorSlam', 0, 0.5);
    this.hud.banner('SKINT', `A pint is ${fmtMoney(580)}. Start with the sofa.`);
    this.canvasFocus();
  }

  private canvasFocus() {
    (document.getElementById('game') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.hud.showPause(
      () => this.resume(),
      () => this.start(),
      () => this.menu(),
    );
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.hud.hidePause();
    this.canvasFocus();
  }

  private finish() {
    const r = this.world.result;
    if (!r) return;
    this.state = 'ending';
    this.endAt = this.clock + this.director.ending(this.world, r.winner);
  }

  private showResult() {
    this.state = 'over';
    const w = this.world;
    const r = w.result;
    const names = this.director.names;
    const t = this.director.tally;
    const mins = Math.floor(w.t / 60);
    const secs = Math.floor(w.t % 60);
    const took = `${mins}:${secs < 10 ? '0' : ''}${secs}`;
    let title: string;
    let line: string;
    if (!r || r.winner === null) {
      title = 'TIME, GENTLEMEN';
      line = 'Nobody got a pint. There is nothing on the telly either.';
    } else if (r.winner === 0) {
      title = 'GET IN!';
      line = `At the bar in ${took}. ${names[1]} is watching through the door.`;
    } else {
      title = 'SKINT';
      line = `${names[1]} got to the bar in ${took}. You can watch him drink it.`;
    }
    this.hud.showEnd(
      {
        title,
        line,
        names,
        rows: [
          [fmtMoney(w.players[0].money), 'In pocket', fmtMoney(w.players[1].money)],
          [fmtMoney(t[0].found), 'Found', fmtMoney(t[1].found)],
          [String(t[0].landed), 'Traps landed', String(t[1].landed)],
          [String(t[0].hits), 'Times flattened', String(t[1].hits)],
          [String(t[0].own), 'Own goals', String(t[1].own)],
        ],
      },
      () => this.start(),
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
      if (this.state === 'playing') this.pause();
      else if (this.state === 'paused') this.resume();
    }
    // Keys are the game's during a match and the page's (buttons, Tab, Enter) on every screen.
    input.setPlaying(this.state === 'playing');
    const nav = input.takeMenu();
    if (this.state !== 'playing' && this.state !== 'ending') {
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
    const stepping = (this.state === 'playing' || this.state === 'menu') && !w.result;
    if (stepping) {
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
      if (w.result && this.state === 'menu') this.endAt = this.clock + 4;
    }
    // Checked every frame, not only after a step, so a match can never sit finished but unnoticed.
    if (w.result && this.state === 'playing') this.finish();
    else if (this.state === 'menu' && w.result && this.clock > this.endAt) {
      this.attract();
    }
    if (this.state === 'ending' && this.clock > this.endAt) this.showResult();

    this.view.overview = this.state === 'playing' && input.overview;
    const alpha = stepping ? Math.min(1, this.acc / DT) : 1;
    this.view.update(this.world, alpha, realDt * scale, paused ? 0 : realDt);
    if (this.director.human >= 0) {
      this.view.screenOf(1, this.oppScreen);
      this.hud.update(this.world, 0, realDt, input.usingPad, (p, out) => this.view.project(p, out), this.oppScreen);
    }
    this.music.paused = paused;
    this.audio.update(realDt, this.music);
    if (!this.flags.noAdapt) this.view.gfx.setScale(this.adapt.update(realDt));
    this.view.render(realDt);
    this.frames++;
    requestAnimationFrame((t) => this.frame(t));
  }
}
