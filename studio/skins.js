// Authentic pixelfx Puppet (Hero) & Training Straw Dummy (Enemy) + 3-mode "Dán Skin lên Hình Nộm":
// Mode "default": Authentic articulated 3D->pixel puppet & spring-physics straw dummy
// Mode "parts":   Attach chroma-keyed Head / Torso / Weapon PNGs onto live rig joints + direct recoloring
// Mode "full":    Attach full-body PNG / Sprite Sheet onto the live Puppet / Dummy motion rig

import {
  posed,
  posedParts,
  skeleton,
  hex,
  red,
  green,
  blue,
  luma,
  rgb,
  mix,
} from "../src/core/index.js";

const PUPPET_W = 96;
const PUPPET_H = 96;
const PUPPET_OX = 48;
const PUPPET_OY = 84;

const DUMMY_W = 128;
const DUMMY_H = 88;
const DUMMY_OX = 64;
const DUMMY_OY = 78;

const PUPPET_INK = hex("#0e0c14");
const PUPPET_MARK = hex("#f53cd1");
const DUMMY_INK = hex("#0b0a1a");
const WHITE_PX = hex("#ffffff");

const SKIN_PARTS = new Set(["head", "face", "neck", "handN", "handF"]);
const SHIRT_PARTS = new Set(["chest", "waist", "upperN", "elbowN", "foreN", "upperF", "elbowF", "foreF"]);
const PANTS_PARTS = new Set(["pelvis", "thighN", "kneeN", "shinN", "footN", "thighF", "kneeF", "shinF", "footF"]);

export function createDefaultSkinConfig(side) {
  return {
    side,
    mode: "default", // "default" | "parts" | "full"
    facing: side === "enemy" ? "left" : "right",
    scale: 1,
    flipX: false,

    // Shared chroma-key settings
    chromaEnabled: true,
    chromaMode: "auto", // "auto" | "magenta" | "custom"
    chromaColor: "#ff00ff",
    chromaTolerance: 36,

    // Direct color customization for puppet / straw dummy
    customColorsEnabled: false,
    skinColor: "#f3c49d",
    shirtColor: "#5f6f94",
    pantsColor: "#38334a",
    strawColor: "#d2aa55",

    // Mode A: Attach PNG parts onto live rig joints
    parts: {
      head: { dataUrl: null, scale: 1, ox: 0, oy: 0 },
      torso: { dataUrl: null, scale: 1, ox: 0, oy: 0 },
      weapon: { dataUrl: null, scale: 1, ox: 0, oy: 0 },
    },

    // Mode B: Full-body skin riding on top of Puppet / Dummy motion rig
    downDataUrl: null,
    upDataUrl: null,
    rightDataUrl: null,
    attackDataUrl: null,
    hitDataUrl: null,
    frames: 1,
    fps: 8,
    showRigGhost: false,
    footOffsetY: 0,
  };
}

export function normalizeSkinConfig(side, saved) {
  const base = createDefaultSkinConfig(side);
  if (!saved) return base;
  const merged = { ...base, ...saved };
  merged.parts = {
    head: { ...base.parts.head, ...(saved.parts?.head || {}) },
    torso: { ...base.parts.torso, ...(saved.parts?.torso || {}) },
    weapon: { ...base.parts.weapon, ...(saved.parts?.weapon || {}) },
  };
  if (!merged.downDataUrl && saved.idleDataUrl) {
    merged.downDataUrl = saved.idleDataUrl;
  }
  delete merged.idleDataUrl;
  if (!["default", "parts", "full"].includes(merged.mode)) {
    const hasFull = !!(merged.downDataUrl || merged.upDataUrl || merged.rightDataUrl);
    merged.mode = hasFull ? "full" : "default";
  }
  if (!["down", "up", "left", "right"].includes(merged.facing)) {
    merged.facing = side === "enemy" ? "left" : "right";
  }
  return merged;
}

export function createSkinState(side) {
  return {
    config: createDefaultSkinConfig(side),
    processed: {
      parts: { head: null, torso: null, weapon: null },
      down: null,
      up: null,
      right: null,
      attack: null,
      hit: null,
    },
    sampledHex: "#ff00ff",
    puppetCache: new Map(),
    dummyBuf: new Uint32Array(DUMMY_W * DUMMY_H),
    dummyCanvas: null,
    dummyCtx: null,
    dummyImg: null,
  };
}

