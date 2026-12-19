# Prompts for building Kev and Baz

Everything to copy and paste, on one page. [characters.md](characters.md) is the full guide
with the reasons, the tool comparison and the troubleshooting list; this page is the short
version.

The house, garden, street, pub and every prop are built in code. **The only models to make are
the two characters.** The finished files go here, and the game picks them up by itself:

```text
public/characters/kev.glb
public/characters/baz.glb
```

## The pictures

They are in [`art/reference/`](../art/reference):

| File | What it is |
| --- | --- |
| `kev-turnaround.jpg`, `baz-turnaround.jpg` | The original sheets: front, side and back in one picture |
| `kev-front.png`, `kev-side.png`, `kev-back.png` | One square picture per view, figure centred, 1024 × 1024 |
| `baz-front.png`, `baz-side.png`, `baz-back.png` | The same for Baz |

There are two ways to use them.

| Route | What you do | Result |
| --- | --- | --- |
| **Better** | Run prompt 1 to redraw each character standing in an A-pose with his mouth shut, then make the model from the new pictures | Arms and legs come out separate, so the model rigs and bends properly |
| **Quick** | Skip prompt 1 and give the three square pictures straight to the image-to-3D tool | Works for a first look. Both are drawn mid-stride and grinning, so expect legs welded together, arms stuck to the jacket and a fixed grin |

Do one character all the way through before starting the other.

## Prompt 1: redraw in an A-pose

For an image generator that accepts a reference picture. Attach `kev-turnaround.jpg` (or
`baz-turnaround.jpg`) as the reference and paste the text.

Kev:

```text
Character turnaround reference sheet of the same character as the reference image, unchanged
design: a stylised, big-nosed, Pixar-like cartoon man with long wavy brown hair, a cream shirt
with the sleeves rolled up, a loose maroon striped tie, brown trousers with turn-ups and black
lace-up boots. Three full-body views side by side at the same scale: front view, side view,
back view. Neutral A-pose in every view: standing straight, arms held away from the body about
45 degrees below horizontal, fingers slightly spread, legs slightly apart, feet flat, toes
forward. Neutral relaxed face, mouth closed. Hair falling behind the shoulders, clear of the
arms. Orthographic, no perspective distortion. Flat even studio lighting, no cast shadows.
Plain light grey background. Whole body visible from the top of the head to the soles of the
boots with a margin. No props, no text, no labels.
```

Baz:

```text
Character turnaround reference sheet of the same character as the reference image, unchanged
design: a stylised, big-nosed, Pixar-like cartoon man, bald, with round tortoiseshell glasses
and stubble, wearing an olive-green hooded puffer jacket over a white T-shirt, dark navy jeans
with turn-ups and black lace-up boots. Three full-body views side by side at the same scale:
front view, side view, back view. Neutral A-pose in every view: standing straight, arms held
away from the body about 45 degrees below horizontal, fingers slightly spread, legs slightly
apart, feet flat, toes forward. Neutral relaxed face, mouth closed. Hood down, lying flat
behind the neck. Glasses with solid opaque frames. Orthographic, no perspective distortion.
Flat even studio lighting, no cast shadows. Plain light grey background. Whole body visible
from the top of the head to the soles of the boots with a margin. No props, no text, no labels.
```

If the generator has a separate box for what to avoid, use this for both:

```text
walking, running, mid-stride, crossed legs, arms touching the body, hands in pockets, open
mouth, teeth, grin, dramatic lighting, cast shadows, rim light, perspective, cropped feet,
cropped head, props, floor texture, text, labels, extra limbs, extra fingers
```

Check the result before going on. Regenerate until all four are true:

1. Daylight between each arm and the body in the front view.
2. Daylight between the legs, up to the crotch.
3. The three views agree: same tie, same turn-ups, same boots, same height.
4. The mouth is closed.

If the image-to-3D tool wants one picture per view, cut the new sheet into three square
pictures with the figure centred and the same size in each.

## Prompt 2: picture to 3D model

Give the image-to-3D tool the front, side and back pictures in its multi-view mode. If it has
a text box as well, paste this beside them.

Kev:

```text
Stylised cartoon man, full body, standing in a neutral A-pose with arms away from the body
and legs apart. Long wavy brown hair, cream shirt with rolled sleeves, loose maroon striped
tie, brown trousers with turn-ups, black lace-up boots. Game-ready character: one clean
watertight mesh, arms and legs fully separate from the body and from each other, closed
mouth, no base, no floor, no props. Flat neutral lighting with no shadows baked into the
texture.
```

Baz:

```text
Stylised cartoon man, full body, standing in a neutral A-pose with arms away from the body
and legs apart. Bald, round tortoiseshell glasses with thick solid frames, stubble, olive-green
hooded puffer jacket with the hood down over a white T-shirt, dark navy jeans with turn-ups,
black lace-up boots. Game-ready character: one clean watertight mesh, arms and legs fully
separate from the body and from each other, closed mouth, no base, no floor, no props. Flat
neutral lighting with no shadows baked into the texture.
```

Settings, whatever the tool calls them:

| Setting | Choose |
| --- | --- |
| Input | Multi-view: front, side, and back if it takes one |
| Texture | On, with PBR maps if offered |
| Topology | Quad, low-poly or game-ready if offered |
| Triangles | 20,000 to 40,000 |
| Pose | A-pose (or T-pose) if it asks |
| Download | GLB with textures. **No Draco compression** |

