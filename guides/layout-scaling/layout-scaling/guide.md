---
id: layout-scaling
title: Safe Zones, Scaling & Ergonomic Viewport Architecture
category: layout-scaling
description: Design resolution-independent game UI that adapts cleanly across mobile notches, handhelds, desktop monitors, ultrawide 21:9/32:9 screens, and 10-foot TVs.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - layout-scaling
  - safe-zone
  - responsive
  - ultrawide
  - 10-foot
  - handheld
xagRefs:
  - XAG-101
  - XAG-109
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

AI-generated game interfaces treat screens as a static `1920x1080` or `1280x720` box:

1. **`height: 100vh` mobile overflow:** On iOS/Android browsers, `100vh` equals the largest viewport height and extends beneath the bottom browser bar or home indicator, slicing off the bottom HUD bar.
2. **Corner-hugging on ultrawides & notched phones:** Pinning `top: 16px; left: 16px` pushes health bars under Dynamic Island / camera cutouts on phones, or `1.4 meters` apart to the outer edges of a `32:9` Samsung Odyssey monitor where players cannot track vitals peripherally.
3. **Unscaled pixel typography:** `13px` body text looks fine 50 cm from a laptop, becomes tiny on a 4K display without DPI scaling, and is completely unreadable from 3 meters (10 feet) on a living-room TV.
4. **Stretching `transform: scale()` on the entire UI:** Uniformly zooming a `1280x720` fixed div breaks crisp text alignment, blurs borders, and creates misaligned pointer hitboxes on non-16:9 screens.

## The Modern Pattern

Treat game UI layout as a **three-zone ergonomic coordinate system** rather than raw pixels:

1. **Dynamic Viewport Height (`100dvh`) + `viewport-fit=cover`:** Use `height: 100dvh` (with `100vh` fallback declared first) and `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">` so full-screen stages hug the visible viewport without scrolling.
2. **Composable Safe-Zone Inset Envelope:**
   - Hardware safe-area insets: `env(safe-area-inset-*)` (notches, rounded corners, home indicators).
   - User-configurable **TV Overscan / Ultrawide HUD Inset** (`--hud-inset-x`, `--hud-inset-y`), defaulting to `3.5%`–`5%` on TV (`10ft`) and capping HUD max-width to `<= 2560px` (`16:9` or `21:9` central action corridor) on `32:9` ultrawides.
3. **Fluid Root Scale + Clamped Typography (`clamp()`):** Drive spacing and font sizes with a `--ui-scale` user multiplier (`0.85`–`1.5`) multiplied by viewport-aware `clamp()` tokens (`--text-hud`, `--text-menu`, `--text-caption`) tuned per viewing distance (`desktop`, `handheld`, `mobile`, `tv-10ft`).
4. **Anchor-Based Corner/Edge Clusters (Not Absolute Coordinates):** Anchor HUD clusters to edges via CSS Grid / Flexbox inside the safe-zone container rather than fixed pixel offsets (`left: 1640px`).

## Implementation (HTML/CSS/JS + Canvas)

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />

<div class="game-viewport" data-profile="desktop">
  <canvas id="game-canvas"></canvas>
  <div class="hud-safe-frame">
    <header class="hud-row hud-row--top">
      <div class="hud-cluster">HP / Stamina</div>
      <div class="hud-cluster">Minimap</div>
    </header>
    <footer class="hud-row hud-row--bottom">
      <div class="hud-cluster">Hotbar</div>
    </footer>
  </div>
</div>
```

```css
:root {
  --ui-scale: 1;
  --overscan-x: 0px;
  --overscan-y: 0px;
  --hud-max-width: 1920px;
  --hud-pad: calc(clamp(12px, 1.5vw, 28px) * var(--ui-scale));
}

.game-viewport[data-profile="tv-10ft"] {
  --overscan-x: 4vw;
  --overscan-y: 4dvh;
  --ui-scale: 1.25;
}

.game-viewport {
  position: relative;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: #090e1a;
}

#game-canvas {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
}

.hud-safe-frame {
  position: fixed;
  inset: 0;
  margin-inline: auto;
  max-width: var(--hud-max-width);
  pointer-events: none;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding-top: max(var(--hud-pad), var(--overscan-y), env(safe-area-inset-top));
  padding-right: max(var(--hud-pad), var(--overscan-x), env(safe-area-inset-right));
  padding-bottom: max(var(--hud-pad), var(--overscan-y), env(safe-area-inset-bottom));
  padding-left: max(var(--hud-pad), var(--overscan-x), env(safe-area-inset-left));
}

.hud-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
}

.hud-row--bottom {
  justify-content: center;
  align-items: flex-end;
}

.hud-cluster {
  pointer-events: auto;
  padding: calc(10px * var(--ui-scale)) calc(14px * var(--ui-scale));
  font-size: calc(clamp(14px, 1.25vw, 20px) * var(--ui-scale));
  background: rgba(15, 23, 42, 0.85);
  color: #f8fafc;
  border-radius: 8px;
}
```

## Input & Accessibility Parity

- **HUD Scale & Safe-Zone Sliders (`XAG-101`, `XAG-109`):** Provide an in-game slider for HUD Scale (`85%`–`150%`) and Screen Margin (`0%`–`10%`) so low-vision players and TV owners can tune readability without re-authoring layouts.
- **No Horizontal Overflow at 200% Zoom:** Test menus under `1280x720` and `200%` text scaling (`rem`-driven widths, `flex-wrap: wrap`, `min()` width bounds) so buttons never clip off-screen.
- **Profile Auto-Detection + Override:** Infer coarse defaults (`matchMedia("(pointer: coarse)")` + screen width) while letting users pick Desktop / Handheld / TV-10ft presets explicitly.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Configure `ProjectSettings` `display/window/stretch/mode = "canvas_items"` and `aspect = "expand"`, wrap HUD roots inside a `MarginContainer` whose margins bind to `DisplayServer.get_display_safe_area()` plus user overscan and ultrawide max-width centering.
- **Unity (`UI Toolkit`):** Set `PanelSettings.scaleMode = ScaleMode.ScaleWithScreenSize` (`referenceResolution = 1920x1080`, `match = 0.5f`), and apply `Screen.safeArea` deltas + ultrawide aspect clamping to the root HUD `MarginContainer` style.
- **Unreal (`CommonUI`):** Wrap top-level HUD panels in `USafeZone` (which automatically reads platform title-safe / notch areas) inside an `UOverlay` constrained by a `USizeBox` (`MaxDesiredWidth` for `21:9`/`32:9` centering) and Unreal's project DPI Curve.

## Target / Fallback Policy

- **Primary (`web-dom`):** `100dvh` (`100vh` fallback) + `env(safe-area-inset-*)` + `max-width` ultrawide HUD corridor + `--ui-scale` CSS custom properties.
- **Canvas (`web-canvas`):** Compute a `safeRect = { x, y, width, height }` in CSS coordinates from `getComputedStyle()` padding / `ResizeObserver`, clamping all HUD draws inside `safeRect`.
- **`.mguirc` `viewports` check:** Verify layout against every listed profile in `.mguirc.viewports` (`desktop`, `handheld`, `mobile`, `tv-10ft`) before closing UI tasks.
