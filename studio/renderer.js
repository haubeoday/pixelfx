// Core PixelFX bridge, dynamic effect loader, unclipped SlotRunner, FX Events keyframes,
// articulated Puppet choreography, spring-physics Target dummy, and Top-Down / Side-view ComboEngine.

import {
  createFrame,
  clearFrame,
  createFx,
  composite,
  PAL,
  hex,
  red,
  green,
  blue,
  Target,
  poseAt,
} from "../src/core/index.js";
import { effects as staticEffects, categories as repoCategories } from "../src/fx/index.js";
import { drawRiggedHero, drawRiggedEnemy } from "./skins.js";
import { buildIdleBreathPose, evaluateActionPose, inferActionForEffect } from "./actions.js";

export { buildIdleBreathPose, evaluateActionPose };

export const STAGE_W = 640;
export const STAGE_H = 360;
export const FLOOR_Y = 276;

export const PALETTE_PRESETS = [
  { key: "default", label: "Mặc định", swatch: "#8a94a6" },
  { key: "fire", label: "Lửa", swatch: "#ff7828" },
  { key: "ice", label: "Băng", swatch: "#58b4ec" },
  { key: "electric", label: "Sét xanh", swatch: "#3f8cff" },
  { key: "volt", label: "Sét vàng", swatch: "#ffd23c" },
  { key: "gold", label: "Vàng kim", swatch: "#f0b424" },
  { key: "holy", label: "Thần thánh", swatch: "#ffe875" },
  { key: "arcane", label: "Phép thuật", swatch: "#a855f7" },
  { key: "poison", label: "Độc", swatch: "#6cb82a" },
  { key: "shadow", label: "Bóng tối", swatch: "#7e46b8" },
  { key: "blood", label: "Huyết", swatch: "#e03840" },
  { key: "heal", label: "Hồi phục", swatch: "#3ec466" },
  { key: "neon", label: "Neon", swatch: "#f53cd1" },
  { key: "cyber", label: "Cyber", swatch: "#18b4b0" },
];

export const CATEGORY_LABELS = {
  all: "Tất cả",
  moves: "Tuyệt kỹ",
  fire: "Lửa",
  explosions: "Nổ",
  water: "Nước",
  ice: "Băng",
  lightning: "Sét",
  scifi: "Khoa học",
  melee: "Cận chiến",
  impacts: "Va chạm",
  projectiles: "Đạn / Bay",
  spawn: "Triệu hồi",
  arcane: "Phép thuật",
  holy: "Thánh quang",
  shadow: "Bóng tối",
  status: "Trạng thái",
  nature: "Tự nhiên",
  weather: "Thời tiết",
  ui: "Giao diện",
  pickups: "Vật phẩm",
  transitions: "Chuyển cảnh",
  critters: "Sinh vật",
};

function normalizeEffect(id, mod) {
  const meta = {
    name: id.split("/")[1] || id,
    desc: "",
    fps: 30,
    bg: "dark",
    loop: false,
    duration: 1,
    size: [96, 96],
    origin: [48, 48],
    tags: [],
    options: {},
    ...mod.meta,
  };
  return {
    id,
    cat: id.split("/")[0],
    name: meta.name,
    meta,
    mod: { ...mod, meta },
  };
}

export async function loadAllEffects() {
  const map = new Map();
  for (const [id, mod] of Object.entries(staticEffects)) {
    if (mod && (mod.draw || mod.create)) {
      map.set(id, normalizeEffect(id, mod));
    }
  }

  try {
    const res = await fetch("/api/effects", { cache: "no-store" });
    if (res.ok) {
      const data = await res.json();
      const missing = (data.ids || []).filter((id) => !map.has(id));
      await Promise.all(
        missing.map(async (id) => {
          try {
            const mod = await import(`../src/fx/${id}.js?v=${Date.now()}`);
            if (mod && (mod.draw || mod.create)) {
              map.set(id, normalizeEffect(id, mod));
            }
          } catch {
            // Skip invalid modules
          }
        })
      );
    }
  } catch {
    // Static fallback
  }

  const order = new Map(repoCategories.map((c, i) => [c.id, i]));
  const rank = (id) => order.get(id.split("/")[0]) ?? 999;
  const list = [...map.values()];
  list.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
  return list;
}

