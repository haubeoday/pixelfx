// Martial arts Action Presets for both the articulated Puppet and rigged full-body Skins.

import { READY, poseAt } from "../src/core/index.js";

export const ACTION_PRESETS = [
  { id: "auto", label: "Tự động theo chiêu" },
  { id: "idle", label: "Đứng thở (Idle)" },
  { id: "h-slash", label: "Chém ngang (Horizontal Slash)" },
  { id: "o-slash", label: "Chém bổ / dọc (Overhead Slash)" },
  { id: "thrust", label: "Đâm thẳng (Thrust / Stab)" },
  { id: "combo", label: "Liên hoàn chém (Combo Slash)" },
  { id: "channel", label: "Vận công / Tụ khí (Channel / Charge Qi)" },
  { id: "palm", label: "Tung chưởng / Đẩy khí (Palm Strike / Cast)" },
  { id: "dash", label: "Lướt tới đánh (Dash Strike)" },
  { id: "guard", label: "Đỡ đòn (Guard / Block)" },
  { id: "hit", label: "Trúng đòn (Hit)" },
];

const BREATH_LO = {
  ...READY,
  crouch: 2.6,
  lean: 0.6,
  hy: 0.06,
  turn: 0.04,
  fx: 10,
  fy: -20,
  bx: 8,
  by: -20,
};

const BREATH_HI = {
  ...READY,
  crouch: 1.5,
  lean: -0.3,
  hy: -0.06,
  turn: 0.14,
  fx: 10.5,
  fy: -21.5,
  bx: 8.5,
  by: -21.5,
};

const BREATH_TRACK = [
  [0.0, BREATH_LO, "out"],
  [1.0, BREATH_HI, "in"],
  [2.0, BREATH_LO, "out"],
];

export function buildIdleBreathPose(clock) {
  const t = ((clock % 2.0) + 2.0) % 2.0;
  return poseAt(BREATH_TRACK, t);
}

export function inferActionForEffect(fx) {
  if (!fx) return "idle";
  const id = fx.id.toLowerCase();
  const cat = fx.cat;
  const tags = (fx.meta?.tags || []).join(" ").toLowerCase();

  if (id.includes("dash") || tags.includes("dash")) return "dash";
  if (id.includes("combo") || id.includes("flurry") || id.includes("multi")) return "combo";
  if (id.includes("thrust") || id.includes("pierce") || id.includes("lance") || id.includes("spear")) return "thrust";
  if (id.includes("smite") || id.includes("slam") || id.includes("stomp") || id.includes("pound") || id.includes("cleave")) return "o-slash";
  if (id.includes("charge") || id.includes("aura") || id.includes("circle") || id.includes("buff") || id.includes("heal")) return "channel";
  if (id.includes("shield") || id.includes("guard") || id.includes("block") || id.includes("barrier")) return "guard";

  if (cat === "melee") return "h-slash";
  if (cat === "projectiles" || cat === "fire" || cat === "lightning") return "palm";
  if (cat === "arcane" || cat === "holy" || cat === "shadow" || cat === "status") return "channel";
  if (cat === "explosions" || cat === "impacts") return "o-slash";
  return "palm";
}

function withWeapon(pose, useBuiltinWeapon, weapon = "sword") {
  if (!useBuiltinWeapon) return pose;
  return { ...pose, weapon };
}