function parseHexColor(hexStr) {
  const clean = (hexStr || "#ff00ff").replace("#", "");
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  const v = parseInt(clean.slice(0, 6).padStart(6, "0"), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

function rgbToHex(r, g, b) {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, v | 0)).toString(16).padStart(2, "0"))
      .join("")
  );
}

function loadImage(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Không đọc được ảnh PNG"));
    img.src = dataUrl;
  });
}

export async function processImageDataUrl(dataUrl, opts) {
  if (!dataUrl) return null;
  const img = await loadImage(dataUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const sampledHex = rgbToHex(d[0], d[1], d[2]);

  if (opts.chromaEnabled) {
    let kr, kg, kb;
    if (opts.chromaMode === "auto") {
      kr = d[0];
      kg = d[1];
      kb = d[2];
    } else if (opts.chromaMode === "magenta") {
      kr = 255;
      kg = 0;
      kb = 255;
    } else {
      [kr, kg, kb] = parseHexColor(opts.chromaColor);
    }

    const tol = Math.max(0, Number(opts.chromaTolerance) || 0);
    const tolSq = tol * tol * 3;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      const dr = d[i] - kr;
      const dg = d[i + 1] - kg;
      const db = d[i + 2] - kb;
      const maxDiff = Math.max(Math.abs(dr), Math.abs(dg), Math.abs(db));
      if (maxDiff <= tol || dr * dr + dg * dg + db * db <= tolSq) {
        d[i + 3] = 0;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  return { canvas, width: w, height: h, sampledHex };
}

export async function rebuildSkinProcessed(skinState) {
  const cfg = skinState.config;
  const [head, torso, weapon, down, up, right, attack, hit] = await Promise.all([
    processImageDataUrl(cfg.parts.head?.dataUrl, cfg),
    processImageDataUrl(cfg.parts.torso?.dataUrl, cfg),
    processImageDataUrl(cfg.parts.weapon?.dataUrl, cfg),
    processImageDataUrl(cfg.downDataUrl, cfg),
    processImageDataUrl(cfg.upDataUrl, cfg),
    processImageDataUrl(cfg.rightDataUrl, cfg),
    processImageDataUrl(cfg.attackDataUrl, cfg),
    processImageDataUrl(cfg.hitDataUrl, cfg),
  ]);
  skinState.processed = {
    parts: { head, torso, weapon },
    down,
    up,
    right,
    attack,
    hit,
  };
  skinState.puppetCache.clear();
  const sample = head || torso || weapon || down || right || up;
  if (sample) skinState.sampledHex = sample.sampledHex;
  return skinState;
}

// ---- Authentic pixelfx Puppet renderer (with optional direct recoloring + caching) ----
function poseCacheKey(pose, cfg) {
  let s = "";
  for (const k of Object.keys(pose).sort()) {
    if (k === "x" || k === "y" || k === "ghost") continue;
    const v = pose[k];
    if (v === undefined) continue;
    s += k + (typeof v === "number" ? Math.round(v * 20) : v) + ",";
  }
  if (cfg.customColorsEnabled) {
    s += `|C:${cfg.skinColor},${cfg.shirtColor},${cfg.pantsColor}`;
  }
  return s;
}

function tintByLuminance(origColor, targetColor) {
  const L = luma(origColor);
  const k = 0.42 + L * 0.78;
  return rgb(
    Math.min(255, Math.round(red(targetColor) * k)),
    Math.min(255, Math.round(green(targetColor) * k)),
    Math.min(255, Math.round(blue(targetColor) * k))
  );
}

function getPuppetCanvas(pose, skinState) {
  const cfg = skinState.config;
  const key = poseCacheKey(pose, cfg);
  let cached = skinState.puppetCache.get(key);
  if (cached) return cached;

  if (skinState.puppetCache.size > 160) {
    skinState.puppetCache.clear();
  }

  const r = posed(pose);
  const buf = new Uint32Array(PUPPET_W * PUPPET_H);

  let partMap = null;
  let skinC = 0, shirtC = 0, pantsC = 0;
  if (cfg.customColorsEnabled) {
    partMap = new Map();
    skinC = hex(cfg.skinColor || "#f3c49d");
    shirtC = hex(cfg.shirtColor || "#5f6f94");
    pantsC = hex(cfg.pantsColor || "#38334a");
    const parts = posedParts(pose);
    parts.sort((a, b) => a.z - b.z);
    for (const pt of parts) {
      for (let i = 0; i < pt.n; i++) {
        partMap.set((pt.ys[i] + PUPPET_OY) * PUPPET_W + (pt.xs[i] + PUPPET_OX), pt.name);
      }
    }
  }

  for (let i = 0; i < r.n; i++) {
    const px = PUPPET_OX + r.xs[i];
    const py = PUPPET_OY + r.ys[i];
    if (px < 0 || py < 0 || px >= PUPPET_W || py >= PUPPET_H) continue;
    const idx = py * PUPPET_W + px;
    let c = r.color[i];
    if (partMap && c !== PUPPET_INK) {
      const partName = partMap.get(idx);
      if (SKIN_PARTS.has(partName)) c = tintByLuminance(c, skinC);
      else if (SHIRT_PARTS.has(partName)) c = tintByLuminance(c, shirtC);
      else if (PANTS_PARTS.has(partName)) c = tintByLuminance(c, pantsC);
    }
    buf[idx] = c;
  }

  const canvas = document.createElement("canvas");
  canvas.width = PUPPET_W;
  canvas.height = PUPPET_H;
  const ctx = canvas.getContext("2d");
  const img = new ImageData(new Uint8ClampedArray(buf.buffer), PUPPET_W, PUPPET_H);
  ctx.putImageData(img, 0, 0);
  skinState.puppetCache.set(key, canvas);
  return canvas;
}

function getDummyCanvas(target, skinState, flip) {
  if (!skinState.dummyCanvas) {
    skinState.dummyCanvas = document.createElement("canvas");
    skinState.dummyCanvas.width = DUMMY_W;
    skinState.dummyCanvas.height = DUMMY_H;
    skinState.dummyCtx = skinState.dummyCanvas.getContext("2d");
  }
  const buf = skinState.dummyBuf;
  buf.fill(0);
  target.draw(buf, DUMMY_W, DUMMY_H, DUMMY_OX, DUMMY_OY, flip);
  target.drawStraw(buf, DUMMY_W, DUMMY_H, DUMMY_OX, DUMMY_OY, flip);

  const cfg = skinState.config;
  if (cfg.customColorsEnabled && target.flashT <= 0) {
    const strawC = hex(cfg.strawColor || "#d2aa55");
    for (let i = 0; i < buf.length; i++) {
      const c = buf[i];
      if (!c || c === DUMMY_INK || c === WHITE_PX) continue;
      buf[i] = mix(c, tintByLuminance(c, strawC), 0.72);
    }
  }

  const img = new ImageData(new Uint8ClampedArray(buf.buffer), DUMMY_W, DUMMY_H);
  skinState.dummyCtx.putImageData(img, 0, 0);
  return skinState.dummyCanvas;
}

// Reusable scratch canvas for crisp white hit-flash silhouettes in Mode B
let flashScratch = null;
function getFlashScratch(w, h) {
  if (!flashScratch) flashScratch = document.createElement("canvas");
  if (flashScratch.width < w) flashScratch.width = w;
  if (flashScratch.height < h) flashScratch.height = h;
  return flashScratch;
}

export function resolveFullBodySheet(skinState, animState = "idle") {
  const cfg = skinState.config;
  const p = skinState.processed;
  const facing = cfg.facing || (cfg.side === "enemy" ? "left" : "right");
  let sheet = null;
  let frames = 1;
  let autoFlip = facing === "left";

  if (animState === "hit" && p.hit) {
    sheet = p.hit.canvas;
    frames = 1;
  } else if (animState === "attack" && p.attack) {
    sheet = p.attack.canvas;
    frames = 1;
  } else if (p.down || p.up || p.right) {
    if (facing === "up") {
      sheet = (p.up || p.down || p.right).canvas;
      autoFlip = false;
    } else if (facing === "down") {
      sheet = (p.down || p.right || p.up).canvas;
      autoFlip = false;
    } else if (facing === "right") {
      sheet = (p.right || p.down || p.up).canvas;
      autoFlip = false;
    } else {
      sheet = (p.right || p.down || p.up).canvas;
      autoFlip = true;
    }
    frames = Math.max(1, Math.round(cfg.frames || 1));
  }

  return { sheet, frames, flip: autoFlip !== !!cfg.flipX };
}

function drawPartSprite(ctx, proc, partCfg, anchorX, anchorY, angleRad) {
  if (!proc) return;
  const c = proc.canvas;
  const sc = Math.max(0.1, Number(partCfg.scale) || 1);
  const ox = Number(partCfg.ox) || 0;
  const oy = Number(partCfg.oy) || 0;

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(anchorX + ox, anchorY + oy);
  if (angleRad) ctx.rotate(angleRad);
  ctx.scale(sc, sc);
  ctx.drawImage(c, -Math.round(c.width / 2), -Math.round(c.height / 2));
  ctx.restore();
}

export function drawRiggedHero(ctx, skinState, pos, pose, time, opts = {}) {
  const cfg = skinState.config;
  const scale = Math.max(0.25, Number(cfg.scale) || 1);
  const flip = !!cfg.flipX;
  const rx = Math.round(pose.x ?? 0);
  const ry = Math.round(pose.y ?? 0);
  const cx = Math.round(pos.x);
  const by = Math.round(pos.y);

  const hasFullCustom = cfg.mode === "full" && !!(skinState.processed.down || skinState.processed.up || skinState.processed.right);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(cx, by);
  ctx.scale(scale, scale);

  // 1. Draw authentic articulated Puppet (default, parts, or ghost in full mode)
  if (!hasFullCustom || (cfg.showRigGhost && !opts.isExport)) {
    const puppetCanvas = getPuppetCanvas(pose, skinState);
    ctx.save();
    if (hasFullCustom) ctx.globalAlpha = 0.35;
    if (flip) ctx.scale(-1, 1);
    ctx.translate(rx, ry);
    ctx.drawImage(puppetCanvas, -PUPPET_OX, -PUPPET_OY);
    ctx.restore();
  }

  // 2. Mode A: Draw PNG parts attached directly to live skeleton joints
  if (cfg.mode === "parts") {
    const skel = skeleton(pose);
    const J = skel.joints;
    const leanRad = (pose.lean || 0) * 0.032;
    const headRad = (pose.hx || 0) * 0.25 + leanRad * 0.6;
    const armAng =
      pose.sa !== undefined
        ? pose.sa
        : Math.atan2(J.handN[1] - J.elbowN[1], J.handN[0] - J.elbowN[0]);

    ctx.save();
    if (flip) ctx.scale(-1, 1);
    ctx.translate(rx, ry);
    drawPartSprite(ctx, skinState.processed.parts.torso, cfg.parts.torso, J.chest[0], J.chest[1], leanRad);
    drawPartSprite(ctx, skinState.processed.parts.head, cfg.parts.head, J.head[0], J.head[1] - 1, headRad);
    drawPartSprite(ctx, skinState.processed.parts.weapon, cfg.parts.weapon, J.handN[0], J.handN[1], armAng);
    ctx.restore();
  }

  // 3. Mode B: Full-body skin riding on the Puppet's live rig motion (breathing, windup lean, lunge, recovery)
  if (hasFullCustom) {
    const { sheet, frames, flip: sheetFlip } = resolveFullBodySheet(skinState, opts.animState || "idle");
    if (sheet) {
      const fw = Math.max(1, Math.floor(sheet.width / frames));
      const fh = sheet.height;
      const fps = Math.max(1, Number(cfg.fps) || 8);
      const frameIdx = frames > 1 ? Math.floor(Math.max(0, time) * fps) % frames : 0;

      const skel = skeleton(pose);
      const breathBob = (skel.joints.pelvis[1] + 19.7) * 0.65;
      const leanRad = (pose.lean || 0) * 0.03;
      const dirSign = flip ? -1 : 1;

      ctx.save();
      ctx.translate(rx * dirSign, ry + breathBob + (Number(cfg.footOffsetY) || 0));
      if (leanRad) ctx.rotate(leanRad * dirSign);
      if (sheetFlip) ctx.scale(-1, 1);
      ctx.drawImage(sheet, frameIdx * fw, 0, fw, fh, -Math.round(fw / 2), -fh, fw, fh);
      ctx.restore();
    }
  }

  ctx.restore();
}

export function drawRiggedEnemy(ctx, skinState, pos, target, time, opts = {}) {
  const cfg = skinState.config;
  const scale = Math.max(0.25, Number(cfg.scale) || 1);
  const flip = !!cfg.flipX;
  const cx = Math.round(pos.x);
  const by = Math.round(pos.y);

  const hasFullCustom = cfg.mode === "full" && !!(skinState.processed.down || skinState.processed.up || skinState.processed.right);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(cx, by);
  ctx.scale(scale, scale);

  // 1. Draw authentic spring-physics Training Straw Dummy (default, parts, or ghost in full mode)
  if (!hasFullCustom || (cfg.showRigGhost && !opts.isExport)) {
    const dummyCanvas = getDummyCanvas(target, skinState, flip);
    ctx.save();
    if (hasFullCustom) ctx.globalAlpha = 0.35;
    ctx.drawImage(dummyCanvas, -DUMMY_OX, -DUMMY_OY);
    ctx.restore();
  }

  // 2. Mode A: Draw PNG parts attached to the swinging Straw Dummy
  if (cfg.mode === "parts") {
    const sv = target.shiver > 0 ? (Math.floor(target.clock * 30) & 1 ? 1 : -1) : 0;
    const tilt = target.theta * 0.85;
    const sign = flip ? -1 : 1;
    ctx.save();
    ctx.translate(sv, 0);
    ctx.rotate(tilt * sign);
    drawPartSprite(ctx, skinState.processed.parts.torso, cfg.parts.torso, 0, -25, 0);
    drawPartSprite(ctx, skinState.processed.parts.head, cfg.parts.head, 0, -43, 0);
    drawPartSprite(ctx, skinState.processed.parts.weapon, cfg.parts.weapon, 15 * sign, -29, 0);
    ctx.restore();
  }

  // 3. Mode B: Full-body enemy skin riding on the Straw Dummy's spring tilt, shiver & hit flash!
  if (hasFullCustom) {
    const animState = target.flashT > 0 || target.shiver > 0 ? "hit" : "idle";
    const { sheet, frames, flip: sheetFlip } = resolveFullBodySheet(skinState, animState);
    if (sheet) {
      const fw = Math.max(1, Math.floor(sheet.width / frames));
      const fh = sheet.height;
      const fps = Math.max(1, Number(cfg.fps) || 8);
      const frameIdx = frames > 1 ? Math.floor(Math.max(0, time) * fps) % frames : 0;
      const sv = target.shiver > 0 ? (Math.floor(target.clock * 30) & 1 ? 1.5 : -1.5) : 0;
      const tilt = target.theta * 0.85;

      ctx.save();
      ctx.translate(sv, Number(cfg.footOffsetY) || 0);
      if (tilt) ctx.rotate(tilt);
      if (sheetFlip) ctx.scale(-1, 1);

      if (target.flashT > 0) {
        const scratch = getFlashScratch(fw, fh);
        const sctx = scratch.getContext("2d");
        sctx.clearRect(0, 0, fw, fh);
        sctx.globalCompositeOperation = "source-over";
        sctx.imageSmoothingEnabled = false;
        sctx.drawImage(sheet, frameIdx * fw, 0, fw, fh, 0, 0, fw, fh);
        sctx.globalCompositeOperation = "source-in";
        sctx.fillStyle = "#ffffff";
        sctx.fillRect(0, 0, fw, fh);
        sctx.globalCompositeOperation = "source-over";
        ctx.drawImage(scratch, 0, 0, fw, fh, -Math.round(fw / 2), -fh, fw, fh);
      } else {
        ctx.drawImage(sheet, frameIdx * fw, 0, fw, fh, -Math.round(fw / 2), -fh, fw, fh);
      }
      ctx.restore();
    }
  }

  ctx.restore();
}

export function getCharacterBounds(skinState, pos) {
  const cfg = skinState.config;
  const sc = Math.max(0.25, Number(cfg.scale) || 1);
  if (cfg.mode === "full") {
    const { sheet, frames } = resolveFullBodySheet(skinState, "idle");
    if (sheet) {
      const fw = Math.max(1, Math.floor(sheet.width / frames));
      const fh = sheet.height;
      return {
        x0: pos.x - (fw * sc) / 2,
        y0: pos.y - fh * sc,
        x1: pos.x + (fw * sc) / 2,
        y1: pos.y,
        w: fw * sc,
        h: fh * sc,
      };
    }
  }
  const w = (cfg.side === "enemy" ? 38 : 28) * sc;
  const h = (cfg.side === "enemy" ? 52 : 42) * sc;
  return {
    x0: pos.x - w / 2,
    y0: pos.y - h,
    x1: pos.x + w / 2,
    y1: pos.y,
    w,
    h,
  };
}
