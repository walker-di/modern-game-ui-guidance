---
id: hidpi-canvas-hud-rendering
title: HiDPI Canvas HUD Rendering & ResizeObserver Sizing
category: hud
description: Render razor-sharp 2D Canvas HUD overlays on Retina, 4K, and fractional-DPR displays using devicePixelRatio backing stores, ResizeObserver sizing, and crisp pixel alignment.
targets:
  - web-canvas
  - web-dom
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - hud
  - canvas
  - hidpi
  - devicepixelratio
  - resizeobserver
  - typography
xagRefs:
  - XAG-101
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

HTML `<canvas>` HUD overlays—minimaps, custom crosshairs, radar scopes, floating damage numbers—frequently ship blurry or distorted because AI treats `<canvas>` like a CSS box:

1. **Unscaled backing store:** Setting `canvas.style.width = "100%"` while leaving `canvas.width = 300; canvas.height = 150` stretches a 300×150 bitmap across a 1920×1080 or Retina display.
2. **Ignoring `window.devicePixelRatio`:** Even when code reads `clientWidth` and `clientHeight`, omitting `dpr = window.devicePixelRatio` renders 1x blurry strokes and smeared text on 2x/3x screens (macOS, phones, Steam Deck / Windows 150% scaling).
3. **Unclamped or uncapped DPR on 4K mobile screens:** Multiplying by `dpr = 4` on a full-screen 1080p mobile viewport allocates massive GPU textures and tanks fill-rate.
4. **Polling resize inside `rAF` or leaking DPR across monitor moves:** Checking `canvas.clientWidth` every frame causes layout thrash, while never listening for DPR changes leaves the canvas blurry when dragged onto an external HiDPI display.

## The Modern Pattern

Maintain **one authoritative backing-store resizer** backed by `ResizeObserver` (`devicePixelContentBoxSize` when available, else `contentRect` * clamped `devicePixelRatio`):

1. **CSS Logical Coordinates Everywhere:** Keep all drawing logic in CSS pixels by calling `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` at the start of each frame (never `ctx.scale` cumulatively!).
2. **Cap DPR Sensibly:** Clamp `dpr = Math.min(window.devicePixelRatio || 1, 2.5)` (or `2` for full-screen mobile particle canvases) to balance crispness with GPU bandwidth.
3. **Sub-Pixel Stroke Alignment:** Align 1px hairlines to `x + 0.5` in CSS coordinates on `1x` displays (or snap to device pixels `Math.round(v * dpr) / dpr`) so thin HUD borders never anti-alias into muddy gray 2px lines.
4. **Watch DPR Changes:** Re-run sizing both on `ResizeObserver` and `matchMedia(\`(resolution: \${dpr}dppx)\`)` changes when windows move between monitors.

## Implementation (HTML/CSS/JS + Canvas)

```html
<div class="hud-canvas-host" id="hud-canvas-host">
  <canvas id="hud-canvas" aria-hidden="true"></canvas>
</div>
```

```css
.hud-canvas-host {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 11;
}

#hud-canvas {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
```

