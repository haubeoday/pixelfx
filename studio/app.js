// PixelFX Studio v2 main controller: Stage Zoom, Auto-Hide Overlays, Top-Down & Side-view,
// Keyframe Timeline integration, 3-direction Skin Editor, Recipe v2 I/O, and Export.

import { Target } from "../src/core/index.js";
import {
  STAGE_W,
  STAGE_H,
  FLOOR_Y,
  ComboEngine,
  createSlot,
  createFxEvent,
  loadAllEffects,
  buildIdleBreathPose,
  buildAttackPose,
} from "./renderer.js";
import {
  createSkinState,
  createDefaultSkinConfig,
  normalizeSkinConfig,
  rebuildSkinProcessed,
  drawRiggedHero,
  drawRiggedEnemy,
  getCharacterBounds,
} from "./skins.js";
import { EffectLibrary } from "./library.js";
import { TimelineUI } from "./timeline.js";
import { exportComboSheet } from "./exporter.js";
import { ACTION_PRESETS } from "./actions.js";
import {
  saveSkinConfig,
  loadSkinConfig,
  clearSkinConfig,
  savePrefs,
  loadPrefs,
  loadFavorites,
  saveFavorites,
} from "./storage.js";

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => el.classList.add("hidden"), 2600);
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Không đọc được file ảnh"));
    reader.readAsDataURL(file);
  });
}

