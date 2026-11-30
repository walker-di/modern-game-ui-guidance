---
id: input-navigation
title: Multi-Device Input Parity & Focus Architecture
category: input-navigation
description: Unify mouse/keyboard, gamepad, and touch input through semantic action routing, active-device tracking, and seamless focus handoff without modal lockouts.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - input
  - gamepad
  - keyboard
  - touch
  - focus
  - parity
xagRefs:
  - XAG-104
  - XAG-105
  - XAG-107
  - GAG-1.2.1
---

## The Problem (What AI Gets Wrong)

Most AI-authored web game UI treats mouse clicks as primary and bolts on keyboard or gamepad support as fragile afterthoughts:

1. **Raw keycode coupling:** Binding UI directly to `e.key === "Enter"` or `e.key === "e"` breaks AZERTY/QWERTZ layouts, conflicts with user remappings, and ignores gamepad (`A` / `Cross`) or touch taps.
2. **Focus and hover fighting:** Moving the mouse onto a button while navigating with D-pad/Arrow keys leaves two highlighted items—one `:hover` and one `:focus-visible`—or steals cursor focus back to coordinates `(0, 0)` when a controller is plugged in.
3. **Scroll hijacking & page bleed:** Pressing `ArrowDown`, `Space`, or `PageDown` in a menu scrolls the outer document, while dragging on touch scrolls or rubber-bands the viewport.
4. **Hard-mode input switching:** Requiring a Settings toggle to "Enable Gamepad Mode" instead of hot-swapping dynamically on the latest meaningful input event.

## The Modern Pattern

Route all UI interactions through an **Action-Based Input Router** with **Last-Active-Device Switching**:

1. **Semantic UI Actions:** Map hardware inputs (`KeyboardEvent.code`, `Gamepad.buttons` / axes, Pointer/Touch) to abstract UI actions: `NAV_UP`, `NAV_DOWN`, `NAV_LEFT`, `NAV_RIGHT`, `CONFIRM`, `CANCEL`, `TAB_PREV`, `TAB_NEXT`, `SECONDARY`.
2. **Active Device Arbitrator (`"kbm" | "gamepad" | "touch"`):**
   - Switch to `"kbm"` on real `keydown` or `pointermove` exceeding `> 4px` (ignoring synthetic `0px` mouse jitter when the pointer is parked).
   - Switch to `"gamepad"` when any button is pressed or an analog stick exceeds `0.25` deadzone (`navigator.getGamepads()`).
   - Switch to `"touch"` on `pointerdown` with `pointerType === "touch"`.
   - Expose `data-input-device="kbm|gamepad|touch"` on `<html>` so CSS hides hover halos during gamepad/touch use and swaps prompt glyphs instantaneously.
3. **Focus Restoration Stack:** Never leave focus orphaned on `document.body`. When navigating via keyboard/gamepad, ensure one visible element in the active panel holds DOM focus (`el.focus({ preventScroll: true })`).

## Implementation (HTML/CSS/JS + Canvas)

