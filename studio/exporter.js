// Client-side Combo Sprite Sheet (PNG + Aseprite JSON) exporter with dynamic unclipped bounding box.

import { STAGE_W, STAGE_H, FLOOR_Y } from "./renderer.js";
import { getCharacterBounds } from "./skins.js";

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function canvasToBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("Không tạo được file PNG từ canvas."));
    }, "image/png");
  });
}

export async function exportComboSheet(engine, opts, onProgress = () => {}) {
  const fps = Math.max(6, Math.min(60, Number(opts.fps) || 24));
  const includeCharacters = !!opts.includeCharacters;
  const padding = Math.max(0, Number(opts.padding ?? 4));
  const baseName = (opts.filename || "combo_pixelfx").replace(/[^a-zA-Z0-9_-]+/g, "_") || "combo_pixelfx";

  const duration = engine.getTotalDuration();
  const frameCount = Math.max(1, Math.ceil(duration * fps));
  const dt = 1 / fps;

  const wasPlaying = engine.playing;
  const savedElapsed = engine.elapsed;
  engine.playing = true;
  engine.reset();

  // Compute virtual capture bounds covering stage + all rotated/scaled runner boxes so nothing clips
  let capX0 = 0;
  let capY0 = 0;
  let capX1 = STAGE_W;
  let capY1 = STAGE_H;

  for (const runner of engine.runners.values()) {
    const b = runner.getWorldBounds();
    capX0 = Math.min(capX0, b.x0 - 20);
    capY0 = Math.min(capY0, b.y0 - 20);
    capX1 = Math.max(capX1, b.x1 + 20);
    capY1 = Math.max(capY1, b.y1 + 20);
  }
  if (includeCharacters) {
    for (const [skin, pos] of [
      [engine.heroSkin, engine.heroPos],
      [engine.enemySkin, engine.enemyPos],
    ]) {
      const b = getCharacterBounds(skin, pos);
      capX0 = Math.min(capX0, Math.floor(b.x0) - 24);
      capY0 = Math.min(capY0, Math.floor(b.y0) - 16);
      capX1 = Math.max(capX1, Math.ceil(b.x1) + 24);
      capY1 = Math.max(capY1, Math.ceil(b.y1) + 16);
    }
  }

  const capW = Math.min(1920, Math.max(STAGE_W, capX1 - capX0));
  const capH = Math.min(1200, Math.max(STAGE_H, capY1 - capY0));
  const offsetX = -capX0;
  const offsetY = -capY0;

  const stageCanvas = document.createElement("canvas");
  stageCanvas.width = capW;
  stageCanvas.height = capH;
  const stageCtx = stageCanvas.getContext("2d", { willReadFrequently: true });

  const captured = [];
  let minX = capW;
  let minY = capH;
  let maxX = -1;
  let maxY = -1;

  for (let i = 0; i < frameCount; i++) {
    engine.renderToContext(stageCtx, {
      transparent: true,
      includeCharacters,
      showAnchors: false,
      offsetX,
      offsetY,
      canvasW: capW,
      canvasH: capH,
    });

    const imgData = stageCtx.getImageData(0, 0, capW, capH);
    const d = imgData.data;

    for (let y = 0; y < capH; y++) {
      const rowOffset = y * capW * 4;
      for (let x = 0; x < capW; x++) {
        if (d[rowOffset + x * 4 + 3] > 0) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }

    captured.push(imgData);
    engine.step(dt);
    if (i % 4 === 0 || i === frameCount - 1) {
      onProgress(Math.round(((i + 1) / frameCount) * 75));
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  engine.playing = wasPlaying;
  engine.seek(savedElapsed);

  if (maxX < minX || maxY < minY) {
    minX = Math.floor(capW / 2) - 16;
    maxX = minX + 31;
    minY = Math.floor(capH / 2) - 16;
    maxY = minY + 31;
  } else {
    minX = Math.max(0, minX - padding);
    minY = Math.max(0, minY - padding);
    maxX = Math.min(capW - 1, maxX + padding);
    maxY = Math.min(capH - 1, maxY + padding);
  }

  const fw = maxX - minX + 1;
  const fh = maxY - minY + 1;
  const sheetW = fw * frameCount;
  const sheetH = fh;

  if (sheetW > 16384) {
    throw new Error(
      `Sprite sheet quá rộng (${sheetW}px > 16384px). Hãy giảm FPS hoặc rút gọn độ trễ combo.`
    );
  }

  const sheetCanvas = document.createElement("canvas");
  sheetCanvas.width = sheetW;
  sheetCanvas.height = sheetH;
  const sheetCtx = sheetCanvas.getContext("2d");
  sheetCtx.imageSmoothingEnabled = false;

  const tmpCanvas = document.createElement("canvas");
  tmpCanvas.width = capW;
  tmpCanvas.height = capH;
  const tmpCtx = tmpCanvas.getContext("2d");

  const framesJson = {};
  const frameDurationMs = Math.round(1000 / fps);

  for (let i = 0; i < frameCount; i++) {
    tmpCtx.putImageData(captured[i], 0, 0);
    const destX = i * fw;
    sheetCtx.drawImage(tmpCanvas, minX, minY, fw, fh, destX, 0, fw, fh);

    const key = `${baseName}_${String(i).padStart(3, "0")}.png`;
    framesJson[key] = {
      frame: { x: destX, y: 0, w: fw, h: fh },
      rotated: false,
      trimmed: false,
      spriteSourceSize: { x: 0, y: 0, w: fw, h: fh },
      sourceSize: { w: fw, h: fh },
      duration: frameDurationMs,
    };
  }

  onProgress(90);

  const worldPivotX = includeCharacters ? engine.heroPos.x : (minX + maxX) / 2 - offsetX;
  const worldPivotY = engine.viewMode === "topdown" ? engine.heroPos.y : FLOOR_Y;
  const pivotX = Math.round(worldPivotX + offsetX - minX);
  const pivotY = Math.round(worldPivotY + offsetY - minY);

  const metadata = {
    frames: framesJson,
    meta: {
      app: "PixelFX Studio",
      version: "2.0",
      image: `${baseName}.png`,
      format: "RGBA8888",
      size: { w: sheetW, h: sheetH },
      scale: "1",
      pixelfx: {
        fps,
        frameCount,
        duration: Number(duration.toFixed(3)),
        frameSize: [fw, fh],
        pivot: [pivotX, pivotY],
        includeCharacters,
        viewMode: engine.viewMode,
        events: engine.events.map((e) => ({ type: e.type, time: e.time, duration: e.duration, amp: e.amp })),
      },
    },
  };

  const pngBlob = await canvasToBlob(sheetCanvas);
  const jsonBlob = new Blob([JSON.stringify(metadata, null, 2)], { type: "application/json" });

  triggerDownload(pngBlob, `${baseName}.png`);
  await new Promise((r) => setTimeout(r, 120));
  triggerDownload(jsonBlob, `${baseName}.json`);

  onProgress(100);
  return { frameCount, fw, fh, sheetW, sheetH, fps };
}
