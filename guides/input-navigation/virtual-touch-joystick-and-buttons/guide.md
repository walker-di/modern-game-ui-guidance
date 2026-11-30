---
id: virtual-touch-joystick-and-buttons
title: Multi-Touch Virtual Joystick & Action Buttons
category: input-navigation
description: Build a zero-scroll multi-touch virtual thumbstick and action cluster using Pointer Events pointerId tracking, touch-action none, normalized deadzones, and dynamic anchor zones.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - input-navigation
  - touch
  - virtual-joystick
  - pointer-events
  - mobile
  - handheld
xagRefs:
  - XAG-104
  - XAG-109
  - GAG-1.2.1
---

## The Problem (What AI Gets Wrong)

Mobile web games routinely feel sluggish or break completely under two-thumb gameplay because AI relies on single-pointer mouse logic:

1. **Missing `touch-action: none`:** Dragging the thumbstick scrolls the browser window, triggers pull-to-refresh, or causes rubber-band bounce.
2. **Broken multi-touch (`MouseEvent` / ignoring `pointerId`):** Pressing "Jump" with the right thumb steals or cancels the left thumb's active joystick drag because the handler tracks a single global `isDragging` boolean instead of per-finger `event.pointerId`.
3. **Tiny buttons & no thumb deadzone:** `32px` action buttons sit jammed against screen corners (`< 8px` gap), and zero inner deadzone causes unwanted micro-movement.
4. **Showing touch controls on desktop:** Leaving virtual joysticks permanently painted over a 27-inch mouse/keyboard desktop viewport clutters the HUD unless touch input is detected or toggled.

## The Modern Pattern

1. **Enforce `touch-action: none` and `user-select: none`** on the touch zone root, joystick pad, and action buttons so the browser never hijacks gestures.
2. **Track `pointerId` Independently per Control:**
   - Capture the finger via `zoneEl.setPointerCapture(e.pointerId)` on `pointerdown`.
   - Ignore any `pointermove` / `pointerup` / `pointercancel` whose `e.pointerId !== activePointerId`.
   - Always handle `pointercancel` identically to `pointerup` so incoming OS notifications or palm-rejection resets the stick to `(0, 0)` instead of sticking forward forever!
3. **Floating or Semi-Fixed Left-Half Zone:** Allow the joystick base to center at the initial left-thumb `pointerdown` position (within safe inset bounds) so players never miss a fixed small circle, clamping knob offset to `maxRadius` (`44–56px`) and applying a `15%` radial deadzone with smooth rescaling `(r - dz) / (1 - dz)`.
4. **Thumb-Ergonomic Action Cluster:** Minimum `48x48px` (`56–64px` primary button) targets with `>= 12px` spacing, positioned inside `env(safe-area-inset-*)` margins.

## Implementation (HTML/CSS/JS + Canvas)

```html
<div class="touch-hud" id="touch-hud" aria-label="Touch Controls">
  <div class="stick-zone" id="stick-zone">
    <div class="stick-base" id="stick-base" aria-hidden="true">
      <div class="stick-knob" id="stick-knob"></div>
    </div>
  </div>

  <div class="touch-actions">
    <button type="button" class="touch-btn touch-btn--secondary" data-touch-action="dash">Dash</button>
    <button type="button" class="touch-btn touch-btn--primary" data-touch-action="jump">Jump</button>
  </div>
</div>
```

```css
.touch-hud {
  position: fixed;
  inset: 0;
  z-index: 15;
  pointer-events: none;
  user-select: none;
  -webkit-user-select: none;
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
  padding: max(20px, env(safe-area-inset-top))
           max(24px, env(safe-area-inset-right))
           max(24px, env(safe-area-inset-bottom))
           max(24px, env(safe-area-inset-left));
}

.stick-zone {
  position: relative;
  width: 42vw;
  max-width: 280px;
  height: 220px;
  pointer-events: auto;
  touch-action: none;
}

.stick-base {
  position: absolute;
  left: 24px;
  bottom: 20px;
  width: 112px;
  height: 112px;
  border-radius: 50%;
  background: rgba(15, 23, 42, 0.55);
  border: 2px solid rgba(255, 255, 255, 0.3);
  display: grid;
  place-items: center;
  opacity: 0.72;
  will-change: transform, opacity;
}

.stick-knob {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  background: rgba(248, 250, 252, 0.9);
  box-shadow: 0 2px 10px rgba(0, 0, 0, 0.4);
  will-change: transform;
}

.touch-actions {
  display: flex;
  gap: 14px;
  align-items: flex-end;
  pointer-events: none;
}

.touch-btn {
  pointer-events: auto;
  touch-action: none;
  min-width: 56px;
  min-height: 56px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.4);
  background: rgba(15, 23, 42, 0.78);
  color: #f8fafc;
  font-weight: 700;
  font-size: 0.9rem;
}

.touch-btn--primary {
  min-width: 72px;
  min-height: 72px;
  background: rgba(14, 165, 233, 0.85);
}

.touch-btn[data-pressed="true"] {
  transform: scale(0.92);
}
```

