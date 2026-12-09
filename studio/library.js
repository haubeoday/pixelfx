// Effect Library panel: category filters, fast search, lazy IntersectionObserver previews, Drag & Drop + quick assign.

import {
  createFrame,
  clearFrame,
  createFx,
  composite,
  backdrop,
  drawActor,
  painterFor,
  stockActor,
  actorAlphaOf,
} from "../src/core/index.js";
import { getCategoriesForUI } from "./renderer.js";

const PREVIEW_W = 88;
const PREVIEW_H = 66;

class TilePlayer {
  constructor(canvas, fx) {
    this.canvas = canvas;
    this.fx = fx;
    this.ctx = canvas.getContext("2d");

    const [mw, mh] = fx.meta.size || [96, 96];
    const [mox, moy] = fx.meta.origin || [mw >> 1, mh >> 1];
    // Fit effect comfortably inside the preview buffer
    const scaleDown = Math.max(1, mw / (PREVIEW_W - 8), mh / (PREVIEW_H - 8));
    this.W = Math.max(PREVIEW_W, Math.round(mw + 16));
    this.H = Math.max(PREVIEW_H, Math.round(mh + 16));
    if (scaleDown <= 1.15) {
      this.W = PREVIEW_W;
      this.H = PREVIEW_H;
    }

    this.x = Math.floor((this.W - mw) / 2) + mox;
    this.y = Math.floor((this.H - mh) / 2) + moy;

    this.canvas.width = this.W;
    this.canvas.height = this.H;
    this.frame = createFrame(this.W, this.H);
    this.img = this.ctx.createImageData(this.W, this.H);
    this.bgBuf = backdrop(fx.meta.bg === "ground" ? "ground" : "dark", this.W, this.H, this.y);

    this.inst = null;
    this.acc = 0;
    this.wait = 0;
    this.hovered = false;
    this.initialized = false;
  }

  ensureStarted(initialSeek = true) {
    if (this.initialized) return;
    this.initialized = true;
    this.restart();
    if (initialSeek) {
      const previewT = this.fx.meta.loop
        ? this.fx.meta.duration * 0.25
        : Math.min(this.fx.meta.duration * 0.35, 0.55);
      if (previewT > 0) this.inst.update(previewT);
    }
    this.render();
  }

  restart() {
    this.inst = createFx(this.fx.mod, { x: this.x, y: this.y, seed: 1 });
    this.acc = 0;
    this.wait = 0;
  }

  tick(dt) {
    if (!this.initialized) return;
    const m = this.fx.meta;
    const targetFps = this.hovered ? Math.min(30, m.fps || 30) : 15;
    const step = 1 / targetFps;
    this.acc = Math.min(this.acc + dt, 0.2);
    let moved = false;
    while (this.acc >= step) {
      this.acc -= step;
      if (!m.loop && this.inst.t >= m.duration) {
        this.wait += step;
        if (this.wait > 0.35) this.restart();
      } else {
        this.inst.update(step);
      }
      moved = true;
    }
    if (moved) this.render();
  }

  render() {
    const f = clearFrame(this.frame);
    this.inst.draw(f, "back");
    const m = this.fx.meta;
    const tt = m.loop ? this.inst.t % m.duration : Math.min(this.inst.t, m.duration);
    if (m.actor) {
      drawActor(
        painterFor(f).place(this.x, this.y, false),
        this.inst.options.actor ?? stockActor(m.actor === 2 ? 2 : 1),
        actorAlphaOf(this.fx.mod, tt, this.inst.options)
      );
    }
    this.inst.draw(f, "front");
    composite(f, this.img.data, this.bgBuf);
    this.ctx.putImageData(this.img, 0, 0);
  }
}

