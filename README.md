# Two Sad Gits

Two skint housemates. One shabby terrace. About £9.50 in loose change hidden around the place,
and a pint costs £5.80.

Find enough down the back of the sofa, get out of the front door and down the road to
**The Legless Arms** before your housemate does. Along the way, balance a bucket on a door for
him. He is doing the same for you.

A browser game: Three.js, TypeScript and Vite, no downloads, no asset files. The house, the
street, the pub, the textures and every sound are made in code.

## Play

```bash
npm install
```

```bash
npm run dev
```

Then open the address it prints.

| Key | Does |
| --- | --- |
| `A` `D` or arrows | Move |
| `W` `S` | Up and down the stairs, the cellar steps and the drainpipe |
| `E` | Search, pick up, use a tap or toilet, disarm a trap |
| `Space` | Set the thing you are carrying |
| `Shift` | Creep |
| `F` | Shove |
| `Q` | Drop |
| `Tab` (hold) | Look at the whole house |
| `Esc` | Pause |

A gamepad works too: stick to move, **A** search, **X** set, **B** drop, **Y** shove, a shoulder
button to creep.

The menus work from the keyboard (`Tab` to move, `Enter` to press) or the gamepad (stick or
d-pad to move, **A** to press).

## Play a mate online

Press **Play a mate online** on the menu, copy the link and send it. When your mate opens it
and presses **I’M IN**, the match starts for both of you: you are the housemate you picked on
the menu, they are the other one.

- Nothing to install and no account: the link is the whole invitation, and it is good for one
  visitor while your room is open.
- After a match either of you can ask to go again; the next round starts when both have.
- `Esc` does not stop an online match (your mate is still playing). It brings up a way out.
- If your mate leaves or the connection drops, the computer takes their place and you can
  finish the match.
- A tab left in the background stops, and the other player sees "Waiting for…". Come back to
  the tab and it picks up.