async function init() {
  const heroSkin = createSkinState("hero");
  const enemySkin = createSkinState("enemy");

  const [savedHero, savedEnemy] = await Promise.all([loadSkinConfig("hero"), loadSkinConfig("enemy")]);
  if (savedHero) heroSkin.config = normalizeSkinConfig("hero", savedHero);
  if (savedEnemy) enemySkin.config = normalizeSkinConfig("enemy", savedEnemy);
  await Promise.all([rebuildSkinProcessed(heroSkin), rebuildSkinProcessed(enemySkin)]);

  const effectsList = await loadAllEffects();
  const effectsMap = new Map(effectsList.map((fx) => [fx.id, fx]));

  const engine = new ComboEngine(effectsMap, heroSkin, enemySkin);

  const prefs = loadPrefs();
  let userShowAnchors = prefs?.userShowAnchors ?? true;
  let stageFocusActive = true;
  let stageZoom = 100;

  if (prefs) {
    engine.loop = prefs.loop ?? true;
    engine.speed = prefs.speed ?? 1;
    engine.simulateHit = prefs.simulateHit ?? true;
    if (prefs.viewMode === "topdown" || prefs.viewMode === "side") {
      engine.viewMode = prefs.viewMode;
    }
  }

  $("chk-show-anchors").checked = userShowAnchors;
  $("chk-simulate-hit").checked = engine.simulateHit;
  $("chk-loop").checked = engine.loop;
  $("speed-slider").value = String(engine.speed);
  $("speed-readout").textContent = `${engine.speed.toFixed(2)}x`;

  const persistPrefs = () => {
    savePrefs({
      userShowAnchors,
      loop: engine.loop,
      speed: engine.speed,
      simulateHit: engine.simulateHit,
      viewMode: engine.viewMode,
    });
  };

  let selectedSlotId = null;
  let hoverTarget = null;
  let dragState = null;

  const stageCanvas = $("stage-canvas");
  const stageCtx = stageCanvas.getContext("2d");
  const stageViewport = $("stage-viewport");
  const stageCanvasWrap = $("stage-canvas-wrap");

  // ---- Stage Zoom Layout ----
  function updateStageSize() {
    const vw = Math.max(240, stageViewport.clientWidth - 14);
    const vh = Math.max(160, stageViewport.clientHeight - 14);
    const fitScale = Math.min(vw / STAGE_W, vh / STAGE_H);
    const z = stageZoom / 100;
    const w = Math.max(160, Math.round(STAGE_W * fitScale * z));
    const h = Math.max(90, Math.round(STAGE_H * fitScale * z));
    stageCanvasWrap.style.width = `${w}px`;
    stageCanvasWrap.style.height = `${h}px`;
  }

  new ResizeObserver(updateStageSize).observe(stageViewport);

  function setStageZoom(pct) {
    stageZoom = Math.max(50, Math.min(200, Math.round(pct)));
    $("stage-zoom-slider").value = String(stageZoom);
    $("stage-zoom-val").textContent = `${stageZoom}%`;
    updateStageSize();
  }

  $("stage-zoom-slider").addEventListener("input", (e) => setStageZoom(Number(e.target.value)));
  $("btn-zoom-reset").addEventListener("click", () => setStageZoom(100));
  stageViewport.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 10 : -10;
      setStageZoom(stageZoom + delta);
    },
    { passive: false }
  );

  // ---- Undo History Stack (Cmd+Z / Ctrl+Z) ----
  const historyStack = [];
  function updateUndoButton() {
    const btn = $("btn-undo");
    if (btn) btn.disabled = historyStack.length === 0;
  }
  function pushUndo() {
    historyStack.push({
      slots: engine.slots.map((s) => ({ ...s })),
      events: engine.events.map((e) => ({ ...e })),
      selectedType: timeline.selectedType,
      selectedId: timeline.selectedId,
    });
    if (historyStack.length > 40) historyStack.shift();
    updateUndoButton();
  }
  function undo() {
    const snap = historyStack.pop();
    updateUndoButton();
    if (!snap) return;
    exitStagePreview();
    engine.slots = snap.slots.map((s) => ({ ...s }));
    engine.events = snap.events.map((e) => ({ ...e }));
    timeline.selectedType = snap.selectedType;
    timeline.selectedId = snap.selectedId;
    selectedSlotId = snap.selectedType === "slot" ? snap.selectedId : null;
    engine.seek(engine.elapsed);
    timeline.render();
    syncPlaybackUI();
    showToast("Đã hoàn tác thao tác trước.");
  }
  $("btn-undo").addEventListener("click", undo);

  // ---- Stage Preview Mode (Single-click library card without editing Timeline) ----
  const selPreviewAction = $("sel-preview-action");
  for (const a of ACTION_PRESETS) {
    const opt = document.createElement("option");
    opt.value = a.id;
    opt.textContent = a.label;
    selPreviewAction.appendChild(opt);
  }
  selPreviewAction.addEventListener("change", () => {
    engine.previewAction = selPreviewAction.value;
    if (engine.preview) engine.startPreview(engine.preview.fxId);
  });

  function startStagePreview(fxId) {
    const fx = effectsMap.get(fxId);
    if (!fx) return;
    engine.playing = false;
    engine.startPreview(fxId);
    $("stage-preview-label").textContent = `Đang xem thử: ${fx.name}`;
    $("stage-preview-banner").classList.remove("hidden");
    syncPlaybackUI();
  }

  function exitStagePreview() {
    if (!engine.preview) return;
    engine.stopPreview();
    $("stage-preview-banner").classList.add("hidden");
    library.setSelectedFx(null);
  }

  $("btn-exit-preview").addEventListener("click", exitStagePreview);

  // ---- Sync Timeline & Playback UI ----
  function syncPlaybackUI() {
    const total = engine.getTotalDuration();
    $("time-readout").textContent = `${Math.min(engine.elapsed, total).toFixed(2)}s / ${total.toFixed(2)}s`;
    $("btn-play").textContent = engine.playing ? "Tạm dừng (Space)" : "Chạy Combo (Space)";
  }

  // ---- Slide-over Inspector Drawer ----
  let inspectorOpen = false;
  function setInspectorOpen(open) {
    inspectorOpen = !!open;
    $("inspector-drawer").classList.toggle("open", inspectorOpen);
    $("inspector-drawer").setAttribute("aria-hidden", inspectorOpen ? "false" : "true");
    $("btn-toggle-inspector").classList.toggle("active", inspectorOpen);
  }
  $("btn-toggle-inspector").addEventListener("click", () => setInspectorOpen(!inspectorOpen));
  $("btn-close-inspector").addEventListener("click", () => setInspectorOpen(false));
  setInspectorOpen(false);

  const timeline = new TimelineUI(
    {
      scroll: $("timeline-scroll"),
      ruler: $("timeline-ruler"),
      tracks: $("timeline-tracks"),
      playhead: $("timeline-playhead"),
      inspector: $("inspector-panel"),
      snapCheckbox: $("chk-snap"),
      zoomSlider: $("tl-zoom-slider"),
      zoomVal: $("tl-zoom-val"),
      btnZoomIn: $("btn-tl-zoom-in"),
      btnZoomOut: $("btn-tl-zoom-out"),
      btnZoomFit: $("btn-tl-zoom-fit"),
      btnTrimLeft: $("btn-tl-trim-left"),
      btnSplit: $("btn-tl-split"),
      btnTrimRight: $("btn-tl-trim-right"),
      btnToggleInspector: $("btn-toggle-inspector"),
    },
    engine,
    {
      onBeforeMutate: () => pushUndo(),
      onSelectSlot: (slotId) => {
        exitStagePreview();
        selectedSlotId = slotId;
        stageFocusActive = true;
      },
      onScrub: () => {
        exitStagePreview();
        syncPlaybackUI();
      },
      onChanged: () => {
        syncPlaybackUI();
      },
      onDropEffect: (side, fxId, delay = 0) => {
        exitStagePreview();
        assignEffectToSide(side, fxId, null, delay);
      },
      onOpenInspector: () => setInspectorOpen(true),
      onToast: (msg) => showToast(msg),
    }
  );

  function assignEffectToSide(side, fxId, customPos = null, delay = 0) {
    exitStagePreview();
    pushUndo();
    const pos = customPos ?? {
      x: side === "hero" ? Math.round(Math.min(STAGE_W - 30, engine.heroPos.x + 68)) : Math.round(Math.max(30, engine.enemyPos.x - 68)),
      y: Math.round((side === "hero" ? engine.heroPos.y : engine.enemyPos.y) - 18),
    };
    const slot = createSlot(side, fxId, {
      x: Math.round(pos.x),
      y: Math.round(pos.y),
      delay,
      flipX: side === "enemy",
    });
    engine.slots.push(slot);
    selectedSlotId = slot.id;
    stageFocusActive = true;
    engine.reset();
    engine.playing = true;
    timeline.selectSlot(slot.id);
    syncPlaybackUI();
    showToast(`Đã thêm "${effectsMap.get(fxId)?.name || fxId}" vào ${side === "hero" ? "Nhân vật (Trái)" : "Đối thủ (Phải)"}`);
  }

  const library = new EffectLibrary(
    {
      search: $("library-search"),
      categories: $("library-categories"),
      grid: $("library-grid"),
      count: $("library-count"),
      quickBar: $("library-quick-bar"),
      quickName: $("library-quick-name"),
      quickBtnHero: $("btn-quick-assign-hero"),
      quickBtnEnemy: $("btn-quick-assign-enemy"),
    },
    effectsList,
    loadFavorites(),
    {
      onPreview: (fxId) => startStagePreview(fxId),
      onAssign: (side, fxId) => assignEffectToSide(side, fxId),
      onFavoritesChange: (favSet) => saveFavorites(favSet),
    }
  );

  // ---- View Mode (Side-view vs Top-Down) & Facing Controls ----
  function syncViewModeUI() {
    $("btn-mode-side").classList.toggle("active", engine.viewMode === "side");
    $("btn-mode-topdown").classList.toggle("active", engine.viewMode === "topdown");
  }
  syncViewModeUI();

  function setViewMode(mode) {
    engine.viewMode = mode;
    if (mode === "side") {
      engine.heroPos.y = FLOOR_Y;
      engine.enemyPos.y = FLOOR_Y;
    } else {
      engine.heroPos.y = Math.round(STAGE_H * 0.55);
      engine.enemyPos.y = Math.round(STAGE_H * 0.55);
    }
    syncViewModeUI();
    persistPrefs();
  }

  $("btn-mode-side").addEventListener("click", () => setViewMode("side"));
  $("btn-mode-topdown").addEventListener("click", () => setViewMode("topdown"));

  function syncFacingUI() {
    const targetSide = $("sel-active-char").value;
    const facing = (targetSide === "hero" ? heroSkin : enemySkin).config.facing;
    for (const btn of document.querySelectorAll(".dir-btn")) {
      btn.classList.toggle("active", btn.dataset.dir === facing);
    }
  }
  syncFacingUI();

  async function setActiveCharacterFacing(dir) {
    const side = $("sel-active-char").value;
    const skin = side === "hero" ? heroSkin : enemySkin;
    skin.config.facing = dir;
    syncFacingUI();
    await saveSkinConfig(side, skin.config);
  }

  $("sel-active-char").addEventListener("change", syncFacingUI);
  for (const btn of document.querySelectorAll(".dir-btn")) {
    btn.addEventListener("click", () => setActiveCharacterFacing(btn.dataset.dir));
  }

  // ---- Auto-hide overlays when clicking outside Stage Canvas ----
  document.addEventListener("pointerdown", (e) => {
    const insideStage = e.target === stageCanvas || stageCanvas.contains(e.target);
    const insideTimelineInteractive =
      e.target.closest(".timeline-clip") ||
      e.target.closest(".timeline-track-head") ||
      e.target.closest(".tl-diamond") ||
      e.target.closest("#inspector-panel");
    const insideAnchorToggle = e.target.closest("#chk-show-anchors") || e.target.closest(".toggle-pill");

    if (insideStage || insideTimelineInteractive) {
      stageFocusActive = true;
    } else if (!insideAnchorToggle && !dragState) {
      stageFocusActive = false;
    }
  });

  // ---- Stage Mouse & Drop Interactions ----
  function clientToStage(e) {
    const rect = stageCanvas.getBoundingClientRect();
    const scaleX = rect.width / STAGE_W;
    const scaleY = rect.height / STAGE_H;
    return {
      x: Math.max(0, Math.min(STAGE_W, (e.clientX - rect.left) / (scaleX || 1))),
      y: Math.max(0, Math.min(STAGE_H, (e.clientY - rect.top) / (scaleY || 1))),
    };
  }

  function hitTestStage(pt) {
    const overlaysVisible = userShowAnchors && stageFocusActive;
    if (overlaysVisible) {
      const active = engine.getActiveSlots();
      for (let i = active.length - 1; i >= 0; i--) {
        const s = active[i];
        if (Math.hypot(pt.x - s.x, pt.y - s.y) <= 11) {
          return { kind: "slot", id: s.id, target: s };
        }
      }
    }

    for (const [kind, skin, pos] of [
      ["enemy", enemySkin, engine.enemyPos],
      ["hero", heroSkin, engine.heroPos],
    ]) {
      const b = getCharacterBounds(skin, pos);
      if (pt.x >= b.x0 - 8 && pt.x <= b.x1 + 8 && pt.y >= b.y0 - 8 && pt.y <= b.y1 + 8) {
        return { kind, id: kind, target: pos };
      }
    }
    return null;
  }

  stageCanvas.addEventListener("pointerdown", (e) => {
    stageFocusActive = true;
    const pt = clientToStage(e);
    const hit = hitTestStage(pt);
    if (!hit) {
      selectedSlotId = null;
      return;
    }
    stageCanvas.classList.add("dragging");
    if (hit.kind === "slot") {
      selectedSlotId = hit.id;
      timeline.selectSlot(hit.id);
    } else {
      $("sel-active-char").value = hit.kind;
      syncFacingUI();
    }
    dragState = {
      kind: hit.kind,
      id: hit.id,
      target: hit.target,
      offX: hit.target.x - pt.x,
      offY: hit.target.y - pt.y,
    };
  });

  window.addEventListener("pointermove", (e) => {
    if (dragState) {
      const pt = clientToStage(e);
      const nx = Math.round(Math.max(12, Math.min(STAGE_W - 12, pt.x + dragState.offX)));
      const ny = Math.round(Math.max(24, Math.min(STAGE_H - 8, pt.y + dragState.offY)));
      dragState.target.x = nx;
      dragState.target.y = ny;
      if (dragState.kind === "slot") {
        timeline.syncCoordsFromStage(dragState.id);
      }
      return;
    }

    if (e.target === stageCanvas) {
      const pt = clientToStage(e);
      const hit = hitTestStage(pt);
      hoverTarget = hit ? hit.id : null;
      stageCanvas.style.cursor = hit ? "grab" : "default";
    } else {
      hoverTarget = null;
    }
  });

  const endStageDrag = () => {
    if (!dragState) return;
    dragState = null;
    stageCanvas.classList.remove("dragging");
  };
  window.addEventListener("pointerup", endStageDrag);
  window.addEventListener("pointercancel", endStageDrag);

  // Drop effect directly onto Stage
  stageViewport.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "copy";
    stageViewport.classList.add("drag-over");
  });
  stageViewport.addEventListener("dragleave", () => stageViewport.classList.remove("drag-over"));
  stageViewport.addEventListener("drop", (e) => {
    e.preventDefault();
    stageViewport.classList.remove("drag-over");
    const fxId = e.dataTransfer.getData("text/pixelfx-id") || e.dataTransfer.getData("text/plain");
    if (!fxId || !effectsMap.has(fxId)) return;
    const pt = clientToStage(e);
    const side = pt.x < STAGE_W / 2 ? "hero" : "enemy";
    assignEffectToSide(side, fxId, pt, 0);
    showToast(`Đã thả "${effectsMap.get(fxId).name}" tại (${Math.round(pt.x)}, ${Math.round(pt.y)})`);
  });

  // ---- Playback & Quick Controls ----
  function togglePlay() {
    exitStagePreview();
    if (!engine.playing && engine.elapsed >= engine.getTotalDuration()) {
      engine.reset();
    }
    engine.playing = !engine.playing;
    syncPlaybackUI();
  }

  $("btn-play").addEventListener("click", togglePlay);
  $("btn-restart").addEventListener("click", () => {
    exitStagePreview();
    engine.reset();
    engine.playing = true;
    syncPlaybackUI();
  });

  $("chk-loop").addEventListener("change", (e) => {
    engine.loop = e.target.checked;
    persistPrefs();
  });

  $("speed-slider").addEventListener("input", (e) => {
    engine.speed = Number(e.target.value) || 1;
    $("speed-readout").textContent = `${engine.speed.toFixed(2)}x`;
    persistPrefs();
  });

  $("chk-show-anchors").addEventListener("change", (e) => {
    userShowAnchors = e.target.checked;
    if (userShowAnchors) stageFocusActive = true;
    persistPrefs();
  });

  $("chk-simulate-hit").addEventListener("change", (e) => {
    engine.simulateHit = e.target.checked;
    persistPrefs();
  });

  $("btn-quick-shake").addEventListener("click", () => {
    exitStagePreview();
    pushUndo();
    const ev = createFxEvent("shake", timeline.snapTime(engine.elapsed));
    engine.events.push(ev);
    timeline.selectEvent(ev.id);
    syncPlaybackUI();
    showToast(`Đã thêm Keyframe Rung màn hình tại ${ev.time.toFixed(2)}s`);
  });

  $("btn-quick-hitstop").addEventListener("click", () => {
    exitStagePreview();
    pushUndo();
    const ev = createFxEvent("hitstop", timeline.snapTime(engine.elapsed));
    engine.events.push(ev);
    timeline.selectEvent(ev.id);
    syncPlaybackUI();
    showToast(`Đã thêm Keyframe Khựng hình tại ${ev.time.toFixed(2)}s`);
  });

  $("btn-reset-pos").addEventListener("click", () => {
    const y = engine.viewMode === "topdown" ? Math.round(STAGE_H * 0.55) : FLOOR_Y;
    engine.heroPos.x = 205;
    engine.heroPos.y = y;
    engine.enemyPos.x = 435;
    engine.enemyPos.y = y;
    showToast("Đã căn lại vị trí Nhân vật và Kẻ địch.");
  });

  function deleteSelectedItem() {
    if (timeline.selectedType === "slot" && timeline.selectedId) {
      const target = engine.slots.find((s) => s.id === timeline.selectedId);
      if (!target) return false;
      pushUndo();
      const name = effectsMap.get(target.fxId)?.name || target.fxId;
      engine.slots = engine.slots.filter((s) => s.id !== timeline.selectedId);
      timeline.selectedType = null;
      timeline.selectedId = null;
      selectedSlotId = null;
      engine.seek(engine.elapsed);
      timeline.render();
      syncPlaybackUI();
      showToast(`Đã xóa "${name}" (Cmd+Z để hoàn tác)`);
      return true;
    }
    if (timeline.selectedType === "event" && timeline.selectedId) {
      const target = engine.events.find((x) => x.id === timeline.selectedId);
      if (!target) return false;
      pushUndo();
      engine.events = engine.events.filter((x) => x.id !== timeline.selectedId);
      timeline.selectedType = null;
      timeline.selectedId = null;
      engine.seek(engine.elapsed);
      timeline.render();
      syncPlaybackUI();
      showToast("Đã xóa Keyframe (Cmd+Z để hoàn tác)");
      return true;
    }
    return false;
  }

  // Unified conflict-free keyboard shortcuts
  window.addEventListener("keydown", (e) => {
    const active = document.activeElement;
    const tag = active?.tagName;
    const inputType = tag === "INPUT" ? (active.type || "text").toLowerCase() : "";
    const isTyping =
      (tag === "INPUT" && !["checkbox", "radio", "range", "button", "submit", "reset", "file", "color"].includes(inputType)) ||
      tag === "TEXTAREA" ||
      tag === "SELECT" ||
      active?.isContentEditable;
    if (isTyping) return;

    // Close modals, preview or inspector drawer on Esc
    if (e.code === "Escape") {
      if (!$("skin-modal").classList.contains("hidden")) {
        $("skin-modal").classList.add("hidden");
        return;
      }
      if (!$("export-modal").classList.contains("hidden")) {
        $("export-modal").classList.add("hidden");
        return;
      }
      if (engine.preview) {
        e.preventDefault();
        exitStagePreview();
        return;
      }
      if (inspectorOpen) {
        e.preventDefault();
        setInspectorOpen(false);
      }
      return;
    }

    if (!$("skin-modal").classList.contains("hidden") || !$("export-modal").classList.contains("hidden")) return;

    // Cmd+Z / Ctrl+Z Undo (check e.code as well as e.key for IME / layout safety)
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && (e.code === "KeyZ" || e.key?.toLowerCase() === "z")) {
      e.preventDefault();
      e.stopPropagation();
      undo();
      return;
    }

    // Ignore unmodified single-key shortcuts if any modifier is held
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    // Quick Cut shortcuts at Playhead: Trim Left ([ / Q), Split (C), Trim Right (] / E)
    if (e.code === "BracketLeft" || e.code === "KeyQ") {
      e.preventDefault();
      timeline.trimSelectedLeft();
      return;
    }
    if (e.code === "BracketRight" || e.code === "KeyE") {
      e.preventDefault();
      timeline.trimSelectedRight();
      return;
    }
    if (e.code === "KeyC") {
      e.preventDefault();
      timeline.splitSelectedAtPlayhead();
      return;
    }

    // Delete or Backspace (MacBook Delete key sends Backspace)
    if (e.key === "Delete" || e.key === "Backspace") {
      if (deleteSelectedItem()) {
        e.preventDefault();
      }
      return;
    }

    // ArrowLeft / ArrowRight -> Switch library categories (unless on a range slider)
    if (e.code === "ArrowLeft") {
      if (tag === "INPUT" && inputType === "range") return;
      e.preventDefault();
      library.stepCategory(-1);
      return;
    }
    if (e.code === "ArrowRight") {
      if (tag === "INPUT" && inputType === "range") return;
      e.preventDefault();
      library.stepCategory(1);
      return;
    }

    if (e.code === "Space") {
      e.preventDefault();
      togglePlay();
    } else if (e.code === "KeyH") {
      e.preventDefault();
      userShowAnchors = !userShowAnchors;
      if (userShowAnchors) stageFocusActive = true;
      $("chk-show-anchors").checked = userShowAnchors;
      persistPrefs();
    } else if (e.code === "KeyW") {
      setActiveCharacterFacing("up");
    } else if (e.code === "KeyS") {
      setActiveCharacterFacing("down");
    } else if (e.code === "KeyA") {
      setActiveCharacterFacing("left");
    } else if (e.code === "KeyD") {
      setActiveCharacterFacing("right");
    }
  }, true);

  // ---- Upgraded 3-Mode Skin Editor Modal ----
  let editingSide = null;
  let previewDir = "down";
  let skinPreviewTime = 0;
  let previewActionTime = -1;
  let previewTarget = new Target(0, 5);

  function syncPreviewDirButtons() {
    for (const b of document.querySelectorAll(".preview-dir-btn")) {
      b.classList.toggle("active", b.dataset.pdir === previewDir);
    }
  }

  function syncSkinModePanels(skin) {
    const cfg = skin.config;
    const m = cfg.mode || "default";
    for (const btn of document.querySelectorAll(".skin-mode-btn")) {
      btn.classList.toggle("active", btn.dataset.smode === m);
    }
    $("skin-panel-colors").classList.toggle("hidden", m === "full");
    $("skin-panel-parts").classList.toggle("hidden", m !== "parts");
    $("skin-panel-full").classList.toggle("hidden", m !== "full");
    $("skin-panel-chroma").classList.toggle("hidden", m === "default");
    $("hero-color-pickers").classList.toggle("hidden", cfg.side !== "hero");
    $("enemy-color-pickers").classList.toggle("hidden", cfg.side !== "enemy");
  }

  function updateSkinPreviewInfo(skin) {
    const cfg = skin.config;
    if (cfg.mode === "default") {
      $("skin-preview-info").textContent =
        cfg.side === "hero"
          ? "Hình nộm gốc có khớp cử động (đứng thở & ra chiêu)"
          : "Người rơm gốc có lò xo rung lắc & chớp sáng";
    } else if (cfg.mode === "parts") {
      const count = ["head", "torso", "weapon"].filter((k) => skin.processed.parts[k]).length;
      $("skin-preview-info").textContent = `Chế độ Dán bộ phận: đã gắn ${count}/3 khớp · Màu góc: ${skin.sampledHex}`;
    } else {
      const p = skin.processed;
      const customCount = [p.down, p.up, p.right].filter(Boolean).length;
      $("skin-preview-info").textContent = customCount
        ? `Chế độ Nguyên người: ${customCount}/3 hướng trên khung rig · Màu góc: ${skin.sampledHex}`
        : "Chưa nạp ảnh nguyên người (hãy tải ảnh PNG bên phải)";
    }
  }

  function openSkinModal(side) {
    editingSide = side;
    const skin = side === "hero" ? heroSkin : enemySkin;
    const cfg = skin.config;
    previewDir = cfg.facing || (side === "enemy" ? "left" : "right");
    previewActionTime = -1;
    previewTarget = new Target(0, 5);

    $("skin-modal-title").textContent = side === "hero" ? "Đổi Skin Nhân vật (Trái)" : "Đổi Skin Kẻ địch (Phải)";
    $("btn-preview-test-action").textContent =
      side === "hero" ? "Thử vung tay / Ra chiêu" : "Thử đánh Người rơm";

    // Direct colors
    $("skin-custom-colors-enabled").checked = !!cfg.customColorsEnabled;
    $("skin-color-skin").value = cfg.skinColor || "#f3c49d";
    $("skin-color-shirt").value = cfg.shirtColor || "#5f6f94";
    $("skin-color-pants").value = cfg.pantsColor || "#38334a";
    $("skin-color-straw").value = cfg.strawColor || "#d2aa55";

    // Mode A parts
    for (const partKey of ["head", "torso", "weapon"]) {
      const pc = cfg.parts[partKey];
      $(`part-file-${partKey}`).value = "";
      $(`part-scale-${partKey}`).value = Number(pc.scale || 1).toFixed(2);
      $(`part-ox-${partKey}`).value = Math.round(pc.ox || 0);
      $(`part-oy-${partKey}`).value = Math.round(pc.oy || 0);
    }

    // Mode B full body
    $("skin-frames").value = cfg.frames;
    $("skin-fps").value = cfg.fps;
    $("skin-foot-y").value = Math.round(cfg.footOffsetY || 0);
    $("skin-show-ghost").checked = !!cfg.showRigGhost;
    for (const id of ["skin-file-down", "skin-file-up", "skin-file-right", "skin-file-attack", "skin-file-hit"]) {
      $(id).value = "";
    }

    // Shared chroma + scale/flip
    $("skin-chroma-enabled").checked = cfg.chromaEnabled;
    for (const r of document.querySelectorAll('input[name="chroma-mode"]')) {
      r.checked = r.value === cfg.chromaMode;
    }
    $("skin-chroma-color").value = cfg.chromaColor || "#ff00ff";
    $("skin-chroma-tol").value = cfg.chromaTolerance;
    $("skin-tol-val").textContent = cfg.chromaTolerance;
    $("skin-scale").value = cfg.scale;
    $("skin-scale-val").textContent = `${Number(cfg.scale).toFixed(2)}x`;
    $("skin-flip-x").checked = !!cfg.flipX;

    syncSkinModePanels(skin);
    syncPreviewDirButtons();
    updateSkinPreviewInfo(skin);
    $("skin-modal").classList.remove("hidden");
  }

  for (const btn of document.querySelectorAll(".skin-mode-btn")) {
    btn.addEventListener("click", async () => {
      if (!editingSide) return;
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      skin.config.mode = btn.dataset.smode;
      syncSkinModePanels(skin);
      updateSkinPreviewInfo(skin);
      await saveSkinConfig(editingSide, skin.config);
    });
  }

  for (const b of document.querySelectorAll(".preview-dir-btn")) {
    b.addEventListener("click", () => {
      previewDir = b.dataset.pdir;
      syncPreviewDirButtons();
    });
  }

  $("btn-preview-test-action").addEventListener("click", () => {
    if (!editingSide) return;
    if (editingSide === "hero") {
      previewActionTime = -0.25;
    } else {
      previewTarget.hit({ push: 2.3, straw: 14, flash: 0.08, shiver: 0.22 });
    }
  });

  async function applySkinChange() {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    await rebuildSkinProcessed(skin);
    await saveSkinConfig(editingSide, skin.config);
    updateSkinPreviewInfo(skin);
  }

  $("btn-skin-hero").addEventListener("click", () => openSkinModal("hero"));
  $("btn-skin-enemy").addEventListener("click", () => openSkinModal("enemy"));
  $("btn-close-skin").addEventListener("click", () => $("skin-modal").classList.add("hidden"));
  $("btn-skin-done").addEventListener("click", () => {
    $("skin-modal").classList.add("hidden");
    showToast("Đã lưu skin & cấu hình hình nộm.");
  });

  // Direct color customization listeners
  $("skin-custom-colors-enabled").addEventListener("change", async (e) => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config.customColorsEnabled = e.target.checked;
    skin.puppetCache.clear();
    await saveSkinConfig(editingSide, skin.config);
  });
  for (const [id, prop] of [
    ["skin-color-skin", "skinColor"],
    ["skin-color-shirt", "shirtColor"],
    ["skin-color-pants", "pantsColor"],
    ["skin-color-straw", "strawColor"],
  ]) {
    $(id).addEventListener("input", async (e) => {
      if (!editingSide) return;
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      skin.config[prop] = e.target.value;
      skin.config.customColorsEnabled = true;
      $("skin-custom-colors-enabled").checked = true;
      skin.puppetCache.clear();
      await saveSkinConfig(editingSide, skin.config);
    });
  }

  // Mode A parts listeners
  for (const partKey of ["head", "torso", "weapon"]) {
    $(`part-file-${partKey}`).addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file || !editingSide) return;
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      skin.config.mode = "parts";
      skin.config.parts[partKey].dataUrl = await readFileAsDataUrl(file);
      syncSkinModePanels(skin);
      await applySkinChange();
    });
    $(`part-clear-${partKey}`).addEventListener("click", async () => {
      if (!editingSide) return;
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      skin.config.parts[partKey].dataUrl = null;
      $(`part-file-${partKey}`).value = "";
      await applySkinChange();
    });
    $(`part-scale-${partKey}`).addEventListener("input", async (e) => {
      if (!editingSide) return;
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      skin.config.parts[partKey].scale = Math.max(0.2, Math.min(3, Number(e.target.value) || 1));
      await saveSkinConfig(editingSide, skin.config);
    });
    $(`part-ox-${partKey}`).addEventListener("input", async (e) => {
      if (!editingSide) return;
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      skin.config.parts[partKey].ox = Number(e.target.value) || 0;
      await saveSkinConfig(editingSide, skin.config);
    });
    $(`part-oy-${partKey}`).addEventListener("input", async (e) => {
      if (!editingSide) return;
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      skin.config.parts[partKey].oy = Number(e.target.value) || 0;
      await saveSkinConfig(editingSide, skin.config);
    });
  }

  // Mode B full-body listeners
  for (const [inputId, field, clearBtnId, dirPreview] of [
    ["skin-file-down", "downDataUrl", "btn-clear-down", "down"],
    ["skin-file-up", "upDataUrl", "btn-clear-up", "up"],
    ["skin-file-right", "rightDataUrl", "btn-clear-right", "right"],
    ["skin-file-attack", "attackDataUrl", "btn-clear-attack", null],
    ["skin-file-hit", "hitDataUrl", "btn-clear-hit", null],
  ]) {
    $(inputId).addEventListener("change", async (e) => {
      const file = e.target.files?.[0];
      if (!file || !editingSide) return;
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      skin.config.mode = "full";
      skin.config[field] = await readFileAsDataUrl(file);
      syncSkinModePanels(skin);
      if (dirPreview) {
        previewDir = dirPreview;
        syncPreviewDirButtons();
      }
      await applySkinChange();
    });
    $(clearBtnId).addEventListener("click", async () => {
      if (!editingSide) return;
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      skin.config[field] = null;
      $(inputId).value = "";
      await applySkinChange();
    });
  }

  $("skin-frames").addEventListener("change", async (e) => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config.frames = Math.max(1, Math.min(64, Math.round(Number(e.target.value) || 1)));
    await applySkinChange();
  });
  $("skin-fps").addEventListener("change", async (e) => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config.fps = Math.max(1, Math.min(60, Math.round(Number(e.target.value) || 8)));
    await saveSkinConfig(editingSide, skin.config);
  });
  $("skin-foot-y").addEventListener("input", async (e) => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config.footOffsetY = Number(e.target.value) || 0;
    await saveSkinConfig(editingSide, skin.config);
  });
  $("skin-show-ghost").addEventListener("change", async (e) => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config.showRigGhost = e.target.checked;
    await saveSkinConfig(editingSide, skin.config);
  });

  // Shared chroma, scale, flip, reset
  $("skin-chroma-enabled").addEventListener("change", async (e) => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config.chromaEnabled = e.target.checked;
    await applySkinChange();
  });
  for (const r of document.querySelectorAll('input[name="chroma-mode"]')) {
    r.addEventListener("change", async () => {
      if (!editingSide || !r.checked) return;
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      skin.config.chromaMode = r.value;
      await applySkinChange();
    });
  }
  $("skin-chroma-color").addEventListener("input", async (e) => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config.chromaColor = e.target.value;
    skin.config.chromaMode = "custom";
    for (const r of document.querySelectorAll('input[name="chroma-mode"]')) {
      r.checked = r.value === "custom";
    }
    await applySkinChange();
  });
  $("skin-chroma-tol").addEventListener("input", async (e) => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config.chromaTolerance = Number(e.target.value) || 0;
    $("skin-tol-val").textContent = skin.config.chromaTolerance;
    await applySkinChange();
  });
  $("skin-scale").addEventListener("input", async (e) => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config.scale = Number(e.target.value) || 1;
    $("skin-scale-val").textContent = `${skin.config.scale.toFixed(2)}x`;
    await saveSkinConfig(editingSide, skin.config);
  });
  $("skin-flip-x").addEventListener("change", async (e) => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config.flipX = e.target.checked;
    await saveSkinConfig(editingSide, skin.config);
  });
  $("btn-skin-reset-all").addEventListener("click", async () => {
    if (!editingSide) return;
    const skin = editingSide === "hero" ? heroSkin : enemySkin;
    skin.config = createDefaultSkinConfig(editingSide);
    await clearSkinConfig(editingSide);
    await rebuildSkinProcessed(skin);
    openSkinModal(editingSide);
    syncFacingUI();
    showToast("Đã khôi phục về Hình nộm / Người rơm gốc.");
  });

  // ---- Export Modal ----
  function getSelectedExportLayout() {
    return document.querySelector('input[name="export-layout"]:checked')?.value || "grid";
  }

  function refreshExportSummary() {
    const fps = Math.max(6, Math.min(60, Number($("export-fps").value) || 24));
    const dur = engine.getTotalDuration();
    const count = Math.max(1, Math.ceil(dur * fps));
    const activeCount = engine.getActiveSlots().length;
    const layoutText = getSelectedExportLayout() === "strip" ? "1 hàng ngang" : "Dạng lưới tự động";
    $("export-summary").textContent = `Tổng thời lượng: ${dur.toFixed(2)}s · Dự kiến: ${count} khung hình ở ${fps} FPS · Đang bật ${activeCount} hiệu ứng · Kiểu: ${layoutText} (tự động cắt gọn không mất mép).`;
  }

  $("btn-open-export").addEventListener("click", () => {
    $("export-error").classList.add("hidden");
    $("export-progress-wrap").classList.add("hidden");
    refreshExportSummary();
    $("export-modal").classList.remove("hidden");
  });
  $("export-fps").addEventListener("input", refreshExportSummary);
  for (const r of document.querySelectorAll('input[name="export-layout"]')) {
    r.addEventListener("change", refreshExportSummary);
  }
  $("btn-close-export").addEventListener("click", () => $("export-modal").classList.add("hidden"));
  $("btn-cancel-export").addEventListener("click", () => $("export-modal").classList.add("hidden"));

  $("btn-start-export").addEventListener("click", async () => {
    const btn = $("btn-start-export");
    const errEl = $("export-error");
    const progWrap = $("export-progress-wrap");
    const progFill = $("export-progress-fill");
    const progText = $("export-progress-text");

    errEl.classList.add("hidden");
    progWrap.classList.remove("hidden");
    progFill.style.width = "0%";
    progText.textContent = "Đang kết xuất... 0%";
    btn.disabled = true;

    try {
      const mode = document.querySelector('input[name="export-mode"]:checked')?.value || "fx";
      const layout = getSelectedExportLayout();
      const info = await exportComboSheet(
        engine,
        {
          filename: $("export-filename").value,
          fps: Number($("export-fps").value) || 24,
          padding: Number($("export-padding").value) || 4,
          includeCharacters: mode === "all",
          layout,
        },
        (pct) => {
          progFill.style.width = `${pct}%`;
          progText.textContent = `Đang kết xuất... ${pct}%`;
        }
      );
      showToast(
        `Đã xuất ${info.frameCount} frame (${info.cols} cột × ${info.rows} hàng, ${info.sheetW}×${info.sheetH}px) thành PNG + JSON!`
      );
      $("export-modal").classList.add("hidden");
    } catch (err) {
      errEl.textContent = String(err?.message || err);
      errEl.classList.remove("hidden");
    } finally {
      btn.disabled = false;
    }
  });

  // ---- Recipe Save / Load (.json v2 + v1 compatible) ----
  $("btn-save-recipe").addEventListener("click", () => {
    const recipe = {
      app: "PixelFX Studio",
      version: 2,
      viewMode: engine.viewMode,
      heroPos: { ...engine.heroPos },
      enemyPos: { ...engine.enemyPos },
      heroFacing: heroSkin.config.facing,
      enemyFacing: enemySkin.config.facing,
      loop: engine.loop,
      speed: engine.speed,
      simulateHit: engine.simulateHit,
      snap: timeline.snapEnabled,
      events: engine.events.map((e) => ({ ...e })),
      slots: engine.slots.map((s) => ({ ...s })),
    };
    const blob = new Blob([JSON.stringify(recipe, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "cong_thuc_pixelfx.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Đã lưu công thức (.json).");
  });

  $("btn-load-recipe").addEventListener("click", () => $("recipe-file-input").click());
  $("recipe-file-input").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!Array.isArray(data.slots)) throw new Error("File công thức không hợp lệ.");

      if (data.viewMode === "topdown" || data.viewMode === "side") {
        engine.viewMode = data.viewMode;
        syncViewModeUI();
      }
      if (data.heroPos) Object.assign(engine.heroPos, data.heroPos);
      if (data.enemyPos) Object.assign(engine.enemyPos, data.enemyPos);
      if (data.heroFacing) {
        heroSkin.config.facing = data.heroFacing;
        await saveSkinConfig("hero", heroSkin.config);
      }
      if (data.enemyFacing) {
        enemySkin.config.facing = data.enemyFacing;
        await saveSkinConfig("enemy", enemySkin.config);
      }
      syncFacingUI();

      if (typeof data.loop === "boolean") {
        engine.loop = data.loop;
        $("chk-loop").checked = data.loop;
      }
      if (typeof data.speed === "number") {
        engine.speed = data.speed;
        $("speed-slider").value = String(data.speed);
        $("speed-readout").textContent = `${data.speed.toFixed(2)}x`;
      }
      if (typeof data.simulateHit === "boolean") {
        engine.simulateHit = data.simulateHit;
        $("chk-simulate-hit").checked = data.simulateHit;
      } else if (data.juice && typeof data.juice.simulateHit === "boolean") {
        engine.simulateHit = data.juice.simulateHit;
        $("chk-simulate-hit").checked = engine.simulateHit;
      }

      if (typeof data.snap === "boolean") {
        timeline.snapEnabled = data.snap;
        $("chk-snap").checked = data.snap;
      }

      if (Array.isArray(data.events)) {
        engine.events = data.events.map((ev) => createFxEvent(ev.type, ev.time, ev));
      } else if (data.juice) {
        engine.events = [];
        if (data.juice.shakeEnabled) engine.events.push(createFxEvent("shake", data.juice.shakeTime ?? 0.2));
        if (data.juice.hitstopEnabled) engine.events.push(createFxEvent("hitstop", data.juice.hitstopTime ?? 0.2));
      }

      engine.slots = data.slots
        .filter((s) => s.fxId && effectsMap.has(s.fxId))
        .map((s) =>
          createSlot(s.side === "enemy" ? "enemy" : "hero", s.fxId, {
            ...s,
            scaleX: s.scaleX ?? s.scale ?? 1,
            scaleY: s.scaleY ?? s.scale ?? 1,
            skewX: Number(s.skewX) || 0,
            skewY: Number(s.skewY) || 0,
            trimStart: Math.max(0, Number(s.trimStart) || 0),
            trimEnd: s.trimEnd === undefined ? null : s.trimEnd,
            action: s.action || "auto",
          })
        );

      selectedSlotId = null;
      engine.reset();
      engine.playing = true;
      timeline.render();
      syncPlaybackUI();
      showToast("Đã mở công thức combo thành công.");
    } catch (err) {
      showToast(`Lỗi mở công thức: ${err?.message || err}`);
    }
  });

  // Initial layout & render
  updateStageSize();
  timeline.render();
  syncPlaybackUI();

  // ---- Main render loop ----
  let lastTs = performance.now();
  function frameLoop(now) {
    const dt = Math.min(0.05, Math.max(0, (now - lastTs) / 1000));
    lastTs = now;
    engine.idleClock += dt;

    if (engine.preview) {
      engine.stepPreview(dt * engine.speed);
    } else if (engine.playing) {
      const scaledDt = dt * engine.speed;
      engine.step(scaledDt);
      const total = engine.getTotalDuration();
      if (engine.elapsed >= total) {
        if (engine.loop) {
          engine.reset();
        } else {
          engine.playing = false;
        }
      }
      timeline.updatePlayhead();
      syncPlaybackUI();
    }

    engine.renderToContext(stageCtx, {
      transparent: false,
      includeCharacters: true,
      showAnchors: userShowAnchors && stageFocusActive,
      selectedSlotId,
      hoverId: hoverTarget,
    });

    // Update live rigged preview inside Skin Modal
    if (editingSide && !$("skin-modal").classList.contains("hidden")) {
      skinPreviewTime += dt;
      const previewCanvas = $("skin-preview-canvas");
      const pctx = previewCanvas.getContext("2d");
      pctx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
      const skin = editingSide === "hero" ? heroSkin : enemySkin;
      const savedFacing = skin.config.facing;
      skin.config.facing = previewDir;

      const b = getCharacterBounds(skin, { x: 0, y: 0 });
      const fitScale = Math.min(2.8, 130 / Math.max(1, b.w, b.h));
      pctx.save();
      pctx.imageSmoothingEnabled = false;
      pctx.translate(previewCanvas.width / 2, previewCanvas.height - 22);
      pctx.scale(fitScale, fitScale);

      if (editingSide === "hero") {
        let p = buildIdleBreathPose(skinPreviewTime);
        let animState = "idle";
        if (previewActionTime >= -0.3) {
          previewActionTime += dt;
          p = buildAttackPose(previewActionTime, false);
          animState = previewActionTime >= 0 && previewActionTime <= 0.42 ? "attack" : "idle";
          if (previewActionTime > 0.85) previewActionTime = -1;
        }
        const yaw = engine.getFacingYaw(previewDir);
        drawRiggedHero(pctx, skin, { x: 0, y: 0 }, { ...p, yaw }, skinPreviewTime, { animState });
      } else {
        previewTarget.step(dt);
        drawRiggedEnemy(pctx, skin, { x: 0, y: 0 }, previewTarget, skinPreviewTime, {});
      }

      pctx.restore();
      skin.config.facing = savedFacing;
    }

    library.tick(dt);
    requestAnimationFrame(frameLoop);
  }
  requestAnimationFrame(frameLoop);
}

init().catch((err) => {
  console.error(err);
  alert(`Lỗi khởi chạy PixelFX Studio: ${err?.message || err}`);
});
