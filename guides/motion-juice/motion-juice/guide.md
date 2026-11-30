---
id: motion-juice
title: Snappy Game UI Motion, Timing & Compositor Juice
category: motion-juice
description: Establish sub-150ms UI responsiveness, instant interruptibility, compositor-only animations (`transform`/`opacity`), and zero-layout-thrash feedback loops across DOM and Canvas.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - motion-juice
  - timing
  - interruptibility
  - compositor-only
  - reduced-motion
  - game-feel
xagRefs:
  - XAG-109
---

# Snappy Game UI Motion, Timing & Compositor Juice

## The Problem (What AI Gets Wrong)

When asked to add "polish" or "juice" to a game UI, AI models reach for SaaS web animation defaults (`transition: all 350ms ease-in-out`, `animate-bounce`, `left`/`top`/`width` keyframe shifts):

1. **Sluggish `300ms–500ms` SaaS Durations**: In action or strategy games, players navigate menus at 4–8 inputs/second. A `350ms` ease-in fade makes focus feel muddy and unresponsive.
2. **Non-Interruptible Locks**: Disabling input until an animation finishes (`onAnimationEnd` gating) makes rapid menu back/forth feel broken.
3. **Layout Thrashing (`width`, `height`, `top`, `left`, `margin`)**: Animating health bars with `width: 68%`, shaking cards via `left`/`top`, or reading `getBoundingClientRect()` inside `requestAnimationFrame` forces synchronous layout/paint every frame, dropping frame pacing on handhelds and mobile.
4. **Ignoring Photosensitivity & Reduced Motion**: Adding full-screen white flashes and violent camera shake without `prefers-reduced-motion` or an in-game intensity slider triggers motion sickness and violates `XAG-109`.

## The Modern Pattern

Treat Game UI motion as **Zero-Latency State Confirmation + Compositor-Only Polish**:

- **Fast Snappy Curves (`<= 150ms`)**: Hover/focus shifts take `60ms–100ms` with sharp deceleration (`cubic-bezier(0.16, 1, 0.3, 1)`), button press takes `40ms–60ms`, and modal open/close takes `90ms–130ms`.
- **100% Interruptible State**: Animations never block input. Switching focus or reversing a panel mid-tween starts smoothly from the current visual state (`Web Animations API` / CSS transitions / spring velocities).
- **Compositor-Only Properties**: Animate strictly `transform` (`translate3d`, `scale`, `rotate`) and `opacity` (plus `clip-path` only when needed; never `width`, `height`, `top`, `left`, `box-shadow` blur, or `filter: blur()` per frame).
- **Pre-Bound Dual Reduced-Motion Guard**: Respect both OS `@media (prefers-reduced-motion: reduce)` and an in-game motion scale (`100%` / `50%` / `Off`), replacing shakes and zooms with crisp opacity/border highlights.

## Implementation (HTML/CSS/JS + Canvas)

### Motion Tokens & Compositor Rules

```css
:root {
  --ui-fast: 70ms;
  --ui-snappy: 115ms;
  --ui-ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --ui-ease-press: cubic-bezier(0.2, 0, 0, 1);
}

/* Focus & button press: compositor-only, zero layout cost */
.game-btn {
  transform: translate3d(0, 0, 0) scale(1);
  opacity: 1;
  transition:
    transform var(--ui-fast) var(--ui-ease-out),
    opacity var(--ui-fast) var(--ui-ease-out);
  will-change: transform;
}

.game-btn:focus-visible,
.game-btn:hover {
  transform: translate3d(4px, 0, 0) scale(1.02);
}

.game-btn:active {
  transform: translate3d(2px, 0, 0) scale(0.96);
  transition-duration: 45ms;
  transition-timing-function: var(--ui-ease-press);
}

/* Health/progress bar fill via scaleX—NEVER animate width */
.bar-fill {
  width: 100%;
  height: 100%;
  transform-origin: left center;
  transform: scaleX(var(--ratio, 1));
  transition: transform 110ms var(--ui-ease-out);
  will-change: transform;
}

@media (prefers-reduced-motion: reduce) {
  .game-btn,
  .bar-fill {
    transition: none;
  }
  .game-btn:focus-visible,
  .game-btn:hover,
  .game-btn:active {
    transform: none;
  }
}
```

### Interruptible Web Animations API Pulse (No Class-Toggle Hacks)

```js
export function triggerHitPunch(el, reducedMotion = false) {
  if (reducedMotion) {
    el.animate(
      [{ opacity: 0.75 }, { opacity: 1 }],
      { duration: 90, easing: "linear" }
    );
    return;
  }

  // Cancel any in-flight animation cleanly before punching again
  for (const anim of el.getAnimations()) {
    anim.cancel();
  }

  el.animate(
    [
      { transform: "translate3d(0, 0, 0) scale(1)" },
      { transform: "translate3d(-3px, 1px, 0) scale(1.06)", offset: 0.25 },
      { transform: "translate3d(2px, -1px, 0) scale(0.99)", offset: 0.6 },
      { transform: "translate3d(0, 0, 0) scale(1)" },
    ],
    {
      duration: 130,
      easing: "cubic-bezier(0.16, 1, 0.3, 1)",
    }
  );
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: Instant visual response (`<= 70ms`) on hover, focus, and `keydown` press without waiting for `keyup` to show tactile depression.
- **Gamepad**: Trigger button press visuals immediately on button down edge, and keep focus indicator motion crisp (`<= 90ms`) when rapidly tapping D-pad across menus.
- **Touch**: Use `pointerdown` / `pointerup` / `pointercancel` for immediate active-state feedback (`45ms` compression) with `touch-action: manipulation` so mobile browsers don't inject a `300ms` tap delay.
- **Photosensitivity & XAG-109**: Never flash full-viewport `#fff` frames above `3 Hz`; cap overlay flashes at `opacity <= 0.28` and honor both `prefers-reduced-motion` and an explicit **Reduce UI Motion** toggle.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Use `create_tween().set_trans(Tween.TRANS_EXPO).set_ease(Tween.EASE_OUT)` with `0.08–0.13s` durations; store and `kill()` the previous `Tween` before starting a new one on rapid re-focus; animate `scale`, `modulate`, or `position` inside a non-container `Control` rather than container `custom_minimum_size` (which triggers container relayout).
- **Unity (`UI Toolkit`)**: Set USS `transition-property: translate, scale, opacity;` with `transition-duration: 90ms;` and `transition-timing-function: ease-out;`. Never animate `width`, `height`, `margin`, or `padding` on HUD bars—animate `scale: <ratio> 1` with `transform-origin: left center`.
- **Unreal (`CommonUI`)**: Author UMG widget animations (`UMGAnimation`) targeting `RenderTransform` (`Translation`, `Scale`) and `RenderOpacity` in `0.08s–0.14s` instead of Canvas Slot size/offsets, and call `StopAnimation()` / `PlayAnimationReverse()` so rapid hover/unhover never snaps or stalls.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"`**: Enforce compositor-only CSS/WAAPI properties (`transform`, `opacity`) and `<= 150ms` durations across interactive UI states.
- **`.mguirc` `runtime: "web-canvas"`**: Drive springs/tweens on fixed/clamped `dt` (`Math.min(dt, 0.05)`) using object pools, never allocating DOM nodes per particle or hit spark.
- **Fallback**: When `prefers-reduced-motion: reduce` or `a11yBaseline: "xag-strict"` is active, suppress translational shakes/scales and keep subtle `opacity`/border state indicators so feedback remains clear without kinetic discomfort.
