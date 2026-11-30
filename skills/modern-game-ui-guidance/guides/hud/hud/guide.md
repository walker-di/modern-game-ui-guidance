---
id: hud
title: Real-Time HUD Architecture & 60fps Budget
category: hud
description: Structure real-time game HUD overlays with compositor-only updates, pointer pass-through layering, and deterministic frame budgets across DOM and Canvas.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - hud
  - architecture
  - performance
  - compositor
  - pointer-events
  - game-loop
xagRefs:
  - XAG-101
  - XAG-109
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

When asked to build a real-time game HUD, general-purpose web templates treat the HUD like a SaaS dashboard overlaid on a page:

1. **Main-thread layout thrashing every frame:** Writing `element.textContent`, reading `element.offsetWidth`, and mutating `style.width` or `style.top` inside `requestAnimationFrame` forces synchronous style recalculation and layout every tick—burning 4–10 ms of a 16.67 ms (60 Hz) or 8.33 ms (120 Hz) frame budget.
2. **Input-blocking full-screen wrappers:** A `<div class="hud-root">` with `position: fixed; inset: 0` defaults to `pointer-events: auto`, silently swallowing mouse clicks, hover rays, and touch drags meant for the underlying `<canvas>` or 3D viewport.
3. **Unisolated DOM subtrees:** Updating a damage counter or minimap blip triggers reflow across unrelated HUD clusters because widgets lack `contain: layout style` or compositor promotion.
4. **Coupling simulation state directly to DOM nodes:** Polling `querySelector` per frame and rewriting identical strings/styles every tick causes GC churn and invalidates paint layers even when HUD values did not change.

## The Modern Pattern

A production game HUD separates **simulation state** from **retained HUD presentation**, routes all continuous motion onto the GPU compositor (`transform`, `opacity`, `clip-path` where supported, or batched Canvas 2D draws), and enforces strict pointer pass-through:

- **Frame Budget Allocation:** Reserve at most **1.0–1.5 ms** per frame on the main thread for HUD diffing and commit at 60 fps (`<= 0.7 ms` at 120 Hz). Keep heavy simulation, physics, and WebGL draw calls decoupled from HUD DOM writes.
- **Dirty-Flag Retained State:** Cache last-committed HUD values (`lastHp`, `lastAmmo`, `lastScore`). Skip DOM/Canvas writes when quantized display values have not changed.
- **Three-Layer Z-Architecture:**
  1. **World/Render Layer (`z-index: 0`):** `<canvas>` or WebGL viewport receiving all gameplay pointer and touch events (`touch-action: none`).
  2. **Passive Telemetry HUD (`z-index: 10`):** Health, stamina, ammo, minimap, markers—`pointer-events: none` on the root and all non-interactive descendants; `contain: layout style`.
  3. **Interactive HUD & Modal Layer (`z-index: 20+`):** Action bars, clickable map pings, pause triggers—container remains `pointer-events: none`, while only actual interactive controls opt back in with `pointer-events: auto`.
- **Single-Pass Read/Write Scheduling:** If layout geometry (like viewport bounds) must be read, measure exclusively inside `ResizeObserver` callbacks—never inside the `requestAnimationFrame` render tick.

## Implementation (HTML/CSS/JS + Canvas)

### DOM Overlay Layering + Dirty-Checked HUD Commit

```html
<div class="game-stage">
  <canvas id="world" aria-label="Game viewport"></canvas>

  <div class="hud-layer" role="region" aria-label="Player HUD">
    <section class="hud-cluster hud-top-left" aria-label="Vitals">
      <div class="hp-track" role="progressbar" aria-label="Health" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">
        <div class="hp-trail" id="hp-trail"></div>
        <div class="hp-fill" id="hp-fill"></div>
      </div>
      <span class="hud-counter" id="hp-text">100</span>
    </section>

    <div class="hud-cluster hud-top-right">
      <button type="button" class="hud-interactive" id="pause-btn" aria-label="Pause game">
        Pause (Esc)
      </button>
    </div>
  </div>
</div>
```

```css
.game-stage {
  position: relative;
  width: 100%;
  height: 100dvh;
  overflow: hidden;
  background: #0b0f17;
}

#world {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
}

.hud-layer {
  position: fixed;
  inset: 0;
  z-index: 10;
  pointer-events: none;
  padding: max(16px, env(safe-area-inset-top))
           max(16px, env(safe-area-inset-right))
           max(16px, env(safe-area-inset-bottom))
           max(16px, env(safe-area-inset-left));
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  grid-template-rows: auto 1fr auto;
  contain: layout style;
}

.hud-cluster {
  contain: layout style;
}

.hud-interactive {
  pointer-events: auto;
}

.hp-track {
  position: relative;
  width: 240px;
  height: 14px;
  background: rgba(15, 23, 42, 0.8);
  border: 1px solid rgba(255, 255, 255, 0.25);
  overflow: hidden;
}

.hp-trail,
.hp-fill {
  position: absolute;
  inset: 0;
  transform-origin: left center;
  will-change: transform;
}

.hp-trail { background: #f59e0b; }
.hp-fill  { background: #22c55e; }

.hud-counter {
  font-variant-numeric: tabular-nums;
  font-feature-settings: "tnum" 1;
}
```

