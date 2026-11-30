---
id: pointer-passthrough-hud-layer
title: Pointer Pass-Through HUD Layering
category: hud
description: Prevent full-screen HUD overlays from intercepting mouse, pen, and touch input meant for the underlying game canvas while keeping interactive HUD buttons clickable.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - hud
  - pointer-events
  - input-routing
  - layering
  - touch
xagRefs:
  - XAG-104
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

When building a HUD on top of a full-bleed `<canvas>` or 3D viewport, AI commonly wraps the HUD in a `position: fixed; inset: 0;` container and forgets how CSS hit-testing works:

1. **Dead zones across the entire viewport:** Because `pointer-events` defaults to `auto`, an invisible `div.hud-overlay` spanning `100% x 100%` absorbs every `pointerdown`, `mousemove`, `wheel`, and `touchstart` event. Clicking to shoot, dragging to pan the camera, or hovering over world units silently stops working.
2. **Accidental blocking by flex/grid gutters:** Even if the root sets `pointer-events: none`, setting `pointer-events: auto` on a wide `.hud-top-bar` or `.hud-bottom-dock` blocks the empty transparent gaps *between* buttons.
3. **Scroll & zoom leakage on touch:** Leaving default `touch-action: auto` on the canvas or HUD surfaces causes mobile browsers to intercept drags for page scrolling or double-tap zoom.
4. **Focus/hit mismatch on disabled controls:** A hidden modal backdrop with `opacity: 0` still blocks pointer input unless `pointer-events: none` or `inert` / `display: none` is applied.

## The Modern Pattern

Adopt strict **leaf-level pointer opt-in**:

- **Root & Layout Containers Always Pass Through:** Every full-screen HUD root, flex row, grid track, and decorative container sets `pointer-events: none`.
- **Interactive Leaves Opt In Individually:** Only actual interactive widgets (`button`, `[role="button"]`, clickable minimap canvas, draggable inventory slot) declare `pointer-events: auto`.
- **Explicit Modal Barrier Switching:** When a pause menu or dialog opens, toggle an explicit `data-modal-open="true"` state (or native `<dialog>` / `inert` on gameplay layers) so the backdrop intentionally becomes `pointer-events: auto` and traps pointer/keyboard input cleanly.
- **Canvas Gesture Ownership:** Set `touch-action: none` and `user-select: none` on the gameplay `<canvas>` and interactive touch controls so drags never trigger browser pan/zoom or accidental text selection.

## Implementation (HTML/CSS/JS + Canvas)

```html
<main class="viewport">
  <canvas id="game-canvas" tabindex="0" aria-label="Playable game world"></canvas>

  <div class="hud-root" id="hud-root">
    <div class="hud-top">
      <div class="hud-card" aria-label="Score">Score: <span id="score">00420</span></div>
      <div class="hud-actions">
        <button type="button" class="hud-btn" id="ping-btn">Ping Map</button>
        <button type="button" class="hud-btn" id="pause-btn">Pause</button>
      </div>
    </div>

    <div class="hud-bottom">
      <div class="hotbar" role="toolbar" aria-label="Quick slots">
        <button type="button" class="hud-btn hotbar-slot" data-slot="1">1</button>
        <button type="button" class="hud-btn hotbar-slot" data-slot="2">2</button>
        <button type="button" class="hud-btn hotbar-slot" data-slot="3">3</button>
      </div>
    </div>
  </div>

  <div class="pause-backdrop" id="pause-backdrop" hidden>
    <div class="pause-panel" role="dialog" aria-modal="true" aria-labelledby="pause-title">
      <h2 id="pause-title">Paused</h2>
      <button type="button" class="hud-btn" id="resume-btn">Resume</button>
    </div>
  </div>
</main>
```