```js
export const UI_ACTION = {
  NAV_UP: "NAV_UP",
  NAV_DOWN: "NAV_DOWN",
  NAV_LEFT: "NAV_LEFT",
  NAV_RIGHT: "NAV_RIGHT",
  CONFIRM: "CONFIRM",
  CANCEL: "CANCEL",
  TAB_PREV: "TAB_PREV",
  TAB_NEXT: "TAB_NEXT",
};

const KEY_TO_ACTION = {
  ArrowUp: UI_ACTION.NAV_UP,
  KeyW: UI_ACTION.NAV_UP,
  ArrowDown: UI_ACTION.NAV_DOWN,
  KeyS: UI_ACTION.NAV_DOWN,
  ArrowLeft: UI_ACTION.NAV_LEFT,
  KeyA: UI_ACTION.NAV_LEFT,
  ArrowRight: UI_ACTION.NAV_RIGHT,
  KeyD: UI_ACTION.NAV_RIGHT,
  Enter: UI_ACTION.CONFIRM,
  Space: UI_ACTION.CONFIRM,
  Escape: UI_ACTION.CANCEL,
  Backspace: UI_ACTION.CANCEL,
  KeyQ: UI_ACTION.TAB_PREV,
  KeyE: UI_ACTION.TAB_NEXT,
};

export function createInputRouter(onAction, onDeviceChange) {
  let activeDevice = "kbm";
  let lastMouseX = 0;
  let lastMouseY = 0;

  function setDevice(next) {
    if (next !== activeDevice) {
      activeDevice = next;
      document.documentElement.dataset.inputDevice = next;
      onDeviceChange?.(next);
    }
  }

  function handleKeyDown(e) {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    const action = KEY_TO_ACTION[e.code];
    if (!action) return;
    e.preventDefault();
    setDevice("kbm");
    onAction(action, { device: "kbm", repeat: e.repeat });
  }

  function handlePointerMove(e) {
    if (e.pointerType === "touch") return;
    const dist = Math.hypot(e.clientX - lastMouseX, e.clientY - lastMouseY);
    lastMouseX = e.clientX;
    lastMouseY = e.clientY;
    if (dist > 4) setDevice("kbm");
  }

  function handlePointerDown(e) {
    setDevice(e.pointerType === "touch" ? "touch" : "kbm");
  }

  window.addEventListener("keydown", handleKeyDown);
  window.addEventListener("pointermove", handlePointerMove, { passive: true });
  window.addEventListener("pointerdown", handlePointerDown, { passive: true });

  return {
    getDevice: () => activeDevice,
    emitGamepadAction(action) {
      setDevice("gamepad");
      onAction(action, { device: "gamepad", repeat: false });
    },
    destroy() {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerdown", handlePointerDown);
    },
  };
}
```

```css
/* Suppress sticky mouse hover rings while navigating with gamepad or touch */
html[data-input-device="gamepad"] button:hover,
html[data-input-device="touch"] button:hover {
  background: initial;
}

/* Always show clear focus ring for keyboard and gamepad */
[data-focusable]:focus-visible,
button:focus-visible {
  outline: 3px solid #38bdf8;
  outline-offset: 2px;
}
```

## Input & Accessibility Parity

- **Single-Handed & Co-Pilot Support:** Allow simultaneous keyboard + gamepad + pointer inputs without forcing a lockout or settings restart; both keyboard `Enter` and gamepad `A` trigger `CONFIRM` on the focused element.
- **Native Semantic Controls:** Because DOM keyboard/gamepad navigation moves real `.focus()` onto `<button>`, `<input>`, and `[role="menuitem"]`, screen readers and switch devices follow the exact same focus path automatically.
- **No Unintended Page Scroll:** Calling `e.preventDefault()` on navigation keys (`Arrow*`, `Space`) when the game UI owns input prevents viewport jumps.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Define UI actions (`ui_up`, `ui_accept`, `ui_cancel`, `ui_tab_next`) in `InputMap`, call `control.grab_focus()` on panel entry, and listen to `_input(event)` to detect `InputEventJoypadButton` / `InputEventMouseMotion` (with `event.relative.length() > 4.0`) to toggle active glyph prompts and mouse cursor visibility.
- **Unity (`UI Toolkit`):** Use the Input System's `InputSystemUIInputModule` with an `InputActionAsset` (`UI/Navigate`, `UI/Submit`, `UI/Cancel`). Subscribe to `InputUser.onChange` (or `InputAction.performed` control device) to switch prompt glyphs and call `element.Focus()` when entering a panel.
- **Unreal (`CommonUI`):** `UCommonUIActionRouterBase` automatically manages active input mode (`ECommonInputType`: MouseAndKeyboard, Gamepad, Touch), routes `FUIActionTag` bindings, and restores focus via `UCommonActivatableWidget::GetDesiredFocusTarget()`.

## Target / Fallback Policy

- **Primary (`web-dom`):** Unified action router + `navigator.getGamepads()` polling + `data-input-device` state attribute + real DOM focus.
- **Canvas (`web-canvas`):** Mirror interactive canvas UI nodes with off-screen or overlay semantic focus proxies, or render focus rings driven by the same `UI_ACTION` router.
- **`.mguirc` `inputs` check:** Never disable keyboard or pointer listeners even when `inputs` prioritizes `"gamepad"`; always support seamless hot-swap.