```js
export function createHudController(refs) {
  const committed = {
    hpRatio: -1,
    trailRatio: -1,
    hpInt: -1,
  };

  return function commitHud(state) {
    const hpInt = Math.ceil(state.hp);
    const hpRatio = Math.max(0, Math.min(1, state.hp / state.maxHp));
    const trailRatio = Math.max(hpRatio, Math.min(1, state.trailHp / state.maxHp));

    if (Math.abs(hpRatio - committed.hpRatio) > 0.001) {
      refs.hpFill.style.transform = `scaleX(${hpRatio.toFixed(4)})`;
      committed.hpRatio = hpRatio;
    }
    if (Math.abs(trailRatio - committed.trailRatio) > 0.001) {
      refs.hpTrail.style.transform = `scaleX(${trailRatio.toFixed(4)})`;
      committed.trailRatio = trailRatio;
    }
    if (hpInt !== committed.hpInt) {
      refs.hpText.textContent = String(hpInt);
      refs.hpTrack.setAttribute("aria-valuenow", String(hpInt));
      committed.hpInt = hpInt;
    }
  };
}
```

### Canvas 2D / Hybrid Split Strategy

When rendering >40 moving elements per frame (floating damage numbers, radar blips, world-space reticles), draw those high-frequency primitives onto a dedicated HiDPI overlay `<canvas>` while keeping static/low-frequency typography, menus, and accessible controls in DOM.

## Input & Accessibility Parity

- **Pointer / Touch:** Never block canvas drag or click targeting with HUD wrappers. Keep interactive HUD buttons >= `44x44px` (`48x48px` recommended on touch) with generous margins so thumb taps do not misfire world clicks.
- **Keyboard / Gamepad:** Interactive HUD triggers (like Pause or Quick-Use bar) must remain reachable via dedicated shortcut keys (`Escape`, `Start`) and optional HUD focus cycling (`Tab` / `View`), without stealing focus during active gameplay.
- **Screen Readers:** Do not attach `aria-live="polite"` to per-frame counters; update `aria-valuenow` or polite announcements only on discrete milestones (e.g., low-health threshold crossing `< 25%`).
- **Reduced Motion:** Under `@media (prefers-reduced-motion: reduce)`, snap animated HUD trails and suppress decorative pulses while preserving immediate state changes.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Place HUD inside a `CanvasLayer` (`layer = 1`). Set `mouse_filter = Control.MOUSE_FILTER_IGNORE` on root containers and passive labels/bars; set `Control.MOUSE_FILTER_STOP` only on clickable buttons. Group high-frequency labels without dynamic `Container` auto-sizing so text changes never trigger ancestor layout passes.
- **Unity (`UI Toolkit`):** On the HUD `UIDocument`'s root `VisualElement` and passive containers, set `pickingMode = PickingMode.Ignore`; set `PickingMode.Position` on interactive buttons only. Avoid mutating `style.width` in `Update()`—prefer `style.scale` (`Scale`) or `style.translate` (`Translate`) to avoid Yoga layout recalculation.
- **Unreal (`CommonUI`):** Keep the gameplay HUD widget hierarchy `ESlateVisibility::SelfHitTestInvisible` (or `HitTestInvisible` on pure display leaves) so viewport mouse/touch input passes through. Use `UCommonNumericTextBlock` for interpolated numbers without layout jitter and bind inputs through `UCommonActionWidget`.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"`:** Use DOM HUD with `contain: layout style`, compositor `transform`/`opacity` updates, and `pointer-events: none` root layers.
- **`.mguirc` `runtime: "web-canvas"`:** Render high-churn HUD elements (markers, minimap, damage numbers) in a scaled HiDPI `<canvas>` (`pointer-events: none`), retaining a minimal DOM overlay for accessible menus, focus management, and screen-reader announcements.
- **`.mguirc` `a11yBaseline: "xag-strict"`:** Enforce discrete milestone announcements, `>= 4.5:1` contrast on HUD plates (`rgba(15, 23, 42, 0.85)` scrim behind telemetry), and user-configurable HUD scale (`100%`–`150%`).
