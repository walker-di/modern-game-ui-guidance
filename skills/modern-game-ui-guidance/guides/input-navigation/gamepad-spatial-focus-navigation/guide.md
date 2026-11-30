---
id: gamepad-spatial-focus-navigation
title: Gamepad & Keyboard Spatial Focus Navigation
category: input-navigation
description: Implement deterministic 2D spatial focus routing across irregular grids, carousels, and nested panels using bounding-rect geometry, Gamepad API polling, and wrap policies.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - input-navigation
  - gamepad
  - spatial-navigation
  - focus
  - grid
  - inventory
xagRefs:
  - XAG-104
  - XAG-107
  - GAG-1.2.1
---

## The Problem (What AI Gets Wrong)

HTML/CSS only natively provides linear 1D `Tab` order, which fails completely for 2D game menus, skill trees, and inventory grids:

1. **Broken linear Tab indexing:** Pressing `ArrowDown` or D-pad Down in a 4×5 inventory grid does nothing, or cycles linearly across row 1 before reaching row 2.
2. **Missing left-stick deadzones & repeat throttling:** Reading raw `gamepad.axes[0]` without a radial deadzone (`>= 0.25`) causes menu focus to drift endlessly on slightly worn sticks, while polling without an initial delay (`380 ms`) + repeat rate (`110 ms`) skips 10 slots per tap.
3. **Naïve Euclidean distance picks diagonal neighbors:** Finding the closest button by `Math.hypot(dx, dy)` jumps to a wider header button above/right instead of the card directly aligned in the requested cardinal cone.
4. **Losing focus on dynamic lists:** When an item is equipped or consumed and removed from the DOM, focus drops to `document.body`, stranding controller players.

## The Modern Pattern

Build a **Spatial Focus Navigator** using directional cone scoring + hysteresis + Gamepad API repeat gating:

1. **Directional Cone + Weighted Orthogonal Penalty:** Given `currentRect` and `direction` (`up | down | left | right`), filter candidates whose center strictly lies in the target half-plane (`> 2px` past center). Score each candidate by:
   `score = primaryDistance + 2.5 * orthogonalOffset`
   (heavily favoring items aligned in the same column/row over slightly closer diagonal items).
2. **Scope Isolation (`[data-focus-scope]`):** Restrict spatial searches to the active modal or panel container so focus never jumps behind a dialog or onto unrelated background chrome.
3. **Initial Delay + Repeat Cadence:** On first directional press (`D-pad` or stick > `0.45`), move immediately; hold for `380 ms` before repeating every `110 ms`. Reset immediately on release so rapid tapping stays crisp.
4. **Focus Memory & Fallback:** Cache the last focused index/ID per container (`lastFocusedId`) and recover to the nearest surviving sibling if a focused item is removed.

## Implementation (HTML/CSS/JS + Canvas)

