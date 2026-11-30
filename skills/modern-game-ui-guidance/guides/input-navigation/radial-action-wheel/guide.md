---
id: radial-action-wheel
title: Radial Weapon & Emote Action Wheel
category: input-navigation
description: Build a responsive 6-to-8-slice radial wheel supporting analog stick angle selection with radial deadzones, mouse ray selection, touch drag-release, and keyboard shortcuts.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - input-navigation
  - radial-wheel
  - weapon-wheel
  - gamepad
  - touch
  - svg
xagRefs:
  - XAG-104
  - XAG-107
  - GAG-1.2.1
---

## The Problem (What AI Gets Wrong)

Radial wheels for weapon swaps, quick-comms, or spell selection fail in practice when built with standard rectangular DOM thinking:

1. **No inner deadzone:** Moving the mouse 3 pixels or resting a slightly drifting analog stick near the center immediately highlights slice `0`, triggering accidental swaps on release.
2. **Pie-slice hitboxes via rectangular `<div>`s:** Using rotated `<div>` boxes causes overlapping hitboxes near the hub and broken clicks outside the circle.
3. **Stick snap-back misfire:** When a player releases the right thumbstick right before releasing the wheel button (`LB`/`L1`), the stick physically springs back to `(0, 0)` or slightly past center in the opposite direction—selecting the wrong weapon!
4. **Inaccessible to keyboard/d-pad or single-switch users:** Locking a radial wheel strictly to analog stick angle or mouse drag excludes keyboard-only and directional-input players.

## The Modern Pattern

Compute radial slice selection purely in **polar coordinates `(r, theta)`** over a crisp SVG or Canvas ring:

1. **Inner Deadzone (`r < 0.25 * R`):** Inside the inner hub (`~28–36px`), no slice is highlighted (or selection remains `"Cancel / Keep Current"`).
2. **Last-Committed Angle Latch (Stick Snap-Back Guard):** While the wheel is open, only update `selectedIndex` when radial magnitude `r >= deadzone`. If the stick springs back inside the deadzone (`r < deadzone`) before release, **keep the last latched `selectedIndex`** (unless the player explicitly hits Cancel or moves back to center purposefully on mouse).
3. **Hold-or-Toggle Accessibility Option:** Default to hold-to-open + release-to-equip for fast combat, AND offer a Toggle mode (press to open, click/confirm to equip) so players who cannot hold two inputs simultaneously can operate the wheel comfortably.
4. **Multi-Input Parity:**
   - **Mouse/Touch:** Vector from wheel center `(cx, cy)` to pointer `(x, y)` selects slice by `atan2(dy, dx)`. Touch supports press-drag-release.
   - **Gamepad:** Right/Left stick vector `(ax, -ay)` above `0.45` magnitude latches slice; D-pad cycles clockwise/counter-clockwise.
   - **Keyboard:** `1–8` number keys or `ArrowLeft`/`ArrowRight` select slices directly, `Enter` confirms, `Escape` cancels.

## Implementation (HTML/CSS/JS + Canvas)

```html
<div class="wheel-overlay" id="wheel-overlay" hidden>
  <div class="wheel-shell" role="menu" aria-label="Weapon Wheel">
    <svg class="wheel-svg" id="wheel-svg" viewBox="-160 -160 320 320" width="320" height="320"></svg>
    <div class="wheel-center" id="wheel-center">
      <strong id="wheel-label">Keep Current</strong>
    </div>
  </div>
</div>
```

```css
.wheel-overlay {
  position: fixed;
  inset: 0;
  z-index: 25;
  display: grid;
  place-items: center;
  background: rgba(2, 6, 23, 0.55);
  touch-action: none;
  user-select: none;
}

.wheel-overlay[hidden] { display: none; }

.wheel-shell {
  position: relative;
  width: 320px;
  height: 320px;
}

.wheel-slice {
  fill: rgba(15, 23, 42, 0.9);
  stroke: rgba(148, 163, 184, 0.35);
  stroke-width: 2;
  transition: fill 80ms ease-out;
}

.wheel-slice[data-active="true"] {
  fill: rgba(56, 189, 248, 0.35);
  stroke: #38bdf8;
  stroke-width: 3;
}

.wheel-text {
  fill: #f8fafc;
  font-size: 13px;
  font-weight: 700;
  text-anchor: middle;
  dominant-baseline: central;
  pointer-events: none;
}

.wheel-center {
  position: absolute;
  inset: 50% auto auto 50%;
  transform: translate(-50%, -50%);
  width: 96px;
  height: 96px;
  border-radius: 50%;
  background: #0f172a;
  border: 2px solid rgba(255, 255, 255, 0.25);
  display: grid;
  place-items: center;
  text-align: center;
  padding: 8px;
  font-size: 0.8rem;
  color: #f8fafc;
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .wheel-slice { transition: none; }
}
```