Look at the model before going on: arms separate to the armpit, legs separate to the crotch,
no plinth or floating bits, a face you can live with. If limbs are fused, regenerate; rigging
does not fix it.

Save it as `work/kev/raw.glb` (and `work/baz/raw.glb`). The `work/` folder is ignored by git.

## Prompt 3: animations

Rig the model in the same tool if it can, or in Mixamo. Either way, **every animation must
come from the same tool that rigged that character**, and Kev's files do not fit Baz.

Each line below is the clip's file name, whether it loops, and a description to type into a
tool that makes a motion from text. For a stock library, search for the words in the last
column instead and pick by eye. Walks and runs must stay **on the spot**: tick "In Place" if
there is one.

Start with these eight. They are enough for the whole game, because anything missing falls
back to one of them.

| Save as | Plays | Describe it as | Search a library for |
| --- | --- | --- | --- |
| `idle` | Loops, 2–4 s | Standing relaxed, breathing, shifting weight slightly from foot to foot | idle, breathing idle |
| `walk` | Loops, about 1 s | A plain walk on the spot at an ordinary pace, arms swinging loosely | walking, in place |
| `run` | Loops, 0.6–0.8 s | A plain jog on the spot, slightly clumsy, not a sprint | jog, running, in place |
| `search` | Loops, 1–2 s | Standing and rifling through something at waist height with both hands | searching, rummaging, digging in pockets |
| `hit_head` | Once, 1–1.5 s | Struck on top of the head: knees buckle, hands go up to the head | hit on head, head hit reaction |
| `hit_groin` | Once, 2–3 s | Struck in the groin: folds forward clutching it, sinks to the knees and stays there | groin hit, kneeling in pain |
| `slip` | Once, 1–1.5 s | Feet shoot out forwards and he lands flat on his back | slip, falling back, banana peel |
| `stunned` | Loops, 1–2 s | Dazed, swaying on the spot with the head lolling | dizzy, drunk idle |

Add these whenever you like:

| Save as | Plays | Describe it as | Search a library for |
| --- | --- | --- | --- |
| `creep` | Loops, 1–1.5 s | An exaggerated tiptoe sneak on the spot, knees high, hands raised | sneak, tiptoe, crouch walk |
| `climb` | Loops, about 1 s | Walking up a flight of stairs | walking up stairs, ascending stairs |
| `set` | Loops, 1–2 s | Crouching to fiddle with something on the floor with both hands | kneeling, working on device, planting |
| `carry_idle` | Loops, 2–4 s | Standing still holding a bucket by its handle in the right hand | holding, carry idle |
| `carry_walk` | Loops, about 1 s | Walking on the spot with the right arm held steady, carrying a bucket | carrying, walking with bucket |
| `shove` | Once, 0.5–0.8 s | A quick two-handed push forwards | push, shove |
| `hit_face` | Once, 1–2 s | Struck in the face: head snaps back, both hands go to the nose | face hit, head snap |
| `tumble` | Once, 1.5–2.5 s | A long rolling, flailing fall that ends in a heap on the floor | falling down stairs, tumble |
| `soaked` | Loops, 1–2 s | Standing hunched and shivering with the arms held out, shaking off water | shivering, cold, shake off |
| `trip` | Once, 1–1.5 s | Tripping forwards and landing on hands and face | trip, falling forward |
| `glued` | Loops, 1–2 s | Feet planted, straining to lift one leg and then the other | stuck, struggling |
| `groggy` | Loops, 1–2 s | An unsteady drunken stagger on the spot | drunk walk, stagger |
| `wee` | Loops, 2–3 s | Standing with the back slightly arched, hands together in front at the waist, looking up | standing, hands at waist |
| `wash` | Loops, 1.5–2.5 s | Scrubbing the arms and face with both hands | washing, scrubbing |
| `drink` | Loops, 2–3 s | Standing and drinking from a can held in the right hand | drinking |
| `laugh` | Loops, 1.5–3 s | A proper belly laugh, pointing at someone | laughing, pointing |
| `cheer` | Loops, 1–2 s | Celebrating with both fists in the air | victory, cheering |
| `slump` | Loops, 2–4 s | Shoulders dropped, head down, defeated | defeated, sad idle |

Download the rigged model once, in its rest pose and **with skin**, and each animation
**without skin**, 30 frames a second. Lay them out like this, each animation named after its
clip:

```text
work/
  kev/
    model.fbx          (or model.glb)
    anims/
      idle.fbx
      walk.fbx
      run.fbx
      ...
  baz/
    model.fbx
    anims/
      ...
```

## Pack it for the game

One Blender command per character, run from the project folder. It renames the clips, takes
the travel out of walks, thins the mesh, sets the height (Kev 1.70 m, Baz 1.62 m) and writes
the file the game loads.

```bash
blender --background --python tools/blender/pack_character.py -- --who kev --model work/kev/model.fbx --anims work/kev/anims --out public/characters/kev.glb
```

```bash
blender --background --python tools/blender/pack_character.py -- --who baz --model work/baz/model.fbx --anims work/baz/anims --out public/characters/baz.glb
```

Then start the game and look:

```bash
npm run dev
```

The menu says which characters were loaded. If one was not, the browser console (F12) has a
line starting `[characters]` that says why. Options for the script, what its output should
look like and what to do when something is off are in
[characters.md, section 4 onwards](characters.md#4-run-the-packing-script).

The packing script has not yet been run against a real export. If it stops with an error,
keep the full output: it names the step that failed.
