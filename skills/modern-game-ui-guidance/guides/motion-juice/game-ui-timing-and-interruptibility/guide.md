---
id: game-ui-timing-and-interruptibility
title: Game UI Timing Curves & Full Interruptibility
category: motion-juice
description: Replace sluggish 300ms+ web transitions and animation locks with sub-150ms exponential ease-out curves and spring-interruptible state reversal.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - timing
  - interruptibility
  - transitions
  - springs
  - responsiveness
xagRefs:
  - XAG-109
---

# Game UI Timing Curves & Full Interruptibility

## The Problem (What AI Gets Wrong)

Web tutorials optimize for dramatic page reveals (`transition: all 0.4s ease`), which feel terrible in games:

1. **Slow `300ms–600ms` Transitions**: Opening a radial menu, inventory drawer, or tab indicator with a `400ms` fade forces players to wait or misread stale states during fast gameplay.
2. **Input Lockout During Tweening**: Setting `isAnimating = true` and ignoring clicks/keys until `transitionend` drops rapid inputs—e.g. pressing `Escape` twice quickly leaves a menu stuck open.
3. **Transitioning `all`**: `transition: all 300ms` accidentally animates layout properties (`width`, `border-width`, `padding`, `background-position`) and introduces subtle frame drops.
4. **Snap-Back on Cancel**: Reversing a drawer mid-open snaps back to `100%` or restarts from `0%` instead of smoothly reversing from the current interpolated position.

## The Modern Pattern

Every Game UI transition follows **Fast Arrival (`<= 140ms`) + Zero Input Locking + Mid-Flight Reversal**:

- **Logical State is Immediate; Visual State Catches Up**: Pressing `Tab` or `Right` updates `activeIndex` on frame 0 so pressing `Enter` on frame 2 acts on the *new* item immediately, even while the highlight pill finishes gliding over `90ms`.
- **Targeted Property Lists**: Explicitly declare `transition-property: transform, opacity` (never `transition: all`).
- **Critically Damped / Exponential Ease-Out**: Start fast (`cubic-bezier(0.16, 1, 0.3, 1)` or semi-implicit Euler spring) so `80%` of movement finishes within the first `50ms`, giving instant tactile feedback while remaining silky at 60–120Hz.
- **Cancel-Safe WAAPI / Spring**: Use `element.animate(..., { composite: 'replace' })` or a continuous target-chasing spring (`pos += (target - pos) * (1 - Math.exp(-speed * dt))`) so reversing direction mid-motion is seamless at any frame.

## Implementation (HTML/CSS/JS + Canvas)

```js
// Frame-rate independent exponential smoothing (infinite interruptibility)
export class SpringFollower {
  constructor(initial = 0, speed = 28) {
    this.value = initial;
    this.target = initial;
    this.speed = speed; // ~28 settles 98% within ~140ms
  }

  setTarget(next, instant = false) {
    this.target = next;
    if (instant) this.value = next;
  }

  step(dt) {
    const alpha = 1 - Math.exp(-this.speed * Math.min(dt, 0.05));
    this.value += (this.target - this.value) * alpha;
    if (Math.abs(this.target - this.value) < 0.001) {
      this.value = this.target;
    }
    return this.value;
  }
}
```

```css
/* Tab indicator & drawer: snappy <= 120ms, transform-only */
.tab-pill {
  position: relative;
  transform: translate3d(0, 0, 0);
  transition: transform 95ms cubic-bezier(0.16, 1, 0.3, 1),
    opacity 95ms cubic-bezier(0.16, 1, 0.3, 1);
}

.drawer-panel {
  transform: translate3d(0, 0, 0);
  opacity: 1;
  transition: transform 120ms cubic-bezier(0.16, 1, 0.3, 1),
    opacity 100ms ease-out;
}

.drawer-panel[data-open="false"] {
  transform: translate3d(24px, 0, 0);
  opacity: 0;
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .tab-pill, .drawer-panel { transition: none; }
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: Rapidly tapping `ArrowLeft`/`ArrowRight` or clicking tabs rapidly redirects the highlight indicator mid-flight without ever dropping an input or locking buttons.
- **Gamepad**: Holding or flicking D-pad/stick updates logical selection immediately while the sliding highlight glides via `transform: translate3d()` cleanly behind it.
- **Touch**: Tapping a drawer close button mid-open immediately reverses the drawer back out without waiting for the open animation to complete.
- **Screen Readers & XAG-109**: Reduced motion switches `SpringFollower.setTarget(next, true)` to instantaneous jumps (`0ms`) and disables translational glides while preserving instant focus clarity.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Avoid `await tween.finished` before accepting the next UI input. Instead, kill the previous tween (`if _tween: _tween.kill()`) and tween from current `position`/`modulate` over `0.09–0.13s`, or interpolate with `lerp(current, target, 1.0 - exp(-26.0 * delta))` inside `_process(delta)`.
- **Unity (`UI Toolkit`)**: USS `transition-duration: 90ms` naturally interrupts and reverses from its mid-frame interpolated `translate` value when a class toggles back mid-transition—never add an `isTransitioning` guard around click/submit handlers.
- **Unreal (`CommonUI`)**: Keep `UCommonActivatableWidget` activation transitions around `0.10s–0.14s` and enable `bAutoRestoreFocus` / immediate input routing so players can confirm or back out on frame 1 without waiting for animations to finish.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"`**: Cap CSS transition durations at `<= 150ms` (`60ms–120ms` preferred) on `transform` and `opacity` only.
- **`.mguirc` `runtime: "web-canvas"`**: Use `1 - Math.exp(-speed * dt)` exponential damping rather than linear step counters (`t += dt / duration`) so frame-rate swings never desync UI feel.
- **Fallback**: Under `prefers-reduced-motion: reduce`, set `instant = true` in `SpringFollower` and `transition: none` in CSS.