export function evaluateActionPose(actionId, localT, duration = 1.0, opts = {}) {
  const useWeapon = opts.useBuiltinWeapon !== false;
  const dur = Math.max(0.45, Number(duration) || 1.0);

  if (actionId === "idle") {
    return { pose: buildIdleBreathPose(Math.max(0, localT)), animState: "idle" };
  }

  // 1. Chém ngang (Horizontal Slash)
  if (actionId === "h-slash") {
    const guard = withWeapon({ ...READY, fx: 12, fy: -21, sa: -0.6 }, useWeapon);
    const wind = withWeapon({ ...guard, x: -4, crouch: 4, lean: -3, turn: 1.15, fx: -9, fy: -23, sa: -2.8, bx: 11, by: -22, ffx: 8, fbx: -8 }, useWeapon);
    const sweep = withWeapon({ ...guard, x: 10, crouch: 4, lean: 4, turn: -0.45, fx: 21, fy: -22, sa: 0.15, bx: -7, by: -20, ffx: 13, fbx: -9 }, useWeapon);
    const follow = withWeapon({ ...sweep, x: 12, turn: -0.75, fx: 17, fy: -20, sa: 0.85 }, useWeapon);
    const track = [
      [-0.25, BREATH_LO],
      [-0.06, wind, "out"],
      [0.06, sweep, "snap"],
      [Math.min(0.45, dur * 0.55), follow, "out"],
      [Math.max(0.75, dur * 0.95), BREATH_LO, "out"],
    ];
    const animState = localT >= 0 && localT <= 0.42 ? "attack" : "idle";
    return { pose: poseAt(track, localT), animState };
  }

  // 2. Chém bổ / Chém dọc (Overhead Slash)
  if (actionId === "o-slash") {
    const guard = withWeapon({ ...READY, fx: 12, fy: -21, sa: -0.85 }, useWeapon);
    const wind = withWeapon({ ...guard, x: -4, crouch: 4, lean: -5, fx: -7, fy: -39, sa: -2.55, bx: 9, by: -26, armsFront: true, ffx: 9, fbx: -8 }, useWeapon);
    const cut = withWeapon({ ...guard, x: 6, crouch: 2, lean: 3, fx: 16, fy: -37, sa: -1.35, bx: -6, by: -24, ffx: 11, fbx: -9 }, useWeapon);
    const down = withWeapon({ ...guard, x: 11, crouch: 6, lean: 6, fx: 20, fy: -16, sa: 0.72, bx: -9, by: -22, ffx: 13, fbx: -10, toeB: true }, useWeapon);
    const track = [
      [-0.28, BREATH_LO],
      [-0.07, wind, "out"],
      [0.01, cut, "snap"],
      [0.08, down, "snap"],
      [Math.min(0.48, dur * 0.6), { ...down, crouch: 5, lean: 4 }, "out"],
      [Math.max(0.82, dur * 0.95), BREATH_LO, "out"],
    ];
    const animState = localT >= 0 && localT <= 0.45 ? "attack" : "idle";
    return { pose: poseAt(track, localT), animState };
  }

  // 3. Đâm thẳng (Thrust / Stab)
  if (actionId === "thrust") {
    const guard = withWeapon({ ...READY, fx: 10, fy: -22, sa: 0.0 }, useWeapon, "spear");
    const coil = withWeapon({ ...guard, x: -7, crouch: 5, lean: -3, turn: 0.6, fx: -6, fy: -22, sa: 0.05, bx: 10, by: -22, ffx: 6, fbx: -9 }, useWeapon, "spear");
    const lunge = withWeapon({ ...guard, x: 18, crouch: 4, lean: 6, turn: -0.35, fx: 24, fy: -22, sa: 0.0, bx: -9, by: -20, ffx: 14, fbx: -11, toeB: true }, useWeapon, "spear");
    const track = [
      [-0.26, BREATH_LO],
      [-0.06, coil, "out"],
      [0.06, lunge, "snap"],
      [Math.min(0.38, dur * 0.5), { ...lunge, x: 16, crouch: 5 }, "out"],
      [Math.max(0.75, dur * 0.95), BREATH_LO, "out"],
    ];
    const animState = localT >= 0 && localT <= 0.4 ? "attack" : "idle";
    return { pose: poseAt(track, localT), animState };
  }

  // 4. Liên hoàn chém (Combo Slash — 3 nhát liên tiếp)
  if (actionId === "combo") {
    const g = withWeapon({ ...READY, fx: 12, fy: -21, sa: -0.8 }, useWeapon);
    const w1 = withWeapon({ ...g, x: -3, crouch: 4, lean: -4, fx: -7, fy: -34, sa: -2.4, bx: 9, by: -22 }, useWeapon);
    const s1 = withWeapon({ ...g, x: 7, crouch: 4, lean: 4, fx: 20, fy: -21, sa: 0.55, bx: -7, by: -21, ffx: 11, fbx: -8 }, useWeapon);
    const s2 = withWeapon({ ...g, x: 13, crouch: 2, lean: -2, turn: 0.9, fx: 17, fy: -34, sa: -1.9, bx: -5, by: -20, ffx: 12, fbx: -9 }, useWeapon);
    const s3 = withWeapon({ ...g, x: 18, crouch: 6, lean: 6, fx: 22, fy: -17, sa: 0.65, bx: -10, by: -22, ffx: 14, fbx: -10, toeB: true }, useWeapon);
    const t1 = 0.05;
    const t2 = Math.min(0.32, dur * 0.36);
    const t3 = Math.min(0.62, dur * 0.68);
    const track = [
      [-0.24, BREATH_LO],
      [-0.04, w1, "out"],
      [t1, s1, "snap"],
      [t2 - 0.06, { ...s1, x: 10, lean: -1, sa: -2.2 }, "out"],
      [t2, s2, "snap"],
      [t3 - 0.06, { ...s2, crouch: 5, fy: -38, sa: -2.5 }, "out"],
      [t3, s3, "snap"],
      [Math.max(t3 + 0.38, dur * 0.96), BREATH_LO, "out"],
    ];
    const animState = localT >= 0 && localT <= t3 + 0.28 ? "attack" : "idle";
    return { pose: poseAt(track, localT), animState };
  }

  // 5. Vận công / Tụ khí (Channel / Charge Qi)
  if (actionId === "channel") {
    const tremor = localT >= 0 && localT <= dur ? Math.sin(localT * 46) * 0.9 : 0;
    const stance = {
      ...READY,
      x: tremor,
      crouch: 5.5,
      lean: -2,
      hy: -0.15,
      turn: 1.05,
      fx: -6,
      fy: -36,
      bx: 8,
      by: -36,
      armsFront: true,
      ffx: 8,
      fbx: -8,
    };
    const hold = {
      ...stance,
      crouch: 4.5,
      fy: -40,
      by: -40,
      lean: -2.5,
    };
    const track = [
      [-0.22, BREATH_LO],
      [0.06, stance, "out"],
      [Math.max(0.35, dur * 0.5), hold, "line"],
      [Math.max(0.65, dur * 0.85), stance, "line"],
      [Math.max(0.85, dur + 0.15), BREATH_LO, "out"],
    ];
    return { pose: poseAt(track, localT), animState: localT >= 0 && localT < dur ? "attack" : "idle" };
  }

  // 6. Tung chưởng / Đẩy khí (Palm Strike / Cast)
  if (actionId === "palm") {
    const gather = {
      ...READY,
      x: -5,
      crouch: 5,
      lean: -3,
      turn: 0.75,
      fx: 2,
      fy: -20,
      bx: 5,
      by: -22,
      ffx: 6,
      fbx: -8,
    };
    const push = {
      ...READY,
      x: 12,
      crouch: 4,
      lean: 5,
      turn: 0.35,
      fx: 22,
      fy: -24,
      bx: 18,
      by: -25,
      armsFront: true,
      ffx: 13,
      fbx: -10,
      toeB: true,
    };
    const track = [
      [-0.25, BREATH_LO],
      [-0.06, gather, "out"],
      [0.06, push, "snap"],
      [Math.min(0.45, dur * 0.6), { ...push, x: 10, fx: 20, bx: 16 }, "out"],
      [Math.max(0.75, dur * 0.95), BREATH_LO, "out"],
    ];
    return { pose: poseAt(track, localT), animState: localT >= 0 && localT <= 0.42 ? "attack" : "idle" };
  }

  // 7. Lướt tới đánh (Dash Strike)
  if (actionId === "dash") {
    const low = withWeapon({ ...READY, x: -3, crouch: 6, lean: 6, fx: -3, fy: -18, sa: 2.9, bx: 8, by: -22, ffx: 10, fbx: -9 }, useWeapon);
    const rush = withWeapon({ ...low, x: 26, crouch: 5, lean: 7 }, useWeapon);
    const cut = withWeapon({ ...READY, x: 30, crouch: 4, lean: 5, fx: 21, fy: -21, sa: 0.6, bx: -8, by: -22, ffx: 13, fbx: -10, toeB: true }, useWeapon);
    const hopBack = withWeapon({ ...READY, x: 12, y: -11, crouch: 1, lean: -3, fx: 12, fy: -28, sa: -0.9, bx: -6, by: -26, ffx: 5, ffy: -7, fbx: -5, fby: -6 }, useWeapon);
    const tHit = Math.min(0.22, dur * 0.3);
    const tHop = Math.max(tHit + 0.25, dur * 0.68);
    const track = [
      [-0.25, BREATH_LO],
      [-0.08, low, "out"],
      [0.04, rush, "line"],
      [tHit, cut, "snap"],
      [tHop, hopBack, "out"],
      [Math.max(tHop + 0.22, dur * 0.96), BREATH_LO, "out"],
    ];
    return { pose: poseAt(track, localT), animState: localT >= 0 && localT <= tHit + 0.25 ? "attack" : "idle" };
  }

  // 8. Đỡ đòn (Guard / Block)
  if (actionId === "guard") {
    const brace = withWeapon({
      ...READY,
      x: -2,
      crouch: 5,
      lean: -2,
      turn: 0.8,
      fx: 12,
      fy: -27,
      sa: -1.55,
      bx: 10,
      by: -26,
      armsFront: true,
      ffx: 9,
      fbx: -9,
    }, useWeapon);
    const track = [
      [-0.18, BREATH_LO],
      [0.04, brace, "snap"],
      [Math.max(0.45, dur * 0.8), brace, "line"],
      [Math.max(0.65, dur + 0.1), BREATH_LO, "out"],
    ];
    return { pose: poseAt(track, localT), animState: "idle" };
  }

  // 9. Trúng đòn (Hit recoil)
  if (actionId === "hit") {
    const recoil = {
      ...READY,
      x: -9,
      crouch: 4,
      lean: -6,
      hy: -0.25,
      turn: 0.9,
      fx: -6,
      fy: -24,
      bx: 11,
      by: -26,
      ffx: 7,
      fbx: -9,
    };
    const track = [
      [-0.05, BREATH_LO],
      [0.05, recoil, "snap"],
      [0.24, { ...recoil, x: -6, lean: -4 }, "out"],
      [Math.max(0.55, dur * 0.85), BREATH_LO, "out"],
    ];
    return { pose: poseAt(track, localT), animState: localT >= 0 && localT <= 0.25 ? "hit" : "idle" };
  }

  return { pose: buildIdleBreathPose(Math.max(0, localT)), animState: "idle" };
}
