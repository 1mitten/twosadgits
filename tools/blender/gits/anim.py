"""Poses as plain dictionaries of numbers, turned into bone rotations.

A pose says things like {"spine_pitch": 20, "L_elbow": 90, "R_foot_at": (0, 0.2, 0.05)}.
Angles are degrees, distances metres. Directions are the character's own: x to its left,
forward, up. Anything left out is zero, so {} is the model's rest pose apart from the arms,
which are described hanging at the sides (not in the A-pose the model is built in).

Body
  hips_side / hips_fwd / hips_up      move the hips
  hips_pitch / hips_yaw / hips_roll   lean forward / turn left / tip the top to the left
  spine_pitch / _yaw / _roll          shared between the three spine bones
  spine1_pitch ... chest_pitch ...    extra on one spine bone (spine, chest, upchest)
  head_pitch / _yaw / _roll           shared between neck and head (pitch = nod down)
  neck_pitch ...                      extra on the neck alone

Arms (L_ or R_; the same numbers on both sides give a mirrored pose)
  arm_fwd / arm_out / arm_twist       swing forward, lift out to the side, turn inwards
  elbow                               bend
  fore_twist                          turn the palm to face backwards (pronate)
  hand_flex / hand_swing              bend at the wrist towards the palm / towards the thumb
  fingers                             curl
  shrug / sh_fwd                      raise or bring forward the shoulder
  hand_at = (bone, (x, fwd, up))      put the wrist there instead, relative to that bone's
                                      joint and turning with it ("root" = the ground).
                                      Blending two of these gives a weighted mix, which is
                                      also accepted: ((bone, (x, fwd, up), weight), ...)
  elbow_pole = (x, fwd, up)           which way the elbow points, in chest space

Legs
  leg_fwd / leg_out / leg_twist       lift the thigh forward, out to the side, toes out
  knee                                bend
  foot_pitch / foot_yaw / foot_roll   toes down, toes out, sole turned in
  toe                                 bend the toes up
  foot_at = (x, fwd, up)              put the ankle there instead, relative to where it is
                                      at rest; the foot then stays level with the ground
                                      and foot_pitch / foot_yaw are measured from the ground
  knee_pole = (x, fwd, up)            which way the knee points, in hips space

Extras (only if the model has the bone)
  tie_pitch / tie_roll                lift the tie forward / swing it to the left
  tie_auto                            -1 stops the tie hanging by itself (when he lies on it)
  hair_pitch / hair_roll              the same for the long hair
"""

import math

from mathutils import Matrix, Quaternion, Vector

X = Vector((1.0, 0.0, 0.0))
Y = Vector((0.0, 1.0, 0.0))
Z = Vector((0.0, 0.0, 1.0))


def q(axis, deg):
    return Quaternion(axis, math.radians(deg))


def vec(t):
    """(x left, forward, up) to Blender's axes (forward is -Y)."""
    return Vector((t[0], -t[1], t[2]))


class Skel:
    """Joint positions and parents, as the solver needs them."""

    def __init__(self, bones, arm_rest_deg):
        self.order = [b[0] for b in bones]
        self.head = {b[0]: Vector(b[1]) for b in bones}
        self.parent = {b[0]: b[3] for b in bones}
        self.arm_rest = arm_rest_deg
        self.has = set(self.order)

    def length(self, a, b):
        return (self.head[b] - self.head[a]).length


def _frame(main, normal):
    """Rotation matrix whose columns are main, the part of normal square to it, and their cross."""
    m = main.normalized()
    n = normal - m * normal.dot(m)
    if n.length < 1e-8:
        n = m.orthogonal()
    n.normalize()
    c = m.cross(n)
    return Matrix((m, n, c)).transposed()


