---
id: hold-to-toggle-and-reduced-motion
title: Hold-to-Toggle Inputs & Reduced Motion Mode
category: accessibility
description: Provide configurable Hold vs. Toggle input normalization for sustained actions (sprint, aim, confirm holds) alongside global Reduced Motion guards across CSS and JS loops.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - hold-to-toggle
  - reduced-motion
  - xag-106
  - xag-109
  - input-accessibility
xagRefs:
  - XAG-106
  - XAG-107
  - XAG-109
---

# Hold-to-Toggle Inputs & Reduced Motion Mode

## The Problem (What AI Gets Wrong)

Two motor and sensory barriers appear constantly in browser action games and UI interactions:

1. **Mandatory Sustained Holds**: Requiring players to hold `Shift` for Sprint, `Right Mouse` for Aim, or hold `E` for 1.5s to Dismantle/Confirm punishes players with limited hand strength, fatigue, or single-switch setups (`XAG-106`).
2. **Double-Action Bugs in Naive Toggle Conversions**: Simply flipping `isSprinting = !isSprinting` on `keydown` causes `event.repeat` (auto-repeat when holding a key for 500ms) to rapidly flicker the state ON/OFF 15 times per second!
3. **CSS-Only `prefers-reduced-motion`**: Putting `@media (prefers-reduced-motion: reduce)` in CSS while leaving `requestAnimationFrame` camera shakes, spinning minimaps, and flashing Canvas hit bursts running unchecked still causes motion sickness (`XAG-109`).

## The Modern Pattern

Implement an **Input Action Normalizer (`Hold` vs `Toggle` + Single-Tap Hold-Confirm)** paired with a **Unified Motion Gate (`OS + User Override`)**:

- **Edge-Filtered Hold/Toggle Resolver**: Ignore `event.repeat === true` on keyboard events (and track `prevPressed` on Gamepad buttons). In `"hold"` mode, `active = rawPressed`; in `"toggle"` mode, rising edges (`pressed && !prevPressed`) flip `toggledActive`. Expose a clean reset hook when menus open or stamina depletes.
- **Accessible Hold-Progress Buttons**: When UI uses "Hold to Dismantle / Salvage" to prevent accidental clicks, offer an accessibility setting **Hold Inputs → Single Tap** (with an optional Confirm step) or allow cancelling safely.
- **Unified `shouldReduceMotion()` Signal**: Combine `window.matchMedia("(prefers-reduced-motion: reduce)").matches` with an in-game `motionMode` (`"auto" | "reduced" | "full"`), feeding both CSS (`data-reduced-motion="true"`) and JS/Canvas animation ticks.

## Implementation (HTML/CSS/JS + Canvas)

```js
export class HoldOrToggleAction {
  constructor(mode = "hold") {
    this.mode = mode; // "hold" | "toggle"
    this.prevRaw = false;
    this.toggled = false;
  }

  setMode(mode) {
    this.mode = mode;
    this.toggled = false;
  }

  update(rawPressed) {
    const risingEdge = rawPressed && !this.prevRaw;
    this.prevRaw = rawPressed;

    if (this.mode === "toggle") {
      if (risingEdge) {
        this.toggled = !this.toggled;
      }
      return this.toggled;
    }

    return rawPressed;
  }
}

export class MotionPreferenceController {
  constructor() {
    this.mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    this.override = "auto"; // "auto" | "reduce" | "full"
    this.mediaQuery.addEventListener("change", () => this.syncDom());
    this.syncDom();
  }

  get isReduced() {
    if (this.override === "reduce") return true;
    if (this.override === "full") return false;
    return this.mediaQuery.matches;
  }

  setOverride(mode) {
    this.override = mode;
    this.syncDom();
  }

  syncDom() {
    document.documentElement.dataset.reducedMotion = String(this.isReduced);
  }
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: Never let `keydown` auto-repeat (`if (event.repeat) return`) toggle a `"toggle"`-mode action; support both Pointer/Keyboard and Gamepad triggers identically.
- **Gamepad**: Track `prevPressed` per button index inside the `requestAnimationFrame` gamepad poll loop so `"toggle"` actions flip cleanly once per press.
- **Touch**: Provide clear `aria-pressed="true/false"` visual badges on toggleable actions (Sprint/Aim/Shield) and allow single-tap alternatives for any hold-to-confirm button (`XAG-106`, `XAG-107`).
- **XAG-109**: Synchronize CSS transitions (`[data-reduced-motion="true"]`) and Canvas particle/shake loops through the same `MotionPreferenceController.isReduced` flag so nothing leaks parallax or strobing motion.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Wrap `Input.is_action_pressed()` / `Input.is_action_just_pressed()` in an `ActionState` helper driven by a per-action `toggle_mode: bool` setting, and listen to `OS.get_screen_refresh_rate()` / custom `A11ySettings.reduced_motion` to skip `Camera2D` shake and `CPUParticles2D` bursts.
- **Unity (`UI Toolkit`)**: Configure Unity Input System `Hold` / `Press` interactions or wrap `InputAction.WasPressedThisFrame()` in a `ToggleableAction` wrapper, and gate both USS transitions (`.reduced-motion * { transition-duration: 0ms; }`) and Cinemachine impulse gains from the same setting.
- **Unreal (`CommonUI`)**: In `EnhancedInput`, swap `UInputTriggerHold` vs. `UInputTriggerPressed` via `UEnhancedInputUserSettings` or maintain toggle bools in `UPlayerInput`, and query `UGameUserSettings::IsReducedMotionEnabled()` inside UMG animations and `UCameraShakeBase`.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"` or `"web-canvas"`**: Guard both `@media (prefers-reduced-motion: reduce)` in CSS and `matchMedia("(prefers-reduced-motion: reduce)")` in JS animation loops.
- **Fallback**: Under `a11yBaseline: "xag-strict"`, default Hold-to-Confirm destructive UI actions to include an explicit **"Tap Instead of Hold"** option directly in Accessibility Settings.
