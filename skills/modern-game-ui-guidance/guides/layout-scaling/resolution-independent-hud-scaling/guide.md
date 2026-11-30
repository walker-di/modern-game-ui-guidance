---
id: resolution-independent-hud-scaling
title: Resolution-Independent HUD Scaling
category: layout-scaling
description: Scale HUD elements consistently from 720p handhelds to 4K monitors without blurry bitmap upscaling, overflowing containers, or unthrottled resize layout storms.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - layout-scaling
  - resolution-independent
  - scaling
  - resizeobserver
  - viewport
  - css-variables
xagRefs:
  - XAG-101
  - XAG-109
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

When scaling UI across `1280x720`, `1920x1080`, `2560x1440`, and `3840x2160`, naive scaling approaches introduce visual and performance defects:

1. **Whole-page `transform: scale(w / 1920)`:** Wrapping the entire UI in a fixed `1920x1080` box and applying CSS `transform: scale(...)` letterboxes non-16:9 windows, makes thin `1px` borders disappear at `0.6x` scale, and breaks native scrolling/accessibility zoom.
2. **Unthrottled `window.resize` HUD rebuilds:** Recomputing full HUD layout and Canvas buffers synchronously on every drag-resize pixel causes jank on desktop windows and split-screen panes.
3. **Hardcoded `px` dimensions:** Fixed `360px` dialogs overflow `360px`-wide portrait phones, while `12px` labels become microscopic on large displays when DPR or viewing scale shifts.
4. **Ignoring aspect ratio extremes:** Scaling purely by `width` makes HUD elements giant on `32:9` ultrawides and tiny on `9:16` portrait mobile screens!

## The Modern Pattern

Use **Height-Weighted Reference Scaling + Clamped CSS Tokens** (`--ui-scale`):

1. **Short-Edge / Reference-Height Formula (`min(w/1280, h/720)` or `h/1080` clamped):** Compute a single clean unitless `--hud-scale` factor anchored primarily to viewport **height** (with a width guard for portrait screens), clamped strictly between `[0.75, 1.5]` and multiplied by the player's Accessibility Scale (`--user-ui-scale`, `0.85`–`1.4`).
2. **Design Tokens Scaled in CSS, Not Whole-Tree `transform: scale()`:** Apply `var(--hud-scale)` to spacing, padding, icon sizes, and `clamp()` typography while keeping crisp CSS borders (`1px`–`2px`), real flexbox/grid wrapping, and accurate pointer hitboxes.
3. **rAF-Coalesced `ResizeObserver`:** Observe the root stage with `ResizeObserver` and coalesce updates to at most once per animation frame (`requestAnimationFrame`), updating `--hud-scale` only when the change exceeds `0.01`.

## Implementation (HTML/CSS/JS + Canvas)

```html
<div class="hud-stage" id="hud-stage">
  <aside class="hud-card">
    <h2 class="hud-title">Quest Objective</h2>
    <p class="hud-body">Stabilize the reactor core before meltdown.</p>
  </aside>
</div>
```

```css
:root {
  --auto-hud-scale: 1;
  --user-ui-scale: 1;
  --hud-scale: calc(var(--auto-hud-scale) * var(--user-ui-scale));
}

.hud-stage {
  position: relative;
  width: 100%;
  height: 100dvh;
  padding: calc(16px * var(--hud-scale));
}

.hud-card {
  width: min(100%, calc(320px * var(--hud-scale)));
  padding: calc(14px * var(--hud-scale));
  border-radius: calc(8px * var(--hud-scale));
  background: rgba(15, 23, 42, 0.88);
  border: 1.5px solid rgba(255, 255, 255, 0.22);
  color: #f8fafc;
}

.hud-title {
  margin: 0 0 calc(6px * var(--hud-scale));
  font-size: clamp(14px, calc(16px * var(--hud-scale)), 28px);
}

.hud-body {
  margin: 0;
  font-size: clamp(13px, calc(14px * var(--hud-scale)), 24px);
  line-height: 1.4;
}
```

