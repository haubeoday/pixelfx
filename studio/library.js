// Effect Library panel: Favorites (★), ArrowLeft/Right category navigation,
// single-click Stage Preview, sticky "< Trái / Phải >" assignment bar, and lazy IntersectionObserver previews.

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
  constructor(elements, effectsList, initialFavorites = [], callbacks = {}) {
    this.elSearch = elements.search;
    this.elCats = elements.categories;
    this.elGrid = elements.grid;
    this.elCount = elements.count;
    this.elQuickBar = elements.quickBar;
    this.elQuickName = elements.quickName;
    this.elQuickHero = elements.quickBtnHero;
    this.elQuickEnemy = elements.quickBtnEnemy;

    this.effects = effectsList;
    this.effectsMap = new Map(effectsList.map((f) => [f.id, f]));
    this.favorites = new Set(initialFavorites.filter((id) => this.effectsMap.has(id)));
    this.cb = callbacks; // { onPreview, onAssign, onFavoritesChange }

    this.activeCat = "all";
    this.query = "";
    this.selectedFxId = null;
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
    this.updateQuickBar();
    this.renderGrid();
  }

  getCategoryList() {
    const base = getCategoriesForUI(this.effects);
    const fav = { id: "favorites", label: "★ Yêu thích", count: this.favorites.size };
    return [base[0], fav, ...base.slice(1)];
  }

  buildCategories() {
    const cats = this.getCategoryList();
    this.elCats.innerHTML = "";
    for (const c of cats) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cat-pill";
      if (c.id === "favorites") btn.classList.add("fav-pill");
      if (c.id === this.activeCat) btn.classList.add("active");
      btn.dataset.cat = c.id;
      btn.textContent = `${c.label} (${c.count})`;
      btn.addEventListener("click", () => this.setCategory(c.id));
      this.elCats.appendChild(btn);
    }
  }

  setCategory(catId) {
    this.activeCat = catId;
    let activeBtn = null;
    for (const child of this.elCats.children) {
      const isMatch = child.dataset.cat === this.activeCat;
      child.classList.toggle("active", isMatch);
      if (isMatch) activeBtn = child;
    }
    if (activeBtn) {
      activeBtn.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
    this.renderGrid();
  }

  stepCategory(delta) {
    const cats = this.getCategoryList();
    if (!cats.length) return;
    const idx = Math.max(0, cats.findIndex((c) => c.id === this.activeCat));
    const nextIdx = (idx + delta + cats.length) % cats.length;
    this.setCategory(cats[nextIdx].id);
  }

  refreshFavoritePill() {
    const favBtn = this.elCats.querySelector('[data-cat="favorites"]');
    if (favBtn) favBtn.textContent = `★ Yêu thích (${this.favorites.size})`;
  }

  toggleFavorite(fxId) {
    if (this.favorites.has(fxId)) {
      this.favorites.delete(fxId);
    } else {
      this.favorites.add(fxId);
    }
    this.refreshFavoritePill();
    this.cb.onFavoritesChange?.(this.favorites);
    if (this.activeCat === "favorites") {
      this.renderGrid();
    }
  }

  setSelectedFx(fxId) {
    this.selectedFxId = fxId;
    for (const card of this.elGrid.querySelectorAll(".fx-card")) {
      card.classList.toggle("previewing", card.dataset.fxId === fxId);
    }
    this.updateQuickBar();
  }

  updateQuickBar() {
    if (!this.elQuickBar) return;
    const fx = this.selectedFxId ? this.effectsMap.get(this.selectedFxId) : null;
    if (!fx) {
      this.elQuickName.textContent = "Bấm vào 1 hiệu ứng để xem thử trước";
      this.elQuickHero.disabled = true;
      this.elQuickEnemy.disabled = true;
    } else {
      this.elQuickName.textContent = fx.name;
      this.elQuickHero.disabled = false;
      this.elQuickEnemy.disabled = false;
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

    if (this.elQuickHero) {
      this.elQuickHero.addEventListener("click", () => {
        if (this.selectedFxId) this.cb.onAssign?.("hero", this.selectedFxId);
      });
    }
    if (this.elQuickEnemy) {
      this.elQuickEnemy.addEventListener("click", () => {
        if (this.selectedFxId) this.cb.onAssign?.("enemy", this.selectedFxId);
      });
    }
  }

  getFilteredEffects() {
    const q = this.query;
    return this.effects.filter((fx) => {
      if (this.activeCat === "favorites") {
        if (!this.favorites.has(fx.id)) return false;
      } else if (this.activeCat !== "all" && fx.cat !== this.activeCat) {
        return false;
      }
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
      empty.textContent =
        this.activeCat === "favorites"
          ? "Chưa có hiệu ứng Yêu thích nào. Bấm ☆ ở góc mỗi ô để lưu."
          : "Không tìm thấy hiệu ứng phù hợp.";
      this.elGrid.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    for (const fx of list) {
      const card = document.createElement("div");
      card.className = "fx-card" + (fx.id === this.selectedFxId ? " previewing" : "");
      card.dataset.fxId = fx.id;
      card.draggable = true;
      card.title = `${fx.name} (${fx.id})\n${fx.meta.desc || ""}\nBấm để xem thử · Chọn < Trái hoặc Phải > để thêm vào Timeline`;

      const cv = document.createElement("canvas");
      cv.className = "fx-thumb";
      const player = new TilePlayer(cv, fx);
      this.tilePlayers.set(card, player);

      const isFav = this.favorites.has(fx.id);
      const starBtn = document.createElement("button");
      starBtn.type = "button";
      starBtn.className = "fx-star" + (isFav ? " active" : "");
      starBtn.textContent = isFav ? "★" : "☆";
      starBtn.title = "Thêm / Bỏ khỏi Yêu thích";
      starBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.toggleFavorite(fx.id);
        const nowFav = this.favorites.has(fx.id);
        starBtn.classList.toggle("active", nowFav);
        starBtn.textContent = nowFav ? "★" : "☆";
      });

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
      btnHero.textContent = "< Trái";
      btnHero.title = "Thêm vào Timeline bên Nhân vật (Trái)";
      btnHero.addEventListener("click", (e) => {
        e.stopPropagation();
        this.cb.onAssign?.("hero", fx.id);
      });

      const btnEnemy = document.createElement("button");
      btnEnemy.type = "button";
      btnEnemy.className = "fx-quick-btn enemy";
      btnEnemy.textContent = "Phải >";
      btnEnemy.title = "Thêm vào Timeline bên Kẻ địch (Phải)";
      btnEnemy.addEventListener("click", (e) => {
        e.stopPropagation();
        this.cb.onAssign?.("enemy", fx.id);
      });

      actions.append(btnHero, btnEnemy);
      card.append(cv, starBtn, badge, actions, label);

      // Single click: Preview on Stage without modifying Timeline!
      card.addEventListener("click", () => {
        this.setSelectedFx(fx.id);
        this.cb.onPreview?.(fx.id);
      });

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