export function getCategoriesForUI(effectsList) {
  const counts = new Map();
  for (const fx of effectsList) {
    counts.set(fx.cat, (counts.get(fx.cat) || 0) + 1);
  }
  const cats = [{ id: "all", label: CATEGORY_LABELS.all, count: effectsList.length }];
  for (const c of repoCategories) {
    const cnt = counts.get(c.id) || 0;
    if (cnt > 0) cats.push({ id: c.id, label: CATEGORY_LABELS[c.id] || c.name, count: cnt });
  }
  for (const [cat, cnt] of counts.entries()) {
    if (!cats.some((x) => x.id === cat)) {
      cats.push({ id: cat, label: CATEGORY_LABELS[cat] || cat, count: cnt });
    }
  }
  return cats;
}

const PAL_RGB = Object.fromEntries(
  Object.entries(PAL).map(([k, arr]) => [
    k,
    arr.map((h) => {
      const n = hex(h);
      return [red(n), green(n), blue(n)];
    }),
  ])
);

function tintRgbaBuffer(data, palKey) {
  const ramp = PAL_RGB[palKey];
  if (!ramp || !ramp.length) return;
  const maxIdx = ramp.length - 1;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const lumaVal = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
    const idx = Math.min(maxIdx, Math.max(0, Math.round(lumaVal * maxIdx)));
    const [nr, ng, nb] = ramp[idx];
    data[i] = nr;
    data[i + 1] = ng;
    data[i + 2] = nb;
  }
}

export function getRawEffectDuration(fx) {
  if (!fx) return 1;
  return fx.meta.loop ? Math.min(fx.meta.duration || 2, 4) : (fx.meta.duration || 1);
}

export function getSlotTrimBounds(fx, slot) {
  const rawDur = getRawEffectDuration(fx);
  const speed = Math.max(0.1, Number(slot.speed) || 1);
  const minClip = Math.min(0.05, rawDur * 0.5);
  const trimStart = Math.max(0, Math.min(rawDur - minClip, Number(slot.trimStart) || 0));
  const rawEnd = slot.trimEnd === null || slot.trimEnd === undefined ? rawDur : Number(slot.trimEnd);
  const trimEnd = Math.max(trimStart + minClip, Math.min(rawDur, Number.isFinite(rawEnd) ? rawEnd : rawDur));
  const keptRawDur = Math.max(minClip, trimEnd - trimStart);
  return { rawDur, trimStart, trimEnd, keptRawDur, playDur: keptRawDur / speed, speed };
}

class SlotRunner {
  constructor(slot, fx) {
    this.slot = slot;
    this.fx = fx;
    const [mw, mh] = fx.meta.size || [96, 96];
    const [mox, moy] = fx.meta.origin || [mw >> 1, mh >> 1];

    const isFullScreen = mw >= 320 && mh >= 180;
    const padX = isFullScreen ? 0 : Math.max(96, Math.ceil(mw * 0.5));
    const padY = isFullScreen ? 0 : Math.max(96, Math.ceil(mh * 0.5));
    this.w = isFullScreen ? mw : Math.min(720, mw + padX * 2);
    this.h = isFullScreen ? mh : Math.min(480, mh + padY * 2);
    this.ox = mox + Math.floor((this.w - mw) / 2);
    this.oy = moy + Math.floor((this.h - mh) / 2);

    this.backFrame = createFrame(this.w, this.h);
    this.frontFrame = createFrame(this.w, this.h);
    this.backCanvas = document.createElement("canvas");
    this.backCanvas.width = this.w;
    this.backCanvas.height = this.h;
    this.backCtx = this.backCanvas.getContext("2d");
    this.backImg = this.backCtx.createImageData(this.w, this.h);

    this.frontCanvas = document.createElement("canvas");
    this.frontCanvas.width = this.w;
    this.frontCanvas.height = this.h;
    this.frontCtx = this.frontCanvas.getContext("2d");
    this.frontImg = this.frontCtx.createImageData(this.w, this.h);

    this.inst = null;
    this.started = false;
    this.finished = false;
    this.dirty = true;
    this.rawT = 0;
  }

