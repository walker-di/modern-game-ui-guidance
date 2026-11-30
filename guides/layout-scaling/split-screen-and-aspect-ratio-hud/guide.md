---
id: split-screen-and-aspect-ratio-hud
title: Split-Screen & Extreme Aspect Ratio HUD
category: layout-scaling
description: Build adaptive HUD layouts using CSS Container Queries and per-pane scaling so 2-player, 4-player split-screen, and 9:16 portrait viewports never overlap or clip.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - layout-scaling
  - split-screen
  - container-queries
  - aspect-ratio
  - portrait
  - responsive
xagRefs:
  - XAG-101
  - XAG-109
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

Using global `@media (min-width: ...)` queries and `position: fixed; inset: 0` fails the instant a screen splits into multiple player viewports or switches aspect ratio:

1. **`position: fixed` escapes the split-screen pane:** In 2-player horizontal (`1920x540` per player) or 4-player quad (`960x540`) split-screen, `position: fixed` pins Player 2's HUD onto Player 1's screen!
2. **Viewport `@media` queries lie to sub-panes:** The full window is `1920px` wide, so `@media (min-width: 1200px)` triggers wide desktop HUD clusters inside a `960x540` quad pane—causing left/right HUD cards to collide in the middle of the crosshair.
3. **Portrait `9:16` vs. Landscape `16:9` collision:** Fixed horizontal hotbars clip off the sides on mobile portrait screens, while top-to-bottom stacked panels eat half of a short `1920x540` split-screen strip.

## The Modern Pattern

Scope every player's HUD to its **own pane (`position: absolute; inset: 0; container-type: size;`)** and adapt using **CSS Container Queries (`@container`)**:

1. **Pane-Relative Positioning:** Each player viewport wraps `<canvas>` + `.pane-hud` inside a `.player-pane` with `position: relative; container-type: size; container-name: hudpane; overflow: hidden;`. Never use `position: fixed` inside a multi-pane HUD.
2. **Container Aspect & Size Breakpoints (`@container hudpane ...`):**
   - **Short/Wide Split Strip (`max-height: 600px` or `aspect-ratio > 2.2`):** Compact vitals into single-row corner pills, move secondary hotbars to side edges or minimal badges, and hide redundant decorative frames.
   - **Narrow/Portrait Pane (`max-width: 560px` or `aspect-ratio < 1`):** Stack top telemetry vertically or collapse verbose labels into compact icon + tabular numeral badges, keeping the center `60%` sightline unobstructed.
   - **Quad Split (`max-width: 1000px` and `max-height: 600px`):** Bump minimum legible font floor slightly relative to pane size (`clamp(13px, 3cqh, 20px)`) so quad HUDs remain readable on a living-room TV.
3. **Per-Pane Shared Controls vs. Per-Player Telemetry:** Keep global state (match timer, shared pause overlay) in an outer stage layer above all panes, while per-player health, ammo, and minimap live inside each `.player-pane`.

## Implementation (HTML/CSS/JS + Canvas)

```html
<div class="split-stage" data-split="2p-vertical" id="split-stage">
  <section class="player-pane" aria-label="Player 1">
    <canvas class="pane-canvas"></canvas>
    <div class="pane-hud">
      <div class="pane-top">
        <div class="vitals-pill">P1 • <strong>100</strong> HP</div>
        <div class="ammo-pill">30 / 90</div>
      </div>
      <div class="pane-bottom">
        <div class="hotbar-pill">[1] [2] [3]</div>
      </div>
    </div>
  </section>

  <section class="player-pane" aria-label="Player 2">
    <canvas class="pane-canvas"></canvas>
    <div class="pane-hud">
      <div class="pane-top">
        <div class="vitals-pill">P2 • <strong>084</strong> HP</div>
        <div class="ammo-pill">18 / 60</div>
      </div>
      <div class="pane-bottom">
        <div class="hotbar-pill">[1] [2] [3]</div>
      </div>
    </div>
  </section>
</div>
```

