---
id: pause-menu-state-and-focus-trap
title: Pause Menu State Isolation & Focus Trap
category: menus-flows
description: Isolate gameplay simulation and canvas input when paused, trap keyboard and gamepad focus inside the active dialog, and restore exact trigger focus on resume.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - pause-menu
  - focus-trap
  - inert
  - input-isolation
  - modal
xagRefs:
  - XAG-107
  - XAG-108
---

# Pause Menu State Isolation & Focus Trap

## The Problem (What AI Gets Wrong)

AI implementations of pause menus commonly slap a `div.pause-overlay` over a `<canvas>` and wire an `Escape` listener on `window`. This breaks immediately in real gameplay:

1. **Simulation & Physics Keep Running**: `requestAnimationFrame` keeps advancing enemy positions or timers because pause only toggled CSS `display: none`. Even when paused, pressing `Space` or clicking resumes or fires an ability on the first frame.
2. **Focus Escapes Behind the Backdrop**: Pressing `Tab` or D-pad `Down` moves focus out of the pause menu onto HUD skill buttons or links underneath, because the background DOM was never marked `inert`.
3. **Dirty Resume State**: Pressing `Escape` to close a nested confirmation modal ("Quit to Title?") either closes the whole pause menu or leaves the confirmation backdrop blocking clicks.
4. **Zero Input Edge Consumption**: Closing Pause with `Escape` or Gamepad `B` leaks the key/button press into the gameplay frame, causing unintended jumps or dodges.

## The Modern Pattern

Treat Pause as an explicit **Modal Layer** that owns simulation suspension, background `inert` isolation, and deterministic focus capture/restoration:

- **Pause Clock Separation**: Freeze `simulationTime` while keeping `uiTime` running (so UI hover states, confirm animations, and gamepad polling stay responsive while enemies and cooldowns freeze).
- **Strict `inert` Background Isolation**: Set `gameplayHudRoot.inert = true` and `canvas.tabIndex = -1` whenever a pause modal is active.
- **Nested Confirm Guard**: Destructive choices ("Quit to Title", "Restart Checkpoint") push a second modal on top of Pause, marking the Pause panel itself `inert` until confirmed or cancelled.
- **Frame-Boundary Input Gate**: Consume the resume edge (`B` / `Escape` / `Resume` click) and wait for button release (or skip gameplay input reads for that frame) before returning control to the character controller.

## Implementation (HTML/CSS/JS + Canvas)

```html
<div id="game-shell" class="game-shell">
  <main id="gameplay-layer" class="gameplay-layer">
    <canvas id="arena" width="960" height="540" aria-label="Arena canvas"></canvas>
    <div id="hud-overlay" class="hud-overlay">
      <button id="btn-pause" type="button" class="hud-btn">Pause (Esc / Start)</button>
    </div>
  </main>

  <section
    id="pause-dialog"
    class="modal-backdrop"
    role="dialog"
    aria-modal="true"
    aria-labelledby="pause-title"
    hidden
  >
    <div class="modal-card">
      <h2 id="pause-title">Game Paused</h2>
      <div class="menu-list" role="menu">
        <button id="btn-resume" type="button" class="menu-btn" data-menu-item>Resume</button>
        <button id="btn-restart" type="button" class="menu-btn" data-menu-item>Restart Stage</button>
        <button id="btn-quit" type="button" class="menu-btn menu-btn--danger" data-menu-item>Quit to Title</button>
      </div>
    </div>
  </section>

  <section
    id="confirm-dialog"
    class="modal-backdrop modal-backdrop--nested"
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="confirm-title"
    hidden
  >
    <div class="modal-card">
      <h2 id="confirm-title">Quit to Title?</h2>
      <p>Unsaved progress since the last checkpoint will be lost.</p>
      <div class="menu-actions">
        <button id="btn-confirm-cancel" type="button" class="menu-btn">Cancel</button>
        <button id="btn-confirm-yes" type="button" class="menu-btn menu-btn--danger">Confirm Quit</button>
      </div>
    </div>
  </section>
</div>
```

