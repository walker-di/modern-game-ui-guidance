---
id: tv-ultrawide-and-notch-safe-zones
title: TV Overscan, Ultrawide & Mobile Notch Safe Zones
category: layout-scaling
description: Protect HUD edges from phone cutouts, console TV overscan, and 32:9 ultrawide neck-strain using env(safe-area-inset-*), configurable overscan padding, and centered HUD corridors.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - layout-scaling
  - safe-area
  - overscan
  - ultrawide
  - notch
  - mobile
xagRefs:
  - XAG-109
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

Edge-pinned HUD layouts fail across modern hardware extremes:

1. **Ignoring `viewport-fit=cover` and `env(safe-area-inset-*)`:** On iPhone/Android landscape modes, health bars and pause buttons sit directly behind the Dynamic Island, camera punch-hole, or bottom home swipe pill.
2. **Legacy `100vh` clipping:** Using `height: 100vh` on mobile browsers causes bottom hotbars to disappear beneath floating URL bars until the user scrolls.
3. **32:9 Ultrawide corner isolation:** Pinning the minimap to `right: 16px` and health to `left: 16px` on a `5120x1440` monitor forces players to physically turn their heads left and right during combat.
4. **No TV overscan margin:** Living-room TVs with default overscan crop `3%`–`5%` off all four screen edges, slicing corner ammo counters in half.

## The Modern Pattern

Layer **three safe-zone constraints** onto the HUD frame while letting the underlying gameplay `<canvas>` remain full-bleed `100% × 100dvh`:

1. **Hardware Cutout Protection:** Add `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />` and compute edge padding using `max(baseMargin, env(safe-area-inset-*))`.
2. **Configurable TV / User Safe-Area Margin (`--safe-margin-pct`):** Expose a `0%`–`8%` HUD Margin slider (default `4%` on TV-10ft, `1.5%` on desktop) layered cleanly via `max(...)`.
3. **Ultrawide HUD Aspect Clamp (`max-width` Corridor):** Keep the 3D/2D `<canvas>` stretching across the full `21:9` or `32:9` display for immersion, while constraining the `.hud-safe-frame` container to `max-width: min(100%, calc(100dvh * 16 / 9))` (or `21 / 9` user choice) with `margin-inline: auto`.

## Implementation (HTML/CSS/JS + Canvas)

```html
<div class="stage">
  <canvas id="world" aria-label="Full-bleed game viewport"></canvas>

  <div class="hud-safe-zone" id="hud-safe-zone">
    <div class="hud-top">
      <div class="hud-box">HP 100</div>
      <div class="hud-box">Wave 04</div>
    </div>
    <div class="hud-bottom">
      <div class="hud-box">Skill Bar [1] [2] [3]</div>
    </div>
  </div>
</div>
```

```css
:root {
  --hud-base-pad: 16px;
  --hud-overscan-x: 0vw;
  --hud-overscan-y: 0dvh;
  --hud-corridor-ratio: calc(16 / 9);
}

.stage {
  position: relative;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: #070b14;
}

#world {
  display: block;
  width: 100%;
  height: 100%;
  touch-action: none;
}

.hud-safe-zone {
  position: fixed;
  inset: 0;
  margin-inline: auto;
  /* Keep ultrawide HUD within 16:9 central peripheral corridor */
  max-width: calc(100dvh * var(--hud-corridor-ratio));
  pointer-events: none;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding-top: max(var(--hud-base-pad), var(--hud-overscan-y), env(safe-area-inset-top));
  padding-right: max(var(--hud-base-pad), var(--hud-overscan-x), env(safe-area-inset-right));
  padding-bottom: max(var(--hud-base-pad), var(--hud-overscan-y), env(safe-area-inset-bottom));
  padding-left: max(var(--hud-base-pad), var(--hud-overscan-x), env(safe-area-inset-left));
}

.hud-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 12px;
}

.hud-bottom {
  display: flex;
  justify-content: center;
}

.hud-box {
  pointer-events: auto;
  padding: 10px 14px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.2);
  color: #f8fafc;
  font-variant-numeric: tabular-nums;
}
```

```js
export function applySafeZonePreferences({ overscanPct = 0, ultrawideClamp = "16/9" } = {}) {
  const root = document.documentElement.style;
  root.setProperty("--hud-overscan-x", `${overscanPct}vw`);
  root.setProperty("--hud-overscan-y", `${overscanPct}dvh`);
  root.setProperty("--hud-corridor-ratio", ultrawideClamp === "full" ? "100" : ultrawideClamp);
}
```

## Input & Accessibility Parity

- **Full-Bleed Backdrop, Safe-Zone Interaction:** Never clip the game world inside the safe zone—only pull *HUD telemetry and interactive controls* inward so the visual world stays immersive edge-to-edge (`XAG-109`).
- **Ultrawide Option (`16:9` vs `21:9` vs `Full`):** Some ultrawide players explicitly prefer `21:9` or `Full` HUD spread; default to `16:9` corridor (`<= 1.78` aspect) and expose a 3-option setting.
- **Touch Reachability on Large Phones:** Pulling controls inward by `env(safe-area-inset-*) + 16px` also keeps buttons away from accidental palm edge touches on curved-glass screens.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Query `DisplayServer.get_display_safe_area()` (`Rect2i`) in `_ready()` and `size_changed`, convert screen coordinates to viewport margins on a root `MarginContainer`, and apply an `AspectRatioContainer` (`ratio = 1.777`, `stretch_mode = STRETCH_FIT` or `STRETCH_HEIGHT_CONTROLS_WIDTH`) for ultrawide HUD centering while leaving the world `Camera2D`/`Camera3D` uncropped.
- **Unity (`UI Toolkit`):** Compute normalized `Screen.safeArea` insets (`xMin`, `Screen.width - xMax`, etc.), convert via `RuntimePanelUtils.ScreenToPanel`, and clamp HUD root `max-width` to `panelHeight * (16f / 9f)` with `align-self: center`.
- **Unreal (`CommonUI`):** Wrap HUD overlays in `USafeZone` (reads hardware cutouts + `r.DebugSafeZone.TitleRatio` overscan) inside a `USizeBox` with `MaxDesiredWidth` updated dynamically on viewport resize (`ViewportHeight * 1.778f`).

## Target / Fallback Policy

- **Primary (`web-dom`):** `100dvh` + `viewport-fit=cover` + `env(safe-area-inset-*)` + CSS `max-width: calc(100dvh * 16 / 9)` corridor + configurable `--hud-overscan-*`.
- **Fallback (Older browsers without `dvh` or `env()`):** Declare `height: 100vh;` immediately before `height: 100dvh;`, and `max(16px, ...)` safely resolves when `env(safe-area-inset-*)` evaluates to `0px`.
- **`.mguirc` `viewports: ["tv-10ft"]`:** Default `overscanPct` to `3.5`–`4.0` (`~92%` title-safe frame) on TV-10ft profiles.