```js
export function createVirtualJoystick(zoneEl, baseEl, knobEl, onMove) {
  const maxRadius = 48;
  const deadzone = 0.15;
  let activePointerId = null;
  let originX = 0;
  let originY = 0;

  function emitVector(dx, dy) {
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxRadius, dist);
    const angle = Math.atan2(dy, dx);
    const kx = Math.cos(angle) * clamped;
    const ky = Math.sin(angle) * clamped;
    knobEl.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

    const norm = clamped / maxRadius;
    if (norm < deadzone) {
      onMove(0, 0);
      return;
    }
    const rescaled = (norm - deadzone) / (1 - deadzone);
    onMove(Math.cos(angle) * rescaled, Math.sin(angle) * rescaled);
  }

  function reset(e) {
    if (e.pointerId !== activePointerId) return;
    activePointerId = null;
    baseEl.style.opacity = "0.72";
    knobEl.style.transform = "translate3d(0, 0, 0)";
    onMove(0, 0);
  }

  zoneEl.addEventListener("pointerdown", (e) => {
    if (activePointerId !== null) return;
    activePointerId = e.pointerId;
    zoneEl.setPointerCapture?.(e.pointerId);
    const rect = baseEl.getBoundingClientRect();
    originX = rect.left + rect.width / 2;
    originY = rect.top + rect.height / 2;
    baseEl.style.opacity = "1";
    emitVector(e.clientX - originX, e.clientY - originY);
  });

  zoneEl.addEventListener("pointermove", (e) => {
    if (e.pointerId !== activePointerId) return;
    emitVector(e.clientX - originX, e.clientY - originY);
  });

  zoneEl.addEventListener("pointerup", reset);
  zoneEl.addEventListener("pointercancel", reset);
  zoneEl.addEventListener("lostpointercapture", reset);
}

export function bindTouchActionButtons(container, onPress, onRelease) {
  const activePointers = new Map();
  container.addEventListener("pointerdown", (e) => {
    const btn = e.target.closest("[data-touch-action]");
    if (!btn) return;
    btn.setPointerCapture?.(e.pointerId);
    btn.dataset.pressed = "true";
    activePointers.set(e.pointerId, btn);
    onPress(btn.dataset.touchAction);
  });

  function endPointer(e) {
    const btn = activePointers.get(e.pointerId);
    if (!btn) return;
    activePointers.delete(e.pointerId);
    btn.dataset.pressed = "false";
    onRelease(btn.dataset.touchAction);
  }

  container.addEventListener("pointerup", endPointer);
  container.addEventListener("pointercancel", endPointer);
}
```

## Input & Accessibility Parity

- **Auto-Show / Settings Toggle:** Reveal `.touch-hud` when `(pointer: coarse)` matches or when `touchstart`/`pointerType === "touch"` occurs, while offering an `"On-Screen Touch Controls: Auto | Always | Off"` setting for 2-in-1 tablets and external controller users.
- **No `click` Delay for Gameplay Actions:** Fire gameplay jump/dash on `pointerdown` (not `click`, which waits for `pointerup` and fails if the thumb slides 6px).
- **Safe Area & Thumb Reach:** Respect `env(safe-area-inset-left/right/bottom)` so rounded phone corners never clip the thumbstick or primary button.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Use `TouchScreenButton` (which natively tracks multi-touch finger indices via `InputEventScreenTouch.index` and `InputEventScreenDrag.index`) inside a `CanvasLayer`, or custom `Control._gui_input()` filtering by `event.index` so left and right thumbs never collide.
- **Unity (`UI Toolkit`):** Set `touch-action` equivalent by routing multi-touch via `InputSystem.EnhancedTouch` (`Touch.activeTouches`) or UI Toolkit `PointerDownEvent`/`PointerMoveEvent` tracking `evt.pointerId` and calling `element.CapturePointer(evt.pointerId)`.
- **Unreal (`CommonUI`):** Use Unreal's `SVirtualJoystick` (`UTouchInterface` asset) or `UCommonButtonBase` with `ClickMethod = EButtonClickMethod::DownAndUp` inside an `USafeZone`, hiding automatically when `UCommonInputSubsystem::GetCurrentInputType() != ECommonInputType::Touch`.

## Target / Fallback Policy

- **Primary (`web-dom` / `touch`):** `touch-action: none`, `setPointerCapture(pointerId)`, `pointercancel` cleanup, `>= 56px` buttons, `0.15` radial deadzone.
- **Fallback (`desktop` / `kbm` / `gamepad`):** Hide virtual touch overlay automatically when `data-input-device !== "touch"` unless explicitly forced on by the player.
- **`.mguirc` `viewports: ["mobile", "handheld"]`:** Keep left stick and right action cluster anchored within the bottom `35%` thumb arc and inside `env(safe-area-inset-*)`.
