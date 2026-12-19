/**
 * One set of buttons, fed by the keyboard and by a gamepad if there is one.
 */
import type { Cmd } from '../sim/World';

export interface Buttons {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  creep: boolean;
  interact: boolean;
  use: boolean;
  drop: boolean;
  shove: boolean;
  overview: boolean;
}

const KEYS: Record<string, keyof Buttons> = {
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyD: 'right',
  ArrowRight: 'right',
  KeyW: 'up',
  ArrowUp: 'up',
  KeyS: 'down',
  ArrowDown: 'down',
  ShiftLeft: 'creep',
  ShiftRight: 'creep',
  KeyE: 'interact',
  Enter: 'interact',
  Space: 'use',
  KeyQ: 'drop',
  KeyF: 'shove',
  Tab: 'overview',
};

export class Input {
  private keys: Buttons = blank();
  private pad: Buttons = blank();
  private padX = 0;
  private pressed = new Set<string>();
  /** True once after pause was pressed (Esc, P or Start). */
  private pauseHit = false;
  private anyHit = false;
  private padStart = false;
  /** Set when a gamepad was the last thing touched, so prompts can show its buttons. */
  usingPad = false;
  /**
   * True while a match is being played. Otherwise the keys belong to the page: Enter and Space
   * press the focused button and Tab moves between them, as on any other web page.
   */
  private playing = false;
  private menuMove = 0;
  private menuAccept = false;
  private padPrev = { accept: false, dir: 0 };

  constructor(target: Window = window) {
    target.addEventListener('keydown', (e) => {
      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (!e.repeat) this.pauseHit = true;
        return;
      }
      const b = KEYS[e.code];
      if (!b) return;
      if (!e.repeat) this.anyHit = true;
      if (!this.playing) return;
      // Stop the page scrolling or tabbing away mid-match.
      e.preventDefault();
      this.pressed.add(e.code);
      this.keys[b] = true;
      this.usingPad = false;
    });
    target.addEventListener('keyup', (e) => {
      const b = KEYS[e.code];
      if (!b) return;
      this.pressed.delete(e.code);
      // Two keys can map to one button: only let go when both are up.
      let still = false;
      for (const code of this.pressed) if (KEYS[code] === b) still = true;
      this.keys[b] = still;
    });
    target.addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.release();
    });
  }

  private release() {
    this.pressed.clear();
    this.keys = blank();
  }

  /** Tell the input whether a match is being played (keys are the game's) or a menu is up. */
  setPlaying(on: boolean) {
    if (on === this.playing) return;
    this.playing = on;
    // Nothing held on one side of the change should still count on the other.
    this.release();
    this.menuMove = 0;
    this.menuAccept = false;
  }

  /** Read the gamepad. Call once a frame. */
  poll() {
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    let gp: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected && p.mapping === 'standard') {
        gp = p;
        break;
      }
    }
    const b = this.pad;
    if (!gp) {
      this.pad = blank();
      this.padX = 0;
      this.padPrev.dir = 0;
      this.padPrev.accept = false;
      return;
    }
    const down = (i: number) => !!gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.4);
    const ax = gp.axes[0] ?? 0;
    const ay = gp.axes[1] ?? 0;
    this.padX = Math.abs(ax) > 0.25 ? ax : 0;
    b.left = down(14);
    b.right = down(15);
    b.up = down(12) || ay < -0.6;
    b.down = down(13) || ay > 0.6;
    b.interact = down(0);
    b.drop = down(1);
    b.use = down(2);
    b.shove = down(3);
    b.creep = down(4) || down(5) || down(6) || down(7);
    b.overview = down(8);
    const start = down(9);
    if (start && !this.padStart) this.pauseHit = true;
    this.padStart = start;
    // Menus: one move or one press per push of the stick or button.
    const dir = b.down || b.right || this.padX > 0.5 ? 1 : b.up || b.left || this.padX < -0.5 ? -1 : 0;
    if (dir !== 0 && this.padPrev.dir === 0) this.menuMove = dir;
    if (b.interact && !this.padPrev.accept) this.menuAccept = true;
    this.padPrev.dir = dir;
    this.padPrev.accept = b.interact;
    if (b.left || b.right || b.up || b.down || b.interact || b.use || b.drop || b.shove || this.padX !== 0) {
      if (!this.usingPad) this.anyHit = true;
      this.usingPad = true;
    }
  }

  get overview(): boolean {
    return this.keys.overview || this.pad.overview;
  }

  /** The player's command for this step. */
  cmd(): Cmd {
    const k = this.keys;
    const p = this.pad;
    let move = (k.right || p.right ? 1 : 0) - (k.left || p.left ? 1 : 0);
    if (move === 0 && this.padX !== 0) move = this.padX > 0 ? 1 : -1;
    return {
      move,
      vert: (k.up || p.up ? 1 : 0) - (k.down || p.down ? 1 : 0),
      creep: k.creep || p.creep,
      interact: k.interact || p.interact,
      use: k.use || p.use,
      drop: k.drop || p.drop,
      shove: k.shove || p.shove,
    };
  }

  /** Gamepad steering for the menus: which way to move the highlight, and whether to press it. */
  takeMenu(): { move: number; accept: boolean } {
    const out = { move: this.menuMove, accept: this.menuAccept };
    this.menuMove = 0;
    this.menuAccept = false;
    return out;
  }

  takePause(): boolean {
    const h = this.pauseHit;
    this.pauseHit = false;
    return h;
  }

  /** True once after any game button was pressed (used to wake the audio). */
  takeAny(): boolean {
    const h = this.anyHit;
    this.anyHit = false;
    return h;
  }
}

function blank(): Buttons {
  return { left: false, right: false, up: false, down: false, creep: false, interact: false, use: false, drop: false, shove: false, overview: false };
}