export class EffectLibrary {
  constructor(elements, effectsList, onQuickAssign) {
    this.elSearch = elements.search;
    this.elCats = elements.categories;
    this.elGrid = elements.grid;
    this.elCount = elements.count;
    this.effects = effectsList;
    this.onQuickAssign = onQuickAssign;

    this.activeCat = "all";
    this.query = "";
    this.visiblePlayers = new Set();
    this.tilePlayers = new Map();
    this.pauseAnimation = false;

    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const player = this.tilePlayers.get(entry.target);
          if (!player) continue;
          if (entry.isIntersecting) {
            player.ensureStarted(true);
            this.visiblePlayers.add(player);
          } else {
            this.visiblePlayers.delete(player);
          }
        }
      },
      { root: this.elGrid, rootMargin: "80px" }
    );

    this.buildCategories();
    this.bindEvents();
    this.renderGrid();
  }

  buildCategories() {
    const cats = getCategoriesForUI(this.effects);
    this.elCats.innerHTML = "";
    for (const c of cats) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cat-pill" + (c.id === this.activeCat ? " active" : "");
      btn.dataset.cat = c.id;
      btn.textContent = `${c.label} (${c.count})`;
      btn.addEventListener("click", () => {
        this.activeCat = c.id;
        for (const child of this.elCats.children) {
          child.classList.toggle("active", child.dataset.cat === this.activeCat);
        }
        this.renderGrid();
      });
      this.elCats.appendChild(btn);
    }
  }

  bindEvents() {
    let debounceTimer = null;
    this.elSearch.addEventListener("input", () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        this.query = this.elSearch.value.trim().toLowerCase();
        this.renderGrid();
      }, 90);
    });
  }

  getFilteredEffects() {
    const q = this.query;
    return this.effects.filter((fx) => {
      if (this.activeCat !== "all" && fx.cat !== this.activeCat) return false;
      if (!q) return true;
      return (
        fx.name.toLowerCase().includes(q) ||
        fx.id.toLowerCase().includes(q) ||
        (fx.meta.desc && fx.meta.desc.toLowerCase().includes(q)) ||
        (fx.meta.tags && fx.meta.tags.some((t) => t.toLowerCase().includes(q)))
      );
    });
  }

  renderGrid() {
    this.observer.disconnect();
    this.visiblePlayers.clear();
    this.tilePlayers.clear();
    this.elGrid.innerHTML = "";

    const list = this.getFilteredEffects();
    this.elCount.textContent = `${list.length} / ${this.effects.length} hiệu ứng`;

    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "library-empty";
      empty.textContent = "Không tìm thấy hiệu ứng phù hợp.";
      this.elGrid.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const fx of list) {
      const card = document.createElement("div");
      card.className = "fx-card";
      card.draggable = true;
      card.title = `${fx.name} (${fx.id})\n${fx.meta.desc || ""}\nKéo thả vào ô chiêu thức hoặc lên sân khấu`;

      const cv = document.createElement("canvas");
      cv.className = "fx-thumb";
      const player = new TilePlayer(cv, fx);
      this.tilePlayers.set(card, player);

      const badge = document.createElement("span");
      badge.className = "fx-badge";
      badge.textContent = fx.meta.loop ? "Lặp" : `${Number(fx.meta.duration).toFixed(1)}s`;

      const label = document.createElement("div");
      label.className = "fx-label";
      label.textContent = fx.name;

      const actions = document.createElement("div");
      actions.className = "fx-quick-actions";

      const btnHero = document.createElement("button");
      btnHero.type = "button";
      btnHero.className = "fx-quick-btn hero";
      btnHero.textContent = "+ Trái";
      btnHero.title = "Thêm vào ô chiêu của Nhân vật (Trái)";
      btnHero.addEventListener("click", (e) => {
        e.stopPropagation();
        this.onQuickAssign("hero", fx.id);
      });

      const btnEnemy = document.createElement("button");
      btnEnemy.type = "button";
      btnEnemy.className = "fx-quick-btn enemy";
      btnEnemy.textContent = "+ Phải";
      btnEnemy.title = "Thêm vào ô chiêu của Kẻ địch (Phải)";
      btnEnemy.addEventListener("click", (e) => {
        e.stopPropagation();
        this.onQuickAssign("enemy", fx.id);
      });

      actions.append(btnHero, btnEnemy);
      card.append(cv, badge, actions, label);

      card.addEventListener("mouseenter", () => {
        player.hovered = true;
        player.ensureStarted(false);
      });
      card.addEventListener("mouseleave", () => {
        player.hovered = false;
      });
      card.addEventListener("dragstart", (e) => {
        e.dataTransfer.effectAllowed = "copy";
        e.dataTransfer.setData("text/pixelfx-id", fx.id);
        e.dataTransfer.setData("text/plain", fx.id);
      });

      frag.appendChild(card);
      this.observer.observe(card);
    }

    this.elGrid.appendChild(frag);
  }

  tick(dt) {
    if (this.pauseAnimation || document.hidden) return;
    for (const player of this.visiblePlayers) {
      player.tick(dt);
    }
  }
}
