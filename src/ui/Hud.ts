/**
 * Everything drawn over the picture in ordinary HTML: purses, the clock, prompts, pop-up words,
 * the menu, the pause screen and the result.
 */
import * as THREE from 'three';
import './ui.css';
import { QUALITY, type DifficultyName, type Options, type QualityName } from '../core/Quality';
import { LINKS, roomAt, type Link } from '../sim/House';
import { CLOSING_TIME, LAST_ORDERS, PINT, floorOf, fmtMoney, itemLabel, type Player, type World } from '../sim/World';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
}

interface Pop {
  node: HTMLDivElement;
  pos: THREE.Vector3;
  born: number;
  life: number;
  screen: boolean;
}

interface CardRefs {
  root: HTMLDivElement;
  name: HTMLDivElement;
  money: HTMLDivElement;
  tags: HTMLDivElement;
  pint: HTMLElement;
  shown: number;
  tagKey: string;
}

export interface MenuActions {
  start(): void;
  /** Open a room and get a link to send. */
  online(): void;
  change(o: Options, reload: boolean): void;
  unlock(): void;
}

export interface EndInfo {
  title: string;
  line: string;
  rows: [string, string, string][];
  names: [string, string];
  /** What the main button says, if not GO AGAIN. */
  againLabel?: string;
  /** The main button is there but cannot be pressed (waiting on the other player). */
  againOff?: boolean;
  /** A line under the table: what the other player is up to. */
  note?: string;
}

/** The screen shown while an online match is being arranged. */
export interface LobbyView {
  title: string;
  strap: string;
  /** An invite link, shown with a button that copies it. */
  link?: string;
  /** Something wrong with the link, said under it. */
  warning?: string;
  status: string;
  /** Still going on: the status gets moving dots. */
  busy?: boolean;
  /** Show the keys, for someone who has come straight in by a link. */
  keys?: boolean;
  buttons: { label: string; quiet?: boolean; fn(): void }[];
}

const KEY_ROWS: [string, string][] = [
  ['A D', 'Move'],
  ['W S', 'Stairs, cellar, drainpipe'],
  ['E', 'Search, pick up, use, disarm'],
  ['Space', 'Set the thing you are holding'],
  ['Shift', 'Creep'],
  ['F', 'Shove'],
  ['Q', 'Drop'],
  ['Tab', 'Look at the whole house'],
  ['Esc', 'Pause'],
];

const keysHtml = () => KEY_ROWS.map(([k, t]) => `<div>${k.split(' ').map((x) => `<kbd>${x}</kbd>`).join('')}${t}</div>`).join('');

const KEYS = { interact: 'E', use: 'Space', drop: 'Q', shove: 'F', up: 'W', down: 'S' };
const PAD = { interact: 'A', use: 'X', drop: 'B', shove: 'Y', up: '↑', down: '↓' };

const WAY_UP: Record<Link['id'], string> = { stairs: 'Upstairs', cellar: 'Up to the hall', pipe: 'Climb the drainpipe' };
const WAY_DOWN: Record<Link['id'], string> = { stairs: 'Downstairs', cellar: 'Down to the cellar', pipe: 'Down the drainpipe' };
const ON_THE_WAY: Record<string, string> = { s: 'Stairs', d: 'Cellar steps', p: 'Drainpipe' };

/** The room a player is in, or what they are on between floors. */
function placeName(p: Player): string {
  const f = floorOf(p);
  return f === null ? ON_THE_WAY[p.where] : roomAt(f, p.x).name;
}

export class Hud {
  readonly root: HTMLDivElement;
  private hud: HTMLDivElement;
  private cards: [CardRefs, CardRefs];
  private time: HTMLDivElement;
  private room: HTMLDivElement;
  private handItem: HTMLDivElement;
  private bladder: HTMLDivElement;
  private prompts: HTMLDivElement;
  private promptKey = '';
  private feedBox: HTMLDivElement;
  private bannerBox: HTMLDivElement;
  private arrow: HTMLDivElement;
  private popBox: HTMLDivElement;
  private bars: HTMLDivElement;
  private cam: HTMLDivElement;
  private fadeBox: HTMLDivElement;
  private menu: HTMLDivElement;
  private lobby: HTMLDivElement;
  private waitBox: HTMLDivElement;
  private pause: HTMLDivElement;
  private end: HTMLDivElement;
  private pops: Pop[] = [];
  private now = 0;
  private bar: HTMLDivElement | null = null;
  names: [string, string] = ['Kev', 'Baz'];