def _two_bone(root, target, l1, l2, pole, up_rest, low_rest, bend_rest):
    """Analytic two-bone IK. Returns the world rotations (from rest) of both bones.

    pole is the way the middle joint should point; bend_rest is the way it points when the
    limb bends in the rest pose (forward for a knee, back for an elbow).
    """
    d = target - root
    dist = max(1e-5, min(d.length, (l1 + l2) * 0.9995))
    dist = max(dist, abs(l1 - l2) * 1.001 + 1e-5)
    along = d.normalized() if d.length > 1e-8 else Vector((0.0, 0.0, -1.0))
    side = pole - along * pole.dot(along)
    if side.length < 1e-6:
        side = along.orthogonal()
    side.normalize()
    cos_a = (l1 * l1 + dist * dist - l2 * l2) / (2.0 * l1 * dist)
    cos_a = max(-1.0, min(1.0, cos_a))
    sin_a = math.sqrt(max(0.0, 1.0 - cos_a * cos_a))
    mid = root + along * (l1 * cos_a) + side * (l1 * sin_a)
    end = root + along * dist
    up_dir = (mid - root).normalized()
    low_dir = (end - mid).normalized()
    a_up = _frame(up_dir, side) @ _frame(up_rest, bend_rest).transposed()
    a_low = _frame(low_dir, side) @ _frame(low_rest, bend_rest).transposed()
    return a_up.to_quaternion(), a_low.to_quaternion(), mid, end


def as_mix(target):
    """A hand target in its general form: [(bone, (x, fwd, up), weight), ...]."""
    if isinstance(target[0], str):
        return [(target[0], tuple(target[1]), 1.0)]
    return [(e[0], tuple(e[1]), e[2]) for e in target]


