---
id: menu-input-buffering-and-debounce
title: Menu Input Buffering, Transition Guards & Debounce
category: input-navigation
description: Prevent double-activations, phantom click-throughs on pause/resume, and dropped inputs during short menu transitions using rising-edge gating and bounded input buffers.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - input-navigation
  - input-buffering
  - debounce
  - state-machine
  - pause-menu
  - responsiveness
xagRefs:
  - XAG-104
  - XAG-108
  - GAG-1.2.1
---

## The Problem (What AI Gets Wrong)

Snappy game menus break in subtle timing ways when input handlers lack edge detection and state transition locks:

1. **Pause-and-immediately-unpause bug:** Pressing `Escape` or `Start` opens the pause menu on `keydown`, and a second listener (or un-latched gamepad poll on the next frame) immediately reads the held `Start` button and closes the menu 16 ms later!
2. **Ghost click-through on screen close:** Clicking "Resume" on `pointerdown` closes the modal, and the subsequent `mouseup`/`click` lands on the underlying canvas or fires the player's weapon in gameplay.
3. **Dropped rapid inputs during `100 ms` screen slides:** Ignoring all input while a menu panel animates forces fast menu users ("Start -> Down -> Down -> Confirm") to re-press buttons.
4. **Key repeat firing destructive actions:** Holding `Enter` or `Space` fires `e.repeat === true` across multiple confirmation screens (`"Delete Save?"` -> `"Confirmed!"`) in 200 ms.

## The Modern Pattern

Combine **Rising-Edge Gating**, **Cross-Layer Cooldowns**, and a **Short Bounded Input Queue**:

1. **Ignore Key Auto-Repeat on Confirm/Cancel/Delete:** Require `!e.repeat` (and rising-edge button state `!prevPressed && pressed` for gamepads) on `CONFIRM`, `CANCEL`, and `PAUSE_TOGGLE`. Allow repeat only on directional scrolling after an explicit `380 ms` hold delay.
2. **Action-on-Release (or Next-Tick Commit) for Modal Dismiss:** Dismiss modals on `click` / `pointerup` with `stopPropagation()`, or arm gameplay firing only after all pointer buttons have returned to `0` (`pointerButtons === 0`) post-resume (`>= 120 ms` / release gate) so clicking "Resume" never shoots in-world.
3. **Short Input Buffer (`<= 140 ms`):** During brief `90–120 ms` sub-menu transitions, enqueue at most `1–2` non-destructive directional/confirm actions with a timestamp (`expiresAt = now + 140`) and drain one per transition completion—or better yet, allow immediate **interruptible cancellation** so the UI state updates instantly without waiting for the animation to finish.

## Implementation (HTML/CSS/JS + Canvas)

```js
export class MenuInputGate {
  constructor() {
    this.prevPadButtons = new Set();
    this.gameplayInputLockedUntil = 0;
    this.requirePointerReleaseBeforePlay = false;
    this.buffer = [];
    this.maxBufferMs = 140;
  }

  /** Call when transitioning from pause/modal back to live gameplay */
  onReturnToGameplay(now = performance.now()) {
    this.gameplayInputLockedUntil = now + 120;
    this.requirePointerReleaseBeforePlay = true;
    this.buffer.length = 0;
  }

  onPointerUpGlobal(e) {
    if (e.buttons === 0) {
      this.requirePointerReleaseBeforePlay = false;
    }
  }

  canGameplayConsumePointer(now = performance.now()) {
    return !this.requirePointerReleaseBeforePlay && now >= this.gameplayInputLockedUntil;
  }

  /** Edge-triggered check for keyboard confirm/cancel/pause */
  isDiscreteKeyAction(e) {
    return !e.repeat;
  }

  /** Edge-triggered check for gamepad discrete button (A=0, B=1, Start=9) */
  consumeGamepadEdge(buttonIndex, isPressed) {
    const wasPressed = this.prevPadButtons.has(buttonIndex);
    if (isPressed) {
      this.prevPadButtons.add(buttonIndex);
    } else {
      this.prevPadButtons.delete(buttonIndex);
    }
    return isPressed && !wasPressed;
  }

  /** Buffer up to 2 menu actions during a brief lock window */
  enqueueMenuAction(action, now = performance.now()) {
    if (this.buffer.length >= 2) this.buffer.shift();
    this.buffer.push({ action, expiresAt: now + this.maxBufferMs });
  }

  drainMenuAction(now = performance.now()) {
    while (this.buffer.length > 0) {
      const next = this.buffer.shift();
      if (next.expiresAt >= now) return next.action;
    }
    return null;
  }
}
```

### Guarding Destructive Confirmations

```js
export function createHoldOrCooldownConfirm(btn, onConfirm, cooldownMs = 350) {
  let armedAt = performance.now() + cooldownMs;

  return {
    resetArming(now = performance.now()) {
      armedAt = now + cooldownMs;
      btn.setAttribute("aria-disabled", "true");
      setTimeout(() => btn.removeAttribute("aria-disabled"), cooldownMs);
    },
    tryActivate(e, now = performance.now()) {
      if (e?.repeat) return false;
      if (now < armedAt) return false;
      onConfirm();
      return true;
    },
  };
}
```

## Input & Accessibility Parity

- **Motor Accessibility & Double-Tap Prevention:** An explicit `350 ms` arming delay (`armedAt`) when opening destructive modals (`Delete Save`, `Quit to Title`) prevents accidental confirm carry-over from tremor or rapid mashing, without slowing down normal navigation.
- **Screen-Reader Activation:** Standard `<button>` `click` events triggered via screen-reader virtual cursor (`Enter`/`Space` or voice control) should not be blocked by `pointerdown`-only hacks—keep `click` valid for UI activation while gating *world canvas* clicks with `canGameplayConsumePointer()`.
- **Instant Interruptibility:** Never lock UI navigation during cosmetic animations; let `NAV_DOWN` immediately snap/retarget the transition instead of dropping the player's press.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** In `_input(event)`, always check `if event is InputEventKey and event.echo: return` on Pause/Confirm actions, and call `get_viewport().set_input_as_handled()` when a menu consumes `ui_cancel` so the gameplay node never sees the same Esc/Start press.
- **Unity (`UI Toolkit`):** Use `InputAction.WasPressedThisFrame()` (never `IsPressed()`) for discrete menu actions, and clear/disable the `Player` ActionMap for one frame (`StartCoroutine` / next `InputSystem.onAfterUpdate`) when switching back from `UI` ActionMap so a held Submit button doesn't fire a weapon.
- **Unreal (`CommonUI`):** `UCommonActivatableWidget` manages input-config stack switching (`FUIInputConfig`); set `bIgnoreAllInput` only for hard-blocking cinematics, and rely on CommonUI's per-action hold/trigger handling (`TriggeringInputAction`) rather than polling `IsInputKeyDown` on tick.

## Target / Fallback Policy

- **Primary (`web-dom`):** `!e.repeat` key gating + `consumeGamepadEdge()` rising-edge latch + `onReturnToGameplay()` pointer-release guard + `140ms` bounded action buffer.
- **Fallback (Simple turn-based / puzzle UI):** Even without a `requestAnimationFrame` loop, always enforce `!e.repeat` on `CONFIRM`/`CANCEL` and `e.stopPropagation()` on modal close buttons.
- **`.mguirc` `a11yBaseline: "xag-strict"`:** Expose a configurable debounce/arming window for destructive confirmations and ensure zero timed drop-dead windows block menu completion.