```css
.viewport {
  position: relative;
  width: 100%;
  height: 100dvh;
  overflow: hidden;
}

#game-canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
  user-select: none;
}

.hud-root {
  position: fixed;
  inset: 0;
  z-index: 10;
  pointer-events: none;
  user-select: none;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 16px;
}

.hud-top,
.hud-actions,
.hud-bottom,
.hotbar {
  display: flex;
  gap: 8px;
  pointer-events: none;
}

.hud-top { justify-content: space-between; align-items: flex-start; }
.hud-bottom { justify-content: center; }

.hud-card {
  pointer-events: none;
  padding: 8px 12px;
  background: rgba(15, 23, 42, 0.85);
  color: #f8fafc;
  border-radius: 6px;
  font-variant-numeric: tabular-nums;
}

.hud-btn {
  pointer-events: auto;
  touch-action: manipulation;
  min-width: 44px;
  min-height: 44px;
  padding: 8px 14px;
  background: #1e293b;
  color: #f8fafc;
  border: 1px solid rgba(255, 255, 255, 0.3);
  border-radius: 6px;
  cursor: pointer;
}

.hud-btn:focus-visible {
  outline: 3px solid #38bdf8;
  outline-offset: 2px;
}

.pause-backdrop {
  position: fixed;
  inset: 0;
  z-index: 30;
  background: rgba(2, 6, 23, 0.72);
  display: grid;
  place-items: center;
  pointer-events: auto;
}

.pause-backdrop[hidden] {
  display: none;
  pointer-events: none;
}
```

```js
export function wireHudInputIsolation(canvas, hudRoot, pauseBackdrop) {
  canvas.addEventListener("pointerdown", (e) => {
    if (!pauseBackdrop.hidden) return;
    canvas.setPointerCapture?.(e.pointerId);
    canvas.focus({ preventScroll: true });
  });

  // Prevent pointer clicks on HUD buttons from triggering canvas-level document listeners
  hudRoot.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".hud-btn")) {
      e.stopPropagation();
    }
  });
}
```

## Input & Accessibility Parity

- **Keyboard Focus Safety:** Clicking an interactive HUD button (`#ping-btn`) leaves keyboard focus on that button unless you return focus or separate keyboard shortcuts cleanly; in real-time games, either restore focus to `#game-canvas` after activating a quick-slot button or bind global `window` gameplay hotkeys only when no modal/input field is active.
- **Touch Target Isolation:** Keep `>= 8px` gaps between interactive `.hud-btn` elements and ensure non-interactive telemetry badges never swallow touch starts over the camera drag area.
- **Modal Isolation (`inert`):** When `#pause-backdrop` opens, set `hudRoot.inert = true` and `canvas.inert = true` (or use `<dialog>.showModal()`) so keyboard/gamepad/screen-reader focus cannot leak behind the pause overlay.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Set `mouse_filter = MOUSE_FILTER_IGNORE` on `HUDRoot`, `HBoxContainer`, `VBoxContainer`, and `MarginContainer`. Leave `MOUSE_FILTER_STOP` only on `Button` / `TextureButton` leaves (`MOUSE_FILTER_PASS` if a container itself handles hover tooltips while letting clicks fall through unconsumed).
- **Unity (`UI Toolkit`):** Set `root.pickingMode = PickingMode.Ignore` and propagate `PickingMode.Ignore` to all layout containers and labels; set `button.pickingMode = PickingMode.Position` exclusively on clickable controls. Ensure `PanelSettings` sorting order sits above world raycasters without an invisible `Image` raycast target blocking Input System pointer hits.
- **Unreal (`CommonUI`):** Use `ESlateVisibility::SelfHitTestInvisible` on root HUD canvases, `Overlay`s, and `HorizontalBox`/`VerticalBox` wrappers, and `ESlateVisibility::HitTestInvisible` on static text/icons. Interactive `UCommonButtonBase` widgets remain `ESlateVisibility::Visible`.

## Target / Fallback Policy

- **Primary (`web-dom`):** CSS `pointer-events: none` on all HUD containers + `pointer-events: auto` on interactive leaf controls + `[hidden]`/`inert` on closed modals.
- **Fallback (Legacy browsers without `inert`):** Manually toggle `tabindex="-1"` and `aria-hidden="true"` on background HUD buttons when the modal backdrop is active.
- **`.mguirc` `inputs` check:** If `inputs` includes `"touch"`, enforce `touch-action: none` on the gameplay canvas and `min-width/height: 48px` on `.hud-btn` leaves.