def solve(sk, pose):
    """Turn a pose into {bone: rotation from rest, in the parent's rest-aligned axes} and the
    hips' translation. Also returns the joint positions it worked out, for checking.
    """
    g = lambda k, d=0.0: pose.get(k, d)  # noqa: E731
    D = {}
    A = {}
    P = {}
    reach = {}

    def fk(name):
        parent = sk.parent[name]
        d = D.get(name, Quaternion())
        if parent is None:
            A[name] = d.copy()
        else:
            A[name] = A[parent] @ d
            P[name] = P[parent] + A[parent] @ (sk.head[name] - sk.head[parent])

    def joint(name):
        """Where a bone's joint is, given its parent has been solved."""
        parent = sk.parent[name]
        return P[parent] + A[parent] @ (sk.head[name] - sk.head[parent])

    loc = vec((g("hips_side"), g("hips_fwd"), g("hips_up")))
    D["Hips"] = q(Z, g("hips_yaw")) @ q(X, g("hips_pitch")) @ q(Y, g("hips_roll"))
    P["Hips"] = sk.head["Hips"] + loc
    fk("Hips")

    for name, key, share in (("Spine", "spine1", 0.3), ("Spine1", "chest", 0.35), ("Spine2", "upchest", 0.35)):
        D[name] = (
            q(Z, g("spine_yaw") * share + g(key + "_yaw"))
            @ q(X, g("spine_pitch") * share + g(key + "_pitch"))
            @ q(Y, g("spine_roll") * share + g(key + "_roll"))
        )
        fk(name)
    for name, key, share in (("Neck", "neck", 0.4), ("Head", "skull", 0.6)):
        D[name] = (
            q(Z, g("head_yaw") * share + g(key + "_yaw"))
            @ q(X, g("head_pitch") * share + g(key + "_pitch"))
            @ q(Y, g("head_roll") * share + g(key + "_roll"))
        )
        fk(name)

    for side, pre, sg in (("Left", "L_", 1.0), ("Right", "R_", -1.0)):
        # ---- arm ----
        sh, arm, fore, hand, fing = side + "Shoulder", side + "Arm", side + "ForeArm", side + "Hand", side + "HandMiddle1"
        D[sh] = q(Y, -sg * g(pre + "shrug")) @ q(Z, -sg * g(pre + "sh_fwd"))
        fk(sh)
        o_rest = q(Y, -sg * sk.arm_rest)
        o_inv = o_rest.inverted()
        twist_fore = o_rest @ q(Z, -sg * g(pre + "fore_twist")) @ o_inv
        if (pre + "hand_at") in pose:
            target = Vector((0.0, 0.0, 0.0))
            for space, off, weight in as_mix(pose[pre + "hand_at"]):
                target += (vec(off) if space == "root" else P[space] + A[space] @ vec(off)) * weight
            reach[pre + "arm"] = (target - joint(arm)).length / (sk.length(arm, fore) + sk.length(fore, hand))
            pole = A["Spine2"] @ vec(pose.get(pre + "elbow_pole", (sg * 0.7, -0.6, -0.5)))
            up_rest = (sk.head[fore] - sk.head[arm]).normalized()
            low_rest = (sk.head[hand] - sk.head[fore]).normalized()
            a_up, a_low, _mid, _end = _two_bone(
                joint(arm), target, sk.length(arm, fore), sk.length(fore, hand), pole, up_rest, low_rest, Y
            )
            D[arm] = A[sh].inverted() @ a_up
            D[fore] = (a_up.inverted() @ a_low) @ twist_fore
        else:
            o = q(X, -g(pre + "arm_fwd")) @ q(Y, -sg * g(pre + "arm_out")) @ q(Z, -sg * g(pre + "arm_twist"))
            D[arm] = o @ o_inv
            D[fore] = (o_rest @ q(X, -g(pre + "elbow")) @ o_inv) @ twist_fore
        fk(arm)
        fk(fore)
        D[hand] = o_rest @ (q(X, -g(pre + "hand_swing")) @ q(Y, sg * g(pre + "hand_flex"))) @ o_inv
        fk(hand)
        if fing in sk.has:
            D[fing] = o_rest @ q(Y, sg * g(pre + "fingers")) @ o_inv
            fk(fing)

        # ---- leg ----
        up, low, foot, toe = side + "UpLeg", side + "Leg", side + "Foot", side + "ToeBase"
        if (pre + "foot_at") in pose:
            target = sk.head[foot] + vec(pose[pre + "foot_at"])
            reach[pre + "leg"] = (target - joint(up)).length / (sk.length(up, low) + sk.length(low, foot))
            pole = A["Hips"] @ vec(pose.get(pre + "knee_pole", (sg * 0.12, 1.0, 0.0)))
            up_rest = (sk.head[low] - sk.head[up]).normalized()
            low_rest = (sk.head[foot] - sk.head[low]).normalized()
            a_up, a_low, _mid, _end = _two_bone(
                joint(up), target, sk.length(up, low), sk.length(low, foot), pole, up_rest, low_rest, -Y
            )
            D[up] = A["Hips"].inverted() @ a_up
            D[low] = a_up.inverted() @ a_low
            world = q(Z, sg * g(pre + "foot_yaw")) @ q(X, g(pre + "foot_pitch")) @ q(Y, -sg * g(pre + "foot_roll"))
            D[foot] = a_low.inverted() @ world
        else:
            D[up] = q(X, -g(pre + "leg_fwd")) @ q(Y, -sg * g(pre + "leg_out")) @ q(Z, sg * g(pre + "leg_twist"))
            D[low] = q(X, g(pre + "knee"))
            D[foot] = q(Z, sg * g(pre + "foot_yaw")) @ q(X, g(pre + "foot_pitch")) @ q(Y, -sg * g(pre + "foot_roll"))
        fk(up)
        fk(low)
        fk(foot)
        if toe in sk.has:
            D[toe] = q(X, -g(pre + "toe"))
            fk(toe)

    # ---- things that dangle ----
    chest_up = A["Spine2"] @ Z
    lean = math.degrees(math.atan2(-chest_up.y, chest_up.z))  # forward lean of the chest
    if "Tie" in sk.has:
        # A tie hangs straight down when he leans forward, and is pushed out by the belly
        # when he arches back.
        hang = max(0.0, min(110.0, lean - 4.0)) * 0.9
        rel = A["Hips"].inverted() @ chest_up
        arch = max(0.0, -math.degrees(math.atan2(-rel.y, rel.z))) * 0.8
        auto = max(0.0, 1.0 + g("tie_auto"))  # tie_auto = -1 switches the hanging off (lying on it)
        D["Tie"] = q(X, -max(hang, arch) * auto - g("tie_pitch")) @ q(Y, g("tie_roll"))
        fk("Tie")
    if "Hair" in sk.has:
        nod = (D["Neck"] @ D["Head"]).inverted()
        D["Hair"] = Quaternion().slerp(nod, 0.5) @ q(X, -g("hair_pitch")) @ q(Y, g("hair_roll"))
        fk("Hair")
    P["_reach"] = reach
    return D, loc, P


