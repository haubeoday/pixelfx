import { PAL, hex } from "../../core/index.js";

// 2.4s seamless idle breathing loop:
// Exhale base -> gentle inhale rise (chest/shoulders lift, slight straighten) -> brief hold -> smooth exhale back to base.
const D = 2.4;

const EXHALE = {
  crouch: 0.5,
  lean: 0.9,
  hy: 0.1,
  turn: 0.0,
  fx: -3.0,
  fy: -14.2,
  bx: 4.5,
  by: -14.2,
  ffx: -2,
  ffy: -4,
  fbx: 3,
  fby: -4,
};

const MID_IN = {
  ...EXHALE,
  crouch: 0.25,
  lean: 0.25,
  hy: 0.0,
  turn: 0.08,
  fx: -3.3,
  fy: -15.0,
  bx: 4.8,
  by: -15.0,
};

const INHALE = {
  ...EXHALE,
  crouch: 0.0,
  lean: -0.35,
  hy: -0.08,
  turn: 0.16,
  fx: -3.6,
  fy: -15.8,
  bx: 5.1,
  by: -15.8,
};

export const meta = {
  name: "Idle breath",
  desc: "Calm standing idle breathing loop: chest, shoulders, and head rise and settle naturally while feet stay planted.",
  tags: ["idle", "breath", "character", "stance", "loop"],
  size: [64, 64],
  origin: [32, 54],
  duration: D,
  loop: true,
  fps: 30,
  bg: "ground",
  options: { palette: PAL.gold, seed: 1 },
};

export const act = {
  poses: [
    [0.0, EXHALE, "out"],
    [0.55, MID_IN, "line"],
    [1.05, INHALE, "out"],
    [1.35, INHALE, "in"],
    [1.95, MID_IN, "line"],
    [D, EXHALE, "out"],
  ],
};

export function drawBack(p, t) {
  const s = 0.5 - 0.5 * Math.cos((t / D) * Math.PI * 2);
  p.disc(0, 1, 7.5 + 0.5 * s, hex("#090810"), 0.28);
}

export function draw(p, t) {
  // Subtle ambient dust/breath speck only if needed; keep character clean
  p.dot(0, 1, hex("#090810"), 0.05);
}