  ensureInstance() {
    if (this.inst) return;
    const opts = {
      x: this.ox,
      y: this.oy,
      flip: !!this.slot.flipX,
      seed: 1,
    };
    if (this.slot.paletteKey && this.slot.paletteKey !== "default" && PAL[this.slot.paletteKey]) {
      opts.palette = PAL[this.slot.paletteKey];
    }
    this.inst = createFx(this.fx.mod, opts);
    this.started = true;
  }

  advanceInst(targetDt) {
    let rem = Math.max(0, targetDt);
    const maxChunk = 1 / 30;
    while (rem > 1e-6) {
      const c = Math.min(maxChunk, rem);
      this.inst.update(c);
      rem -= c;
    }
  }

  step(dt, effectTime) {
    if (!this.slot.enabled || this.finished) return;
    const delay = Math.max(0, Number(this.slot.delay) || 0);
    if (effectTime < delay) return;
    const { trimStart, trimEnd, speed } = getSlotTrimBounds(this.fx, this.slot);

    if (!this.started) {
      this.ensureInstance();
      if (trimStart > 0) this.advanceInst(trimStart);
      const overshot = (effectTime - delay) * speed;
      if (overshot > 0) this.advanceInst(overshot);
      this.rawT = trimStart + Math.max(0, overshot);
      this.dirty = true;
    } else if (dt > 0) {
      const stepDt = dt * speed;
      this.advanceInst(stepDt);
      this.rawT += stepDt;
      this.dirty = true;
    }

    if (this.rawT >= trimEnd - 1e-4 || (!this.fx.meta.loop && this.inst.t >= this.fx.meta.duration)) {
      this.finished = true;
    }
  }

  renderBuffers() {
    if (!this.started || !this.inst || this.finished) return false;
    const { trimEnd } = getSlotTrimBounds(this.fx, this.slot);
    if (this.rawT > trimEnd + 1e-4) return false;
    if (!this.fx.meta.loop && this.inst.t > this.fx.meta.duration + 0.001) return false;

    const shouldFallbackTint =
      this.slot.paletteKey &&
      this.slot.paletteKey !== "default" &&
      !this.fx.meta.options?.palette;

    if (this.dirty) {
      clearFrame(this.backFrame);
      this.inst.draw(this.backFrame, "back");
      composite(this.backFrame, this.backImg.data, null);
      if (shouldFallbackTint) tintRgbaBuffer(this.backImg.data, this.slot.paletteKey);
      this.backCtx.putImageData(this.backImg, 0, 0);

      clearFrame(this.frontFrame);
      this.inst.draw(this.frontFrame, "front");
      composite(this.frontFrame, this.frontImg.data, null);
      if (shouldFallbackTint) tintRgbaBuffer(this.frontImg.data, this.slot.paletteKey);
      this.frontCtx.putImageData(this.frontImg, 0, 0);

      this.dirty = false;
    }
    return true;
  }

  drawPass(ctx, pass) {
    const layerMode = this.slot.layer || "auto";
    if (layerMode === "back" && pass !== "back") return;
    if (layerMode === "front" && pass !== "front") return;

    if (!this.renderBuffers()) return;

    const scaleX = Math.max(0.2, Math.min(3, Number(this.slot.scaleX) || 1));
    const scaleY = Math.max(0.2, Math.min(3, Number(this.slot.scaleY) || 1));
    const rad = ((Number(this.slot.rotate) || 0) * Math.PI) / 180;
    const sxDeg = Math.max(-60, Math.min(60, Number(this.slot.skewX) || 0));
    const syDeg = Math.max(-60, Math.min(60, Number(this.slot.skewY) || 0));
    const kx = Math.tan((sxDeg * Math.PI) / 180);
    const ky = Math.tan((syDeg * Math.PI) / 180);

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(this.slot.x), Math.round(this.slot.y));
    if (rad !== 0) ctx.rotate(rad);
    if (kx !== 0 || ky !== 0) ctx.transform(1, ky, kx, 1, 0, 0);
    ctx.scale(scaleX, scaleY);