```js
const gameplayLayer = document.getElementById("gameplay-layer");
const pauseDialog = document.getElementById("pause-dialog");
const confirmDialog = document.getElementById("confirm-dialog");
const btnPause = document.getElementById("btn-pause");
const btnResume = document.getElementById("btn-resume");
const btnQuit = document.getElementById("btn-quit");
const btnConfirmCancel = document.getElementById("btn-confirm-cancel");
const btnConfirmYes = document.getElementById("btn-confirm-yes");

const stack = [];
let resumeInputLockUntilRelease = false;

function syncIsolation() {
  const top = stack[stack.length - 1] ?? null;
  gameplayLayer.inert = stack.length > 0;
  pauseDialog.hidden = !stack.includes(pauseDialog);
  pauseDialog.inert = top !== pauseDialog;
  confirmDialog.hidden = !stack.includes(confirmDialog);
  confirmDialog.inert = top !== confirmDialog;
}

function pushModal(dialogEl, initialFocusEl) {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  stack.push(dialogEl);
  dialogEl.dataset.returnFocusId = previousFocus?.id ?? "";
  syncIsolation();
  initialFocusEl.focus({ preventScroll: true });
}

function popModal() {
  const popped = stack.pop();
  if (!popped) return;
  syncIsolation();
  const returnId = popped.dataset.returnFocusId;
  const target = returnId ? document.getElementById(returnId) : null;
  (target ?? btnPause).focus({ preventScroll: true });
  if (stack.length === 0) {
    resumeInputLockUntilRelease = true;
  }
}

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    event.preventDefault();
    if (stack.length === 0) {
      pushModal(pauseDialog, btnResume);
    } else {
      popModal();
    }
    return;
  }

  // Vertical arrow / W-S navigation inside active menu
  const top = stack[stack.length - 1];
  if (!top) return;
  const items = Array.from(top.querySelectorAll("button:not(:disabled)"));
  if (items.length === 0) return;

  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    const currentIndex = Math.max(0, items.indexOf(document.activeElement));
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const next = items[(currentIndex + delta + items.length) % items.length];
    next.focus({ preventScroll: true });
  }
});

window.addEventListener("keyup", () => {
  resumeInputLockUntilRelease = false;
});
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: Clicking the modal backdrop outside `.modal-card` can optionally pop the modal (for non-destructive Pause) or do nothing (for destructive `alertdialog`), never passing clicks to `<canvas>`. `ArrowUp`/`ArrowDown` and `Tab`/`Shift+Tab` wrap cleanly inside the active modal.
- **Gamepad**: `Start` toggles Pause; `B` pops the top dialog; D-pad / Left Stick (with `> 0.5` deadzone + repeat delay) moves focus across `[data-menu-item]`. Returning to gameplay requires `B` release so dodge/back doesn't fire.
- **Touch**: Keep an accessible `>= 44x44px` Pause trigger in the safe-area corner with `touch-action: manipulation` and a large `Resume` button inside the modal.
- **Screen Readers & XAG**: `role="dialog"` / `role="alertdialog"` with `aria-modal="true"` and `aria-labelledby` announces the pause context; `inert` prevents screen reader browse mode from reading paused HUD values accidentally.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Pause the tree (`get_tree().paused = true`) while the Pause `CanvasLayer` has `process_mode = Node.PROCESS_MODE_ALWAYS`. Call `grab_focus()` on `ResumeButton` on open, set `focus_neighbor_top`/`bottom` explicitly to wrap cleanly, and use a nested `ConfirmationDialog` or custom `Control` panel that disables focus on the parent menu while active.
- **Unity (`UI Toolkit`)**: Set `Time.timeScale = 0f`, switch `PlayerInput.SwitchCurrentActionMap("UI")`, disable the HUD `VisualElement` via `hudRoot.SetEnabled(false)`, and track a `Stack<VisualElement>` for Pause and Quit Confirm. On resume, restore `PlayerInput` to `"Player"` on the next frame (`InputSystem.Update`) to prevent input bleed.
- **Unreal (`CommonUI`)**: Push `UPauseMenuWidget` (`UCommonActivatableWidget`) onto the `MenuStack`. CommonUI handles input config switching (`ECommonInputMode::Menu`), `GetDesiredFocusTarget()` focusing `ResumeButton`, and back-handler chaining (`OnHandleBackAction`) when a nested `UConfirmQuitModal` is stacked above it.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"` or `"web-canvas"`**: Always use DOM modals with `inert` over the gameplay container so browser focus trapping and screen reader announcements remain native.
- **Fallback (if `inert` is unavailable or disabled)**: Intercept `Tab` and `Shift+Tab` on `topDialog` to wrap between the first and last enabled focusable elements, and set `pointer-events: none` on the gameplay layer while `stack.length > 0`.
