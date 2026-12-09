// Interactive Keyframe Timeline + Clip & FX Event Inspector for PixelFX Studio.

import { PALETTE_PRESETS, createSlot, createFxEvent } from "./renderer.js";
import { ACTION_PRESETS } from "./actions.js";

const BASE_PX_PER_SEC = 120;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4.0;
const SNAP_STEP = 0.05;
const MIN_RAW = 0.05;

export class TimelineUI {
  constructor(elements, engine, callbacks) {
    this.elScroll = elements.scroll;
    this.elRuler = elements.ruler;
    this.elTracks = elements.tracks;
    this.elPlayhead = elements.playhead;
    this.elInspector = elements.inspector;
    this.elSnap = elements.snapCheckbox;

    this.elZoomSlider = elements.zoomSlider || null;
    this.elZoomVal = elements.zoomVal || null;
    this.elBtnZoomIn = elements.btnZoomIn || null;
    this.elBtnZoomOut = elements.btnZoomOut || null;
    this.elBtnZoomFit = elements.btnZoomFit || null;
    this.elBtnTrimLeft = elements.btnTrimLeft || null;
    this.elBtnSplit = elements.btnSplit || null;
    this.elBtnTrimRight = elements.btnTrimRight || null;
    this.elBtnInspector = elements.btnToggleInspector || null;

    this.engine = engine;
    this.cb = callbacks; // { onSelectSlot, onSelectEvent, onChanged, onDropEffect, onScrub, onBeforeMutate, onOpenInspector, onToast }

    this.selectedType = null; // "slot" | "event" | null
    this.selectedId = null;
    this.snapEnabled = true;
    this.zoom = 1;

    this.dragState = null;
    this.bindGlobalDrag();
    this.bindRulerScrub();
    this.bindDropZone();
    this.bindZoomAndToolbar();

    if (this.elSnap) {
      this.elSnap.checked = this.snapEnabled;
      this.elSnap.addEventListener("change", () => {
        this.snapEnabled = this.elSnap.checked;
        this.cb.onChanged?.();
      });
    }
    this.syncZoomUI();
    this.syncToolbarState();
  }

  getPxPerSec() {
    return BASE_PX_PER_SEC * this.zoom;
  }

  syncZoomUI() {
    const pct = Math.round(this.zoom * 100);
    if (this.elZoomSlider) this.elZoomSlider.value = String(pct);
    if (this.elZoomVal) this.elZoomVal.textContent = `${pct}%`;
  }

  syncToolbarState() {
    const hasSlot =
      this.selectedType === "slot" &&
      !!this.engine.slots.find((s) => s.id === this.selectedId && s.fxId);
    if (this.elBtnTrimLeft) this.elBtnTrimLeft.disabled = !hasSlot;
    if (this.elBtnSplit) this.elBtnSplit.disabled = !hasSlot;
    if (this.elBtnTrimRight) this.elBtnTrimRight.disabled = !hasSlot;
    if (this.elBtnInspector) {
      const hasAny =
        hasSlot ||
        (this.selectedType === "event" &&
          !!this.engine.events.find((e) => e.id === this.selectedId));
      this.elBtnInspector.classList.toggle("has-selection", hasAny);
    }
  }