```js
export function createHiDpiCanvas(canvas, options = {}) {
  const maxDpr = options.maxDpr ?? 2.5;
  const ctx = canvas.getContext("2d", { alpha: true, desynchronized: options.desynchronized ?? false });
  if (!ctx) throw new Error("2D canvas context unavailable");

  const state = {
    cssWidth: 0,
    cssHeight: 0,
    dpr: 1,
    dirty: true,
  };

  let dprMedia = null;

  function updateMetrics(width, height, exactDeviceWidth, exactDeviceHeight) {
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const targetW = exactDeviceWidth ?? Math.max(1, Math.round(width * dpr));
    const targetH = exactDeviceHeight ?? Math.max(1, Math.round(height * dpr));

    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      state.dirty = true;
    }

    state.cssWidth = width;
    state.cssHeight = height;
    state.dpr = targetW / Math.max(1, width);
    watchDpr(dpr);
  }

  function watchDpr(currentDpr) {
    if (dprMedia) dprMedia.onchange = null;
    dprMedia = window.matchMedia(`(resolution: ${currentDpr}dppx)`);
    dprMedia.onchange = () => {
      const rect = canvas.getBoundingClientRect();
      updateMetrics(rect.width, rect.height);
    };
  }

  const ro = new ResizeObserver((entries) => {
    const entry = entries[0];
    if (!entry) return;
    const { width, height } = entry.contentRect;
    const dev = entry.devicePixelContentBoxSize?.[0];
    if (dev && (window.devicePixelRatio || 1) <= maxDpr) {
      updateMetrics(width, height, dev.inlineSize, dev.blockSize);
    } else {
      updateMetrics(width, height);
    }
  });
  ro.observe(canvas);

  function beginFrame(clear = true) {
    ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
    if (clear) {
      ctx.clearRect(0, 0, state.cssWidth, state.cssHeight);
    }
    state.dirty = false;
    return ctx;
  }

  return {
    ctx,
    state,
    beginFrame,
    snap: (cssPx) => Math.round(cssPx * state.dpr) / state.dpr,
    destroy: () => {
      ro.disconnect();
      if (dprMedia) dprMedia.onchange = null;
    },
  };
}
```

### Crisp Hairline & Text Helper

```js
function drawCrispHudBox(ctx, snap, x, y, w, h, lineWidth = 1) {
  const offset = (lineWidth % 2 === 1) ? 0.5 / Math.max(1, ctx.getTransform().a) : 0;
  ctx.lineWidth = lineWidth;
  ctx.strokeRect(snap(x) + offset, snap(y) + offset, snap(w), snap(h));
}
```

## Input & Accessibility Parity

- **Canvas Input Mapping:** Always convert pointer coordinates from CSS pixels (`event.clientX - rect.left`)—never raw backing-store pixels—because `ctx.setTransform(dpr, ...)` maps drawing into CSS coordinates.
- **Text Legibility & Contrast:** Never rely on `<canvas>` alone for screen-reader telemetry; mirror critical states (health, objective, alerts) to semantic DOM nodes or `aria-live` regions.
- **Scaled UI Consistency:** Respect root font-size or user HUD scale multiplier inside Canvas text draws (`fontSize * hudScale`), not hardcoded `12px` constants.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Enable `project/display/window/dpi/allow_hidpi = true` and use `stretch/mode = "canvas_items"` with `stretch/aspect = "expand"`; custom `_draw()` methods automatically receive crisp MSDF/oversampled fonts when `DynamicFont`/`FontFile` oversampling is enabled.
- **Unity (`UI Toolkit`):** `PanelSettings.scaleMode = PanelScaleMode.ScaleWithScreenSize` combined with `Screen.dpi` / `referenceResolution` keeps vector `Painter2D` meshes crisp; for raw `RenderTexture` minimaps, multiply texture dimensions by `Mathf.Min(QualitySettings.resolutionScalingFixedDPIFactor, 2f)`.
- **Unreal (`CommonUI`):** Slate renders vector boxes, SDF fonts, and `FSlateDrawElement` lines in DPI-scaled space automatically via `FDPIScalingRule`; ensure dynamic `UTextureRenderTarget2D` HUD canvases size against viewport DPI scale rather than fixed `256x256`.

## Target / Fallback Policy

- **Primary (`web-canvas`):** `ResizeObserver` (`devicePixelContentBoxSize` when available) + capped `devicePixelRatio` (`<= 2.5`) + `ctx.setTransform(dpr, 0, 0, dpr, 0, 0)` per frame.
- **Fallback (Low-power / 4K mobile GPUs):** Cap `maxDpr = 1.5` or `2.0` dynamically if frame times exceed `16.6ms` to protect gameplay frame rate.
- **Fallback (Static HUD elements):** Render crisp static typography and borders in DOM instead of redrawing static HUD frames onto a full-screen canvas at 60 Hz.
