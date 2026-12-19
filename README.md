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

`npm run build` writes a static site to `dist/`. `npm run deploy` publishes it to Cloudflare
Pages (it needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`; see `scripts/deploy.mjs`).

How the code is laid out:

| Folder | What is in it |
| --- | --- |
| `src/sim/` | The whole game as plain logic: rules, house layout, traps, the computer opponent. No graphics, no browser, no randomness that is not seeded. Players only ever send commands, which is what will let it run on a server for online play. |
| `src/view/` | Everything you see. It reads the sim and never changes it. `env/` builds the set, `chars/` the characters, `Director.ts` handles comic timing. |
| `src/audio/` | Sound effects, voices and the pub piano, all synthesised. |
| `src/ui/` | Menu, HUD and result screen in HTML. |
| `src/core/` | The game loop, input and quality settings. |
| `tests/` | Rules tests, and two hundred computer-against-computer matches to check nobody gets stuck and the difficulty levels come out in the right order. |

Useful when testing: add `?debug` to the address to get the running game as `tsg` in the
console, `?auto` to skip the menu, `?bot` to let the computer play your side too, `?seed=7` for
the same match every time, `?speed=4` to run it fast and `?quality=low` to try a picture setting
without saving it.

## Not in yet

- Two people playing each other, on one machine or online. The rules are already separate from
  the picture for this reason.
- Touch controls.
- A few more traps: marbles, and raising the washing line to neck height.