Online play needs the game to be served with its relay, which `npm run dev`, `npm run preview`,
`npm run share` and `npm run deploy` all do. Running it on your own computer, the link points
at an address your mate can reach: your network address for someone on your Wi-Fi, or with
`npm run share` a public one for someone anywhere (see [Working on it](#working-on-it)). See
also [How online play works](#how-online-play-works).

## How it works

- You play one housemate, the computer plays the other. Pick either, and pick how devious he is:
  **Daft**, **Crafty** or **A Proper Git**.
- Anything that twinkles when you are near it can be searched. Searching takes a couple of
  seconds and you are a sitting duck while you do it. Some places are empty.
- You can carry one thing at a time. Most things are traps.
- **Running** sets traps off. **Creeping** is slow, but you spot traps as you go and can pinch
  them for yourself. A trap you have not spotted shows only an occasional glint.
- Traps catch whoever walks into them, including whoever laid them.
- Get hit and some of your change goes across the floor. Anyone can pick it up.
- With £5.80 in your pocket, leave by the front door and walk to the bar. The landlord will not
  serve you if you are short, or if you smell.
- The sun is the clock. Last orders is called at five minutes, and the pub shuts thirty seconds
  later. If nobody is at the bar by then, nobody wins.

### Things to carry

| Thing | Where it goes | What it does |
| --- | --- | --- |
| Bucket | On top of a door | Empty: a bonk and a bucket on the head. Fill it at a sink, bath or the garden tap for a soaking. Fill it at a toilet (with a full bladder) and he stinks until he washes, and the pub will not have him. |
| Broom, rake | On the floor | Handle to the face. |
| Carpet runner | On the floor | Feet go from under him. At the top of the stairs he goes down the lot. |
| The Nutcracker | A door frame, the banister, the washing line or the lamp post | A golf club on a string. There is one, in the shed. It takes four seconds to rig. |
| Mousetrap | Inside a place you can search | The next hand in there cannot search or carry for a while. |
| Soap | On the floor | A small slip. Quick to drop. |
| Superglue | On the floor | Glues a 50p down. He will try to pick it up. |
| Umbrella | Just carry it | Takes one bucket for you. |
| Cricket box | Put it on | Takes one Nutcracker for you. |

Also about the house: flat **lager** in the fridge (fills the bladder at once), and the **bath**
and the **garden hose** (wash off the stink).

### Ways round

- **The stairs** in the hall.
- **The drainpipe** by the back door goes up to the bathroom window in half the time. A shove from
  either end shakes whoever is on it into the flower bed, and wet hands will not grip it.
- **The cellar** is down the steps behind the door under the stairs. It is always dark down
  there: creeping only shows a trap from right on top of it. The **fuse box** is there (lights out
  for fifteen seconds), and the **stopcock** (no filling buckets and no washing until somebody
  turns it back on), and a **coin meter** with the biggest coin in the house in it.
- **The coal chute**, under the iron plate on the front path, drops you into the cellar. There is
  no going back up it.

### Things that happen

- **The post** comes twice, with 50p from somebody's nan. It lands on the mat inside the front door.
- **The phone** in the hall rings once. Hold `E` for three seconds to answer, and the voice says
  which hiding place has the most money left in it.
- **A power cut**, late on, puts the whole house in the dark for both of you.

### The street

A **wheelie bin** to tip over, a **milk crate** to kick into the path and a **loose paving slab**
to prop up. There is also a **shopping trolley**: ride it and you are at the pub in half the
time, but it stops for nothing, and hitting anything at that speed is worse than walking into it.

## Your own characters

The two housemates are stand-ins built in code. If `public/characters/kev.glb` and
`public/characters/baz.glb` exist, the game uses those instead. [docs/characters.md](docs/characters.md)
explains how to get from a drawing to those files, with a Blender script
(`tools/blender/pack_character.py`) that does the fiddly part.

The pictures of the two of them are in [`art/reference/`](art/reference), and
[docs/model-prompts.md](docs/model-prompts.md) has every prompt to paste on one page.

## Working on it

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run build
```

`npm run build` writes a static site to `dist/`.

`npm run deploy` builds it and puts it on Cloudflare as one Worker: the site, plus the relay
that online play needs (`server/worker.ts`, `wrangler.jsonc`). The first run signs you in
through the browser; without a browser set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
The address it prints is the one to play at and to make invite links from.

Any plain static host can serve `dist/` too, and the game against the computer works there.
Playing a mate online does not: the relay has to be at the same address as the game, and it
turns away pages from anywhere else.

To play a mate from your own computer without deploying anything, there are two ways. Either
way, open the game at the `localhost` address it prints and make the room there; the invite link
is given an address your mate can reach.

**Someone on your Wi-Fi:**

```bash
npm run build
```

```bash
npm run preview
```

The preview server listens on your network, and the link uses this computer's network address
(the one Vite prints as "Network"). If your machine has several, the lobby lists the others to
try. `npm run dev` stays on this computer unless started with `npm run dev -- --host`, because
the dev server also serves the source code.

**Someone anywhere:**

```bash
npm run share
```

This builds the game, serves it, and opens a Cloudflare quick tunnel: a free, temporary https
address that reaches this computer from the internet, with no account and no router settings.
The invite link uses that address. The tunnel lasts while the command runs (Ctrl+C ends it) and
its address changes every time; the first run downloads Cloudflare's `cloudflared` program from
GitHub. For an address that stays put, use `npm run deploy`.

The copy button needs https or localhost; elsewhere the link is selected for you to copy by hand.

How the code is laid out:

| Folder | What is in it |
| --- | --- |
| `src/sim/` | The whole game as plain logic: rules, house layout, traps, the computer opponent. No graphics, no browser, no randomness that is not seeded. Players only ever send commands, and the same seed and commands always give the same match, which is what online play is built on. |
| `src/view/` | Everything you see. It reads the sim and never changes it. `env/` builds the set, `chars/` the characters, `Director.ts` handles comic timing. |
| `src/audio/` | Sound effects, voices and the pub piano, all synthesised. |
| `src/ui/` | Menu, HUD and result screen in HTML. |
| `src/core/` | The game loop, input and quality settings. |
| `src/net/` | Online play: the messages, the code that keeps two machines in step, and the connection. |
| `server/` | The relay that passes messages between two players: one for development (`devRelay.ts`, carried by the dev and preview servers) and one for Cloudflare (`worker.ts`). |
| `tests/` | Rules tests; two hundred computer-against-computer matches to check nobody gets stuck and the difficulty levels come out in the right order; and whole matches played by two machines over a simulated bad connection. |

Useful when testing: add `?debug` to the address to get the running game as `tsg` in the
console, `?auto` to skip the menu, `?bot` to let the computer play your side too, `?seed=7` for
the same match every time, `?speed=4` to run it fast and `?quality=low` to try a picture setting
without saving it. For online play, `?delay=30` on the host fixes the input delay (in steps)
instead of measuring it.

### How online play works

Both browsers run the whole match themselves, from the same seed, and send each other nothing
but button presses. A press is not applied straight away: it is booked for a step a few ahead
(50 to 330 ms, set from the measured connection: about 70 ms on a decent one), so it reaches the other machine in time for
both to apply it on the same step. Neither machine takes a step until it has both players'
commands for it, so a slow connection shows up as a pause, never as a disagreement.

Every two seconds each side sends a fingerprint of its match. If they ever differ, the host
sends its whole match across and the guest carries on from that.

The relay knows nothing about the game. A room is a host and one guest, and whatever one says is
passed to the other. Two things follow from the design:

- Both browsers hold the whole match, including traps the other player has hidden. Someone
  determined could look. It is built for playing people you know.
- Each room is a Cloudflare Durable Object, and the Worker puts no limit on how many are
  opened. On a public address someone could run up your Cloudflare usage by opening lots of
  them; keep an eye on the account if you share the address widely.
- `npm run share` puts the built game on a public address for as long as it runs. Anyone who
  has that address can load the game, and a room still takes only the one guest with its code.
  Nothing else on your computer is reachable through it.
- `relay/where`, which a page at localhost asks for its network address, answers only pages
  from the same server: other sites cannot read your network addresses through a visitor's
  browser.
- Both players must be running the same build. If one has an old copy cached, the game says so
  and asks both to refresh.

## Not in yet

- Two people on one machine (shared keyboard or two gamepads).
- Rejoining an online match after a reload or a dropped connection: the computer takes over
  instead.
- Touch controls.
- A few more traps: marbles, and raising the washing line to neck height.