```js
export function createRadialWheel(svgEl, labelEl, items) {
  const count = items.length;
  const innerR = 54;
  const outerR = 148;
  const step = (Math.PI * 2) / count;
  const startOffset = -Math.PI / 2 - step / 2; // Slice 0 centered straight up

  const sliceEls = items.map((item, i) => {
    const a0 = startOffset + i * step;
    const a1 = a0 + step;
    const x0o = Math.cos(a0) * outerR, y0o = Math.sin(a0) * outerR;
    const x1o = Math.cos(a1) * outerR, y1o = Math.sin(a1) * outerR;
    const x1i = Math.cos(a1) * innerR, y1i = Math.sin(a1) * innerR;
    const x0i = Math.cos(a0) * innerR, y0i = Math.sin(a0) * innerR;

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute(
      "d",
      `M ${x0o} ${y0o} A ${outerR} ${outerR} 0 0 1 ${x1o} ${y1o} L ${x1i} ${y1i} A ${innerR} ${innerR} 0 0 0 ${x0i} ${y0i} Z`
    );
    path.classList.add("wheel-slice");
    path.setAttribute("role", "menuitem");
    path.setAttribute("aria-label", `${i + 1}: ${item.label}`);
    svgEl.appendChild(path);

    const mid = a0 + step / 2;
    const tx = Math.cos(mid) * ((innerR + outerR) / 2);
    const ty = Math.sin(mid) * ((innerR + outerR) / 2);
    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("x", tx.toFixed(1));
    text.setAttribute("y", ty.toFixed(1));
    text.classList.add("wheel-text");
    text.textContent = item.label;
    svgEl.appendChild(text);

    return path;
  });

  let activeIndex = -1;

  function setIndex(idx) {
    activeIndex = idx;
    sliceEls.forEach((el, i) => {
      el.dataset.active = String(i === idx);
    });
    labelEl.textContent = idx >= 0 ? items[idx].label : "Keep Current";
  }

  function selectFromVector(dx, dy, deadzone, allowCenterCancel = false) {
    const r = Math.hypot(dx, dy);
    if (r < deadzone) {
      if (allowCenterCancel) setIndex(-1);
      return activeIndex; // Latch previous selection against stick snap-back
    }
    let angle = Math.atan2(dy, dx) - startOffset;
    angle = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    const idx = Math.floor(angle / step) % count;
    setIndex(idx);
    return idx;
  }

  return {
    setIndex,
    selectFromVector,
    getActiveItem: () => (activeIndex >= 0 ? items[activeIndex] : null),
  };
}
```

## Input & Accessibility Parity

- **Hold vs. Toggle Mode:** Offer a clear setting `"Radial Wheel Mode: Hold | Toggle"` (`XAG-108`) so players with grip/dexterity fatigue can tap once to open and tap again to select.
- **Direct Keyboard Shortcuts:** Show `1..8` key hints inside slices when `data-input-device="kbm"` so keyboard users do not have to emulate analog circular vectors with arrow keys—while still supporting `ArrowLeft/Right` cycling.
- **Screen-Reader Semantics:** Give each slice `role="menuitem"` and update an `aria-activedescendant` or status region cleanly when `activeIndex` changes.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Draw the ring segments in a custom `Control._draw()` using `draw_polygon()` / `draw_arc()`, read `Input.get_vector("wheel_left", "wheel_right", "wheel_up", "wheel_down")`, and latch the last valid slice whenever `vec.length() > 0.45` so stick snap-back never drops selection.
- **Unity (`UI Toolkit`):** Render segments with `Painter2D.Arc()` inside `generateVisualContent`, map pointer position relative to `worldBound.center` via `Mathf.Atan2`, and pair with an Input System `Vector2` action (`Stick` / `Mouse Delta` accumulator).
- **Unreal (`CommonUI`):** Use a `UMaterialInstanceDynamic` radial shader (`SegmentCount`, `ActiveSegment`, `DeadzoneRadius` scalar params) inside a `UCommonActivatableWidget` that overrides `NativeOnAnalogValueChanged` and clamps `FVector2D::Size() >= 0.45f` with angle latching.

## Target / Fallback Policy

- **Primary (`web-dom`):** Inline SVG ring + polar `atan2` math + radial deadzone + analog snap-back latch.
- **Canvas (`web-canvas`):** Identical polar selection math (`selectFromVector`) paired with `ctx.arc()` wedge fills on a HiDPI canvas.
- **`.mguirc` `a11yBaseline: "xag-strict"`:** Enable `Toggle` option and number-key `1..8` direct access alongside a linear list fallback in the pause inventory.