  setZoom(nextZoom, anchorClientX = null) {
    const clamped = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(nextZoom) || 1));
    if (Math.abs(clamped - this.zoom) < 0.001) return;

    const oldPx = this.getPxPerSec();
    let anchorSec = this.engine.elapsed;
    let offsetInScroll = 0;

    if (this.elScroll) {
      const rect = this.elScroll.getBoundingClientRect();
      if (anchorClientX !== null) {
        offsetInScroll = Math.max(0, anchorClientX - rect.left - 185);
        anchorSec = Math.max(0, (this.elScroll.scrollLeft + offsetInScroll) / oldPx);
      } else {
        offsetInScroll = Math.max(0, Math.min(this.elScroll.clientWidth - 185, this.engine.elapsed * oldPx - this.elScroll.scrollLeft));
      }
    }

    this.zoom = clamped;
    this.syncZoomUI();
    this.render();

    if (this.elScroll) {
      const newPx = this.getPxPerSec();
      this.elScroll.scrollLeft = Math.max(0, anchorSec * newPx - offsetInScroll);
    }
  }

  fitToView() {
    const scrollW = this.elScroll?.clientWidth || 720;
    const availW = Math.max(240, scrollW - 185 - 24);
    const totalSec = Math.max(1.0, this.engine.getTotalDuration() + 0.3);
    const targetZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, availW / (totalSec * BASE_PX_PER_SEC)));
    this.zoom = Number(targetZoom.toFixed(2));
    this.syncZoomUI();
    this.render();
    if (this.elScroll) this.elScroll.scrollLeft = 0;
  }

  bindZoomAndToolbar() {
    if (this.elZoomSlider) {
      this.elZoomSlider.addEventListener("input", (e) => {
        this.setZoom((Number(e.target.value) || 100) / 100);
      });
    }
    if (this.elBtnZoomOut) {
      this.elBtnZoomOut.addEventListener("click", () => this.setZoom(this.zoom / 1.25));
    }
    if (this.elBtnZoomIn) {
      this.elBtnZoomIn.addEventListener("click", () => this.setZoom(this.zoom * 1.25));
    }
    if (this.elBtnZoomFit) {
      this.elBtnZoomFit.addEventListener("click", () => this.fitToView());
    }
    if (this.elScroll) {
      this.elScroll.addEventListener(
        "wheel",
        (e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const factor = Math.max(0.75, Math.min(1.33, Math.exp(-e.deltaY * 0.004)));
            this.setZoom(this.zoom * factor, e.clientX);
          }
        },
        { passive: false }
      );
    }
    if (this.elBtnTrimLeft) {
      this.elBtnTrimLeft.addEventListener("click", () => this.trimSelectedLeft());
    }
    if (this.elBtnSplit) {
      this.elBtnSplit.addEventListener("click", () => this.splitSelectedAtPlayhead());
    }
    if (this.elBtnTrimRight) {
      this.elBtnTrimRight.addEventListener("click", () => this.trimSelectedRight());
    }
  }

  getSelectedSlot() {
    if (this.selectedType !== "slot" || !this.selectedId) return null;
    return this.engine.slots.find((s) => s.id === this.selectedId && s.fxId) || null;
  }

  trimSelectedLeft() {
    const slot = this.getSelectedSlot();
    if (!slot) {
      this.cb.onToast?.("Hãy chọn 1 thanh hiệu ứng trên Timeline để cắt trái.");
      return false;
    }
    const { trimStart, trimEnd, playDur, speed } = this.engine.getSlotTrimBounds(slot);
    const clipStart = slot.delay;
    const clipEnd = clipStart + playDur;
    const t = this.engine.elapsed;
    const minPlay = MIN_RAW / speed;
    if (!(t > clipStart + 0.005 && t < clipEnd - minPlay + 0.001)) {
      this.cb.onToast?.("Hãy đặt Kim thời gian (vạch đỏ) nằm bên trong đoạn hiệu ứng muốn cắt trái.");
      return false;
    }
    this.cb.onBeforeMutate?.();
    const cutRaw = Math.max(trimStart + 0.01, Math.min(trimEnd - MIN_RAW, trimStart + (t - clipStart) * speed));
    slot.trimStart = Number(cutRaw.toFixed(2));
    slot.delay = Number(t.toFixed(2));
    this.engine.seek(this.engine.elapsed);
    this.render();
    this.cb.onChanged?.();
    this.cb.onToast?.("Đã cắt bỏ phần đầu bên trái kim thời gian (Cmd+Z để hoàn tác).");
    return true;
  }

  trimSelectedRight() {
    const slot = this.getSelectedSlot();
    if (!slot) {
      this.cb.onToast?.("Hãy chọn 1 thanh hiệu ứng trên Timeline để cắt phải.");
      return false;
    }
    const { trimStart, trimEnd, playDur, speed } = this.engine.getSlotTrimBounds(slot);
    const clipStart = slot.delay;
    const clipEnd = clipStart + playDur;
    const t = this.engine.elapsed;
    const minPlay = MIN_RAW / speed;
    if (!(t > clipStart + minPlay - 0.001 && t < clipEnd - 0.005)) {
      this.cb.onToast?.("Hãy đặt Kim thời gian (vạch đỏ) nằm bên trong đoạn hiệu ứng muốn cắt phải.");
      return false;
    }
    this.cb.onBeforeMutate?.();
    const cutRaw = Math.max(trimStart + MIN_RAW, Math.min(trimEnd - 0.01, trimStart + (t - clipStart) * speed));
    slot.trimEnd = Number(cutRaw.toFixed(2));
    this.engine.seek(this.engine.elapsed);
    this.render();
    this.cb.onChanged?.();
    this.cb.onToast?.("Đã cắt bỏ phần đuôi bên phải kim thời gian (Cmd+Z để hoàn tác).");
    return true;
  }

  splitSelectedAtPlayhead() {
    const slot = this.getSelectedSlot();
    if (!slot) {
      this.cb.onToast?.("Hãy chọn 1 thanh hiệu ứng trên Timeline để cắt đôi.");
      return false;
    }
    const { trimStart, trimEnd, playDur, speed } = this.engine.getSlotTrimBounds(slot);
    const clipStart = slot.delay;
    const clipEnd = clipStart + playDur;
    const t = this.engine.elapsed;
    const minPlay = MIN_RAW / speed;
    if (!(t >= clipStart + minPlay - 0.001 && t <= clipEnd - minPlay + 0.001)) {
      this.cb.onToast?.("Hãy đặt Kim thời gian (vạch đỏ) cắt ngang phần giữa thanh hiệu ứng để chẻ đôi.");
      return false;
    }
    this.cb.onBeforeMutate?.();
    const cutRaw = Number(
      Math.max(trimStart + MIN_RAW, Math.min(trimEnd - MIN_RAW, trimStart + (t - clipStart) * speed)).toFixed(2)
    );
    const idx = this.engine.slots.findIndex((s) => s.id === slot.id);
    slot.trimEnd = cutRaw;
    const rightSlot = createSlot(slot.side, slot.fxId, {
      ...slot,
      id: undefined,
      delay: Number(t.toFixed(2)),
      trimStart: cutRaw,
      trimEnd,
    });
    this.engine.slots.splice(idx + 1, 0, rightSlot);
    this.selectedType = "slot";
    this.selectedId = rightSlot.id;
    this.engine.seek(this.engine.elapsed);
    this.cb.onSelectSlot?.(rightSlot.id);
    this.render();
    this.cb.onChanged?.();
    this.cb.onToast?.("Đã chẻ đôi hiệu ứng tại kim thời gian (Cmd+Z để hoàn tác).");
    return true;
  }

  getRulerSteps(pxPerSec) {
    const candidates = [0.1, 0.2, 0.5, 1, 2, 5, 10];
    let labelStep = 10;
    for (const c of candidates) {
      if (c * pxPerSec >= 56) {
        labelStep = c;
        break;
      }
    }
    let minorStep = labelStep;
    if ((labelStep / 5) * pxPerSec >= 12 && (labelStep === 0.5 || labelStep === 1 || labelStep === 5 || labelStep === 10)) {
      minorStep = labelStep / 5;
    } else if ((labelStep / 2) * pxPerSec >= 12) {
      minorStep = labelStep / 2;
    }
    return { labelStep, minorStep };
  }

  snapTime(t) {
    const val = Math.max(0, t);
    if (!this.snapEnabled) return Number(val.toFixed(2));
    return Number((Math.round(val / SNAP_STEP) * SNAP_STEP).toFixed(2));
  }

  getTimelineDuration() {
    return Math.max(4.0, Math.ceil((this.engine.getTotalDuration() + 0.6) * 2) / 2);
  }

  selectSlot(id) {
    this.selectedType = id ? "slot" : null;
    this.selectedId = id;
    this.render();
  }

  selectEvent(id) {
    this.selectedType = id ? "event" : null;
    this.selectedId = id;
    this.render();
  }

  bindRulerScrub() {
    const scrubFromEvent = (e) => {
      const rect = this.elRuler.getBoundingClientRect();
      const x = Math.max(0, e.clientX - rect.left);
      const pxPerSec = this.getPxPerSec();
      const t = Math.max(0, Math.min(this.getTimelineDuration(), x / pxPerSec));
      this.engine.playing = false;
      this.engine.seek(t);
      this.updatePlayhead();
      this.cb.onScrub?.();
    };

    this.elRuler.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      this.dragState = { kind: "scrub" };
      scrubFromEvent(e);
    });
  }

  bindDropZone() {
    const allow = (e) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
      this.elTracks.classList.add("drag-over");
    };
    this.elTracks.addEventListener("dragover", allow);
    this.elTracks.addEventListener("dragleave", () => this.elTracks.classList.remove("drag-over"));
    this.elTracks.addEventListener("drop", (e) => {
      e.preventDefault();
      this.elTracks.classList.remove("drag-over");
      const fxId = e.dataTransfer.getData("text/pixelfx-id") || e.dataTransfer.getData("text/plain");
      if (!fxId) return;
      const laneRect = this.elRuler.getBoundingClientRect();
      const rawT = (e.clientX - laneRect.left) / this.getPxPerSec();
      const delay = rawT >= 0 ? this.snapTime(rawT) : 0;
      this.cb.onDropEffect?.("hero", fxId, delay);
    });
  }

  bindGlobalDrag() {
    window.addEventListener("pointermove", (e) => {
      if (!this.dragState) return;
      const pxPerSec = this.getPxPerSec();
      if (this.dragState.kind === "scrub") {
        const rect = this.elRuler.getBoundingClientRect();
        const x = Math.max(0, e.clientX - rect.left);
        const t = Math.max(0, Math.min(this.getTimelineDuration(), x / pxPerSec));
        this.engine.playing = false;
        this.engine.seek(t);
        this.updatePlayhead();
        this.cb.onScrub?.();
        return;
      }

      const dx = e.clientX - this.dragState.startX;
      if (!this.dragState.moved) {
        if (Math.abs(dx) < 3) return;
        this.dragState.moved = true;
        this.cb.onBeforeMutate?.();
      }
      const dt = dx / pxPerSec;
      const nextT = this.snapTime(this.dragState.origTime + dt);

      if (this.dragState.kind === "clip") {
        const slot = this.engine.slots.find((s) => s.id === this.dragState.id);
        if (!slot) return;
        slot.delay = nextT;
        this.dragState.el.style.left = `${slot.delay * pxPerSec}px`;
        if (this.dragState.ghostEl) {
          const { speed } = this.engine.getSlotTrimBounds(slot);
          this.dragState.ghostEl.style.left = `${Math.max(0, (slot.delay - (slot.trimStart || 0) / speed) * pxPerSec)}px`;
        }
        const delayInp = this.elInspector.querySelector('[data-insp="delay"]');
        if (delayInp) delayInp.value = slot.delay.toFixed(2);
        this.engine.seek(this.engine.elapsed);
        this.cb.onScrub?.();
      } else if (this.dragState.kind === "trim-left") {
        const slot = this.engine.slots.find((s) => s.id === this.dragState.id);
        if (!slot) return;
        const { origDelay, origTrimStart, origTrimEnd, speed } = this.dragState;
        const minDelay = Math.max(0, origDelay - origTrimStart / speed);
        const maxDelay = origDelay + (origTrimEnd - origTrimStart - 0.05) / speed;
        const desiredDelay = Math.max(minDelay, Math.min(maxDelay, this.snapTime(origDelay + dt)));
        const deltaRaw = (desiredDelay - origDelay) * speed;
        const newTrimStart = Math.max(0, Math.min(origTrimEnd - 0.05, origTrimStart + deltaRaw));
        slot.trimStart = Number(newTrimStart.toFixed(2));
        slot.delay = Math.max(0, Number((origDelay + (slot.trimStart - origTrimStart) / speed).toFixed(2)));
        const newWidth = Math.max(18, ((origTrimEnd - slot.trimStart) / speed) * pxPerSec);
        this.dragState.el.style.left = `${slot.delay * pxPerSec}px`;
        this.dragState.el.style.width = `${newWidth}px`;
        if (this.dragState.ghostEl) {
          this.dragState.ghostEl.style.left = `${Math.max(0, (slot.delay - slot.trimStart / speed) * pxPerSec)}px`;
        }
        const delayInp = this.elInspector.querySelector('[data-insp="delay"]');
        const tsInp = this.elInspector.querySelector('[data-insp="trimStart"]');
        if (delayInp) delayInp.value = slot.delay.toFixed(2);
        if (tsInp) tsInp.value = slot.trimStart.toFixed(2);
        this.engine.seek(this.engine.elapsed);
        this.cb.onScrub?.();
      } else if (this.dragState.kind === "trim-right") {
        const slot = this.engine.slots.find((s) => s.id === this.dragState.id);
        if (!slot) return;
        const { origTrimStart, origTrimEnd, rawDur, speed } = this.dragState;
        const origPlayDur = (origTrimEnd - origTrimStart) / speed;
        const desiredPlayDur = Math.max(0.05 / speed, this.snapTime(origPlayDur + dt));
        const newTrimEnd = Math.max(origTrimStart + 0.05, Math.min(rawDur, origTrimStart + desiredPlayDur * speed));
        slot.trimEnd = Number(newTrimEnd.toFixed(2));
        const newWidth = Math.max(18, ((slot.trimEnd - origTrimStart) / speed) * pxPerSec);
        this.dragState.el.style.width = `${newWidth}px`;
        const teInp = this.elInspector.querySelector('[data-insp="trimEnd"]');
        if (teInp) teInp.value = slot.trimEnd.toFixed(2);
        this.engine.seek(this.engine.elapsed);
        this.cb.onScrub?.();
      } else if (this.dragState.kind === "event") {
        const ev = this.engine.events.find((x) => x.id === this.dragState.id);
        if (!ev) return;
        ev.time = nextT;
        this.dragState.el.style.left = `${ev.time * pxPerSec}px`;
        const timeInp = this.elInspector.querySelector('[data-insp="ev-time"]');
        if (timeInp) timeInp.value = ev.time.toFixed(2);
        this.engine.seek(this.engine.elapsed);
        this.cb.onScrub?.();
      }
    });

    const stop = () => {
      if (!this.dragState) return;
      const wasMoved = !!this.dragState.moved;
      const kind = this.dragState.kind;
      this.dragState = null;
      if (wasMoved && (kind === "clip" || kind === "trim-left" || kind === "trim-right" || kind === "event")) {
        this.render();
        this.cb.onChanged?.();
      }
    };
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  updatePlayhead() {
    const x = Math.max(0, this.engine.elapsed * this.getPxPerSec());
    this.elPlayhead.style.transform = `translateX(${x}px)`;
  }

  syncCoordsFromStage(slotId) {
    if (this.selectedType !== "slot" || this.selectedId !== slotId) return;
    const slot = this.engine.slots.find((s) => s.id === slotId);
    if (!slot) return;
    const ix = this.elInspector.querySelector('[data-insp="x"]');
    const iy = this.elInspector.querySelector('[data-insp="y"]');
    if (ix) ix.value = Math.round(slot.x);
    if (iy) iy.value = Math.round(slot.y);
  }

  render() {
    const totalSec = this.getTimelineDuration();
    const pxPerSec = this.getPxPerSec();
    const minScrollLane = Math.max(480, (this.elScroll?.clientWidth || 600) - 185);
    const laneWidth = Math.max(minScrollLane, Math.ceil(totalSec * pxPerSec));

    // 1. Dynamic Ruler ticks scaled by current Timeline Zoom
    this.elRuler.style.width = `${laneWidth}px`;
    this.elRuler.innerHTML = "";
    const { labelStep, minorStep } = this.getRulerSteps(pxPerSec);
    const stepsCount = Math.ceil(totalSec / minorStep);
    for (let i = 0; i <= stepsCount; i++) {
      const t = Number((i * minorStep).toFixed(4));
      if (t > totalSec + 1e-6) break;
      const px = Math.round(t * pxPerSec);
      const isMajor = Math.abs(t / labelStep - Math.round(t / labelStep)) < 1e-3;
      const tick = document.createElement("div");
      tick.className = "ruler-tick " + (isMajor ? "major" : "minor");
      tick.style.left = `${px}px`;
      if (isMajor) {
        const lbl = document.createElement("span");
        lbl.textContent = labelStep < 1 ? `${t.toFixed(1)}s` : `${Math.round(t)}s`;
        tick.appendChild(lbl);
      }
      this.elRuler.appendChild(tick);
    }

    // 2. Tracks
    this.elTracks.innerHTML = "";

    // Track 0: FX Events (Shake & Hit-stop)
    this.elTracks.appendChild(this.buildEventsTrack(laneWidth));

    // Effect tracks
    for (const slot of this.engine.slots) {
      if (!slot.fxId) continue;
      this.elTracks.appendChild(this.buildClipTrack(slot, laneWidth));
    }

    // Drop helper footer row
    const dropHint = document.createElement("div");
    dropHint.className = "tl-drop-row";
    dropHint.innerHTML = `
      <div class="tl-head tl-drop-head">
        <span>+ Kéo thả hiệu ứng vào đây hoặc bấm nút:</span>
      </div>
      <div class="tl-lane tl-drop-lane" style="width:${laneWidth}px">
        <span class="tl-drop-msg">Thả hiệu ứng bất kỳ từ Kho Hiệu Ứng vào dòng thời gian để thêm Track mới</span>
      </div>
    `;
    this.elTracks.appendChild(dropHint);

    this.updatePlayhead();
    this.renderInspector();
    this.syncToolbarState();
  }

  buildEventsTrack(laneWidth) {
    const row = document.createElement("div");
    row.className = "tl-row tl-events-row";

    const head = document.createElement("div");
    head.className = "tl-head";
    head.innerHTML = `
      <div class="tl-head-title">
        <span class="tl-badge evt">FX</span>
        <span class="tl-name">Sự kiện / Cảm giác đánh</span>
      </div>
      <div class="tl-head-actions">
        <button type="button" class="icon-btn evt-shake" title="Thêm Keyframe Rung màn hình">+ Rung</button>
        <button type="button" class="icon-btn evt-hitstop" title="Thêm Keyframe Khựng hình">+ Khựng</button>
      </div>
    `;
    head.querySelector(".evt-shake").addEventListener("click", () => {
      const ev = createFxEvent("shake", this.snapTime(this.engine.elapsed));
      this.engine.events.push(ev);
      this.selectedType = "event";
      this.selectedId = ev.id;
      this.render();
      this.cb.onChanged?.();
    });
    head.querySelector(".evt-hitstop").addEventListener("click", () => {
      const ev = createFxEvent("hitstop", this.snapTime(this.engine.elapsed));
      this.engine.events.push(ev);
      this.selectedType = "event";
      this.selectedId = ev.id;
      this.render();
      this.cb.onChanged?.();
    });

    const lane = document.createElement("div");
    lane.className = "tl-lane";
    lane.style.width = `${laneWidth}px`;

    const pxPerSec = this.getPxPerSec();
    for (const ev of this.engine.events) {
      const diamond = document.createElement("div");
      diamond.className = `tl-diamond ${ev.type}` + (this.selectedType === "event" && this.selectedId === ev.id ? " selected" : "");
      diamond.style.left = `${ev.time * pxPerSec}px`;
      diamond.title = `${ev.type === "shake" ? "Rung màn hình" : "Khựng hình"} tại ${ev.time.toFixed(2)}s (kéo trái/phải để dời mốc · nhấp đúp mở thông số)`;

      const shape = document.createElement("span");
      shape.className = "diamond-glyph";
      const tag = document.createElement("span");
      tag.className = "diamond-lbl";
      tag.textContent = ev.type === "shake" ? "Rung" : "Khựng";
      diamond.append(shape, tag);

      diamond.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        e.preventDefault();
        this.selectedType = "event";
        this.selectedId = ev.id;
        this.dragState = {
          kind: "event",
          moved: false,
          id: ev.id,
          startX: e.clientX,
          origTime: ev.time,
          el: diamond,
        };
        this.renderInspector();
        this.syncToolbarState();
        for (const el of this.elTracks.querySelectorAll(".tl-diamond, .tl-clip")) el.classList.remove("selected");
        diamond.classList.add("selected");
      });
      diamond.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        this.selectedType = "event";
        this.selectedId = ev.id;
        this.renderInspector();
        this.syncToolbarState();
        this.cb.onOpenInspector?.();
      });

      lane.appendChild(diamond);
    }

    row.append(head, lane);
    return row;
  }

  buildClipTrack(slot, laneWidth) {
    const fx = this.engine.effectsMap.get(slot.fxId);
    const { rawDur, trimStart, trimEnd, playDur, speed } = this.engine.getSlotTrimBounds(slot);
    const fullPlayDur = rawDur / speed;
    const isTrimmed = trimStart > 0.005 || trimEnd < rawDur - 0.005;
    const isSelected = this.selectedType === "slot" && this.selectedId === slot.id;

    const row = document.createElement("div");
    row.className = "tl-row" + (!slot.enabled ? " disabled" : "");

    const head = document.createElement("div");
    head.className = "tl-head timeline-track-head" + (isSelected ? " selected" : "");
    head.innerHTML = `
      <div class="tl-head-title">
        <span class="tl-badge ${slot.side}">${slot.side === "hero" ? "Trái" : "Phải"}</span>
        <span class="tl-name" title="${fx ? fx.name : slot.fxId}">${fx ? fx.name : slot.fxId}</span>
      </div>
      <div class="tl-head-actions">
        <button type="button" class="icon-btn btn-toggle ${slot.enabled ? "active" : ""}" title="Bật / Tắt">${slot.enabled ? "Bật" : "Ẩn"}</button>
        <button type="button" class="icon-btn btn-dup" title="Nhân bản hiệu ứng này">x2</button>
        <button type="button" class="icon-btn del btn-del" title="Xóa khỏi Timeline">&times;</button>
      </div>
    `;

    head.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      this.selectedType = "slot";
      this.selectedId = slot.id;
      this.cb.onSelectSlot?.(slot.id);
      this.render();
    });
    head.addEventListener("dblclick", (e) => {
      if (e.target.closest("button")) return;
      this.selectedType = "slot";
      this.selectedId = slot.id;
      this.cb.onSelectSlot?.(slot.id);
      this.render();
      this.cb.onOpenInspector?.();
    });

    head.querySelector(".btn-toggle").addEventListener("click", () => {
      this.cb.onBeforeMutate?.();
      slot.enabled = !slot.enabled;
      this.engine.seek(this.engine.elapsed);
      this.render();
      this.cb.onChanged?.();
    });

    head.querySelector(".btn-dup").addEventListener("click", () => {
      this.cb.onBeforeMutate?.();
      const idx = this.engine.slots.findIndex((s) => s.id === slot.id);
      const copy = createSlot(slot.side, slot.fxId, {
        ...slot,
        id: undefined,
        delay: this.snapTime(slot.delay + 0.15),
        x: slot.x + 12,
      });
      this.engine.slots.splice(idx + 1, 0, copy);
      this.selectedType = "slot";
      this.selectedId = copy.id;
      this.engine.seek(this.engine.elapsed);
      this.cb.onSelectSlot?.(copy.id);
      this.render();
      this.cb.onChanged?.();
    });

    head.querySelector(".btn-del").addEventListener("click", () => {
      this.cb.onBeforeMutate?.();
      this.engine.slots = this.engine.slots.filter((s) => s.id !== slot.id);
      if (this.selectedType === "slot" && this.selectedId === slot.id) {
        this.selectedType = null;
        this.selectedId = null;
      }
      this.engine.seek(this.engine.elapsed);
      this.render();
      this.cb.onChanged?.();
    });

    const pxPerSec = this.getPxPerSec();
    const lane = document.createElement("div");
    lane.className = "tl-lane";
    lane.style.width = `${laneWidth}px`;

    let ghost = null;
    if (isTrimmed) {
      ghost = document.createElement("div");
      ghost.className = `tl-clip-ghost ${slot.side}`;
      ghost.style.left = `${Math.max(0, (slot.delay - trimStart / speed) * pxPerSec)}px`;
      ghost.style.width = `${Math.max(22, fullPlayDur * pxPerSec)}px`;
      lane.appendChild(ghost);
    }

    const clip = document.createElement("div");
    clip.className = `tl-clip timeline-clip ${slot.side}` + (isSelected ? " selected" : "");
    clip.style.left = `${slot.delay * pxPerSec}px`;
    clip.style.width = `${Math.max(18, playDur * pxPerSec)}px`;
    clip.title = `${fx ? fx.name : slot.fxId} · Bắt đầu: ${slot.delay.toFixed(2)}s · Cắt: ${trimStart.toFixed(2)}s–${trimEnd.toFixed(2)}s (nhấp đúp mở thông số)`;

    const handleL = document.createElement("div");
    handleL.className = "trim-handle left";
    handleL.title = "Kéo để cắt đầu (Trim In)";

    const clipLabel = document.createElement("span");
    clipLabel.className = "tl-clip-label";
    clipLabel.textContent = `${fx ? fx.name : slot.fxId} (${playDur.toFixed(2)}s)`;

    const handleR = document.createElement("div");
    handleR.className = "trim-handle right";
    handleR.title = "Kéo để cắt đuôi (Trim Out)";

    clip.append(handleL, clipLabel, handleR);

    const selectVisual = () => {
      this.selectedType = "slot";
      this.selectedId = slot.id;
      this.cb.onSelectSlot?.(slot.id);
      this.renderInspector();
      this.syncToolbarState();
      for (const el of this.elTracks.querySelectorAll(".tl-diamond, .tl-clip, .tl-head")) el.classList.remove("selected");
      clip.classList.add("selected");
      head.classList.add("selected");
    };

    handleL.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      e.preventDefault();
      selectVisual();
      this.dragState = {
        kind: "trim-left",
        moved: false,
        id: slot.id,
        startX: e.clientX,
        origDelay: slot.delay,
        origTrimStart: trimStart,
        origTrimEnd: trimEnd,
        rawDur,
        speed,
        el: clip,
        ghostEl: ghost,
      };
    });

    handleR.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      e.preventDefault();
      selectVisual();
      this.dragState = {
        kind: "trim-right",
        moved: false,
        id: slot.id,
        startX: e.clientX,
        origDelay: slot.delay,
        origTrimStart: trimStart,
        origTrimEnd: trimEnd,
        rawDur,
        speed,
        el: clip,
        ghostEl: ghost,
      };
    });

    clip.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      e.preventDefault();
      selectVisual();
      this.dragState = {
        kind: "clip",
        moved: false,
        id: slot.id,
        startX: e.clientX,
        origTime: slot.delay,
        el: clip,
        ghostEl: ghost,
      };
    });
    clip.addEventListener("dblclick", (e) => {
      e.stopPropagation();
      selectVisual();
      this.cb.onOpenInspector?.();
    });

    lane.appendChild(clip);
    row.append(head, lane);
    return row;
  }

  renderInspector() {
    this.elInspector.innerHTML = "";

    if (this.selectedType === "event") {
      const ev = this.engine.events.find((e) => e.id === this.selectedId);
      if (ev) {
        this.elInspector.innerHTML = `
          <div class="insp-head">
            <span class="tl-badge evt">${ev.type === "shake" ? "Rung màn hình" : "Khựng hình"}</span>
            <button type="button" class="icon-btn del" data-insp="ev-del">Xóa</button>
          </div>
          <div class="insp-grid">
            <label>Thời điểm (s)
              <input type="number" data-insp="ev-time" min="0" max="30" step="0.05" value="${ev.time.toFixed(2)}" />
            </label>
            ${
              ev.type === "shake"
                ? `<label>Độ rung (px)
                    <input type="number" data-insp="ev-amp" min="1" max="20" step="1" value="${ev.amp}" />
                   </label>
                   <label>Thời lượng (s)
                    <input type="number" data-insp="ev-dur" min="0.05" max="2" step="0.05" value="${ev.duration.toFixed(2)}" />
                   </label>`
                : `<label>Thời gian khựng (s)
                    <input type="number" data-insp="ev-dur" min="0.02" max="1" step="0.02" value="${ev.duration.toFixed(2)}" />
                   </label>`
            }
          </div>
        `;
        this.elInspector.querySelector('[data-insp="ev-time"]').addEventListener("change", (e) => {
          ev.time = Math.max(0, Number(e.target.value) || 0);
          this.engine.seek(this.engine.elapsed);
          this.render();
          this.cb.onChanged?.();
        });
        const ampInp = this.elInspector.querySelector('[data-insp="ev-amp"]');
        if (ampInp) {
          ampInp.addEventListener("change", (e) => {
            ev.amp = Math.max(1, Math.min(24, Number(e.target.value) || 4));
            this.cb.onChanged?.();
          });
        }
        this.elInspector.querySelector('[data-insp="ev-dur"]').addEventListener("change", (e) => {
          ev.duration = Math.max(0.02, Math.min(2, Number(e.target.value) || 0.1));
          this.engine.seek(this.engine.elapsed);
          this.render();
          this.cb.onChanged?.();
        });
        this.elInspector.querySelector('[data-insp="ev-del"]').addEventListener("click", () => {
          this.cb.onBeforeMutate?.();
          this.engine.events = this.engine.events.filter((x) => x.id !== ev.id);
          this.selectedType = null;
          this.selectedId = null;
          this.engine.seek(this.engine.elapsed);
          this.render();
          this.cb.onChanged?.();
        });
        return;
      }
    }

    if (this.selectedType === "slot") {
      const slot = this.engine.slots.find((s) => s.id === this.selectedId);
      if (slot && slot.fxId) {
        const fx = this.engine.effectsMap.get(slot.fxId);
        const { rawDur, trimStart, trimEnd, keptRawDur } = this.engine.getSlotTrimBounds(slot);
        const keptPct = Math.round((keptRawDur / Math.max(0.01, rawDur)) * 100);
        const skewX = Math.round(slot.skewX || 0);
        const skewY = Math.round(slot.skewY || 0);
        const palOpts = PALETTE_PRESETS.map(
          (p) => `<option value="${p.key}" ${p.key === slot.paletteKey ? "selected" : ""}>${p.label}</option>`
        ).join("");
        const actionOpts = ACTION_PRESETS.map(
          (a) => `<option value="${a.id}" ${a.id === (slot.action || "auto") ? "selected" : ""}>${a.label}</option>`
        ).join("");
        this.elInspector.innerHTML = `
          <div class="insp-head">
            <span class="insp-title" title="${fx ? fx.name : slot.fxId}">${fx ? fx.name : slot.fxId}</span>
            <div class="insp-actions">
              <button type="button" class="icon-btn" data-insp="dup">Nhân bản</button>
              <button type="button" class="icon-btn ${slot.enabled ? "active" : ""}" data-insp="toggle">${slot.enabled ? "Bật" : "Ẩn"}</button>
              <button type="button" class="icon-btn del" data-insp="del">Xóa</button>
            </div>
          </div>
          <div class="insp-grid">
            <label>Phe tung chiêu
              <select data-insp="side">
                <option value="hero" ${slot.side === "hero" ? "selected" : ""}>Nhân vật (Trái)</option>
                <option value="enemy" ${slot.side === "enemy" ? "selected" : ""}>Kẻ địch (Phải)</option>
              </select>
            </label>
            <label>Trễ (Delay s)
              <input type="number" data-insp="delay" min="0" max="30" step="0.05" value="${slot.delay.toFixed(2)}" />
            </label>
            <label class="insp-span-2">Động tác nhân vật (Action Preset)
              <select data-insp="action">${actionOpts}</select>
            </label>
            <label>Tốc độ riêng
              <input type="number" data-insp="speed" min="0.25" max="3" step="0.05" value="${Number(slot.speed || 1).toFixed(2)}" />
            </label>
            <label>Lớp hiển thị
              <select data-insp="layer">
                <option value="auto" ${slot.layer === "auto" ? "selected" : ""}>Tự động</option>
                <option value="front" ${slot.layer === "front" ? "selected" : ""}>Trước nhân vật</option>
                <option value="back" ${slot.layer === "back" ? "selected" : ""}>Sau nhân vật</option>
              </select>
            </label>
            <label>Tọa độ X
              <input type="number" data-insp="x" step="1" value="${Math.round(slot.x)}" />
            </label>
            <label>Tọa độ Y
              <input type="number" data-insp="y" step="1" value="${Math.round(slot.y)}" />
            </label>

            <!-- Cắt đoạn (Trim In / Trim Out) -->
            <div class="insp-span-2 insp-box">
              <div class="insp-box-head">
                <span>Cắt đoạn: giữ ${keptRawDur.toFixed(2)}s / ${rawDur.toFixed(2)}s (${keptPct}%)</span>
                <button type="button" class="mini-rot" data-insp="trimReset">Reset cắt</button>
              </div>
              <div class="insp-trim-row">
                <label>Cắt đầu (Start s)
                  <input type="number" data-insp="trimStart" min="0" max="${Math.max(0, rawDur - 0.05).toFixed(2)}" step="0.05" value="${trimStart.toFixed(2)}" />
                </label>
                <label>Cắt đuôi (End s)
                  <input type="number" data-insp="trimEnd" min="0.05" max="${rawDur.toFixed(2)}" step="0.05" value="${trimEnd.toFixed(2)}" />
                </label>
              </div>
            </div>

            <!-- Preset Top-Down 1 chạm -->
            <div class="insp-span-2 insp-box">
              <div class="insp-box-head">
                <span>Preset Top-Down / Ép chéo nhanh</span>
              </div>
              <div class="preset-row">
                <button type="button" class="mini-rot preset-btn" data-preset="default">Mặc định</button>
                <button type="button" class="mini-rot preset-btn" data-preset="flat">Nằm bẹp mặt đất</button>
                <button type="button" class="mini-rot preset-btn" data-preset="iso-left">Nghiêng chéo trái</button>
                <button type="button" class="mini-rot preset-btn" data-preset="iso-right">Nghiêng chéo phải</button>
              </div>
            </div>

            <label>Ép / Phóng ngang (Scale X)
              <input type="number" data-insp="scaleX" min="0.2" max="3" step="0.05" value="${Number(slot.scaleX).toFixed(2)}" />
            </label>
            <label>Ép / Phóng dọc (Scale Y)
              <input type="number" data-insp="scaleY" min="0.2" max="3" step="0.05" value="${Number(slot.scaleY).toFixed(2)}" />
            </label>
            <label class="insp-check-inline">
              <input type="checkbox" data-insp="lockScale" ${slot.lockScale ? "checked" : ""} /> Khóa tỉ lệ vuông
            </label>
            <label class="insp-check-inline">
              <input type="checkbox" data-insp="flipX" ${slot.flipX ? "checked" : ""} /> Lật ngang (Flip X)
            </label>

            <label>Ép chéo ngang (Skew X: <strong data-insp="skewXVal">${skewX}°</strong>)
              <input type="range" data-insp="skewX" min="-60" max="60" step="1" value="${skewX}" />
            </label>
            <label>Ép chéo dọc (Skew Y: <strong data-insp="skewYVal">${skewY}°</strong>)
              <input type="range" data-insp="skewY" min="-60" max="60" step="1" value="${skewY}" />
            </label>

            <label class="insp-span-2">Xoay chuẩn tâm (<strong data-insp="rotVal">${Math.round(slot.rotate)}°</strong>)
              <div class="rot-row">
                <input type="range" data-insp="rotate" min="0" max="360" step="1" value="${Math.round(slot.rotate)}" />
                <div class="rot-quick">
                  <button type="button" class="mini-rot rot-btn" data-rot="0">0°</button>
                  <button type="button" class="mini-rot rot-btn" data-rot="45">45°</button>
                  <button type="button" class="mini-rot rot-btn" data-rot="90">90°</button>
                  <button type="button" class="mini-rot rot-btn" data-rot="135">135°</button>
                  <button type="button" class="mini-rot rot-btn" data-rot="180">180°</button>
                  <button type="button" class="mini-rot rot-btn" data-rot="270">270°</button>
                </div>
              </div>
            </label>
            <label class="insp-span-2">Tông màu (Palette)
              <select data-insp="palette">${palOpts}</select>
            </label>
          </div>
        `;

        const bind = (sel, event, fn) => {
          const el = this.elInspector.querySelector(sel);
          if (el) el.addEventListener(event, fn);
        };

        bind('[data-insp="side"]', "change", (e) => {
          this.cb.onBeforeMutate?.();
          slot.side = e.target.value;
          this.render();
          this.cb.onChanged?.();
        });
        bind('[data-insp="action"]', "change", (e) => {
          this.cb.onBeforeMutate?.();
          slot.action = e.target.value;
          this.engine.seek(this.engine.elapsed);
          this.cb.onChanged?.();
        });
        bind('[data-insp="delay"]', "change", (e) => {
          slot.delay = Math.max(0, Number(e.target.value) || 0);
          this.engine.seek(this.engine.elapsed);
          this.render();
          this.cb.onChanged?.();
        });
        bind('[data-insp="speed"]', "change", (e) => {
          slot.speed = Math.max(0.25, Math.min(3, Number(e.target.value) || 1));
          this.engine.seek(this.engine.elapsed);
          this.render();
          this.cb.onChanged?.();
        });
        bind('[data-insp="layer"]', "change", (e) => {
          slot.layer = e.target.value;
          this.cb.onChanged?.();
        });
        bind('[data-insp="x"]', "input", (e) => {
          slot.x = Number(e.target.value) || 0;
        });
        bind('[data-insp="y"]', "input", (e) => {
          slot.y = Number(e.target.value) || 0;
        });

        // Trim In / Trim Out inputs
        bind('[data-insp="trimStart"]', "change", (e) => {
          const v = Math.max(0, Math.min(trimEnd - 0.05, Number(e.target.value) || 0));
          slot.trimStart = Number(v.toFixed(2));
          this.engine.seek(this.engine.elapsed);
          this.render();
          this.cb.onChanged?.();
        });
        bind('[data-insp="trimEnd"]', "change", (e) => {
          const v = Math.max(trimStart + 0.05, Math.min(rawDur, Number(e.target.value) || rawDur));
          slot.trimEnd = Number(v.toFixed(2));
          this.engine.seek(this.engine.elapsed);
          this.render();
          this.cb.onChanged?.();
        });
        bind('[data-insp="trimReset"]', "click", () => {
          slot.trimStart = 0;
          slot.trimEnd = null;
          this.engine.seek(this.engine.elapsed);
          this.render();
          this.cb.onChanged?.();
        });

        // Top-Down Presets
        for (const btn of this.elInspector.querySelectorAll(".preset-btn")) {
          btn.addEventListener("click", () => {
            const p = btn.dataset.preset;
            if (p === "default") {
              slot.rotate = 0;
              slot.scaleX = 1;
              slot.scaleY = 1;
              slot.skewX = 0;
              slot.skewY = 0;
              slot.lockScale = true;
            } else if (p === "flat") {
              slot.scaleY = 0.55;
              slot.skewX = 0;
              slot.skewY = 0;
              slot.lockScale = false;
            } else if (p === "iso-left") {
              slot.scaleY = 0.6;
              slot.skewX = -25;
              slot.skewY = 0;
              slot.lockScale = false;
            } else if (p === "iso-right") {
              slot.scaleY = 0.6;
              slot.skewX = 25;
              slot.skewY = 0;
              slot.lockScale = false;
            }
            this.renderInspector();
            this.cb.onChanged?.();
          });
        }

        bind('[data-insp="lockScale"]', "change", (e) => {
          slot.lockScale = e.target.checked;
        });
        bind('[data-insp="scaleX"]', "input", (e) => {
          const v = Math.max(0.2, Math.min(3, Number(e.target.value) || 1));
          slot.scaleX = v;
          if (slot.lockScale) {
            slot.scaleY = v;
            const sy = this.elInspector.querySelector('[data-insp="scaleY"]');
            if (sy) sy.value = slot.scaleY.toFixed(2);
          }
        });
        bind('[data-insp="scaleY"]', "input", (e) => {
          const v = Math.max(0.2, Math.min(3, Number(e.target.value) || 1));
          slot.scaleY = v;
          if (slot.lockScale) {
            slot.scaleX = v;
            const sx = this.elInspector.querySelector('[data-insp="scaleX"]');
            if (sx) sx.value = slot.scaleX.toFixed(2);
          }
        });
        bind('[data-insp="flipX"]', "change", (e) => {
          slot.flipX = e.target.checked;
          this.engine.seek(this.engine.elapsed);
        });
        bind('[data-insp="skewX"]', "input", (e) => {
          slot.skewX = Math.max(-60, Math.min(60, Number(e.target.value) || 0));
          const lbl = this.elInspector.querySelector('[data-insp="skewXVal"]');
          if (lbl) lbl.textContent = `${Math.round(slot.skewX)}°`;
        });
        bind('[data-insp="skewY"]', "input", (e) => {
          slot.skewY = Math.max(-60, Math.min(60, Number(e.target.value) || 0));
          const lbl = this.elInspector.querySelector('[data-insp="skewYVal"]');
          if (lbl) lbl.textContent = `${Math.round(slot.skewY)}°`;
        });
        bind('[data-insp="rotate"]', "input", (e) => {
          slot.rotate = Number(e.target.value) || 0;
          const lbl = this.elInspector.querySelector('[data-insp="rotVal"]');
          if (lbl) lbl.textContent = `${Math.round(slot.rotate)}°`;
        });
        for (const btn of this.elInspector.querySelectorAll(".rot-btn")) {
          btn.addEventListener("click", () => {
            slot.rotate = Number(btn.dataset.rot);
            this.renderInspector();
          });
        }
        bind('[data-insp="palette"]', "change", (e) => {
          slot.paletteKey = e.target.value;
          this.engine.seek(this.engine.elapsed);
        });
        bind('[data-insp="dup"]', "click", () => {
          this.cb.onBeforeMutate?.();
          const idx = this.engine.slots.findIndex((s) => s.id === slot.id);
          const copy = createSlot(slot.side, slot.fxId, {
            ...slot,
            id: undefined,
            delay: this.snapTime(slot.delay + 0.15),
            x: slot.x + 12,
          });
          this.engine.slots.splice(idx + 1, 0, copy);
          this.selectedId = copy.id;
          this.engine.seek(this.engine.elapsed);
          this.cb.onSelectSlot?.(copy.id);
          this.render();
          this.cb.onChanged?.();
        });
        bind('[data-insp="toggle"]', "click", () => {
          this.cb.onBeforeMutate?.();
          slot.enabled = !slot.enabled;
          this.engine.seek(this.engine.elapsed);
          this.render();
          this.cb.onChanged?.();
        });
        bind('[data-insp="del"]', "click", () => {
          this.cb.onBeforeMutate?.();
          this.engine.slots = this.engine.slots.filter((s) => s.id !== slot.id);
          this.selectedType = null;
          this.selectedId = null;
          this.engine.seek(this.engine.elapsed);
          this.render();
          this.cb.onChanged?.();
        });
        return;
      }
    }

    this.elInspector.innerHTML = `
      <div class="insp-empty">
        <p><strong>Thông số hiệu ứng</strong></p>
        <p>Bấm chọn 1 thanh hiệu ứng hoặc chấm hình thoi (◆) trên Timeline để chỉnh Vị trí, Xoay góc, Ép dẹt Y, Tốc độ riêng, Lớp hiển thị...</p>
      </div>
    `;
  }
}