  constructor() {
    const root = (this.root = el('div'));
    root.id = 'ui';
    document.body.appendChild(root);
    const hud = (this.hud = el('div', 'hud off'));
    root.appendChild(hud);

    this.cards = [this.card('me'), this.card('them')];
    const clock = el('div', 'clock');
    this.time = el('div', 'time');
    this.room = el('div', 'room');
    clock.append(this.time, this.room);
    const hand = el('div', 'hand');
    hand.appendChild(el('div', 'label', 'In hand'));
    this.handItem = el('div', 'item');
    hand.appendChild(this.handItem);
    hand.appendChild(el('div', 'label', 'Bladder'));
    this.bladder = el('div', 'meter', '<i></i>');
    hand.appendChild(this.bladder);
    this.prompts = el('div', 'prompts');
    this.feedBox = el('div', 'feed');
    this.bannerBox = el('div', 'banner');
    this.arrow = el('div', 'arrow hidden');
    this.popBox = el('div', 'popups');
    this.bars = el('div', 'bars', '<i></i><i></i>');
    this.cam = el('div', 'trapcam hidden', '<b>MEANWHILE…</b>');
    this.fadeBox = el('div', 'fade');
    hud.append(this.cards[0].root, this.cards[1].root, clock, hand, this.prompts, this.feedBox, this.arrow);
    // These sit outside the HUD group so they still show when it is faded out for an ending.
    this.waitBox = el('div', 'wait hidden');
    this.waitBox.setAttribute('role', 'status');
    root.append(this.popBox, this.bars, this.cam, this.bannerBox, this.waitBox, this.fadeBox);

    this.menu = el('div', 'screen hidden');
    this.lobby = el('div', 'screen hidden');
    this.pause = el('div', 'screen hidden');
    this.end = el('div', 'screen end hidden');
    root.append(this.menu, this.lobby, this.pause, this.end);
  }

  private card(cls: string): CardRefs {
    const root = el('div', `card ${cls}`);
    const pintBox = el('div', 'pint', '<i></i>');
    const body = el('div');
    const name = el('div', 'name');
    const money = el('div', 'money');
    const tags = el('div', 'tags');
    body.append(name, money, tags);
    root.append(pintBox, body);
    return { root, name, money, tags, pint: pintBox.firstElementChild as HTMLElement, shown: -1, tagKey: '' };
  }

  show(on: boolean) {
    this.hud.classList.toggle('off', !on);
  }

  // ---- per frame ----------------------------------------------------------------------------