    if (layerMode === "auto") {
      const src = pass === "back" ? this.backCanvas : this.frontCanvas;
      ctx.drawImage(src, -this.ox, -this.oy);
    } else {
      ctx.drawImage(this.backCanvas, -this.ox, -this.oy);
      ctx.drawImage(this.frontCanvas, -this.ox, -this.oy);
    }
    ctx.restore();
  }

  getWorldBounds() {
    const scaleX = Math.max(0.2, Math.min(3, Number(this.slot.scaleX) || 1));
    const scaleY = Math.max(0.2, Math.min(3, Number(this.slot.scaleY) || 1));
    const rad = ((Number(this.slot.rotate) || 0) * Math.PI) / 180;
    const sxDeg = Math.max(-60, Math.min(60, Number(this.slot.skewX) || 0));
    const syDeg = Math.max(-60, Math.min(60, Number(this.slot.skewY) || 0));
    const kx = Math.tan((sxDeg * Math.PI) / 180);
    const ky = Math.tan((syDeg * Math.PI) / 180);
    const cs = Math.cos(rad);
    const sn = Math.sin(rad);
    const corners = [
      [-this.ox, -this.oy],
      [this.w - this.ox, -this.oy],
      [this.w - this.ox, this.h - this.oy],
      [-this.ox, this.h - this.oy],
    ];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [lx, ly] of corners) {
      const sx = lx * scaleX;
      const sy = ly * scaleY;
      const skx = sx + kx * sy;
      const sky = ky * sx + sy;
      const wx = this.slot.x + skx * cs - sky * sn;
      const wy = this.slot.y + skx * sn + sky * cs;
      if (wx < x0) x0 = wx;
      if (wy < y0) y0 = wy;
      if (wx > x1) x1 = wx;
      if (wy > y1) y1 = wy;
    }
    return { x0: Math.floor(x0), y0: Math.floor(y0), x1: Math.ceil(x1), y1: Math.ceil(y1) };
  }
}

