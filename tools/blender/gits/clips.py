"""The 26 clips the game knows, written as functions of time.

table(dims, skel) returns {clip: (frames at 30 fps, loops?, fn)} where fn(t) gives the pose
at t = 0..1 through the clip (see anim.py for what a pose is). The same code animates both
housemates: anything that depends on their shape comes from the measurements in `dims`.

The travelling clips are built on a treadmill: while a foot is on the ground it moves back
at exactly the speed the game assumes for that clip (CLIP_SPEED in src/view/chars/clips.ts),
so feet stay planted when the game moves the character at that speed.
"""

import math

from . import anim
from .anim import add, both, ease, keys, mirror, wave

# Ground speeds the game assumes, metres a second. Keep in step with CLIP_SPEED.
SPEED = {"walk": 1.4, "carry_walk": 1.4, "run": 3.5, "creep": 1.0, "climb": 1.6}

PI = math.pi


def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3.0 - 2.0 * t)


def hermite(p0, p1, m0, m1, s):
    s2, s3 = s * s, s * s * s
    return (2 * s3 - 3 * s2 + 1) * p0 + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * p1 + (s3 - s2) * m1


def table(d, sk):
    hip_x, hip_z = d["hip"]
    ankle = d["ankle"]
    ball = -d["toe"][0]  # how far the ball of the foot is ahead of the ankle
    ball_h = ankle - d["toe"][1]
    heel = 0.07  # how far the heel's edge is behind the ankle
    thigh = hip_z - d["knee"]
    shin = d["knee"] - ankle
    out0 = d["arm_out"]
    fat = d.get("fat", 0.0)  # 0 for Kev, 1 for Baz: more room needed round the middle
    hx, hy, hzr = d["head_r"]
    head_up = d["head_c"][2] - d["head"][1]  # head centre above the head joint
    head_fwd = -(d["head_c"][1] - d["head"][0])
    groin = (0.075 + 0.045 * fat, d.get("groin_fwd", 0.17), d.get("groin_up", 0.0))

    def roll(pitch):
        """How far the ankle moves (forward, up) when a planted foot tips: about the ball of
        the foot when the heel lifts (pitch > 0), about the heel when the toes lift."""
        th = math.radians(abs(pitch))
        c, s = math.cos(th), math.sin(th)
        if pitch >= 0.0:
            return ball * (1 - c) + ball_h * s, ball * s + ball_h * (c - 1)
        return -(heel * (1 - c) + ankle * s), heel * s + ankle * (c - 1)

    # ---- standing bases -----------------------------------------------------------------
    ARMS = both(arm_out=out0, arm_twist=12, elbow=16, fore_twist=8, fingers=22, hand_flex=6)
    FEET = {"L_foot_at": (0.0, 0.0, 0.0), "R_foot_at": (0.0, 0.0, 0.0), "L_foot_yaw": 7, "R_foot_yaw": 7}
    BASE = add(ARMS, FEET, {"hips_up": -0.012})
    LIMP = add(ARMS, both(foot_yaw=7))  # no planted feet: for falls, where the legs are posed directly

    _, _, P0 = anim.solve(sk, BASE)

    def hang(side):
        v = P0[side + "Hand"] - P0["Spine2"]
        return ("Spine2", (v.x, -v.y, v.z))

    HANG = {"L_hand_at": hang("Left"), "R_hand_at": hang("Right")}
    REACH = add({k: v for k, v in BASE.items() if "arm_" not in k and "elbow" not in k}, HANG)

    def hands(space, x, fwd, up, pole=None, dx=0.0):
        """Both wrists at mirrored places relative to a bone. dx shifts them both sideways."""
        out = {"L_hand_at": (space, (x + dx, fwd, up)), "R_hand_at": (space, (-x + dx, fwd, up))}
        if pole is not None:
            out["L_elbow_pole"] = pole
            out["R_elbow_pole"] = (-pole[0], pole[1], pole[2])
        return out

    def breathe(t, n=2, amount=1.0):
        br = wave(t, 0.1, n) * amount
        return {"upchest_pitch": -1.4 * br, "L_shrug": 1.5 * br, "R_shrug": 1.5 * br, "L_arm_out": 0.8 * br, "R_arm_out": 0.8 * br, "skull_pitch": 0.8 * br}

    T = {}

    # ---- idle -------------------------------------------------------------------------------
    def idle(t):
        s = wave(t)
        return add(BASE, breathe(t), {
            "hips_side": 0.016 * s, "hips_roll": -1.8 * s, "spine_roll": 2.4 * s, "hips_up": -0.004 * (1 - wave(t, 0.25, 2)) * 0.5,
            "head_yaw": 6.0 * wave(t, 0.15), "head_roll": -1.5 * s, "head_pitch": 1.5 * wave(t, 0.4),
            "L_arm_fwd": 2.5 * wave(t, 0.3), "R_arm_fwd": -2.5 * wave(t, 0.3), "spine_yaw": 2.0 * wave(t, 0.05),
            "tie_roll": 1.5 * wave(t, 0.2),
        })

    T["idle"] = (90, True, idle)

    # ---- the treadmill gaits ------------------------------------------------------------------
    def gait(n, speed, duty, lift, drop, bob, strike, off, kick=0.0, flat=0.0, narrow=0.03, run=False):
        """Returns feet(t) -> pose with both feet placed, the hips' height and the timing."""
        stride = speed * n / 30.0  # ground covered in one cycle
        a = stride * duty / 2.0

        def foot(phi):
            if phi < duty:
                u = phi / duty
                fwd = a * (1.0 - 2.0 * u)
                land = sstep(0.0, 0.22, u)
                leave = sstep(0.62, 1.0, u)
                pitch = strike * (1.0 - land) + flat * land * (1.0 - leave) + off * leave
                grip = 1.0
                up = 0.0
            else:
                s = (phi - duty) / (1.0 - duty)
                m = -2.0 * a * (1.0 - duty) / duty  # carry the ground speed into and out of the swing
                fwd = hermite(-a, a, m, m, s)
                up = lift * math.sin(PI * s ** 0.8) ** 1.15
                pitch = off + (strike - off) * sstep(0.2, 0.9, s) + kick * math.sin(PI * sstep(0.0, 0.75, s))
                grip = max(1.0 - s / 0.25, (s - 0.8) / 0.2, 0.0)
            df, du = roll(pitch)
            return fwd + df * grip, up + du * grip, pitch, max(0.0, pitch) * grip

        def feet(t):
            pose = {}
            for pre, ph, sg in (("L_", 0.0, 1.0), ("R_", 0.5, -1.0)):
                f, u, pitch, toe = foot((t + ph) % 1.0)
                pose[pre + "foot_at"] = (-sg * narrow, f, u)
                pose[pre + "foot_pitch"] = pitch
                pose[pre + "toe"] = toe
            low = wave(t, -duty + 0.25, 2) if run else -wave(t, 0.25, 2)
            pose["hips_up"] = -drop + bob * (-low if run else low)
            return pose

        return feet, duty

    def swing_body(t, duty, yaw, sway, tilt, lean, hips_pitch, arm, elbow, elbow_swing, out_extra=3.0, carry=False):
        c1 = wave(t, 0.25)  # +1 when the left foot lands
        mid = wave(t, -duty / 2.0 + 0.25)  # +1 in the middle of the left foot's time on the ground
        c2 = wave(t, 0.25, 2)
        pose = {
            "hips_side": sway * mid, "hips_yaw": -yaw * c1, "spine_yaw": 1.8 * yaw * c1,
            "hips_roll": -tilt * mid, "spine_roll": 1.4 * tilt * mid,
            "hips_pitch": hips_pitch, "spine_pitch": lean + 1.2 * c2, "head_pitch": -(lean + hips_pitch) * 0.55,
            "head_yaw": -0.7 * yaw * c1,
            "L_arm_fwd": -arm * c1, "R_arm_fwd": arm * c1,
            "L_elbow": elbow + elbow_swing * max(0.0, -c1), "R_elbow": elbow + elbow_swing * max(0.0, c1),
            "L_arm_out": out0 + out_extra, "R_arm_out": out0 + out_extra,
            "L_arm_twist": 12, "R_arm_twist": 12, "L_fore_twist": 10, "R_fore_twist": 10,
            "L_fingers": 30, "R_fingers": 30, "L_hand_flex": 6, "R_hand_flex": 6,
        }
        if carry:
            # The right arm holds a load steady and only bounces a little.
            pose.update({"R_arm_fwd": 6 + 2.0 * c2, "R_elbow": 18 + 3.0 * c2, "R_arm_out": out0 + 7, "R_fingers": 85, "R_fore_twist": 0,
                         "L_arm_fwd": -arm * 1.15 * c1, "spine_roll": 1.4 * tilt * mid + 3.0, "R_shrug": -3})
        return pose

    walk_feet, wd = gait(24, SPEED["walk"], 0.58, 0.075, 0.052, 0.022, -18.0, 26.0, kick=8.0)

    def walk(t):
        return add(walk_feet(t), swing_body(t, wd, 7.0, 0.022, 2.6, 3.0, 2.0, 24.0, 18.0, 16.0), {"tie_roll": 3.0 * wave(t, 0.1)})

    T["walk"] = (24, True, walk)

    def carry_walk(t):
        return add(walk_feet(t), swing_body(t, wd, 6.0, 0.022, 2.6, 3.0, 2.0, 22.0, 18.0, 16.0, carry=True))

    T["carry_walk"] = (24, True, carry_walk)

    run_feet, rd = gait(16, SPEED["run"], 0.30, 0.20, 0.098, 0.034, -6.0, 30.0, kick=34.0, narrow=0.04, run=True)

    def run(t):
        c2 = wave(t, 0.25, 2)
        return add(run_feet(t), swing_body(t, rd, 11.0, 0.016, 3.0, 9.0, 7.0, 42.0, 78.0, 22.0, out_extra=9.0), {
            "tie_pitch": 13.0 + 6.0 * c2, "tie_roll": 9.0 * wave(t, 0.1), "hair_pitch": -10.0 - 5.0 * c2,
            "L_fingers": 70, "R_fingers": 70, "head_roll": 2.5 * wave(t), "L_shrug": 4, "R_shrug": 4,
        })

    T["run"] = (16, True, run)

    creep_feet, cd = gait(30, SPEED["creep"], 0.55, 0.20, 0.075, 0.03, 24.0, 38.0, kick=14.0, flat=28.0, narrow=0.045)

    def creep(t):
        c1 = wave(t, 0.25)
        mid = wave(t, -cd / 2.0 + 0.25)
        paw = 8.0 * wave(t, 0.25, 2)
        return add(creep_feet(t), {
            "hips_side": 0.03 * mid, "hips_yaw": -8.0 * c1, "spine_yaw": 10.0 * c1, "hips_roll": -3.0 * mid, "spine_roll": 5.0 * mid,
            "hips_pitch": 6.0, "spine_pitch": 20.0, "head_pitch": -22.0, "head_yaw": 16.0 * wave(t, 0.1),
            "L_shrug": 10, "R_shrug": 10,
            "L_arm_fwd": 38 + 8 * c1, "R_arm_fwd": 38 - 8 * c1, "L_arm_out": out0 + 10, "R_arm_out": out0 + 10,
            "L_elbow": 118 + paw, "R_elbow": 118 - paw, "L_hand_flex": 55, "R_hand_flex": 55, "L_fingers": 35, "R_fingers": 35,
            "L_fore_twist": 60, "R_fore_twist": 60, "tie_roll": 4.0 * wave(t),
        })

    T["creep"] = (30, True, creep)

    def climb(t):
        """Bounding up the stairs: knees high, each foot pushing back and down."""
        pose = {}
        for pre, ph, sg in (("L_", 0.0, 1.0), ("R_", 0.5, -1.0)):
            phi = (t + ph) % 1.0
            if phi < 0.42:
                u = phi / 0.42
                fwd, up = 0.20 - 0.34 * u, 0.11 - 0.17 * u
                pitch = 18.0 * sstep(0.5, 1.0, u)
                grip = 1.0
            else:
                s = (phi - 0.42) / 0.58
                fwd = hermite(-0.14, 0.20, -0.45, -0.45, s)
                up = -0.06 + 0.17 * s + 0.20 * math.sin(PI * s) ** 1.2
                pitch = 18.0 * (1 - sstep(0.0, 0.4, s)) + 22.0 * math.sin(PI * sstep(0.0, 0.8, s))
                grip = max(1.0 - s / 0.25, 0.0)
            df, du = roll(pitch)
            pose[pre + "foot_at"] = (-sg * 0.03, fwd + df * grip, up + du * grip)
            pose[pre + "foot_pitch"] = pitch
            pose[pre + "toe"] = max(0.0, pitch) * grip
        pose["hips_up"] = -0.05 + 0.035 * wave(t, 0.1, 2)
        pose["hips_fwd"] = 0.04
        return add(pose, swing_body(t, 0.42, 6.0, 0.02, 3.0, 16.0, 10.0, 36.0, 70.0, 20.0, out_extra=7.0), {"L_fingers": 60, "R_fingers": 60, "tie_pitch": 6.0})

    T["climb"] = (24, True, climb)

    # ---- busy hands -----------------------------------------------------------------------------
    def search(t):
        """Rifling through something at waist height, both hands going in turn."""
        s, c = wave(t), wave(t, 0.25)
        pose = add(REACH, {
            "hips_up": -0.05, "hips_pitch": 8.0, "spine_pitch": 24.0, "head_pitch": 14.0 + 4.0 * wave(t, 0.2, 2),
            "spine_yaw": 9.0 * s, "hips_side": 0.012 * s, "head_yaw": -10.0 * s, "L_shrug": 5 + 5 * s, "R_shrug": 5 - 5 * s,
            "L_fingers": 40 + 25 * c, "R_fingers": 40 - 25 * c, "L_hand_flex": 20, "R_hand_flex": 20, "L_fore_twist": 50, "R_fore_twist": 50,
        })
        reach = 0.29 + 0.015 * fat
        pose["L_hand_at"] = ("Hips", (0.11, reach + 0.07 * s, 0.15 + 0.05 * c))
        pose["R_hand_at"] = ("Hips", (-0.11, reach - 0.07 * s, 0.15 - 0.05 * c))
        pose["L_elbow_pole"] = (1.0, -0.2, 0.1)
        pose["R_elbow_pole"] = (-1.0, -0.2, 0.1)
        return pose

    T["search"] = (36, True, search)

    def set_(t):
        """Crouched over something on the floor, fiddling with it."""
        s, c = wave(t, 0.0, 2), wave(t, 0.25, 2)
        pose = add(REACH, {
            "hips_up": -0.37 + 0.012 * wave(t), "hips_fwd": -0.10, "hips_pitch": 24.0, "spine_pitch": 36.0, "head_pitch": 10.0,
            "spine_yaw": 5.0 * wave(t), "head_yaw": -6.0 * wave(t),
            "L_knee_pole": (0.55, 1.0, 0.0), "R_knee_pole": (-0.55, 1.0, 0.0), "L_foot_yaw": 16, "R_foot_yaw": 16,
            "L_foot_at": (0.04, 0.0, 0.0), "R_foot_at": (-0.04, 0.0, 0.0),
            "L_fingers": 45 + 25 * c, "R_fingers": 45 - 25 * c, "L_hand_flex": 25, "R_hand_flex": 25, "L_fore_twist": 60, "R_fore_twist": 60,
        })
        pose["L_hand_at"] = ("root", (0.10 + 0.03 * s, 0.30 + 0.03 * c, 0.33 + 0.035 * c))
        pose["R_hand_at"] = ("root", (-0.10 + 0.03 * s, 0.30 - 0.03 * c, 0.33 - 0.035 * c))
        pose["L_elbow_pole"] = (1.0, -0.3, 0.3)
        pose["R_elbow_pole"] = (-1.0, -0.3, 0.3)
        return pose

    T["set"] = (40, True, set_)

    def carry_idle(t):
        s = wave(t)
        return add(BASE, breathe(t), {
            "hips_side": 0.012 * s + 0.01, "hips_roll": -1.2 * s, "spine_roll": 1.6 * s + 3.5, "head_roll": -2.5,
            "head_yaw": 5.0 * wave(t, 0.15), "R_arm_out": 7, "R_elbow": 4 + 1.5 * wave(t, 0.1, 2), "R_fingers": 65, "R_fore_twist": -8,
            "R_arm_fwd": 3 + 1.5 * s, "R_shrug": -3, "L_arm_fwd": 2.5 * wave(t, 0.3),
        })

    T["carry_idle"] = (90, True, carry_idle)

    def wee(t):
        s = wave(t)
        shake = math.sin(2 * PI * 6 * t) * sstep(0.78, 0.84, t) * (1 - sstep(0.94, 1.0, t))
        pose = add(REACH, {
            "hips_fwd": 0.035, "hips_up": -0.02 + 0.012 * shake, "spine_pitch": -5.0, "hips_pitch": -3.0, "L_shrug": -4, "R_shrug": -4,
            "head_pitch": -24.0 + 3.0 * wave(t, 0.1, 2), "head_yaw": 7.0 * s, "head_roll": 3.0 * wave(t, 0.3),
            "hips_side": 0.012 * s, "L_foot_at": (0.05, 0.0, 0.0), "R_foot_at": (-0.05, 0.0, 0.0), "L_foot_yaw": 14, "R_foot_yaw": 14,
            "L_fingers": 50, "R_fingers": 50, "L_hand_flex": 15, "R_hand_flex": 15,
        })
        pose.update(hands("Hips", 0.045 + 0.06 * fat, groin[1] + 0.015, groin[2] + 0.055 + 0.012 * shake, pole=(1.0, -0.5, 0.0)))
        return pose

    T["wee"] = (75, True, wee)

    def wash(t):
        """Leaning over the tap: scrub the face, then one arm, then back."""
        lean = add(REACH, {"hips_up": -0.05, "hips_pitch": 10.0, "spine_pitch": 30.0, "L_fingers": 20, "R_fingers": 20, "L_fore_twist": 30, "R_fore_twist": 30})
        k = math.sin(2 * PI * 6 * t)
        face = add(lean, hands("Head", 0.055, head_fwd + hy + 0.05, head_up - 0.03 + 0.035 * k, pole=(0.8, -0.2, -0.6)), {"head_pitch": 12.0 + 4.0 * k, "head_yaw": 3.0 * k})
        arm = add(lean, {"head_pitch": 16.0, "head_yaw": 14.0, "spine_yaw": 8.0,
                         "L_hand_at": ("Spine2", (0.14, 0.30, -0.16)), "L_elbow_pole": (1.0, -0.3, -0.2),
                         "R_hand_at": ("Spine2", (0.07 + 0.045 * k, 0.28, -0.08 + 0.045 * k)), "R_elbow_pole": (-1.0, -0.3, 0.2), "L_fore_twist": 70})
        return keys(t, [(0.0, face), (0.36, face), (0.5, arm), (0.86, arm), (1.0, face)])

    T["wash"] = (60, True, wash)

    def drink(t):
        """Can to the mouth with the right hand, a few gulps, a breather, and again."""
        gulp = math.sin(2 * PI * 5 * t)
        stand = add(REACH, breathe(t, 1), {"L_fingers": 22, "R_fingers": 70, "hips_side": 0.01, "spine_roll": 1.0})
        up = add(stand, {"head_pitch": -26.0 + 3.0 * gulp, "spine_pitch": -7.0, "hips_fwd": 0.015, "R_shrug": 8, "R_fore_twist": 40, "R_hand_flex": 10,
                         "R_hand_at": ("Head", (-0.035, head_fwd + hy + 0.085, head_up - 0.118 + 0.006 * gulp)), "R_elbow_pole": (-1.0, 0.1, 0.1)})
        down = add(stand, {"head_pitch": 4.0, "spine_pitch": 2.0, "R_fore_twist": 30,
                           "R_hand_at": ("Spine2", (-0.17, 0.26 + 0.05 * fat, 0.0)), "R_elbow_pole": (-0.8, -0.6, -0.3)})
        return keys(t, [(0.0, up), (0.62, up), (0.76, down), (0.88, down), (1.0, up)])

    T["drink"] = (75, True, drink)

    # ---- being pleased or sorry about it ---------------------------------------------------------
    def laugh(t):
        """A belly laugh: one hand on the belly, the other pointing, shoulders going."""
        ha = math.sin(2 * PI * 8 * t)
        big = wave(t)
        pose = add(REACH, {
            "hips_up": -0.03 + 0.012 * ha, "spine_pitch": -9.0 + 5.0 * big + 3.0 * ha, "hips_pitch": -3.0,
            "head_pitch": -16.0 - 6.0 * big + 4.0 * ha, "head_roll": 5.0 * wave(t, 0.2), "L_shrug": 6 + 6 * ha, "R_shrug": 6 + 6 * ha,
            "spine_yaw": 4.0 * big, "L_fingers": 10, "R_fingers": 60, "L_hand_flex": 25, "tie_pitch": 3.0 * ha,
        })
        pose["L_hand_at"] = ("Spine1", (0.06 + 0.05 * fat, d["belly"] + 0.045 - 0.02 * fat, -0.02 + 0.008 * ha))
        pose["L_elbow_pole"] = (1.0, -0.3, -0.2)
        pose["R_hand_at"] = ("Spine2", (-0.20, 0.36 + 0.02 * ha, 0.10 + 0.03 * big + 0.015 * ha))
        pose["R_elbow_pole"] = (-0.6, -0.2, -0.8)
        return pose

    T["laugh"] = (60, True, laugh)

    def cheer(t):
        """Two jumps with both fists in the air."""
        ph = (t * 2.0) % 1.0
        crouch = math.sin(PI * sstep(0.0, 0.3, ph)) * 0.07 + math.sin(PI * sstep(0.78, 1.0, ph)) * 0.05
        air = math.sin(PI * sstep(0.26, 0.82, ph)) ** 1.0
        jump = 0.13 * air
        pump = wave(t, 0.0, 2)
        tip = 34.0 * sstep(0.0, 0.25, air)
        df, du = roll(tip)
        feet_up = max(0.0, jump - 0.04)
        pose = add(BASE, {
            "hips_up": -0.012 - crouch + jump, "spine_pitch": -6.0 + 60.0 * crouch, "head_pitch": -14.0, "spine_roll": 3.0 * wave(t),
            "L_arm_out": 150 - out0 + 8 * pump, "R_arm_out": 150 - out0 - 8 * pump, "L_arm_fwd": 12, "R_arm_fwd": 12,
            "L_elbow": 24 - 16 + 22 * max(0.0, -pump), "R_elbow": 24 - 16 + 22 * max(0.0, pump),
            "L_fingers": 70, "R_fingers": 70, "L_shrug": 12, "R_shrug": 12,
            "L_foot_pitch": tip, "R_foot_pitch": tip, "L_toe": tip * (1 - sstep(0.3, 0.6, air)), "R_toe": tip * (1 - sstep(0.3, 0.6, air)),
            "tie_pitch": 14.0 * air, "hair_pitch": -8.0 * air,
        })
        pose["L_foot_at"] = (0.02, df, feet_up + du)
        pose["R_foot_at"] = (-0.02, df, feet_up + du)
        return pose

    T["cheer"] = (36, True, cheer)

    def slump(t):
        sigh = wave(t, 0.0, 1)
        return add(BASE, {
            "hips_up": -0.04, "hips_pitch": 4.0, "spine_pitch": 24.0 + 2.5 * sigh, "head_pitch": 34.0 - 2.0 * sigh, "head_yaw": 5.0 * wave(t, 0.2, 2),
            "L_shrug": -5 + 2.5 * sigh, "R_shrug": -5 + 2.5 * sigh, "L_sh_fwd": 14, "R_sh_fwd": 14,
            "L_arm_fwd": 6 + 1.5 * wave(t, 0.3), "R_arm_fwd": 6 - 1.5 * wave(t, 0.3), "L_elbow": -8, "R_elbow": -8, "L_arm_out": -3, "R_arm_out": -3,
            "L_fingers": 8, "R_fingers": 8, "hips_side": 0.008 * wave(t, 0.1),
        })

    T["slump"] = (90, True, slump)

    def shove(t):
        """A quick two-handed push. The game only shows the first third of a second."""
        wind = add(REACH, hands("Spine2", 0.12, 0.20 + 0.06 * fat, 0.02, pole=(1.0, -0.5, -0.2)), {"spine_pitch": -6.0, "hips_fwd": -0.03, "L_hand_flex": -50, "R_hand_flex": -50, "L_fingers": 0, "R_fingers": 0, "L_fore_twist": 60, "R_fore_twist": 60})
        push = add(REACH, hands("Spine2", 0.13, 0.46, 0.03, pole=(1.0, -0.4, -0.4)), {
            "spine_pitch": 20.0, "hips_pitch": 8.0, "hips_fwd": 0.12, "hips_up": -0.06, "head_pitch": -14.0, "L_shrug": 8, "R_shrug": 8, "L_sh_fwd": 16, "R_sh_fwd": 16,
            "L_hand_flex": -60, "R_hand_flex": -60, "L_fingers": 0, "R_fingers": 0, "L_fore_twist": 60, "R_fore_twist": 60,
            "L_foot_at": (0.0, 0.16, 0.0), "R_foot_at": (0.0, -0.10, 0.0), "R_foot_pitch": 14, "R_toe": 14, "tie_pitch": 10.0})
        back = add(REACH, hands("Spine2", 0.14, 0.34, -0.06, pole=(1.0, -0.5, -0.3)), {"spine_pitch": 8.0, "hips_fwd": 0.05, "hips_up": -0.03, "L_foot_at": (0.0, 0.10, 0.0), "R_foot_at": (0.0, -0.06, 0.0)})
        return keys(t, [(0.0, REACH), (0.13, wind), (0.36, push), (0.6, push), (1.0, back)])

    T["shove"] = (18, False, shove)

    # ---- being hit --------------------------------------------------------------------------------
    def hit_head(t):
        """A bucket lands on his head: the knees buckle, the hands go up to it, and he wobbles."""
        wob = math.sin(2 * PI * 2.5 * t) * (1 - sstep(0.5, 1.0, t) * 0.5)
        squash = add(REACH, {"hips_up": -0.17, "spine_pitch": 12.0, "head_pitch": 20.0, "L_shrug": 16, "R_shrug": 16,
                             "L_knee_pole": (-0.45, 1.0, 0.0), "R_knee_pole": (0.45, 1.0, 0.0)},
                     hands("Spine2", 0.30, 0.10, 0.04, pole=(1.0, -0.2, 0.0)))
        hold = add(REACH, {"hips_up": -0.10, "spine_pitch": 6.0, "head_pitch": 8.0, "L_shrug": 12, "R_shrug": 12, "L_fingers": 10, "R_fingers": 10,
                           "L_hand_flex": 20, "R_hand_flex": 20, "L_knee_pole": (-0.4, 1.0, 0.0), "R_knee_pole": (0.4, 1.0, 0.0)},
                   hands("Head", hx + 0.085 + 0.02 * fat, head_fwd + 0.03, head_up + 0.05, pole=(1.0, 0.25, -0.1)))
        pose = keys(t, [(0.0, REACH), (0.09, squash), (0.3, hold), (1.0, hold)])
        sway = sstep(0.2, 0.4, t)
        return add(pose, {"hips_side": 0.03 * wob * sway, "spine_roll": 5.0 * wob * sway, "head_roll": -6.0 * wob * sway, "hips_roll": -2.0 * wob * sway,
                          "hips_up": 0.012 * math.sin(2 * PI * 5 * t) * sway})

    T["hit_head"] = (36, False, hit_head)

    def hit_face(t):
        """A broom handle in the face: the head snaps back, he staggers, both hands go to the nose."""
        snap = add(REACH, {"head_pitch": -48.0, "spine_pitch": -20.0, "hips_fwd": -0.05, "hips_up": -0.02, "L_shrug": 10, "R_shrug": 10, "tie_pitch": 20.0, "hair_pitch": -14.0},
                   hands("Spine2", 0.34, 0.16, 0.06, pole=(1.0, -0.4, -0.2)))
        nose = hands("Head", 0.05, head_fwd + hy + 0.065, head_up - 0.105, pole=(0.7, 0.0, -0.8))
        clutch = add(REACH, nose, {"head_pitch": 4.0, "spine_pitch": 6.0, "hips_fwd": -0.10, "hips_up": -0.07, "L_shrug": 12, "R_shrug": 12,
                                   "R_foot_at": (0.0, -0.22, 0.0), "L_foot_at": (0.0, -0.02, 0.0), "L_fingers": 30, "R_fingers": 30, "L_fore_twist": 50, "R_fore_twist": 50})
        rock = math.sin(2 * PI * 1.5 * (t - 0.4)) * sstep(0.4, 0.6, t)
        hunched = add(clutch, {"head_pitch": 18.0, "spine_pitch": 20.0, "hips_up": -0.03})
        pose = keys(t, [(0.0, REACH), (0.08, snap), (0.2, snap), (0.42, clutch), (1.0, hunched)])
        return add(pose, {"spine_roll": 4.0 * rock, "hips_side": 0.012 * rock, "head_yaw": 6.0 * rock})

    T["hit_face"] = (36, False, hit_face)

    def hit_groin(t):
        """The nutcracker: up on his toes, hands to it, knees together, folds, sinks to his knees."""
        clutch = hands("Hips", groin[0], groin[1], groin[2], pole=(1.0, -0.5, 0.1))
        knock = {"L_knee_pole": (-0.5, 1.0, 0.0), "R_knee_pole": (0.5, 1.0, 0.0)}
        tf, tu = roll(40.0)
        jolt = add(REACH, knock, {"hips_up": 0.02 + tu * 0.8, "spine_pitch": -8.0, "head_pitch": -20.0, "L_shrug": 18, "R_shrug": 18,
                                  "L_foot_at": (0.03, tf, tu), "R_foot_at": (-0.03, tf, tu), "L_foot_pitch": 40, "R_foot_pitch": 40, "L_toe": 40, "R_toe": 40},
                   hands("Spine2", 0.30, 0.12, 0.0, pole=(1.0, -0.3, 0.0)))
        grab = add(REACH, knock, clutch, {"hips_up": -0.04 + tu * 0.6, "spine_pitch": 26.0, "head_pitch": -30.0, "L_shrug": 14, "R_shrug": 14,
                                          "L_foot_at": (0.04, tf, tu), "R_foot_at": (-0.04, tf, tu), "L_foot_pitch": 40, "R_foot_pitch": 40, "L_toe": 40, "R_toe": 40})
        fold = add(REACH, knock, clutch, {"hips_up": -0.16, "hips_fwd": -0.03, "hips_pitch": 14.0, "spine_pitch": 58.0, "head_pitch": -24.0, "L_shrug": 10, "R_shrug": 10,
                                          "L_foot_at": (0.05, 0.0, 0.0), "R_foot_at": (-0.05, 0.0, 0.0), "tie_roll": 6.0})
        # Kneeling: knees on the floor ahead of where he stood, toes tucked under behind.
        knee_r = 0.085
        hips_z = knee_r + thigh * math.cos(math.radians(8.0))
        kneel_feet = {"L_foot_at": (0.05, -0.30, 0.035), "R_foot_at": (-0.05, -0.30, 0.035), "L_foot_pitch": 88, "R_foot_pitch": 88, "L_toe": 75, "R_toe": 75,
                      "L_knee_pole": (-0.25, 1.0, -0.3), "R_knee_pole": (0.25, 1.0, -0.3)}
        kneel = add(REACH, clutch, kneel_feet, {"hips_up": hips_z - hip_z, "hips_fwd": 0.05, "hips_pitch": 12.0, "spine_pitch": 50.0, "head_pitch": -10.0, "L_shrug": 8, "R_shrug": 8})
        down = add(REACH, clutch, kneel_feet, {"hips_up": hips_z - hip_z - 0.01, "hips_fwd": 0.03, "hips_pitch": 20.0, "spine_pitch": 66.0, "head_pitch": 22.0, "L_shrug": 6, "R_shrug": 6})
        pose = keys(t, [(0.0, REACH), (0.06, jolt), (0.16, grab), (0.34, grab), (0.52, fold), (0.74, kneel), (1.0, down)])
        quiver = math.sin(2 * PI * 9 * t) * sstep(0.14, 0.22, t) * (1 - sstep(0.5, 0.7, t))
        return add(pose, {"hips_side": 0.008 * quiver, "spine_roll": 1.5 * quiver})

    T["hit_groin"] = (66, False, hit_groin)

    flat_z = d.get("back", 0.15)  # how high the spine is off the floor when he lies on his back
    belly_z = d["belly"] * 0.92

    def lying(extra=None):
        """Flat on his back, head behind him, feet ahead."""
        pose = add(LIMP, {
            "hips_pitch": -90.0, "hips_up": flat_z - d["hips"], "hips_fwd": 0.20, "spine_pitch": 0.0, "head_pitch": -6.0, "head_yaw": 12.0,
            "L_arm_out": 62 - out0, "R_arm_out": 48 - out0, "L_arm_fwd": -16, "R_arm_fwd": -16, "L_elbow": 14, "R_elbow": 40, "L_arm_twist": -40, "R_arm_twist": -40,
            "L_leg_fwd": 3, "R_leg_fwd": 8, "L_leg_out": 12, "R_leg_out": 16, "L_knee": 6, "R_knee": 20, "L_foot_pitch": 20, "R_foot_pitch": 20,
            "L_leg_twist": 20, "R_leg_twist": 25, "L_fingers": 10, "R_fingers": 10, "hair_pitch": 0.0,
        })
        return add(pose, extra) if extra else pose

    def slip(t):
        """Feet shoot out in front and he lands flat on his back."""
        start = add(LIMP, {"hips_up": -0.012})
        whoa = add(LIMP, {"hips_pitch": -34.0, "hips_up": -0.06, "hips_fwd": 0.06, "spine_pitch": 10.0, "head_pitch": 14.0,
                          "L_leg_fwd": 62, "R_leg_fwd": 84, "L_knee": 12, "R_knee": 6, "L_foot_pitch": -10, "R_foot_pitch": -18,
                          "L_arm_fwd": 60, "R_arm_fwd": 95, "L_arm_out": 50, "R_arm_out": 40, "L_elbow": 30, "R_elbow": 20, "tie_pitch": 40.0, "hair_pitch": 20.0})
        air = add(LIMP, {"hips_pitch": -80.0, "hips_up": -0.22, "hips_fwd": 0.14, "spine_pitch": 16.0, "head_pitch": 20.0,
                         "L_leg_fwd": 70, "R_leg_fwd": 96, "L_knee": 20, "R_knee": 8, "L_foot_pitch": -12, "R_foot_pitch": -20,
                         "L_arm_fwd": 120, "R_arm_fwd": 150, "L_arm_out": 40, "R_arm_out": 30, "L_elbow": 20, "R_elbow": 10, "tie_pitch": 70.0, "hair_pitch": 30.0})
        thud = lying({"hips_up": -0.012, "spine_pitch": 12.0, "head_pitch": 26.0, "L_leg_fwd": 44, "R_leg_fwd": 58, "L_knee": 30, "R_knee": 18,
                      "L_arm_fwd": 8, "R_arm_fwd": 14, "tie_pitch": 30.0})
        up = lying({"hips_up": 0.02, "spine_pitch": 6.0, "head_pitch": 12.0, "L_leg_fwd": 30, "R_leg_fwd": 38, "L_knee": 26, "R_knee": 22, "tie_pitch": 14.0})
        return keys(t, [(0.0, start), (0.2, whoa), (0.44, air), (0.62, thud), (0.78, up), (1.0, lying())])

    T["slip"] = (24, False, slip)

    def tumble(t):
        """Head over heels down the stairs, ending in a heap on his back."""
        start = add(LIMP, {"hips_up": -0.012})
        tuck = {"L_leg_fwd": 95, "R_leg_fwd": 80, "L_knee": 110, "R_knee": 95, "spine_pitch": 50.0, "head_pitch": 30.0,
                "L_arm_fwd": 60, "R_arm_fwd": 40, "L_arm_out": 30, "R_arm_out": 50, "L_elbow": 70, "R_elbow": 50}
        flail = {"L_leg_fwd": 40, "R_leg_fwd": 95, "L_knee": 40, "R_knee": 60, "spine_pitch": 20.0, "head_pitch": 10.0, "L_leg_out": 25, "R_leg_out": 10,
                 "L_arm_fwd": 140, "R_arm_fwd": 60, "L_arm_out": 50, "R_arm_out": 70, "L_elbow": 20, "R_elbow": 40}
        k1 = add(LIMP, tuck, {"hips_pitch": 70.0, "hips_up": -0.30, "hips_fwd": 0.05, "tie_pitch": 30.0})
        k2 = add(LIMP, flail, {"hips_pitch": 170.0, "hips_up": -0.22, "hips_fwd": 0.0, "hips_roll": 14.0, "tie_pitch": 60.0, "hair_pitch": 30.0})
        k3 = add(LIMP, tuck, {"hips_pitch": 250.0, "hips_up": -0.38, "hips_fwd": 0.06, "hips_roll": -8.0})
        land = lying({"hips_pitch": 270.0 + 90.0, "hips_up": 0.0, "hips_fwd": -0.04, "L_leg_fwd": 70, "R_leg_fwd": 40, "L_knee": 70, "R_knee": 30, "spine_pitch": 14.0, "head_pitch": 20.0})
        heap = lying({"hips_pitch": 270.0 + 90.0, "hips_fwd": -0.04, "L_leg_fwd": 52, "L_knee": 78, "R_leg_fwd": 6, "R_knee": 24, "R_leg_out": 14, "head_roll": 14.0,
                      "L_arm_out": 24, "R_arm_out": -6, "R_elbow": 50, "spine_roll": 6.0})
        return keys(t, [(0.0, start), (0.16, k1), (0.36, k2), (0.54, k3), (0.68, land), (0.82, add(heap, {"hips_up": 0.02})), (1.0, heap)], smooth=True)

    T["tumble"] = (48, False, tumble)

    def trip(t):
        """Catches a toe, goes over forwards and ends face down with his arms out."""
        start = add(LIMP, {"hips_up": -0.012})
        down = {"hips_pitch": 90.0, "hips_up": belly_z - d["hips"], "hips_fwd": 0.42, "spine_pitch": -6.0, "head_pitch": -22.0, "head_yaw": 62.0,
                "L_leg_fwd": -4, "R_leg_fwd": -4, "L_leg_out": 8, "R_leg_out": 12, "L_knee": 8, "R_knee": 14, "L_foot_pitch": 62, "R_foot_pitch": 62,
                "L_arm_fwd": 152, "R_arm_fwd": 138, "L_arm_out": 26 - out0, "R_arm_out": 44 - out0, "L_elbow": 50, "R_elbow": 70, "L_arm_twist": 30, "R_arm_twist": 30,
                "L_fingers": 5, "R_fingers": 5, "L_hand_flex": -20, "R_hand_flex": -20, "tie_auto": -1.0}
        catch = add(LIMP, {"hips_pitch": 28.0, "hips_fwd": 0.10, "hips_up": -0.03, "spine_pitch": 12.0, "head_pitch": -20.0,
                           "L_leg_fwd": -34, "L_knee": 52, "R_leg_fwd": 30, "R_knee": 24, "L_arm_fwd": 70, "R_arm_fwd": 96, "L_arm_out": 22, "R_arm_out": 16, "L_elbow": 30, "R_elbow": 14, "tie_pitch": 10.0})
        dive = add(LIMP, {"hips_pitch": 72.0, "hips_fwd": 0.28, "hips_up": -0.30, "spine_pitch": 4.0, "head_pitch": -34.0,
                          "L_leg_fwd": -18, "L_knee": 30, "R_leg_fwd": 6, "R_knee": 46, "L_arm_fwd": 128, "R_arm_fwd": 142, "L_arm_out": 14, "R_arm_out": 10, "L_elbow": 16, "R_elbow": 10})
        splat = add(LIMP, down, {"L_knee": 56, "R_knee": 74, "head_pitch": -30.0, "hips_up": belly_z - d["hips"] - 0.01})
        kick = add(LIMP, down, {"L_knee": 30, "R_knee": 44})
        return keys(t, [(0.0, start), (0.2, catch), (0.46, dive), (0.64, splat), (0.82, kick), (1.0, add(LIMP, down))])

    T["trip"] = (27, False, trip)

    # ---- loops for when something has happened to him ----------------------------------------------
    def stunned(t):
        s, c = wave(t), wave(t, 0.25)
        return add(BASE, {
            "hips_side": 0.04 * s, "hips_fwd": 0.03 * c, "hips_up": -0.045 + 0.012 * wave(t, 0.1, 2), "hips_roll": -2.0 * s,
            "spine_roll": 7.0 * s, "spine_pitch": 6.0 + 6.0 * c, "head_roll": 15.0 * wave(t, 0.12), "head_pitch": 12.0 + 9.0 * wave(t, 0.4), "head_yaw": 9.0 * wave(t, 0.3, 2),
            "L_arm_out": 6 + 5 * s, "R_arm_out": 6 - 5 * s, "L_arm_fwd": 8 * c, "R_arm_fwd": 8 * c, "L_elbow": 6, "R_elbow": 6, "L_fingers": -6, "R_fingers": -6,
            "L_knee_pole": (-0.25, 1.0, 0.0), "R_knee_pole": (0.25, 1.0, 0.0), "tie_roll": 5.0 * wave(t, 0.1),
        })

    T["stunned"] = (45, True, stunned)

    def groggy(t):
        """An unsteady stagger: short uneven steps on the spot with the top half rolling about."""
        s, c = wave(t), wave(t, 0.25)
        pose = {}
        for pre, ph, sg in (("L_", 0.0, 1.0), ("R_", 0.45, -1.0)):
            phi = (t + ph) % 1.0
            if phi < 0.6:
                u = phi / 0.6
                fwd, up, pitch = 0.07 * (1 - 2 * u), 0.0, 0.0
            else:
                u = (phi - 0.6) / 0.4
                fwd, up, pitch = hermite(-0.07, 0.07, -0.09, -0.09, u), 0.055 * math.sin(PI * u), 10.0 * math.sin(PI * u)
            pose[pre + "foot_at"] = (sg * (0.04 + 0.03 * math.sin(2 * PI * (t + ph))), fwd, up)
            pose[pre + "foot_pitch"] = pitch
            pose[pre + "foot_yaw"] = 12
        return add(ARMS, pose, {
            "hips_up": -0.06 + 0.014 * wave(t, 0.0, 2), "hips_side": 0.045 * s, "hips_fwd": 0.02 * c, "hips_roll": -3.0 * s, "hips_pitch": 5.0,
            "spine_roll": 9.0 * s, "spine_pitch": 12.0 + 6.0 * wave(t, 0.1, 2), "spine_yaw": 6.0 * c, "head_roll": 12.0 * wave(t, 0.1), "head_pitch": 16.0 + 8.0 * wave(t, 0.35), "head_yaw": -8.0 * c,
            "L_arm_out": 12 + 10 * s, "R_arm_out": 12 - 10 * s, "L_arm_fwd": 12 * c, "R_arm_fwd": -12 * c, "L_elbow": 14, "R_elbow": 14,
            "tie_roll": 6.0 * wave(t, 0.1),
        })

    T["groggy"] = (40, True, groggy)

    def soaked(t):
        """Hunched and dripping, arms held away from the body, shivering and flicking water off."""
        shiver = math.sin(2 * PI * 10 * t)
        flick = math.sin(2 * PI * 5 * t) * (0.5 + 0.5 * wave(t, 0.0, 1))
        return add(BASE, {
            "hips_up": -0.055 + 0.004 * shiver, "hips_side": 0.004 * shiver, "spine_pitch": 20.0, "spine_yaw": 2.5 * shiver, "head_pitch": 12.0, "head_yaw": 7.0 * flick,
            "L_shrug": 14 + 1.5 * shiver, "R_shrug": 14 - 1.5 * shiver, "L_sh_fwd": 10, "R_sh_fwd": 10,
            "L_arm_out": 34 + 3 * wave(t), "R_arm_out": 34 - 3 * wave(t), "L_arm_fwd": 12, "R_arm_fwd": 12, "L_elbow": 46 + 6 * flick, "R_elbow": 46 - 6 * flick,
            "L_hand_flex": 30, "R_hand_flex": 30, "L_hand_swing": 22 * flick, "R_hand_swing": -22 * flick, "L_fingers": -14, "R_fingers": -14, "L_fore_twist": 50, "R_fore_twist": 50,
            "L_knee_pole": (-0.3, 1.0, 0.0), "R_knee_pole": (0.3, 1.0, 0.0), "tie_roll": 2.0 * shiver,
        })

    T["soaked"] = (40, True, soaked)

    def glued(t):
        """Feet stuck fast: he heaves at one leg, then the other, and neither comes."""
        pose = {}
        heave = {}
        for pre, ph, sg in (("L_", 0.0, 1.0), ("R_", 0.5, -1.0)):
            phi = (t + ph) % 1.0
            pull = math.sin(PI * sstep(0.0, 0.5, phi)) ** 0.7  # the first half of the cycle is this leg's go
            strain = pull * (1.0 + 0.12 * math.sin(2 * PI * 9 * t))
            tip = 30.0 * strain
            df, du = roll(tip)
            pose[pre + "foot_at"] = (0.0, df, du)
            pose[pre + "foot_pitch"] = tip
            pose[pre + "toe"] = tip
            pose[pre + "knee_pole"] = (sg * 0.25, 1.0, 0.0)
            heave[pre] = strain
        l, r = heave["L_"], heave["R_"]
        return add(ARMS, pose, {
            "hips_up": -0.06 + 0.035 * max(l, r), "hips_side": 0.05 * (r - l), "hips_roll": 4.0 * (l - r), "spine_roll": 9.0 * (r - l), "spine_pitch": 8.0 + 8.0 * max(l, r),
            "head_pitch": 16.0, "head_yaw": 14.0 * (l - r), "L_shrug": 10 * l, "R_shrug": 10 * r,
            "L_arm_out": 14 + 26 * r, "R_arm_out": 14 + 26 * l, "L_arm_fwd": 10 - 24 * l, "R_arm_fwd": 10 - 24 * r, "L_elbow": 30 + 40 * l, "R_elbow": 30 + 40 * r,
            "L_fingers": 60, "R_fingers": 60,
        })

    T["glued"] = (48, True, glued)

    return T