# ------------------------------------------------------------------------------------------
# Helpers for writing clips
# ------------------------------------------------------------------------------------------


def ease(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def blend(a, b, t):
    """Mix two poses. Numbers and plain tuples are mixed; hand targets become weighted mixes.

    A hand target present in only one of the two cannot be mixed with an FK arm, so it
    switches halfway: give every key of a clip a target (or none) to avoid the jump.
    """
    out = {}
    for k in set(a) | set(b):
        va, vb = a.get(k), b.get(k)
        if isinstance(va, tuple) or isinstance(vb, tuple):
            if va is None or vb is None:
                keep = vb if t >= 0.5 else va
                if keep is not None:
                    out[k] = keep
            elif k.endswith("hand_at"):
                mix = [(sp, off, w * (1.0 - t)) for sp, off, w in as_mix(va)] + [(sp, off, w * t) for sp, off, w in as_mix(vb)]
                out[k] = tuple(e for e in mix if e[2] > 1e-6)
            else:
                out[k] = tuple(x + (y - x) * t for x, y in zip(va, vb))
        else:
            va = 0.0 if va is None else va
            vb = 0.0 if vb is None else vb
            out[k] = va + (vb - va) * t
    return out


def keys(t, frames, smooth=True):
    """Pose at time t from [(time, pose), ...], eased between neighbours."""
    if t <= frames[0][0]:
        return dict(frames[0][1])
    for (t0, p0), (t1, p1) in zip(frames, frames[1:]):
        if t <= t1:
            s = (t - t0) / (t1 - t0) if t1 > t0 else 1.0
            return blend(p0, p1, ease(s) if smooth else s)
    return dict(frames[-1][1])


def add(*poses):
    """Layer poses: numbers add up, targets from later poses win."""
    out = {}
    for p in poses:
        for k, v in p.items():
            if isinstance(v, tuple):
                out[k] = v
            else:
                out[k] = out.get(k, 0.0) + v
    return out


def both(**kw):
    """both(arm_out=10) -> the same on L_ and R_."""
    out = {}
    for k, v in kw.items():
        out["L_" + k] = v
        out["R_" + k] = v
    return out


def swap(name):
    if name.startswith("Left"):
        return "Right" + name[4:]
    if name.startswith("Right"):
        return "Left" + name[5:]
    return name


def mirror(pose):
    """The same pose with left and right swapped."""
    flip = ("_side", "_yaw", "_roll")
    out = {}
    for k, v in pose.items():
        nk = "R_" + k[2:] if k.startswith("L_") else ("L_" + k[2:] if k.startswith("R_") else k)
        if isinstance(v, tuple):
            if k.endswith("hand_at"):
                out[nk] = tuple((swap(sp), (-off[0], off[1], off[2]), w) for sp, off, w in as_mix(v))
            else:
                out[nk] = (-v[0], v[1], v[2])
        elif not (k.startswith("L_") or k.startswith("R_")) and k.endswith(flip):
            out[nk] = -v
        else:
            out[nk] = v
    return out


def wave(t, phase=0.0, n=1.0):
    """sin of n turns per clip, for things that loop."""
    return math.sin(2.0 * math.pi * (n * t + phase))