```js
export function attachResolutionScaler(stageEl, options = {}) {
  const refWidth = options.refWidth ?? 1280;
  const refHeight = options.refHeight ?? 720;
  const minScale = options.minScale ?? 0.8;
  const maxScale = options.maxScale ?? 1.45;

  let rafPending = false;
  let lastCommitted = -1;
  let latestW = stageEl.clientWidth;
  let latestH = stageEl.clientHeight;

  function commit() {
    rafPending = false;
    // Blend height-based scaling with width guard so 32:9 doesn't blow up and portrait doesn't clip
    const hScale = latestH / refHeight;
    const wScale = latestW / refWidth;
    const raw = Math.min(hScale * 0.8 + wScale * 0.2, wScale * 1.15);
    const clamped = Math.max(minScale, Math.min(maxScale, raw));
    const quantized = Math.round(clamped * 100) / 100;

    if (Math.abs(quantized - lastCommitted) >= 0.01) {
      document.documentElement.style.setProperty("--auto-hud-scale", String(quantized));
      lastCommitted = quantized;
      options.onScaleChange?.(quantized);
    }
  }

  const ro = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (!rect) return;
    latestW = rect.width;
    latestH = rect.height;
    if (!rafPending) {
      rafPending = true;
      requestAnimationFrame(commit);
    }
  });

  ro.observe(stageEl);
  commit();

  return {
    setUserScale(userScale) {
      const safe = Math.max(0.8, Math.min(1.5, userScale));
      document.documentElement.style.setProperty("--user-ui-scale", String(safe));
    },
    destroy: () => ro.disconnect(),
  };
}
```

## Input & Accessibility Parity

- **Independent Accessibility Multiplier (`--user-ui-scale`):** Never tie `--auto-hud-scale` in a way that overrides or disables the player's explicit UI Scale preference or browser text zoom.
- **No Unreadable Downscaling Floor:** Clamp final font sizes with CSS `clamp(13px, ..., 28px)` so shrinking a desktop window to `640x480` or a split-screen pane never produces `8px` illegible labels.
- **Touch Target Floor:** Keep interactive buttons at `min-width: max(44px, ...)` and `min-height: max(44px, ...)` even when `--hud-scale` scales down on compact viewports.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Set `stretch/mode = "canvas_items"`, `stretch/aspect = "expand"`, and base size `1280x720` or `1920x1080`; drive user accessibility scale via `get_tree().root.content_scale_factor` rather than modifying individual node `scale` vectors.
- **Unity (`UI Toolkit`):** Use `PanelSettings` with `ScaleMode.ScaleWithScreenSize`, `ReferenceResolution = 1920x1080`, and `ScreenMatchMode.MatchWidthOrHeight` (`match = 0.5` or `1.0` for height-driven HUDs); multiply `PanelSettings.scale` by the player's HUD Scale slider.
- **Unreal (`CommonUI`):** Configure `Project Settings -> User Interface -> DPI Scaling` using a custom `DPI Curve` (`Shortest Side` mode, `720 -> 0.67`, `1080 -> 1.0`, `2160 -> 2.0`), then apply an outer `UScaleBox` (`UserSpecifiedScale`) for the accessibility HUD size setting.

## Target / Fallback Policy

- **Primary (`web-dom`):** rAF-coalesced `ResizeObserver` updating `--auto-hud-scale` + CSS `clamp()` floor + `--user-ui-scale` multiplier.
- **Canvas (`web-canvas`):** Pass `quantized` scale into Canvas HUD drawing helpers (`fontSize * hudScale`, `radius * hudScale`) alongside HiDPI `devicePixelRatio`.
- **Fallback (No `ResizeObserver`):** Attach a single rAF-throttled `window.addEventListener("resize", ...)` listener using `window.innerWidth` / `window.innerHeight`.