```js
export function findNextSpatialTarget(currentEl, candidates, direction) {
  const from = currentEl.getBoundingClientRect();
  const fx = from.left + from.width / 2;
  const fy = from.top + from.height / 2;

  let best = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === currentEl || el.disabled || el.getAttribute("aria-disabled") === "true") continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;

    const tx = rect.left + rect.width / 2;
    const ty = rect.top + rect.height / 2;
    const dx = tx - fx;
    const dy = ty - fy;

    let primary = 0;
    let ortho = 0;
    if (direction === "right") {
      if (dx <= 2) continue;
      primary = dx;
      ortho = Math.abs(dy);
    } else if (direction === "left") {
      if (dx >= -2) continue;
      primary = -dx;
      ortho = Math.abs(dy);
    } else if (direction === "down") {
      if (dy <= 2) continue;
      primary = dy;
      ortho = Math.abs(dx);
    } else if (direction === "up") {
      if (dy >= -2) continue;
      primary = -dy;
      ortho = Math.abs(dx);
    }

    // Penalize off-axis drift so aligned columns/rows win reliably
    const score = primary + ortho * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

export class GamepadMenuPoller {
  constructor(onDirection, onConfirm, onCancel) {
    this.onDirection = onDirection;
    this.onConfirm = onConfirm;
    this.onCancel = onCancel;
    this.prevButtons = [];
    this.heldDir = null;
    this.nextRepeatAt = 0;
  }

  poll(now = performance.now()) {
    const pads = navigator.getGamepads?.() ?? [];
    const pad = pads.find((p) => p && p.connected);
    if (!pad) return;

    const btn = (idx) => Boolean(pad.buttons[idx]?.pressed);
    const justPressed = (idx) => btn(idx) && !this.prevButtons[idx];

    if (justPressed(0)) this.onConfirm();
    if (justPressed(1)) this.onCancel();

    const axX = Math.abs(pad.axes[0] ?? 0) > 0.45 ? pad.axes[0] : 0;
    const axY = Math.abs(pad.axes[1] ?? 0) > 0.45 ? pad.axes[1] : 0;

    let dir = null;
    if (btn(12) || axY < -0.45) dir = "up";
    else if (btn(13) || axY > 0.45) dir = "down";
    else if (btn(14) || axX < -0.45) dir = "left";
    else if (btn(15) || axX > 0.45) dir = "right";

    if (dir !== this.heldDir) {
      this.heldDir = dir;
      if (dir) {
        this.onDirection(dir);
        this.nextRepeatAt = now + 380;
      }
    } else if (dir && now >= this.nextRepeatAt) {
      this.onDirection(dir);
      this.nextRepeatAt = now + 110;
    }

    this.prevButtons = pad.buttons.map((b) => Boolean(b.pressed));
  }
}
```

## Input & Accessibility Parity

- **Unified Focus Ring:** Style `:focus-visible` and `[data-gamepad-focus="true"]` identically with a high-contrast `3px` outline + offset (`>= 3:1` against adjacent surfaces, `>= 4.5:1` under `xag-strict`) and `scrollIntoView({ block: "nearest", inline: "nearest" })` for scrollable inventories.
- **Keyboard + Gamepad Equivalence:** Arrow keys and WASD drive the exact same `findNextSpatialTarget()` function as D-pad and Left Stick; `Enter`/`Space` and Gamepad `A` invoke `.click()` on the focused element.
- **Touch Coexistence:** Tapping an item on touch updates the selected state without forcing a phantom focus ring unless keyboard/gamepad resumes.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Godot `Control` nodes compute 2D spatial neighbors automatically via `find_valid_focus_neighbor()` when `focus_mode = FOCUS_ALL` inside `GridContainer`/`VBoxContainer`, and let you override explicit edges (`focus_neighbor_left`, `focus_neighbor_bottom`, `focus_next`) for irregular layouts.
- **Unity (`UI Toolkit`):** `NavigationMoveEvent` routes spatial navigation across focusable `VisualElement`s (`focusable = true`). For irregular grids or custom scroll-into-view, intercept `NavigationMoveEvent` and call `nextElement.Focus()` + `scrollView.ScrollTo(nextElement)`.
- **Unreal (`CommonUI`):** Slate's `FNavigationConfig` handles directional navigation across `EUINavigation::Up/Down/Left/Right`; wrap panels in `UCommonActivatableWidget` with `GetDesiredFocusTarget()` and set `UCommonHierarchicalScrollBox` to auto-scroll focused descendants into view.

## Target / Fallback Policy

- **Primary (`web-dom`):** Geometric `getBoundingClientRect()` directional cone scoring (`primary + 2.5 * ortho`) scoped to the active container + `GamepadMenuPoller` (`0.45` stick threshold, `380ms/110ms` repeat).
- **Fallback (No connected Gamepad / HTTP non-secure context):** Arrow keys + `WASD` + `Tab` route through the identical spatial navigator; `navigator.getGamepads?.()` safely no-ops when unavailable.
- **`.mguirc` `a11yBaseline: "xag-strict"`:** Enforce `>= 3px` high-contrast focus indicator (`#38bdf8` / `#facc15` dual-ring option) and optional wrap-around toggle for long lists.
