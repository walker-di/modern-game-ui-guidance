---
id: sixty-fps-dom-hud-updates
title: 60fps DOM HUD Updates Without Layout Thrash
category: hud
description: Eliminate synchronous layout thrashing inside requestAnimationFrame by batching DOM writes, caching element refs and previous values, and isolating subtrees with CSS containment.
targets:
  - web-dom
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - hud
  - performance
  - requestanimationframe
  - layout-thrashing
  - dom
  - containment
xagRefs:
  - XAG-101
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

DOM-based HUDs built by AI often stutter severely once combat or particle counts rise, not because HTML is inherently slow, but because the render loop violates browser frame pipelines:

1. **Read-after-write layout thrashing inside `requestAnimationFrame`:** Code calls `el.style.left = ...` and then reads `el.getBoundingClientRect()` or `el.offsetWidth` for the next widget in the same loop, forcing the browser to synchronously flush style and layout multiple times per frame.
2. **Repeated `document.querySelector` lookups:** Querying selectors inside the 60 Hz tick adds unnecessary DOM traversal overhead and hides missing-node errors until runtime.
3. **Un-cached redundant writes:** Setting `el.textContent = String(hp)` and `el.style.transform = ...` every frame even when `hp` and `x/y` have not changed still marks style/text nodes dirty in some engines and allocates template strings on every tick.
4. **Animating layout properties:** Mutating `top`, `left`, `width`, `height`, or `margin` instead of `transform: translate3d()` / `scaleX()` triggers full layout and paint passes.

## The Modern Pattern

Structure the HUD commit phase as a **pure, write-only, dirty-checked pass** at the end of the game frame:

1. **Cache all DOM references once at mount** (zero `querySelector` inside `rAF`).
2. **Measure viewport/container geometry only inside `ResizeObserver`**, storing `{ width, height }` in plain JS numbers. Never read layout properties (`offsetWidth`, `clientHeight`, `getBoundingClientRect`) inside `requestAnimationFrame`.
3. **Isolate HUD clusters with CSS `contain: layout style` (or `contain: strict` on fixed-size slots)** so text or transform changes inside one cluster never invalidate the rest of the document.
4. **Diff against committed shadow state** using integer snapping for text and epsilon checks (`Math.abs(next - prev) > 0.001`) for compositor transforms (`translate3d`, `scaleX`, `opacity`).

## Implementation (HTML/CSS/JS + Canvas)

```html
<div class="hud-viewport" id="hud-viewport">
  <div class="hud-cluster" id="cluster-vitals">
    <div class="bar-fill" id="stamina-fill"></div>
    <span class="hud-num" id="fps-counter">60</span>
  </div>
  <div class="reticle" id="aim-reticle" aria-hidden="true"></div>
</div>
```

```css
.hud-viewport {
  position: fixed;
  inset: 0;
  pointer-events: none;
  contain: layout size style;
}

.hud-cluster {
  position: absolute;
  top: 16px;
  left: 16px;
  width: 220px;
  padding: 8px;
  background: rgba(15, 23, 42, 0.85);
  border-radius: 6px;
  contain: layout style paint;
}

.bar-fill {
  height: 10px;
  background: #38bdf8;
  transform-origin: left center;
  will-change: transform;
}

.hud-num {
  display: inline-block;
  min-width: 4ch;
  text-align: right;
  color: #f8fafc;
  font-variant-numeric: tabular-nums;
  font-feature-settings: "tnum" 1;
}

.reticle {
  position: absolute;
  top: 0;
  left: 0;
  width: 24px;
  height: 24px;
  margin-left: -12px;
  margin-top: -12px;
  border: 2px solid #f8fafc;
  border-radius: 50%;
  will-change: transform;
  contain: strict;
}
```

```js
export function createBatchedHud(viewportEl) {
  const els = {
    staminaFill: document.getElementById("stamina-fill"),
    fpsCounter: document.getElementById("fps-counter"),
    reticle: document.getElementById("aim-reticle"),
  };

  // Geometry measured out-of-band via ResizeObserver — never inside rAF
  const bounds = { width: viewportEl.clientWidth, height: viewportEl.clientHeight };
  const ro = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (rect) {
      bounds.width = rect.width;
      bounds.height = rect.height;
    }
  });
  ro.observe(viewportEl);

  const cache = {
    stamina: -1,
    fps: -1,
    rx: Number.NaN,
    ry: Number.NaN,
  };

  function commit(state) {
    const stamina = Math.max(0, Math.min(1, state.stamina));
    if (Math.abs(stamina - cache.stamina) > 0.002) {
      els.staminaFill.style.transform = `scaleX(${stamina.toFixed(3)})`;
      cache.stamina = stamina;
    }

    const fps = Math.round(state.fps);
    if (fps !== cache.fps) {
      els.fpsCounter.textContent = String(fps);
      cache.fps = fps;
    }

    const rx = Math.round(state.reticleNormX * bounds.width * 2) / 2;
    const ry = Math.round(state.reticleNormY * bounds.height * 2) / 2;
    if (rx !== cache.rx || ry !== cache.ry) {
      els.reticle.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
      cache.rx = rx;
      cache.ry = ry;
    }
  }

  return {
    commit,
    destroy: () => ro.disconnect(),
  };
}
```

### When to Switch from DOM to Canvas 2D

Keep DOM for `< 30` simultaneous moving HUD elements with rich typography, accessibility semantics, and crisp borders. Above ~40 independent per-frame elements (hundreds of floating combat numbers, dense radar dots), move the high-frequency layer onto an overlay `<canvas>` so you do zero DOM mutations per frame.

## Input & Accessibility Parity

- **No Frame-Rate AT Spam:** Only update ARIA attributes (`aria-valuenow`) at meaningful quantized intervals (e.g., every 5% or on discrete state changes), never on fractional per-frame interpolation.
- **Sub-pixel Stability:** Rounding `translate3d` coordinates to whole or half CSS pixels (`Math.round(v * 2) / 2`) prevents blurry text/strokes on 1x and 2x displays.
- **Reduced Motion:** Under `prefers-reduced-motion: reduce`, throttle or freeze non-essential moving decorations (like swaying reticles) while keeping core telemetry instant.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Updating `Label.text` inside a `Container` forces container re-sort; keep high-frequency counters inside fixed-size `Control` nodes (`layout_mode = 3` anchors, not auto-shrinking `HBoxContainer` children) and dirty-check integer strings before assigning `.text`.
- **Unity (`UI Toolkit`):** `VisualElement.style.left/top` triggers Yoga layout each change; prefer `style.translate` and `style.scale` for 60 fps updates, and cache `Q<Label>()` references in `OnEnable()` rather than querying per `Update()`.
- **Unreal (`CommonUI`):** Use `UWidget::SetRenderTranslation()` / `SetRenderScale()` (render transforms) instead of `CanvasPanelSlot::SetPosition()` for 60 fps motion, and use Invalidation Boxes (`UInvalidationBox`) around static HUD clusters so only dynamic leaves re-paint.

## Target / Fallback Policy

- **Primary (`web-dom`):** Cached DOM refs + `ResizeObserver` geometry cache + `contain: layout style` + `transform: translate3d()/scaleX()` + dirty-check cache.
- **High-entity fallback (`web-canvas`):** Migrate particle-like HUD telemetry (damage popups, 50+ unit nameplates) into a single HiDPI overlay `<canvas>` while keeping low-frequency HUD chrome in DOM.
- **Browser Fallback (No `ResizeObserver`):** Update `bounds` inside a debounced `window.addEventListener("resize", ...)` handler—still outside `requestAnimationFrame`.
