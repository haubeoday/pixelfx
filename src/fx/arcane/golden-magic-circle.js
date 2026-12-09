// Floor glow and rising motes follow Sprite Fusion's open-source mana heal
// (https://www.spritefusion.com/pixel-art-vfx/heal), MIT License, Copyright (c) 2026 Hugo Duprez.
import { PAL, fit, cycle, smooth, ease, sparkle, TAU, WHITE } from "../../core/index.js";
import { floorRing, glyph, mote } from "./_lib.js";

// Seamless 4s loop: outer ring turns +180 deg, inner geometry counter-rotates -180 deg.
// Symmetries (24 ticks, 12 runes in 3s, 8 nodes, 6-point hexagram, 4-point core) all map onto themselves at 180 deg.
const D = 4, R = 54, R2 = 50, RR = 41, RM = 31, RI = 26, RC = 10, SY = 0.36, NR = 12;

export const meta = {
  name: "Golden magic circle",
  desc: "A golden magic circle spinning in perspective: engraved rings, counter-rotating hexagram and core sigil, floating runes lit by twin chasing sparks, and rising motes.",
  tags: ["arcane", "holy", "magic", "circle", "rune", "gold", "aura", "ground", "loop"],
  size: [152, 112],
  origin: [76, 86],
  duration: D,
  loop: true,
  fps: 30,
  bg: "ground",
  options: { palette: PAL.gold, seed: 7 },
};

const at = (g, r) => [Math.cos(g) * r, Math.sin(g) * r * SY];
const gap = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function planeLine(p, a, b, c, far) {
  let [ax, ay] = a, [bx, by] = b;
  if ((ay < 0) !== (by < 0)) {
    const u = ay / (ay - by), mx = ax + (bx - ax) * u;
    if ((ay < 0) === far) (bx = mx), (by = 0);
    else (ax = mx), (ay = 0);
  } else if ((ay < 0) !== far) return;
  p.line(ax, ay, bx, by, c);
}

function circle(p, C, t, far) {
  const ph = t / D;
  const spin = (ph * TAU) / 2;   // +180 deg per loop
  const cspin = -spin;           // -180 deg counter-rotation
  const keep = far ? (g) => Math.sin(g) < 0 : (g) => Math.sin(g) >= 0;
  const chase = ph * TAU * 2;    // twin sparks orbit twice per loop
  const lit = (g, w) => gap(g, chase) < w || gap(g, chase + Math.PI) < w;
  const tone = (g, hi, lo) => (Math.sin(g) < 0 ? lo : hi);

  // Outer dual rim with chasing light
  floorRing(p, 0, 0, R, SY, (g) => (lit(g, 0.22) ? WHITE : lit(g, 0.55) ? C[6] : lit(g, 0.85) ? C[5] : tone(g, C[6], C[4])), 1, keep);
  floorRing(p, 0, 0, R2, SY, (g) => (lit(g, 0.3) ? C[6] : tone(g, C[5], C[3])), 1, keep);

  // 24 engraved ticks between R2 and R, rotating clockwise
  for (let j = 0; j < 24; j++) {
    const g = spin + (j * TAU) / 24;
    if (Math.sin(g) < 0 !== far) continue;
    const [x0, y0] = at(g, R2), [x1, y1] = at(g, R);
    const hot = lit(g, 0.26);
    p.line(x0, y0, x1, y1, hot ? WHITE : tone(g, j % 2 === 0 ? C[6] : C[4], C[3]));
  }

  // 8 radial outer crests around the rim
  for (let j = 0; j < 8; j++) {
    const g = spin + ((j + 0.5) * TAU) / 8;
    if (Math.sin(g) < 0 !== far) continue;
    const [x0, y0] = at(g, R + 1.5), [x1, y1] = at(g, R + 4.5), hot = lit(g, 0.3);
    p.line(x0, y0, x1, y1, hot ? WHITE : tone(g, C[6], C[4]));
    p.px(x1, y1, hot ? WHITE : tone(g, C[5], C[3]));
    p.glow(x1, y1, 5, C[4], hot ? 0.38 : far ? 0.08 : 0.16);
  }

  // Middle ring + 8 counter-rotating diamond nodes
  floorRing(p, 0, 0, RM, SY, (g) => tone(g, C[5], C[3]), 1, keep);
  floorRing(p, 0, 0, RI, SY, (g) => tone(g, C[4], C[3]), 1, keep);
  for (let j = 0; j < 8; j++) {
    const g = cspin + (j * TAU) / 8;
    if (Math.sin(g) < 0 !== far) continue;
    const [x, y] = at(g, RM);
    p.px(x, y, far ? C[5] : WHITE);
    p.px(x + 1, y, far ? C[3] : C[5]);
    p.px(x - 1, y, far ? C[3] : C[5]);
  }

  // Counter-rotating 6-pointed hexagram inside RI
  for (const offset of [0, Math.PI / 3]) {
    const tri = [0, 1, 2].map((k) => at(cspin + offset + (k * TAU) / 3, RI));
    for (let k = 0; k < 3; k++) {
      planeLine(p, tri[k], tri[(k + 1) % 3], far ? C[4] : C[6], far);
    }
    for (let k = 0; k < 3; k++) {
      const g = cspin + offset + (k * TAU) / 3;
      if (Math.sin(g) < 0 !== far) continue;
      const [vx, vy] = tri[k];
      p.px(vx, vy, WHITE);
      p.px(vx + 1, vy, far ? C[4] : C[6]);
      p.px(vx - 1, vy, far ? C[4] : C[6]);
      p.glow(vx, vy, 6, C[5], far ? 0.14 : 0.28);
    }
  }

  // Core ring + clockwise spinning inner diamond
  floorRing(p, 0, 0, RC, SY, (g) => tone(g, C[6], C[4]), 1, keep);
  const diam = [0, 1, 2, 3].map((k) => at(spin + (k * TAU) / 4, RC));
  for (let k = 0; k < 4; k++) {
    planeLine(p, diam[k], diam[(k + 1) % 4], far ? C[4] : C[5], far);
  }

  // 12 floating golden runes in the band between RM and R2, rotating clockwise
  const gs = [...Array(NR).keys()]
    .map((k) => [k, spin + ((k + 0.5) * TAU) / NR])
    .filter(([, g]) => Math.sin(g) < 0 === far);
  gs.sort((a, b) => Math.sin(a[1]) - Math.sin(b[1]));
  for (const [k, g] of gs) {
    const [x, y] = at(g, RR);
    const hot = lit(g, 0.22);
    const bob = Math.sin(ph * TAU * 4 + 4 * g) * 0.6;
    glyph(p, [0, 2, 5, 7][k % 4], x, y - 1 + bob, hot ? WHITE : far ? C[5] : C[6], 1, hot ? C[5] : far ? C[2] : C[3]);
    p.glow(x, y - 3, hot ? 10 : 6, C[4], hot ? 0.45 : far ? 0.1 : 0.2);
  }
}