```css
.split-stage {
  display: grid;
  width: 100%;
  height: 100dvh;
  gap: 2px;
  background: #020617;
}

.split-stage[data-split="1p"]          { grid-template: 1fr / 1fr; }
.split-stage[data-split="2p-vertical"] { grid-template: 1fr / 1fr 1fr; }
.split-stage[data-split="2p-horiz"]    { grid-template: 1fr 1fr / 1fr; }
.split-stage[data-split="4p-quad"]     { grid-template: 1fr 1fr / 1fr 1fr; }

.player-pane {
  position: relative;
  overflow: hidden;
  container-type: size;
  container-name: hudpane;
  background: #0b1120;
}

.pane-canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
}

.pane-hud {
  position: absolute;
  inset: 0;
  pointer-events: none;
  padding: clamp(8px, 2.5cqmin, 20px);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.pane-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 8px;
}

.pane-bottom {
  display: flex;
  justify-content: center;
}

.vitals-pill,
.ammo-pill,
.hotbar-pill {
  padding: clamp(5px, 1.4cqmin, 10px) clamp(8px, 2cqmin, 14px);
  border-radius: 6px;
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #f8fafc;
  font-size: clamp(13px, 2.8cqmin, 20px);
  font-variant-numeric: tabular-nums;
}

/* Wide horizontal split strip: collapse bottom hotbar compactly to bottom-right so center stays clear */
@container hudpane (aspect-ratio > 2.2) or (max-height: 440px) {
  .pane-bottom {
    justify-content: flex-end;
  }
}

/* Narrow / portrait pane: stack top vitals and ammo cleanly without collision */
@container hudpane (max-width: 480px) {
  .pane-top {
    flex-direction: column;
    align-items: stretch;
  }
  .ammo-pill {
    align-self: flex-end;
  }
}
```

## Input & Accessibility Parity

- **Per-Pane Input Ownership:** Route gamepad `index 0` to Player 1's pane and `index 1..3` to Player 2..4's panes; any player pressing `Start` opens the shared global pause menu tagged with *who* paused (`"Paused by Player 2"`).
- **Legible Minimums in 4P Quad:** Never let `cqmin` drop font size below `13px` (desktop) or `18px` (TV-10ft); simplify text labels (`Health` -> `HP`) in compact panes rather than shrinking text into illegibility.
- **Clear Pane Dividers:** Keep a `2px–4px` high-contrast divider between split viewports so adjacent player HUDs never visually bleed together.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Place each player's world `SubViewport` + `HUD` `Control` inside a `SubViewportContainer` inside a `GridContainer` (`columns = 1` or `2`). Each player's HUD uses `anchors` relative to its own `SubViewportContainer` bounds (`layout_mode = 1`), never `DisplayServer.window_get_size()`.
- **Unity (`UI Toolkit`):** Create one `UIDocument` per split-screen player `PanelSettings` (bound to that player's `Camera.targetTexture` or viewport rect), or size per-player root `VisualElement`s using `GeometryChangedEvent` on each pane container rather than `Screen.width/height`.
- **Unreal (`CommonUI`):** Use `UCommonGameViewportClient` with splitscreen player sub-widgets added via `AddPlayerWidgetToScreen` (`UGameViewportSubsystem::AddWidgetForPlayer`) so each `ULocalPlayer` HUD automatically scopes inside its allocated splitscreen viewport rect and safe zones.

## Target / Fallback Policy

- **Primary (`web-dom`):** `container-type: size` (`@container hudpane`) + `cqmin` fluid units + `clamp(13px, ..., 20px)` floor + `position: absolute; inset: 0` inside `.player-pane`.
- **Fallback (Browsers without `@container` style/aspect queries):** Observe each `.player-pane` with `ResizeObserver` and toggle `data-compact="true"` / `data-portrait="true"` attributes based on `rect.width / rect.height` and `rect.height < 460`.
- **`.mguirc` `viewports` check:** Verify both `1p` (`9:16` mobile portrait + `21:9` ultrawide) and `2p/4p` split layouts stay collision-free.
