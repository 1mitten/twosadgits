# Putting your own Kev and Baz in the game

The game ships with stand-in characters built in code. This guide takes you from two
turnaround pictures to `public/characters/kev.glb` and `public/characters/baz.glb`, which the
game picks up by itself.

The route is:

1. [Make new turnaround pictures](#1-make-new-turnaround-pictures) in a neutral pose.
2. [Turn the pictures into a 3D model](#2-turn-the-pictures-into-a-3d-model) with an image-to-3D tool.
3. [Rig and animate it](#3-rig-and-animate-it) (give it a skeleton and some stock animations).
4. [Run the packing script](#4-run-the-packing-script) in Blender. It does the fiddly part.
5. [Drop the file in and check it](#5-drop-the-files-in-and-check-them), with a troubleshooting list.
6. [A note on rights](#6-a-note-on-rights).

You do not need to open Blender's window at any point, though it helps to look at a model
when something is off. Do one character all the way through before starting the other; the
second one takes a fraction of the time.

You can stop early at every stage. One file with a single `idle` animation already works,
and so does a game with only Kev replaced.

---

## 1. Make new turnaround pictures

### Why the current pictures rig badly

The pictures you have show each character mid-stride with a big grin. They are good
character art and poor input for 3D, for four reasons:

| In the picture | What it does to the model |
| --- | --- |
| Legs mid-stride, one in front of the other | The generator cannot see the far leg, so it guesses, and it often welds the two legs together where they cross. The auto-rigger then cannot find the knees or the groin. |
| Arms swinging close to the body | Arms fuse to the torso at the armpit and the hip. When the arm lifts, the side of the jacket lifts with it. |
| Bent, twisted limbs | Whatever pose the model is built in becomes its resting pose. Every animation is then a bend on top of a bend, and nothing lines up. |
| Big open-mouthed grin | There is no face rig. The expression in the picture is the expression he has for the whole game, including when a nutcracker goes off. Open mouths and teeth also produce messy geometry. |

Dramatic lighting is a fifth, smaller problem: shadows in the picture get painted into the
model's texture and stay there whatever the lighting in the room.

### What to generate instead

The same character, redrawn as a plain reference sheet:

- **A-pose**: standing straight, arms held out from the body about 45° below horizontal, palms
  facing the thighs, fingers slightly spread, legs a little apart (feet about shoulder width),
  toes pointing forward.
- **Neutral face**: mouth closed, relaxed, eyes open, looking straight ahead.
- **Three views**: front, side and back, all the same size, feet on the same line.
- **Flat, even lighting**, no cast shadows, no rim light.
- **Plain background**, light grey or white.
- **Whole body in frame**, head to boots, with a small margin all round. Nothing cropped.
- **No props**, no text, no ground texture.
- Hair and hood **clear of the shoulders and arms** as far as the design allows.

If your image-to-3D tool wants one picture per view rather than a sheet, crop the sheet into
separate square images, each with the figure centred and the same size.

### Prompts to paste

Give the image generator your existing picture as the reference image, so the character stays
the same, and use these as the text. Adjust the wording to suit your generator.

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

### Check before you move on

1. The arms are clear of the body in the front view, with daylight between arm and jacket.
2. The legs are apart, with daylight between them up to the crotch.
3. The three views agree: same tie, same turn-ups, same boots, same height.
4. The mouth is closed.

Regenerate until all four are true. An hour spent here saves several later.

---

## 2. Turn the pictures into a 3D model

### The tools

Four names come up most often. This table is general knowledge, not a current feature list:
these products change month to month, so **check each tool's own site for what it does today,
what it costs, and what its licence allows** before you commit to one.

| Tool | Where it runs | Several views as input | Rigging built in |
| --- | --- | --- | --- |
| Tripo | Hosted, in the browser | Has offered a multi-view mode | Has offered auto-rigging and stock animations |
| Meshy | Hosted, in the browser | Has offered a multi-image mode | Has offered auto-rigging and stock animations |
| Rodin (Hyper3D) | Hosted, in the browser | Has accepted several images | Check; plan on rigging elsewhere |
| Hunyuan3D | An open model: your own GPU, or hosted by third parties | Has had a multi-view variant | No: it makes the mesh and texture only |

The trade-offs that matter:

- **Hosted or local.** Hosted tools need no setup and give a result in minutes; you pay per
  model or by subscription, and your pictures go to their servers. Running a model yourself
  costs nothing per model but needs a strong graphics card and some patience with installs.
- **Several views or one.** A tool that takes your front, side and back views builds the back
  of the character from your picture. A tool that takes only the front view invents the back.
  For a character you want to recognise, use a multi-view mode if there is one.
- **Rigging built in or not.** If the tool can rig the model and hand you animations for it,
  section 3 gets shorter. If not, you rig with Mixamo.
- **Licence.** Whether you may use the output commercially usually depends on the plan you are
  on. An open model has its own licence too, and it is not always a standard open-source one;
  read it for conditions on commercial use and on where it may be used.

If you have no preference, try the same pictures in two hosted tools on their free or
cheapest tier and keep the better model.

### Settings that matter

Names differ between tools. Look for these:

| Setting | Choose | Why |
| --- | --- | --- |
| Input | Multi-view: front, side (and back if accepted) | The back is yours, not a guess. |
| Texture | On, with PBR maps if offered | You need at least a colour texture. |
| Topology | "Quad" or "low-poly" or "game-ready" if offered | Cleaner meshes bend better at elbows and knees. |
| Triangle count | 20,000 to 40,000 | Plenty for a character this size on screen. The packing script thins a heavier mesh to about 30,000, but a tool's own low-poly output usually looks better than a thinned-down high-poly one. |
| Pose | A-pose or T-pose if it asks | Matches your pictures and suits rigging. |
| Download format | GLB (or FBX) with textures | GLB keeps the textures inside one file. |

### Check the model

Open the downloaded file in any 3D viewer (the tool's own preview will do) and look for:

1. Arms separate from the body all the way up to the armpit.
2. Legs separate up to the crotch.
3. No floating bits, plinth or backdrop. Stray geometry confuses both the rigger and the
   script's measuring of height.
4. A face you are happy with. Glasses are the hardest thing for these tools; thick frames
   survive, thin ones often do not.

If the arms or legs are fused, go back and regenerate. Rigging will not fix it.

Save the file as `work/kev/raw.glb` (see the folder layout in section 4).

---

## 3. Rig and animate it

A rig is a skeleton inside the mesh. An animation is a recording of that skeleton moving.
The one rule that matters:

> **Every animation must be made for the same skeleton as the model.** Animations from
> Mixamo fit the skeleton Mixamo gave your character. They do not fit a skeleton from another
> tool, and the other way round.

So pick one of the two routes below per character and stay on it.

### Route A: the image-to-3D tool's own rigging

If your tool offers auto-rigging and a library of animations:

1. Rig the model in the tool.
2. Download the rigged model in its rest pose (T-pose or A-pose), as GLB or FBX. Save it as
   `work/kev/model.glb` (or `.fbx`).
3. Download each animation you want. Save them in `work/kev/anims/`, named after the clip
   they are for: `idle.glb`, `walk.glb` and so on (the table below lists the names).

Some tools put several animations inside one file. That works too: put the file in
`work/kev/anims/` and the script names each animation from its name inside the file. If those
names mean nothing to the script it says so, and you list them in a map file (section 4).

### Route B: Mixamo

Mixamo is Adobe's web tool for rigging a humanoid mesh and applying stock animations to it.
You need an Adobe account. Check its current terms for what you may do with the results.

**Get the mesh into a form Mixamo accepts.** It takes FBX or OBJ uploads, not GLB. Convert
with Blender, either through its menus (File → Import → glTF 2.0, then File → Export → FBX with
*Path Mode* set to *Copy* and the small *Embed Textures* button beside it switched on), or
with this command, which does the same thing:

```bash
blender --background --python-expr "import bpy; bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath='work/kev/raw.glb'); bpy.ops.export_scene.fbx(filepath='work/kev/for_mixamo.fbx', path_mode='COPY', embed_textures=True)"
```

**Rig it.**

1. Sign in at mixamo.com and choose *Upload Character*. Upload `work/kev/for_mixamo.fbx`.
2. Turn the model until it faces you, if asked.
3. Place the markers: chin, both wrists, both elbows, both knees, groin. Take care over the
   wrists and the groin; most bad rigs come from those two.
4. It offers a choice of skeleton detail. Fewer finger bones is fine for this game and makes a
   smaller file.
5. Wait for the preview. The character should wave its arms and turn without the jacket
   tearing or an arm dragging the hip along. If it does, go back and move the markers.

**Download the model once.**

1. With no animation selected (the character standing in a T-pose), choose *Download*.
2. Format *FBX Binary*, pose *T-pose*, and **with skin**.
3. Save it as `work/kev/model.fbx`.

**Download each animation.**

1. Search for an animation (the table below says what to look for) and click it.
2. If there is an *In Place* tick box, tick it. Walks and runs must stay on the spot, because
   the game moves the character. (If there is no tick box, download it anyway; the script
   takes the travel out.)
3. Choose *Download*: format *FBX Binary*, **without skin**, 30 frames per second, no keyframe
   reduction.
4. Save it in `work/kev/anims/` under the clip's name: `idle.fbx`, `walk.fbx`, `hit_groin.fbx`.

Repeat for Baz with his own upload. Do not reuse Kev's animation files for Baz: his skeleton
has different proportions, even though the bones have the same names.

### The clips

The game knows 26 clips. You do not need them all. **Start with the eight marked ★**, pack the
character, look at it in the game, then add more whenever you like.

"Loops" means the clip repeats for as long as the state lasts, so its last frame should lead
back into its first. "Once" means it plays once and holds its last frame until the character
gets up, so it should end in the pose you want him stuck in.

| Clip | Used when | Plays | Length | What to look for |
| --- | --- | --- | --- | --- |
| ★ `idle` | Standing about | Loops | 2–4 s | A relaxed standing idle: breathing, a slight shift of weight. Nothing showy. |
| ★ `walk` | Moving at walking pace (setting off and pulling up), and the stand-in for every other gait | Loops | about 1 s | A plain walk on the spot, one or two strides, at an ordinary pace (about 1.4 m/s). |
| ★ `run` | Normal movement: these two leg it everywhere | Loops | 0.6–0.8 s | A plain run or jog on the spot (about 3.5 m/s). Not a sprint with arms pumping. |
| `creep` | Sneaking with the creep key held | Loops | 1–1.5 s | An exaggerated tiptoe or crouched sneak, on the spot. |
| `climb` | On the stairs, up or down | Loops | about 1 s | Walking up a flight of stairs. The script removes both the forward and the upward travel. |
| ★ `search` | Rummaging through a hiding place for coins | Loops | 1–2 s | Standing and rifling through something at waist height with both hands. |
| `set` | Setting, arming or disarming a trap; flipping the fuse; filling a bucket; picking something up | Loops | 1–2 s | Crouching or bending to fiddle with something low down. |
| `carry_idle` | Standing with something in the right hand | Loops | 2–4 s | Standing while holding an object at the side or in front. |
| `carry_walk` | Moving at walking pace with something in the right hand. At full speed he runs, whatever he is holding | Loops | about 1 s | A walk on the spot with one arm held steady, as if carrying a bucket. |
| `shove` | Shoving the other one | Once | 0.5–0.8 s | A two-handed push forward. |
| ★ `hit_head` | An empty bucket lands on his head | Once | 1–1.5 s | A hit reaction from a blow on top of the head: the knees buckle, hands go to the head. |
| `hit_face` | A broom or rake springs up into his face | Once | 1–2 s | A hit reaction to the face: the head snaps back, hands go to the nose. |
| ★ `hit_groin` | The nutcracker | Once | 2–3 s | A hit reaction that folds forward clutching the groin, and ideally sinks to the knees. He holds the last frame for a few seconds, so make it a good one. |
| ★ `slip` | Carpet runner, soap, puddle | Once | 1–1.5 s | Feet shoot forward and he lands flat on his back. |
| `tumble` | Falling down the stairs | Once | 1.5–2.5 s | A long fall: rolling or flailing, ending in a heap. |
| `soaked` | Drenched by a bucket of water, or worse | Loops | 1–2 s | Standing hunched and shivering, arms out, shaking off. |
| `trip` | Wheelie bin or loose paving slab | Once | 1–1.5 s | Tripping forward and landing on hands or face. |
| `glued` | Stuck in glue | Loops | 1–2 s | Feet planted, straining to lift one leg and then the other. |
| ★ `stunned` | Turned away at the pub door, and the stand-in for most hits | Loops | 1–2 s | Dazed: swaying on the spot, head lolling. |
| `groggy` | Staggering about just after getting back up | Loops | 1–2 s | An unsteady, drunk-looking stagger on the spot. |
| `wee` | Weeing in the bucket | Loops | 2–3 s | Standing with the back slightly arched, hands in front at the waist, looking at the ceiling. |
| `wash` | Washing at the tap or the bath | Loops | 1.5–2.5 s | Scrubbing the arms or the face with both hands. |
| `drink` | Necking the flat lager from the fridge | Loops | 2–3 s | Standing and drinking from a can or glass held in one hand. |
| `laugh` | Laughing at the other one | Loops | 1.5–3 s | A proper belly laugh, pointing optional. |
| `cheer` | Winning | Loops | 1–2 s | A victory celebration: fists in the air. |
| `slump` | Losing | Loops | 2–4 s | Shoulders dropped, head down, defeated. |

Stock libraries title their animations their own way, so search for the motion ("sneak",
"dizzy", "hit to the head", "carrying") and judge by eye. An animation that is roughly right is
better than a missing one, and comedy forgives a lot.

### What happens when a clip is missing

The game falls back to the nearest clip it does have, and every chain ends at `idle`:

| Missing | The game plays, in order of preference |
| --- | --- |
| `run`, `creep`, `climb`, `carry_walk` | `walk`, then `idle` |
| `walk`, `carry_idle`, `search`, `shove`, `wee`, `wash`, `drink`, `slump`, `cheer`, `stunned` | `idle` |
| `set`, `glued` | `search`, then `idle` |
| `hit_head` | `hit_face`, then `stunned`, then `idle` |
| `hit_face`, `hit_groin`, `slip`, `soaked`, `groggy` | `stunned`, then `idle` |
| `tumble`, `trip` | `slip`, then `stunned`, then `idle` |
| `laugh` | `cheer`, then `idle` |

That is why the starter eight are what they are: `idle`, `walk` and `run` cover all movement;
`search` covers all the fiddling; `stunned` and `slip` catch every hit that has no clip of its
own; `hit_head` and `hit_groin` are the two gags most worth having.

A model with no `idle` at all still loads, but stands like a statue in most states.

---

## 4. Run the packing script

`tools/blender/pack_character.py` runs inside Blender (4.2 LTS or newer) with no window. It:

- imports the rigged model and every animation file;
- names each animation after its clip;
- bakes all the odd scales and rotations that FBX files carry;
- stands the character on the ground, facing the front, at the right height
  (1.70 m for Kev, 1.62 m for Baz);
- makes walks and runs play on the spot;
- thins the mesh to about 30,000 triangles and shrinks textures larger than 2048 pixels;
- sets metallic to zero on the materials (see "Dark materials" below);
- exports one `.glb`, **without Draco compression**, which the game cannot read;
- prints a summary of what is in the file.

### Folder layout

Make a `work` folder in the project and add `work/` to `.gitignore`, or keep it somewhere
outside the project and adjust the paths. It holds big files you do not want in the repository.

```text
work/
  kev/
    raw.glb              the model as it came from the image-to-3D tool (not used by the script)
    model.fbx            the rigged model in its rest pose, "with skin"
    anims/
      idle.fbx           one file per clip, named after the clip, "without skin"
      walk.fbx
      run.fbx
      search.fbx
      hit_head.fbx
      hit_groin.fbx
      slip.fbx
      stunned.fbx
  baz/
    model.fbx
    anims/
      idle.fbx
      ...
```

Files named exactly after a clip always work. The script also makes a reasonable guess at
files left with a descriptive name (`Sneak Walk.fbx` becomes `creep`, `Drunk Walk.fbx` becomes
`groggy`), and tells you about every file it could not place. To settle a name yourself, write
a small JSON file, for example `work/kev/clipmap.json`:

```json
{
  "Big Fall Backwards": "slip",
  "Standing Clap": "cheer",
  "Some Test File": ""
}
```

The key is the file name without its extension (or, for a file holding several animations,
the animation's name inside the file). The value is a clip name, or `""` to ignore the file.
Pass it with `--map work/kev/clipmap.json`.

### The commands

Run these from the project folder. `blender` must be on your PATH; if it is not, use its full
path instead (on macOS that is usually
`/Applications/Blender.app/Contents/MacOS/Blender`, on Windows something like
`"C:\Program Files\Blender Foundation\Blender 4.2\blender.exe"`). On Windows, put the whole
command on one line without the backslashes.

Kev:

```bash
blender --background --python tools/blender/pack_character.py -- \
  --who kev \
  --model work/kev/model.fbx \
  --anims work/kev/anims \
  --out public/characters/kev.glb
```

Baz:

```bash
blender --background --python tools/blender/pack_character.py -- \
  --who baz \
  --model work/baz/model.fbx \
  --anims work/baz/anims \
  --out public/characters/baz.glb
```

Everything after the lone `--` is for the script. The options:

| Option | Default | What it does |
| --- | --- | --- |
| `--who kev` or `baz` | required | Which character. Sets the default height. |
| `--model FILE` | required | The rigged model: `.fbx`, `.glb` or `.gltf`. |
| `--anims FOLDER` | none | Folder of animation files. Leave it out if the animations are inside the model file. |
| `--out FILE` | required | Where to write. Must end in `.glb`. |
| `--height 1.70` | 1.70 Kev, 1.62 Baz | Standing height in metres. |
| `--tris 30000` | 30000 | Thin the mesh to about this many triangles. `0` leaves it alone. |
| `--texture 2048` | 2048 | Shrink textures larger than this. `0` leaves them alone. |
| `--map FILE` | none | JSON file of file name → clip name, as above. |
| `--yaw 180` | 0 | Extra turn in degrees, if he comes out facing the wrong way. |
| `--head-bone NAME` | none | Name of the head bone, if the script cannot find it. |
| `--hand-bone NAME` | none | Name of the right-hand bone, if the script cannot find it. |
| `--jpeg` | off | Store textures as JPEG. Much smaller; loses any transparency. |
| `--keep-metal` | off | Leave metallic materials as they are. |

### What you should see

Blender prints a good deal of its own chatter. The script's lines are among it, and the
summary comes last. Roughly:

```text
pack_character: kev, Blender 4.2.3 LTS
Importing the model: work/kev/model.fbx
Importing animations from: work/kev/anims
  hit_groin.fbx -> hit_groin
  hit_head.fbx -> hit_head
  idle.fbx -> idle
  run.fbx -> run
  search.fbx -> search
  slip.fbx -> slip
  stunned.fbx -> stunned
  walk.fbx -> walk
Fitting the model
  was 1.812 units tall; scaled by 0.9382 to 1.70 m; already facing the front
Fitting the clips
  walk: removed 1.38 m of travel so it plays on the spot
Slimming down
  triangles: 148210 -> 30004
  texture Image_0: 4096x4096 -> 2048x2048
  set metallic to 0 on 1 material(s) (pass --keep-metal to stop this)
Exporting: public/characters/kev.glb

========================================================================
 kev -> public/characters/kev.glb
========================================================================
 File size     4.8 MB
 Height        1.70 m, feet on the ground, facing -Y in Blender (+Z in glTF)
 Triangles     30004 (was 148210, target 30000)
 Textures      2, largest 2048 px, 3.9 MB in all
 Bones         41
 Head bone     mixamorig:Head
 Hand bone     mixamorig:RightHand
 Clips (8 of 26)
   idle, walk, run, search, hit_head, hit_groin, slip, stunned
 Missing (18)
   creep       the game will play walk instead
   climb       the game will play walk instead
   set         the game will play search instead
   ...
 Warnings (0)
========================================================================
 Done. Start the game (npm run dev): the menu shows which characters were loaded.
```

The numbers will differ. What to check:

1. **Clips** lists every file you put in `anims/`. If one is absent, look up the page for a
   line beginning `!` that says why.
2. **Head bone** and **Hand bone** are not `NOT FOUND`.
3. **Warnings** is 0, or you understand each one.

If something is wrong with the arguments, or the model has no skeleton, the script stops with
one line beginning `pack_character: ERROR:` and a non-zero exit code, and writes nothing.

---

## 5. Drop the files in and check them

There is nothing to switch on.

1. The script has already written `public/characters/kev.glb` and `public/characters/baz.glb`.
   The names must be exactly those, in lower case.
2. Run the game:

   ```bash
   npm run dev
   ```

3. Open the address it prints. When the game starts it asks for each file. If the file is
   there and loads, that character is your model. If it is absent, or will not load, the
   stand-in is used for that character. The two are independent.
4. The menu shows which characters were loaded.
5. Open the browser's console (F12). A file that was found but could not be used produces one
   line beginning `[characters]` that says why. A file that loaded but has something missing
   (no head bone, no usable animations) produces one line too. No file at all produces nothing.

When you build for release (`npm run build`), everything in `public/` is copied into `dist/`,
so the models go out with the game.

If you change a model and see no difference, do a hard refresh (Ctrl+Shift+R, or Cmd+Shift+R
on a Mac). Browsers hold on to big files.

### Troubleshooting

**He faces the wrong way** (walks backwards, or sideways like a crab).
The game expects the model to face +Z in the file, which is what the script produces. The
script works out which way the model faces from where its left and right hands are. If the
rig's hand bones have unusual names it cannot tell, and leaves the model as it came. Run the
script again with `--yaw 180` (backwards) or `--yaw 90` / `--yaw -90` (sideways).

**Feet float above the floor, or sink into it.**
The lowest point of the model in its rest pose is put on the floor, both by the script and
again by the game when it loads the file. So:

- If he floats all the time, something lower than his boots is in the model: a plinth, a
  stray polygon, a shadow disc. Remove it in the image-to-3D tool or regenerate.
- If he is right when standing and wrong in one clip, that animation was made for a different
  skeleton. Download it again for this character's own rig.
- A small sink or hover during a walk is the animation's own bounce and is normal.

**He is a giant, or tiny, or flies off when he moves.**
The game scales every model to its proper height, so a wrong size nearly always means the
measuring was thrown off by stray geometry far from the body (see above). If he is the right
size standing still and then shoots away or collapses when a clip plays, the animations and
the model disagree about units. That happens when a file is exported by hand; run it through
the script, which corrects it.

**The bucket floats beside him, or sits in his chest.**
The game hangs carried things on the right-hand bone and hats (buckets) on the head bone. It
recognises the usual names: `Head`, and `RightHand`, `Hand_R`, `hand.R`, `R_Hand`, with or
without a `mixamorig:` prefix. If your rig calls them something else, the script's summary
says `NOT FOUND` and lists every bone name. Pick the right two and run it again with
`--head-bone` and `--hand-bone`; the script renames them. Carried things are kept upright
rather than following the twist of the wrist, on purpose: stock animations turn the wrist in
ways that would tip a bucket over.

**His feet slide as he walks.**
The game plays the walking clips faster or slower to match how fast he is really moving, and
assumes they were animated at these speeds: walk 1.4 m/s, run 3.5 m/s, creep 1.0 m/s. If
your run is really a gentle jog, his feet will skate. Choose an animation closer to that pace,
or change the numbers in `CLIP_SPEED` in `src/view/chars/clips.ts` to suit the clips you have.
If he slides forward and snaps back once per stride, the clip is travelling: run it through
the script, or download it again with *In Place* ticked.

**The file is too big.**
Aim for a few megabytes per character. Nearly all of it is texture. In order of effect:
add `--jpeg`; then `--texture 1024`; then `--tris 20000`. Fewer, longer animations cost little.

**He looks dark, or black, or like dull metal.**
The game has no shiny surroundings for metal to reflect, so metallic materials render nearly
black, and image-to-3D tools often mark the whole character as metallic. The script sets
metallic to zero for that reason. If he is still dark:

- The texture itself may be dark, with the generator's lighting painted in. Regenerate with
  flatter lighting in the pictures, or look for an "unlit", "albedo" or "delight" option.
- The colour may be stored on the mesh's vertices rather than in a texture. Ask the tool for a
  textured output.
- You passed `--keep-metal`. Don't.

**He stands like a statue.**
No animation in the file has a name the game knows. Look at the **Clips** line of the
summary. Animation names must be exactly the clip names in the table in section 3.

**The console says the file could not be used.**
The message says why. The common causes are Draco compression (export again without it; the
script never uses it) and a file that is not a `.glb` at all (a `.gltf` or `.fbx` renamed).
Textures must be ordinary PNG or JPEG.

**The mesh tears or spikes when he moves.**
That is the rig, not the game: the skeleton's joints are in the wrong place, or the arms were
fused to the body in the model. Go back to section 3 and move the markers, or to section 1
and get the arms clear of the body.

---

## 6. A note on rights

- Only use pictures you made or have the right to use. If the turnaround pictures came from
  an image generator, check that its terms let you use the output the way you intend to.
- Each image-to-3D tool has its own licence for what it produces, and it often depends on the
  plan you are on. Check it before you ship anything, especially commercially.
- The same goes for stock animations: check the terms of the library they came from.
- Keep a note of which tool and which plan made each file. It is much easier to write down now
  than to work out later.

---

## For whoever maintains the code

| File | What it is |
| --- | --- |
| `src/view/chars/GltfCharacter.ts` | `loadGltfCharacter(who, baseUrl?)`: finds, loads and fits a `.glb`, and wraps it as a `CharacterRig`. |
| `src/view/chars/clips.ts` | Which clip a state asks for (`clipFor`), the fallback table, playback rates. No Three.js, so it tests in plain Node. |
| `tools/blender/pack_character.py` | The packing script. Its clip list, fallback table, heights and bone names are copies of the ones in the two files above. |
| `tests/clipFor.test.ts` | Clip priority and fallbacks. |
| `tests/gltfCharacter.test.ts` | Fitting, anchors and loading, on a small skinned model built in the test. |
| `tests/packScript.test.ts` | Fails if the script's copies drift from the TypeScript. |

The conventions a model has to meet, and which the game enforces at load whatever the file
says:

- **Facing:** the file faces +Z (glTF's front; Blender's -Y). The game turns it a quarter turn
  so it faces +X.
- **Size and position:** measured from the mesh as skinned in its rest pose, before any clip
  plays. Scaled so that is 1.70 m (Kev) or 1.62 m (Baz); lowest point at y = 0; hips bone
  (or, without one, the middle of the bounding box) over the origin.
- **Anchors:** `head` sits on top of the head, directly above the head bone, and follows it.
  `hand` sits in the right palm and follows its position but stays upright relative to the
  body. Both are at scale 1 in world metres whatever units the rig uses.
- **Animations:** matched by name, ignoring case, an `Armature|` prefix and a `.001` suffix.
  Travelling clips have any steady drift of the hips removed at load.
- **Not supported:** Draco, KTX2 textures. Meshopt compression is.
