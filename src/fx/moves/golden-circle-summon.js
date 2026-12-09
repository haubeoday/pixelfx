import { chain, PAL, READY } from "../../core/index.js";
import * as goldenMagicCircle from "../arcane/golden-magic-circle.js";
import * as spellCharge from "../arcane/spell-charge.js";

const SUMMON = 0.08, TX = 128, END = 3.6;

export const meta = {
  name: "Golden circle summon",
  desc: "Crouches to gather force, thrusts both hands skyward, and summons the spinning golden magic circle beneath the target's feet.",
  tags: ["move", "arcane", "holy", "gold", "circle", "summon", "one-shot"],
  size: [260, 168],
  origin: [54, 140],
  duration: END,
  loop: false,
  fps: 30,
  bg: "ground",
  actor: 2,
  options: { seed: 7 },
};

const GATHER = {
  ...READY,
  crouch: 5,
  lean: 4,
  hy: 0.15,
  turn: 0.75,
  fx: 4,
  fy: -17,
  bx: 10,
  by: -17,
  ffx: 4,
  fbx: -5,
};

const SKY_UP = {
  turn: 1.15,
  crouch: -1,
  lean: -2,
  hy: -0.22,
  fx: -7,
  fy: -44,
  bx: 8,
  by: -44,
  ffx: -3,
  fbx: 4,
};

const HOLD_UP = {
  ...SKY_UP,
  crouch: 0,
  lean: -1,
  hy: -0.15,
  fy: -43,
  by: -43,
};

export const act = {
  target: { x: TX },
  poses: [
    [-0.4, READY],
    [-0.12, GATHER, "out"],
    [SUMMON, SKY_UP, "snap"],
    [0.85, HOLD_UP, "line"],
    [1.75, SKY_UP, "line"],
    [2.65, HOLD_UP, "line"],
    [3.15, READY, "out"],
    [END, READY],
  ],
  hits: [
    { t: SUMMON, stop: 0.08, shake: 0.22, amp: 2, push: 0.8, straw: 10, skin: "holy", y: 0 },
    { t: 3.1, push: 0, straw: 0, flash: 0, skin: null },
  ],
  dust: [
    { t: SUMMON, x: 0, n: 4, dir: -1 },
    { t: SUMMON, x: TX, n: 6, dir: 1 },
  ],
};

export const create = chain([
  { fx: spellCharge, t: 0, until: 2.75, x: 0, y: -36, palette: PAL.gold },
  { fx: goldenMagicCircle, t: SUMMON, until: 3.55, x: TX, palette: PAL.gold },
]);