function motes(p, C, t, S, far) {
  cycle(t, D, 80, S * 5 + 1, (g) => g.range(1.1, 1.9), (age, life, r) => {
    const g0 = r.range(0, TAU), r0 = r.pick([R, R2, RR, RR, RM]), q = age / life, g = g0 + q * r.range(0.7, 1.5);
    if (Math.sin(g) < 0 !== far) return;
    const rr = r0 * (1 - 0.35 * q), h = 2 + ease.outQuad(q) * r.range(24, 52);
    const x = Math.cos(g) * rr, y = Math.sin(g) * rr * SY - h;
    const a = Math.min(1, q * 5) * (1 - smooth(0.65, 1, q)), big = r.chance(0.2);
    mote(p, x, y, -Math.sin(g) * rr * 0.8, -34 * (1 - q) - 10, r.chance(0.3) ? WHITE : r.chance(0.6) ? C[6] : C[5], big ? 1.1 : r.range(0.55, 0.9), a, big ? 0.45 : 0.25);
  });
  cycle(t, D, 16, S * 5 + 2, 0.45, (age, life, r) => {
    const g = r.range(0, TAU);
    if (Math.sin(g) < 0 !== far) return;
    const rr = r.range(8, R), x = Math.cos(g) * rr, y = Math.sin(g) * rr * SY - r.range(5, 36);
    const k = Math.sin((age / life) * Math.PI);
    sparkle(p, x, y, 1 + 2.4 * k, C[6], C[5], 0.35 * k);
  });
}

export function drawBack(p, t, o) {
  const C = fit(o.palette, 8), pulse = 0.85 + 0.15 * Math.sin((t / D) * TAU * 4);
  // Warm golden floor glow and soft rising aura column
  p.glow(0, 0, R * 1.35, C[4], 0.24 * pulse);
  p.glow(0, 0, RC * 1.6, C[5], 0.25 * pulse);
  for (const s of [-1, 1]) p.glow(s * R * 0.55, 1, R * 0.65, C[4], 0.12 * pulse);
  for (let h = 0; h < 64; h += 6) p.glow(0, -h, 28, C[4], 0.1 * pulse * (1 - h / 76));
  circle(p, C, t, true);
  motes(p, C, t, o.seed, true);
}

export function draw(p, t, o) {
  const C = fit(o.palette, 8), chase = (t / D) * TAU * 2, pulse = 0.8 + 0.2 * Math.sin((t / D) * TAU * 4);
  circle(p, C, t, false);
  motes(p, C, t, o.seed, false);
  // Pulsing golden core star at the center
  sparkle(p, 0, 0, 2.2 + 0.9 * pulse, WHITE, C[6], 0.45 * pulse);
  p.glow(0, 0, 10, C[5], 0.3 * pulse);
  // Twin white-gold chasing sparks orbiting the outer rim
  for (const g of [chase, chase + Math.PI]) {
    const [x, y] = at(g, R);
    sparkle(p, x, y, 2.6 + Math.sin(t * 28) * 0.8, WHITE, C[5], 0.5);
    p.glow(x, y, 14, C[5], 0.38);
  }
}