  update(w: World, human: number, realDt: number, usingPad: boolean, project: (p: THREE.Vector3, out: { x: number; y: number }) => { x: number; y: number }, oppScreen: { x: number; on: boolean }) {
    this.now += realDt;
    const keys = usingPad ? PAD : KEYS;

    for (let i = 0; i < 2; i++) {
      const p = w.players[i === 0 ? human : 1 - human];
      const c = this.cards[i];
      c.name.textContent = this.names[p.id];
      if (c.shown !== p.money) {
        if (c.shown >= 0) {
          c.root.classList.remove('bump');
          void c.root.offsetWidth;
          c.root.classList.add('bump');
        }
        c.shown = p.money;
        c.money.innerHTML = `${fmtMoney(p.money)} <small>of ${fmtMoney(PINT)}</small>`;
        c.pint.style.height = `${Math.min(100, (p.money / PINT) * 100)}%`;
      }
      const tags: string[] = [];
      if (p.money >= PINT) tags.push('<span class="tag funded">PINT MONEY</span>');
      if (p.minging) tags.push('<span class="tag minging">MINGING</span>');
      else if (p.wet > 0) tags.push('<span class="tag">SOAKED</span>');
      if (p.snapped > 0) tags.push('<span class="tag ouch">FINGERS</span>');
      if (p.box) tags.push('<span class="tag box">CRICKET BOX</span>');
      if (p.stun > 0) tags.push('<span class="tag ouch">DOWN</span>');
      const key = tags.join('');
      if (key !== c.tagKey) {
        c.tagKey = key;
        c.tags.innerHTML = key;
      }
    }

    const me = w.players[human];
    const f = floorOf(me);
    const left = w.t < LAST_ORDERS ? LAST_ORDERS - w.t : CLOSING_TIME - w.t;
    const mm = Math.floor(Math.max(0, left) / 60);
    const ss = Math.floor(Math.max(0, left) % 60);
    this.time.textContent = `${w.t < LAST_ORDERS ? 'Last orders in' : 'Closing in'} ${mm}:${ss < 10 ? '0' : ''}${ss}`;
    this.time.classList.toggle('late', w.t >= LAST_ORDERS - 30);
    this.room.textContent = placeName(me);

    const held = w.heldItem(me);
    this.handItem.textContent = held ? cap(itemLabel(held)) : me.snapped > 0 ? 'Nothing (ow)' : 'Nothing';
    (this.bladder.firstElementChild as HTMLElement).style.width = `${Math.round(me.bladder * 100)}%`;
    this.bladder.classList.toggle('full', me.bladder >= 1);

    // Prompts: rebuilt only when what is on offer changes.
    const rows: [string, string][] = [];
    let progress = -1;
    if (me.action) {
      rows.push([keys[me.action.button], `${me.action.label}…`]);
      progress = me.action.t / me.action.dur;
    } else if (me.stun <= 0) {
      const a = w.interactOption(me);
      const u = w.useOption(me);
      if (a) rows.push([keys.interact, a.label]);
      if (u) rows.push([keys.use, u.label]);
      if (me.where === 'p') {
        rows.push([keys.up, 'Climb']);
        rows.push([keys.down, 'Back down']);
      }
      for (const l of LINKS) {
        if (f === l.lo.floor && Math.abs(me.x - l.lo.x) < 0.6) rows.push([keys.up, l.id === 'pipe' && !w.canClimb(me) ? 'Drainpipe (hands too wet to grip)' : WAY_UP[l.id]]);
        if (f === l.hi.floor && Math.abs(me.x - l.hi.x) < 0.6) rows.push([keys.down, l.id === 'pipe' && !w.canClimb(me) ? 'Drainpipe (hands too wet to grip)' : WAY_DOWN[l.id]]);
      }
      if (held && !u && !a) rows.push([keys.drop, `Drop the ${itemLabel(held)}`]);
    }
    const pk = rows.map((r) => r.join(':')).join('|');
    if (pk !== this.promptKey) {
      this.promptKey = pk;
      this.prompts.textContent = '';
      this.bar = null;
      for (const [k, label] of rows) {
        const row = el('div', 'prompt');
        row.appendChild(el('kbd', '', k));
        row.appendChild(document.createTextNode(label));
        if (me.action && !this.bar) {
          this.bar = el('div', 'bar');
          row.appendChild(this.bar);
        }
        this.prompts.appendChild(row);
      }
    }
    if (this.bar) this.bar.style.width = `${Math.round(Math.max(0, progress) * 100)}%`;

    // Which way the other one is, when they are out of shot.
    const you = w.players[1 - human];
    if (oppScreen.on) this.arrow.classList.add('hidden');
    else {
      const leftSide = oppScreen.x < 0.5;
      this.arrow.className = `arrow ${leftSide ? 'l' : 'r'}${you.money >= PINT ? ' funded' : ''}`;
      const where = placeName(you).toLowerCase();
      this.arrow.textContent = leftSide ? `◀ ${this.names[you.id]} · ${where}` : `${this.names[you.id]} · ${where} ▶`;
    }

    // Pop-up words ride on the thing they are about.
    const out = { x: 0, y: 0 };
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      const age = this.now - p.born;
      if (age > p.life) {
        p.node.remove();
        this.pops.splice(i, 1);
        continue;
      }
      if (p.screen) continue;
      project(p.pos, out);
      p.node.style.transform = `translate(${Math.round(out.x)}px, ${Math.round(out.y - age * 22)}px) translate(-50%, -100%)`;
    }
  }

  // ---- things said --------------------------------------------------------------------------

  /** A comic-book word at a place in the world. */
  pop(text: string, at: THREE.Vector3, cls = '', life = 1.5) {
    const node = el('div', `pop ${cls}`);
    const span = el('span');
    span.textContent = text;
    span.style.setProperty('--r', `${(Math.random() * 16 - 8).toFixed(1)}deg`);
    node.appendChild(span);
    node.style.transform = 'translate(-9999px,0)';
    this.popBox.appendChild(node);
    this.pops.push({ node, pos: at.clone(), born: this.now, life, screen: false });
  }

  /** A word slammed across the middle of the screen. */
  shout(text: string, life = 2.6) {
    const node = el('div', 'pop huge slow');
    const span = el('span');
    span.textContent = text;
    span.style.setProperty('--r', '-4deg');
    node.appendChild(span);
    node.style.left = '50%';
    node.style.top = '50%';
    node.style.transform = 'translate(-50%, -50%)';
    this.popBox.appendChild(node);
    this.pops.push({ node, pos: new THREE.Vector3(), born: this.now, life, screen: true });
  }

  feed(text: string, bad = false) {
    const d = el('div', bad ? 'bad' : '');
    d.textContent = text;
    this.feedBox.appendChild(d);
    while (this.feedBox.childElementCount > 5) this.feedBox.firstElementChild?.remove();
    window.setTimeout(() => d.remove(), 6200);
  }

  banner(title: string, sub = '', bad = false) {
    const b = this.bannerBox;
    b.className = 'banner';
    b.textContent = title;
    if (sub) {
      const s = el('small');
      s.textContent = sub;
      b.appendChild(s);
    }
    void b.offsetWidth;
    b.className = `banner show${bad ? ' bad' : ''}`;
  }

  letterbox(on: boolean) {
    this.bars.classList.toggle('on', on);
  }

  trapCam(on: boolean, rect?: { x: number; y: number; w: number; h: number }, label = 'MEANWHILE…') {
    this.cam.classList.toggle('hidden', !on);
    if (on && rect) {
      const s = this.cam.style;
      s.left = `${rect.x - 3}px`;
      s.top = `${rect.y - 3}px`;
      s.width = `${rect.w}px`;
      s.height = `${rect.h}px`;
      (this.cam.firstElementChild as HTMLElement).textContent = label;
    }
  }

  fade(on: boolean) {
    this.fadeBox.classList.toggle('on', on);
  }

  clear() {
    for (const p of this.pops) p.node.remove();
    this.pops = [];
    this.feedBox.textContent = '';
    this.bannerBox.className = 'banner';
    this.letterbox(false);
    this.trapCam(false);
    this.waiting(null);
    this.promptKey = '';
    this.prompts.textContent = '';
    this.cards.forEach((c) => (c.shown = -1));
  }

  // ---- screens ------------------------------------------------------------------------------

  /** The buttons of whichever screen is up, in reading order. */
  private screenButtons(): HTMLButtonElement[] {
    for (const s of [this.pause, this.end, this.lobby, this.menu]) {
      if (!s.classList.contains('hidden')) return [...s.querySelectorAll('button')];
    }
    return [];
  }

  /** Move the highlight on the screen that is up (gamepad; the keyboard has Tab). */
  menuMove(dir: number) {
    const btns = this.screenButtons();
    if (btns.length === 0) return;
    const i = btns.indexOf(document.activeElement as HTMLButtonElement);
    const next = i < 0 ? 0 : (i + dir + btns.length) % btns.length;
    // A highlight moved by a gamepad has to show, whatever the browser thinks of focus rings.
    this.root.classList.add('padnav');
    btns[next].focus();
    btns[next].scrollIntoView({ block: 'nearest' });
  }

  /** Press the highlighted button, or the main one if nothing is highlighted. */
  menuAccept() {
    const btns = this.screenButtons();
    if (btns.length === 0) return;
    const cur = btns.indexOf(document.activeElement as HTMLButtonElement);
    (cur >= 0 ? btns[cur] : (btns.find((b) => b.classList.contains('go')) ?? btns[0])).click();
  }

  showMenu(o: Options, models: string, act: MenuActions) {
    const m = this.menu;
    // Redrawn after every choice: keep the highlight on the button that was just pressed.
    const was = m.classList.contains('hidden') ? -1 : [...m.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
    m.textContent = '';
    m.classList.remove('hidden');
    const p = el('div', 'panel');
    p.setAttribute('role', 'dialog');
    p.setAttribute('aria-label', 'Two Sad Gits');
    p.appendChild(el('h1', '', 'TWO SAD GITS'));
    p.appendChild(el('div', 'strap', 'Find £5.80 down the back of the sofa. Get to the pub. Ruin your housemate’s evening.'));

    const group = <T extends string>(title: string, items: [T, string, string][], cur: T, pick: (v: T) => void) => {
      p.appendChild(el('h3', '', title));
      const row = el('div', 'choices');
      row.setAttribute('role', 'radiogroup');
      row.setAttribute('aria-label', title);
      for (const [value, name, blurb] of items) {
        const b = el('button', `choice${value === cur ? ' on' : ''}`, `<b>${name}</b><span>${blurb}</span>`);
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', String(value === cur));
        b.addEventListener('click', () => {
          act.unlock();
          pick(value);
        });
        row.appendChild(b);
      }
      p.appendChild(row);
    };

    group<'kev' | 'baz'>(
      'You are',
      [
        ['kev', 'KEV', 'Long hair, loose tie, no prospects'],
        ['baz', 'BAZ', 'Bald, glasses, permanently narked'],
      ],
      o.character,
      (v) => act.change({ ...o, character: v }, false),
    );
    group<DifficultyName>(
      'The other one is',
      [
        ['daft', 'DAFT', 'Walks into everything'],
        ['crafty', 'CRAFTY', 'Sets traps, checks doors'],
        ['git', 'A PROPER GIT', 'Will wee in a bucket for you'],
      ],
      o.difficulty,
      (v) => act.change({ ...o, difficulty: v }, false),
    );

    p.appendChild(el('h3', '', 'How it works'));
    p.appendChild(
      el(
        'ul',
        'rules',
        [
          'A pint is <b>£5.80</b>. There is about £9.50 in the whole house.',
          'Search anything that twinkles. It takes a moment and you cannot see behind you.',
          'Carry one thing at a time and set it where it fits: buckets on doors, brooms and carpets on floors.',
          'Fill a bucket at a tap. Or, with a full bladder, at a toilet.',
          '<b>Running</b> sets traps off. <b>Creeping</b> spots them and lets you pinch them.',
          'Get hit and your change goes everywhere. Anyone can pick it up.',
          'Got enough? Out of the front door, down the road, to the bar. No entry if you stink.',
          'Last orders is at sundown. If nobody makes it, nobody drinks.',
        ]
          .map((t) => `<li>${t}</li>`)
          .join(''),
      ),
    );
    p.appendChild(el('h3', '', 'Keys'));
    p.appendChild(el('div', 'keys', keysHtml()));

    group<QualityName>(
      'Picture',
      (Object.keys(QUALITY) as QualityName[]).map((q) => [q, q.toUpperCase(), { low: 'Old laptop', medium: 'Most machines', high: 'Decent graphics card', ultra: 'Everything on' }[q]] as [QualityName, string, string]),
      o.quality,
      (v) => act.change({ ...o, quality: v }, v !== o.quality),
    );
    const foot = el('div', 'foot');
    const go = el('button', 'go', 'DOWN THE PUB');
    go.type = 'button';
    go.addEventListener('click', () => {
      act.unlock();
      act.start();
    });
    const mate = el('button', 'go quiet', 'Play a mate online');
    mate.type = 'button';
    mate.addEventListener('click', () => {
      act.unlock();
      act.online();
    });
    const mute = el('button', 'go quiet', o.mute ? 'Sound: off' : 'Sound: on');
    mute.type = 'button';
    mute.addEventListener('click', () => {
      act.unlock();
      act.change({ ...o, mute: !o.mute }, false);
    });
    foot.append(go, mate, mute);
    p.appendChild(el('div', 'note', `${models} · A gamepad works too.`));
    p.appendChild(foot);
    m.appendChild(p);
    const again = was >= 0 ? m.querySelectorAll('button')[was] : null;
    if (again) again.focus({ preventScroll: true });
    else go.focus({ preventScroll: true });
  }

  hideMenu() {
    this.menu.classList.add('hidden');
  }

  /** Arranging an online match: the link to send, or how the knock on the door is going. */
  showLobby(v: LobbyView) {
    const s = this.lobby;
    const was = s.classList.contains('hidden') ? -1 : [...s.querySelectorAll('button')].indexOf(document.activeElement as HTMLButtonElement);
    const sameButtons = was >= 0 && s.querySelectorAll('button').length === v.buttons.length + (v.link ? 1 : 0);
    s.textContent = '';
    s.classList.remove('hidden');
    const p = el('div', 'panel');
    p.setAttribute('role', 'dialog');
    const h = el('h2');
    h.textContent = v.title;
    const strap = el('div', 'strap');
    strap.textContent = v.strap;
    p.append(h, strap);
    let first: HTMLButtonElement | null = null;
    if (v.link) {
      const row = el('div', 'invite');
      const box = el('input');
      box.type = 'text';
      box.readOnly = true;
      box.value = v.link;
      box.setAttribute('aria-label', 'Invite link');
      box.addEventListener('focus', () => box.select());
      const copy = el('button', 'go', 'COPY THE LINK');
      copy.type = 'button';
      copy.addEventListener('click', () => {
        const done = (ok: boolean) => {
          copy.textContent = ok ? 'COPIED' : 'SELECT IT AND COPY';
          if (!ok) box.focus();
        };
        // The clipboard is only there on https and localhost; elsewhere the box is selected to copy by hand.
        if (navigator.clipboard?.writeText) navigator.clipboard.writeText(v.link as string).then(() => done(true), () => done(false));
        else done(false);
      });
      row.append(box, copy);
      p.appendChild(row);
      first = copy;
      if (v.warning) {
        const warn = el('div', 'warn');
        warn.textContent = v.warning;
        p.appendChild(warn);
      }
    }
    const status = el('div', `status${v.busy ? ' busy' : ''}`);
    status.setAttribute('role', 'status');
    status.textContent = v.status;
    p.appendChild(status);
    if (v.keys) {
      p.appendChild(el('h3', '', 'Keys'));
      p.appendChild(el('div', 'keys', keysHtml()));
      p.appendChild(el('div', 'note', 'Find £5.80, get to the pub first. Search what twinkles, set traps, creep to spot his.'));
    }
    for (const b of v.buttons) {
      const btn = el('button', b.quiet ? 'go quiet' : 'go');
      btn.type = 'button';
      btn.textContent = b.label;
      btn.addEventListener('click', b.fn);
      p.appendChild(btn);
      // The highlight starts on the copy button if there is one, else the main button, else whatever there is.
      if (!first || (!v.link && !b.quiet && first.classList.contains('quiet'))) first = btn;
    }
    s.appendChild(p);
    const again = sameButtons ? s.querySelectorAll('button')[was] : null;
    (again ?? first)?.focus({ preventScroll: true });
  }

  hideLobby() {
    this.lobby.classList.add('hidden');
  }

  /** A small notice while the match is held up waiting for the other player; null takes it away. */
  waiting(text: string | null) {
    if (text === null) {
      this.waitBox.classList.add('hidden');
      return;
    }
    if (this.waitBox.textContent !== text) this.waitBox.textContent = text;
    this.waitBox.classList.remove('hidden');
  }

  /** `restart` is null in an online match, where the match carries on behind the screen. */
  showPause(resume: () => void, restart: (() => void) | null, quit: () => void) {
    const s = this.pause;
    s.textContent = '';
    s.classList.remove('hidden');
    const p = el('div', 'panel');
    p.setAttribute('role', 'dialog');
    p.appendChild(el('h2', '', 'HANG ON'));
    p.appendChild(el('div', 'strap', restart ? 'The kettle is on. Nothing moves until you are back.' : 'The kettle is on, but the match is not waiting for it. Your mate is still at it.'));
    const mk = (label: string, quiet: boolean, fn: () => void) => {
      const b = el('button', quiet ? 'go quiet' : 'go', label);
      b.type = 'button';
      b.addEventListener('click', fn);
      p.appendChild(b);
      return b;
    };
    const first = mk('CARRY ON', false, resume);
    if (restart) mk('Start again', true, restart);
    mk(restart ? 'Back to the menu' : 'Leave the match', true, quit);
    s.appendChild(p);
    first.focus({ preventScroll: true });
  }

  hidePause() {
    this.pause.classList.add('hidden');
  }

  showEnd(info: EndInfo, again: () => void, menu: () => void) {
    const s = this.end;
    s.textContent = '';
    s.classList.remove('hidden');
    const p = el('div', 'panel');
    p.setAttribute('role', 'dialog');
    const h = el('h2');
    h.textContent = info.title;
    const line = el('div', 'strap');
    line.textContent = info.line;
    p.append(h, line);
    const grid = el('div', 'stats');
    const head = [info.names[0], '', info.names[1]];
    for (const t of head) {
      const b = el('b');
      b.textContent = t;
      grid.appendChild(b);
    }
    for (const [a, label, b] of info.rows) {
      const l = el('div');
      l.textContent = a;
      const m = el('span');
      m.textContent = label;
      const r = el('div');
      r.textContent = b;
      grid.append(l, m, r);
    }
    p.appendChild(grid);
    if (info.note) {
      const n = el('div', 'status');
      n.textContent = info.note;
      p.appendChild(n);
    }
    const a = el('button', 'go', 'GO AGAIN');
    if (info.againLabel) a.textContent = info.againLabel;
    a.type = 'button';
    a.disabled = !!info.againOff;
    a.addEventListener('click', again);
    const b = el('button', 'go quiet', 'Back to the menu');
    b.type = 'button';
    b.addEventListener('click', menu);
    p.append(a, b);
    s.appendChild(p);
    (info.againOff ? b : a).focus({ preventScroll: true });
  }

  hideEnd() {
    this.end.classList.add('hidden');
  }
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