let uidCounter = 1;
export function nextUid(prefix = "id") {
  return `${prefix}_${uidCounter++}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createSlot(side, fxId = null, overrides = {}) {
  return {
    id: nextUid("slot"),
    side,
    fxId,
    x: side === "hero" ? 280 : 435,
    y: FLOOR_Y - 18,
    delay: 0,
    speed: 1,
    rotate: 0,
    scaleX: 1,
    scaleY: 1,
    skewX: 0,
    skewY: 0,
    trimStart: 0,
    trimEnd: null,
    lockScale: true,
    flipX: side === "enemy",
    paletteKey: "default",
    layer: "auto",
    action: "auto",
    enabled: true,
    ...overrides,
  };
}

export function createFxEvent(type, time = 0.2, overrides = {}) {
  return {
    id: nextUid("evt"),
    type: type === "hitstop" ? "hitstop" : "shake",
    time: Math.max(0, Number(time) || 0),
    amp: type === "shake" ? 5 : 0,
    duration: type === "hitstop" ? 0.1 : 0.24,
    ...overrides,
  };
}

export function buildAttackPose(localT, hasWeapon = false) {
  return evaluateActionPose("h-slash", localT, 0.85, { useBuiltinWeapon: hasWeapon }).pose;
}

export class ComboEngine {
  constructor(effectsMap, heroSkin, enemySkin) {
    this.effectsMap = effectsMap;
    this.heroSkin = heroSkin;
    this.enemySkin = enemySkin;

    this.viewMode = "side";
    this.heroPos = { x: 205, y: FLOOR_Y };
    this.enemyPos = { x: 435, y: FLOOR_Y };

    this.slots = [];
    this.events = [
      createFxEvent("shake", 0.2, { amp: 5, duration: 0.24 }),
      createFxEvent("hitstop", 0.2, { duration: 0.1 }),
    ];

    this.simulateHit = true;
    this.playing = false;
    this.loop = true;
    this.speed = 1;
    this.elapsed = 0;
    this.effectTime = 0;
    this.idleClock = 0;

    this.enemyTarget = new Target(0, 5);
    this.triggeredHits = new Set();
    this.runners = new Map();
    this.preview = null;
    this.previewAction = "auto";
    this.reset();
  }

  startPreview(fxId) {
    const fx = this.effectsMap.get(fxId);
    if (!fx) return;
    const isFullScreen = fx.meta.size?.[0] >= 320 && fx.meta.size?.[1] >= 180;
    const isGround = fx.meta.bg === "ground";
    const px = isFullScreen ? STAGE_W / 2 : this.heroPos.x + 115;
    const py = isFullScreen ? STAGE_H / 2 : isGround ? this.heroPos.y : this.heroPos.y - 20;
    const slot = createSlot("hero", fxId, { x: px, y: py, flipX: false });
    const runner = new SlotRunner(slot, fx);
    runner.step(0, 0);
    this.preview = {
      fxId,
      fx,
      slot,
      runner,
      elapsed: 0,
      wait: 0,
      duration: getRawEffectDuration(fx),
      target: new Target(0, 5),
      hitDone: false,
    };
  }

  stopPreview() {
    this.preview = null;
  }

  stepPreview(dt) {
    const pv = this.preview;
    if (!pv || dt <= 0) return;
    if (pv.elapsed >= pv.duration) {
      pv.wait += dt;
      pv.target.step(dt);
      if (pv.wait >= 0.35) {
        pv.runner = new SlotRunner(pv.slot, pv.fx);
        pv.runner.step(0, 0);
        pv.elapsed = 0;
        pv.wait = 0;
        pv.hitDone = false;
      }
      return;
    }
    pv.elapsed += dt;
    pv.runner.step(dt, pv.elapsed);
    const hitT = pv.fx.mod?.act?.hits?.[0]?.t ?? 0.1;
    if (!pv.hitDone && pv.elapsed >= hitT) {
      pv.hitDone = true;
      pv.target.hit({ push: 2.0, straw: 12, flash: 0.08, shiver: 0.18 });
    }
    pv.target.step(dt);
  }

  getActiveSlots() {
    return this.slots.filter((s) => s.enabled && s.fxId && this.effectsMap.has(s.fxId));
  }

  getSlotTrimBounds(slot) {
    const fx = this.effectsMap.get(slot.fxId);
    return getSlotTrimBounds(fx, slot);
  }

  getSlotDuration(slot) {
    const fx = this.effectsMap.get(slot.fxId);
    if (!fx) return 1;
    return getSlotTrimBounds(fx, slot).playDur;
  }

  getTotalDuration() {
    const active = this.getActiveSlots();
    let maxEnd = 1.2;
    for (const s of active) {
      maxEnd = Math.max(maxEnd, Math.max(0, Number(s.delay) || 0) + this.getSlotDuration(s));
    }
    let hitstopTotal = 0;
    for (const e of this.events) {
      if (e.type === "hitstop") hitstopTotal += Math.max(0, Number(e.duration) || 0);
      maxEnd = Math.max(maxEnd, (Number(e.time) || 0) + (Number(e.duration) || 0) + 0.1);
    }
    return Math.max(1.2, maxEnd + (active.length ? hitstopTotal : 0));
  }

  rebuildRunners() {
    this.runners.clear();
    for (const s of this.getActiveSlots()) {
      const fx = this.effectsMap.get(s.fxId);
      this.runners.set(s.id, new SlotRunner(s, fx));
    }
  }

  reset() {
    this.elapsed = 0;
    this.effectTime = 0;
    this.enemyTarget = new Target(0, 5);
    this.triggeredHits.clear();
    this.rebuildRunners();
    for (const runner of this.runners.values()) {
      runner.step(0, 0);
    }
  }

  step(dt) {
    if (dt <= 0) return;
    const prevElapsed = this.elapsed;
    const nextElapsed = prevElapsed + dt;

    let frozenOverlap = 0;
    for (const ev of this.events) {
      if (ev.type !== "hitstop") continue;
      const h0 = Math.max(0, Number(ev.time) || 0);
      const h1 = h0 + Math.max(0, Number(ev.duration) || 0);
      frozenOverlap += Math.max(0, Math.min(nextElapsed, h1) - Math.max(prevElapsed, h0));
    }
    const activeDt = Math.max(0, dt - frozenOverlap);

    this.elapsed = nextElapsed;
    this.effectTime += activeDt;

    for (const runner of this.runners.values()) {
      runner.step(activeDt, this.effectTime);
    }

    // Trigger authentic spring-physics Straw Dummy reactions on hits
    if (this.simulateHit) {
      const pushDir = this.enemyPos.x >= this.heroPos.x ? 1 : -1;
      for (const ev of this.events) {
        const key = `ev:${ev.id}`;
        if (!this.triggeredHits.has(key) && this.elapsed >= (Number(ev.time) || 0)) {
          this.triggeredHits.add(key);
          this.enemyTarget.hit({
            push: 2.3 * pushDir,
            straw: 14,
            flash: 0.08,
            shiver: 0.2,
          });
        }
      }

      for (const s of this.getActiveSlots()) {
        if (s.side !== "hero") continue;
        const fx = this.effectsMap.get(s.fxId);
        const hitOffset = fx?.mod?.act?.hits?.[0]?.t ?? 0.08;
        const hitT = Math.max(0, (Number(s.delay) || 0) + hitOffset);
        const hasNearbyEvent = this.events.some((e) => Math.abs((Number(e.time) || 0) - hitT) <= 0.16);
        const key = `slot:${s.id}`;
        if (!hasNearbyEvent && !this.triggeredHits.has(key) && this.effectTime >= hitT) {
          this.triggeredHits.add(key);
          this.enemyTarget.hit({
            push: 2.0 * pushDir,
            straw: 12,
            flash: 0.07,
            shiver: 0.18,
          });
        }
      }
    }

    this.enemyTarget.step(activeDt);
  }

  seek(targetTime) {
    const clamped = Math.max(0, Math.min(targetTime, this.getTotalDuration()));
    this.reset();
    const fixedStep = 1 / 60;
    let rem = clamped;
    while (rem > 1e-6) {
      const s = Math.min(fixedStep, rem);
      this.step(s);
      rem -= s;
    }
  }

  getShakeOffset() {
    if (!this.playing && this.elapsed === 0) return [0, 0];
    let totalX = 0;
    let totalY = 0;
    for (const ev of this.events) {
      if (ev.type !== "shake") continue;
      const t0 = Math.max(0, Number(ev.time) || 0);
      const dur = Math.max(0.05, Number(ev.duration) || 0.24);
      if (this.elapsed < t0 || this.elapsed > t0 + dur) continue;
      const q = 1 - (this.elapsed - t0) / dur;
      const amp = (Number(ev.amp) || 5) * q;
      totalX += Math.sin(this.elapsed * 95) * amp;
      totalY += Math.cos(this.elapsed * 123) * amp * 0.7;
    }
    return [Math.round(totalX), Math.round(totalY)];
  }

  getFacingYaw(facing) {
    if (facing === "left") return Math.PI;
    if (facing === "down") return Math.PI / 2;
    if (facing === "up") return -Math.PI / 2;
    return 0;
  }

  getHeroPose(isExport = false) {
    const yaw = this.getFacingYaw(this.heroSkin.config.facing);
    const useBuiltinWeapon = !(this.heroSkin.config.mode === "parts" && this.heroSkin.processed.parts.weapon);

    // Stage Preview Mode: play matching martial arts demo pose with the previewed effect
    if (this.preview && !isExport) {
      const pv = this.preview;
      const actChoice = this.previewAction || "auto";
      if (actChoice === "auto" && pv.fx?.mod?.act?.poses?.length) {
        const actPose = poseAt(pv.fx.mod.act.poses, pv.elapsed);
        return {
          pose: {
            ...actPose,
            x: Math.max(-14, Math.min(24, actPose.x ?? 0)),
            y: Math.max(-14, Math.min(4, actPose.y ?? 0)),
            yaw,
          },
          animState: pv.elapsed >= 0 && pv.elapsed <= 0.45 ? "attack" : "idle",
        };
      }
      const resolved = actChoice === "auto" ? inferActionForEffect(pv.fx) : actChoice;
      const ev = evaluateActionPose(resolved, pv.elapsed, pv.duration, { useBuiltinWeapon });
      return { pose: { ...ev.pose, yaw }, animState: ev.animState };
    }

    const clock = this.playing || this.elapsed > 0 || isExport ? this.effectTime : this.idleClock;
    let pose = buildIdleBreathPose(clock);
    let animState = "idle";

    if (this.simulateHit && (this.playing || this.elapsed > 0)) {
      const heroSlots = this.getActiveSlots()
        .filter((s) => s.side === "hero")
        .sort((a, b) => a.delay - b.delay);

      for (const s of heroSlots) {
        const { playDur, speed } = this.getSlotTrimBounds(s);
        const localT = this.effectTime - (Number(s.delay) || 0);
        if (localT >= -0.28 && localT <= Math.max(0.85, playDur + 0.15)) {
          const fx = this.effectsMap.get(s.fxId);
          const actionId = s.action || "auto";
          if (actionId === "auto" && fx?.mod?.act?.poses?.length) {
            const actPose = poseAt(fx.mod.act.poses, localT * speed);
            pose = {
              ...actPose,
              x: Math.max(-14, Math.min(24, actPose.x ?? 0)),
              y: Math.max(-14, Math.min(4, actPose.y ?? 0)),
            };
            animState = localT >= 0 && localT <= 0.42 ? "attack" : "idle";
          } else {
            const resolved = actionId === "auto" ? inferActionForEffect(fx) : actionId;
            const ev = evaluateActionPose(resolved, localT, playDur, { useBuiltinWeapon });
            pose = ev.pose;
            animState = ev.animState;
          }
          break;
        }
      }
    }

    return {
      pose: { ...pose, yaw },
      animState,
    };
  }

  renderToContext(ctx, opts = {}) {
    const {
      transparent = false,
      includeCharacters = true,
      showAnchors = false,
      selectedSlotId = null,
      hoverId = null,
      offsetX = 0,
      offsetY = 0,
      canvasW = STAGE_W,
      canvasH = STAGE_H,
    } = opts;

    ctx.save();
    ctx.imageSmoothingEnabled = false;

    if (transparent) {
      ctx.clearRect(0, 0, canvasW, canvasH);
    } else {
      ctx.fillStyle = "#0e1118";
      ctx.fillRect(0, 0, canvasW, canvasH);

      if (this.viewMode === "topdown") {
        ctx.strokeStyle = "rgba(130, 148, 185, 0.12)";
        ctx.lineWidth = 1;
        for (let gx = 0; gx <= STAGE_W; gx += 32) {
          ctx.beginPath();
          ctx.moveTo(gx + 0.5, 0);
          ctx.lineTo(gx + 0.5, STAGE_H);
          ctx.stroke();
        }
        for (let gy = 0; gy <= STAGE_H; gy += 32) {
          ctx.beginPath();
          ctx.moveTo(0, gy + 0.5);
          ctx.lineTo(STAGE_W, gy + 0.5);
          ctx.stroke();
        }
        ctx.strokeStyle = "rgba(56, 189, 248, 0.14)";
        ctx.beginPath();
        ctx.moveTo(STAGE_W / 2 + 0.5, 0);
        ctx.lineTo(STAGE_W / 2 + 0.5, STAGE_H);
        ctx.moveTo(0, STAGE_H / 2 + 0.5);
        ctx.lineTo(STAGE_W, STAGE_H / 2 + 0.5);
        ctx.stroke();
      } else {
        ctx.fillStyle = "#141925";
        ctx.fillRect(0, FLOOR_Y, STAGE_W, STAGE_H - FLOOR_Y);

        ctx.strokeStyle = "rgba(130, 148, 185, 0.28)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, FLOOR_Y + 0.5);
        ctx.lineTo(STAGE_W, FLOOR_Y + 0.5);
        ctx.stroke();

        ctx.fillStyle = "rgba(130, 148, 185, 0.14)";
        for (let gx = 40; gx < STAGE_W; gx += 40) {
          ctx.fillRect(gx, FLOOR_Y + 1, 1, 4);
        }
      }
    }

    const [sx, sy] = this.preview && !transparent ? [0, 0] : this.getShakeOffset();
    ctx.translate(offsetX + sx, offsetY + sy);

    const isPreviewRender = !!(this.preview && !transparent);
    const active = isPreviewRender ? [] : this.getActiveSlots();

    // 1. Back layer
    if (isPreviewRender) {
      this.preview.runner.drawPass(ctx, "back");
    } else {
      for (const s of active) {
        const r = this.runners.get(s.id);
        if (r) r.drawPass(ctx, "back");
      }
    }

    // 2. Articulated Hero Puppet & Spring Straw Dummy (Y-sorted in Top-Down mode)
    if (includeCharacters) {
      const { pose: heroPose, animState } = this.getHeroPose(transparent);
      const clock = isPreviewRender
        ? this.preview.elapsed
        : this.playing || this.elapsed > 0 || transparent
        ? this.effectTime
        : this.idleClock;
      const targetObj = isPreviewRender ? this.preview.target : this.enemyTarget;

      const drawHero = () => {
        if (!transparent) {
          ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
          ctx.fillRect(Math.round(this.heroPos.x + (heroPose.x || 0) - 10), Math.round(this.heroPos.y - 1), 20, 3);
        }
        drawRiggedHero(ctx, this.heroSkin, this.heroPos, heroPose, clock, {
          animState,
          isExport: transparent,
        });
      };

      const drawEnemy = () => {
        if (!transparent) {
          ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
          ctx.fillRect(Math.round(this.enemyPos.x - 11), Math.round(this.enemyPos.y - 1), 22, 3);
        }
        drawRiggedEnemy(ctx, this.enemySkin, this.enemyPos, targetObj, clock, {
          isExport: transparent,
        });
      };

      if (this.viewMode === "topdown" && this.enemyPos.y < this.heroPos.y) {
        drawEnemy();
        drawHero();
      } else {
        drawHero();
        drawEnemy();
      }
    }

    // 3. Front layer
    if (isPreviewRender) {
      this.preview.runner.drawPass(ctx, "front");
    } else {
      for (const s of active) {
        const r = this.runners.get(s.id);
        if (r) r.drawPass(ctx, "front");
      }
    }

    ctx.restore();

    // 4. Interactive anchors & selection outlines (hidden during non-destructive preview)
    if (showAnchors && !transparent && !isPreviewRender) {
      this.drawOverlays(ctx, active, selectedSlotId, hoverId);
    }
  }

  drawOverlays(ctx, activeSlots, selectedSlotId, hoverId) {
    ctx.save();
    for (const target of ["hero", "enemy"]) {
      const pos = target === "hero" ? this.heroPos : this.enemyPos;
      if (hoverId === target) {
        const w = target === "enemy" ? 42 : 30;
        const h = target === "enemy" ? 54 : 44;
        ctx.strokeStyle = target === "hero" ? "rgba(74, 222, 128, 0.78)" : "rgba(248, 113, 113, 0.78)";
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 2]);
        ctx.strokeRect(Math.round(pos.x - w / 2), Math.round(pos.y - h), w, h);
        ctx.setLineDash([]);
      }
    }

    for (const s of activeSlots) {
      const fx = this.effectsMap.get(s.fxId);
      const ax = Math.round(s.x);
      const ay = Math.round(s.y);
      const isHero = s.side === "hero";
      const isSelected = s.id === selectedSlotId || hoverId === s.id;
      const color = isHero ? "#38bdf8" : "#fb923c";

      ctx.strokeStyle = isSelected ? "#ffffff" : color;
      ctx.lineWidth = 1;

      ctx.beginPath();
      ctx.moveTo(ax - 7, ay + 0.5);
      ctx.lineTo(ax + 8, ay + 0.5);
      ctx.moveTo(ax + 0.5, ay - 7);
      ctx.lineTo(ax + 0.5, ay + 8);
      ctx.stroke();

      if (isSelected) {
        ctx.strokeStyle = "rgba(255,255,255,0.7)";
        ctx.strokeRect(ax - 4.5, ay - 4.5, 9, 9);
      }

      ctx.fillStyle = color;
      ctx.fillRect(ax - 1, ay - 1, 3, 3);

      const label = fx ? fx.name : s.fxId;
      ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
      const tw = ctx.measureText(label).width;
      const lx = Math.min(STAGE_W - tw - 10, Math.max(4, ax + 9));
      const ly = Math.max(12, ay - 7);
      ctx.fillStyle = isSelected ? "rgba(15, 23, 42, 0.94)" : "rgba(10, 14, 24, 0.8)";
      ctx.fillRect(lx - 3, ly - 9, tw + 6, 11);
      ctx.strokeStyle = isSelected ? "#ffffff" : color;
      ctx.strokeRect(lx - 3.5, ly - 9.5, tw + 7, 12);
      ctx.fillStyle = "#f1f5f9";
      ctx.fillText(label, lx, ly - 1);
    }
    ctx.restore();
  }
}
