---
id: compositor-only-hit-feedback-and-shake
title: Compositor-Only Hit Feedback, Trauma Shake & Vignette
category: motion-juice
description: Build frame-rate-independent trauma screen shake, compositor-only transform/opacity hit flashes, and damage vignettes that never trigger DOM layout thrashing.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - hit-feedback
  - screen-shake
  - trauma
  - compositor-only
  - vignette
xagRefs:
  - XAG-109
---

# Compositor-Only Hit Feedback, Trauma Shake & Vignette

## The Problem (What AI Gets Wrong)

When implementing damage reactions or impact juice, AI frequently generates code that wrecks frame pacing and hurts photosensitive players:

1. **Layout-Thrashing CSS Shakes**: Keyframes animating `left`, `top`, `margin-left`, or `border-width` force browser Layout + Paint across the HUD container on every frame.
2. **Stacked `setInterval` Shake Offsets**: Mutating `canvas.style.marginLeft = Math.random() * 10 + 'px'` inside overlapping `setTimeout` chains causes drift, stuck non-zero offsets, and unaligned HUD edges.
3. **Linear, Non-Decaying Shakes**: Shaking with constant amplitude (`±8px` for `300ms`) looks robotic instead of snappy impact decay (`trauma²` / `trauma³`).
4. **Full-White Flashbangs Without Guard**: Flashing `#ffffff` at `opacity: 0.9` with no `prefers-reduced-motion` or shake-intensity toggle triggers migraines/photosensitivity and violates `XAG-109`.

## The Modern Pattern

Drive impact feedback from a **Decaying Trauma Scalar (`0.0–1.0`)** bound purely to **GPU Compositor Layers** (`transform` and `opacity`):

- **Quadratic Trauma Shake (`shake = trauma * trauma`)**: Accumulate `trauma = Math.min(1, trauma + hitAmount)` and decay smoothly (`trauma = Math.max(0, trauma - decayRate * dt)`). Compute offset via smooth trigonometric/noise waves (`Math.sin(t * 53) * maxPx * shake`), resetting cleanly to `translate3d(0, 0, 0)` when `trauma === 0`.
- **Compositor-Only HUD & Vignette Layers**: Put `pointer-events: none` hit-vignette overlays in their own `will-change: opacity` layer (capped at `opacity <= 0.35`, colored crimson/amber rather than harsh strobe white) and shake only the inner `.hud-shake-root` via `transform: translate3d(x, y, 0) rotate(deg)`.
- **Hitstop Without UI Freeze**: Briefly pause character animation frames (`40ms–65ms` hitstop) while keeping HUD trauma decay and audio running smoothly.
- **Explicit Intensity Scale (`0%` / `50%` / `100%`)**: Multiply shake amplitude by `userShakeScale`, automatically clamping to `0` when `prefers-reduced-motion: reduce` is enabled—replacing shake with a calm, non-flashing border pulse.

## Implementation (HTML/CSS/JS + Canvas)

```js
export class TraumaController {
  constructor(shakeRoot, vignetteEl) {
    this.shakeRoot = shakeRoot;
    this.vignetteEl = vignetteEl;
    this.trauma = 0;
    this.vignetteAlpha = 0;
    this.elapsed = 0;
    this.userShakeScale = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1;
  }

  addHit(amount = 0.55) {
    this.trauma = Math.min(1, this.trauma + amount);
    this.vignetteAlpha = Math.min(0.36, this.vignetteAlpha + amount * 0.45);
  }

  step(dt) {
    const safeDt = Math.min(dt, 0.05);
    this.elapsed += safeDt;

    this.trauma = Math.max(0, this.trauma - 2.4 * safeDt);
    this.vignetteAlpha = Math.max(0, this.vignetteAlpha - 1.3 * safeDt);

    const shake = this.trauma * this.trauma * this.userShakeScale;
    if (shake > 0.001) {
      const dx = Math.sin(this.elapsed * 58) * 14 * shake;
      const dy = Math.cos(this.elapsed * 71) * 10 * shake;
      const rot = Math.sin(this.elapsed * 43) * 1.4 * shake;
      this.shakeRoot.style.transform = `translate3d(${dx.toFixed(2)}px, ${dy.toFixed(2)}px, 0) rotate(${rot.toFixed(2)}deg)`;
    } else {
      this.shakeRoot.style.transform = "translate3d(0, 0, 0)";
    }

    // Vignette uses opacity only — zero layout/paint invalidation
    this.vignetteEl.style.opacity = this.vignetteAlpha.toFixed(3);
  }
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard / Gamepad / Touch**: Hit feedback triggers identically across any combat/collision source; keep `pointer-events: none` on the vignette and shake wrapper so clicks and taps never drop during hit frames.
- **Keep Critical Text Legible**: Do not violently rotate or blur score/timer readouts or objective prompts—apply trauma shake to the world camera / outer frame while keeping accessibility subtitles and menu modals on a separate non-shaking root!
- **Photosensitivity & XAG-109**: Honor `prefers-reduced-motion: reduce` automatically (`userShakeScale = 0`) and provide an explicit in-game **Screen Shake: Off / 50% / 100%** selector.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Drive `trauma` in `_process(delta)` using `trauma * trauma` on `Camera2D.offset` + `rotation` (world) and `CanvasLayer.offset` (HUD frame), keeping subtitle `CanvasLayer` unshaken. Check `OS.is_stdout_verbose()` / accessibility settings to scale shake to `0.0`.
- **Unity (`UI Toolkit`)**: Apply `hudShakeRoot.style.translate` and `vignette.style.opacity` (never `left`/`top`) inside `Update()` using `Time.unscaledDeltaTime`, and expose a `ScreenShakeMultiplier` float in settings (`0f` to `1f`).
- **Unreal (`CommonUI`)**: Pair `UCameraShakeBase` (`PerlinNoiseCameraShakePattern`) with a UMG damage vignette driving `SetRenderOpacity()` inside `NativeTick` (never animating Slot offsets or visibility toggles), scaled by `UGameUserSettings` screen-shake preference.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"`**: Strictly animate `transform: translate3d(...)` and `opacity` with `will-change: transform, opacity` on dedicated `pointer-events: none` overlay nodes.
- **`.mguirc` `runtime: "web-canvas"`**: Apply camera shake via `ctx.translate(dx, dy)` before drawing the world layer, then `ctx.setTransform(...)` back to identity before drawing crisp HUD text and subtitles.
- **Fallback**: When `prefers-reduced-motion: reduce` or `userShakeScale === 0`, omit translational/rotational offset completely and show only a gentle non-strobing `opacity: 0.25` edge tint.
