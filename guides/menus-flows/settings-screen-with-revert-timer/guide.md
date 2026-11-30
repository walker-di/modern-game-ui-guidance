---
id: settings-screen-with-revert-timer
title: Settings Screen with Dirty State & Revert Timer
category: menus-flows
description: Protect players from broken video, scale, or contrast settings using staged dirty drafts, a 15-second confirm-or-revert modal, and safe tab-switching prompts.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - settings
  - revert-timer
  - dirty-state
  - confirmation-dialog
  - graphics-settings
xagRefs:
  - XAG-107
  - XAG-113
---

# Settings Screen with Dirty State & Revert Timer

## The Problem (What AI Gets Wrong)

AI-generated settings screens apply every slider or dropdown directly to `localStorage` and the renderer on `change`:

1. **Unrecoverable Display/Scale Lockouts**: Selecting `0.5x` or `2.5x` UI scale, extreme resolution scaling, or an incompatible renderer mode immediately breaks the screen—making the "Undo" or "Reset" button unreachable off-screen.
2. **Silent Tab Discard**: Changing Audio & Controls on Tab 1 and clicking Tab 2 silently wipes uncommitted changes without warning, or saves half-configured invalid values.
3. **Inaccessible Revert Countdown**: A 5-second countdown expires before a screen-reader or motor-impaired player can reach the "Keep Changes" button, or the dialog defaults focus to "Keep" so a double-tapped `Enter` confirms a broken black screen!

## The Modern Pattern

Separate **Committed Config**, **Staged Draft**, and **Pending Verification**:

- **Staged Draft & Dirty Tracking**: Edits mutate `draftSettings`. Compare `draftSettings` vs. `committedSettings` (`isDirty`) to enable/disable `Apply` and `Discard`, and prompt before leaving a dirty screen.
- **Safe Default Focus = "Revert"**: When risky settings (resolution, fullscreen, UI scale, high-contrast/palette) are applied, push a confirmation modal whose **initial focus is on "Revert Changes"** (not "Keep"), so an accidental `Enter`/`A` tap fails safe.
- **Generous `15s` Countdown (`tabular-nums`) with Pause/Extend**: Automatically roll back to `committedSettings` when the timer hits `0` unless the player explicitly activates **Keep Changes**. Also allow pausing or cancelling the timer (`Escape` / `B` = immediate Revert).
- **Live Safe Preview vs. Risky Commit**: Audio volume sliders and subtitle previews can audition immediately while remaining revertible via `Discard`, whereas viewport-altering settings use the timed confirmation dialog.

## Implementation (HTML/CSS/JS + Canvas)

```js
const DEFAULT_SETTINGS = {
  uiScale: 1,
  resolutionScale: 1,
  masterVolume: 0.8,
  highContrast: false,
};

let committed = { ...DEFAULT_SETTINGS };
let draft = { ...committed };
let revertTimerId = null;
let revertRemaining = 15;

function isDirty() {
  return JSON.stringify(draft) !== JSON.stringify(committed);
}

function hasRiskyChanges() {
  return (
    draft.uiScale !== committed.uiScale ||
    draft.resolutionScale !== committed.resolutionScale ||
    draft.highContrast !== committed.highContrast
  );
}

function applySettings(next) {
  document.documentElement.style.setProperty("--ui-scale", String(next.uiScale));
  document.documentElement.classList.toggle("hc-mode", next.highContrast);
  // Render scale applied to game canvas backing store
}

function commitWithSafetyCheck() {
  if (!isDirty()) return;
  const previous = { ...committed };
  applySettings(draft);

  if (!hasRiskyChanges()) {
    committed = { ...draft };
    syncDirtyUi();
    return;
  }

  // Open revert modal with safe default focus on Revert
  revertRemaining = 15;
  openRevertModal(previous);
  revertTimerId = window.setInterval(() => {
    revertRemaining -= 1;
    countdownEl.textContent = String(revertRemaining);
    if (revertRemaining <= 0) {
      revertPendingChanges(previous);
    }
  }, 1000);
}

function revertPendingChanges(previous) {
  clearInterval(revertTimerId);
  revertTimerId = null;
  draft = { ...previous };
  committed = { ...previous };
  applySettings(committed);
  closeRevertModal();
  syncFormFromDraft();
  syncDirtyUi();
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: `Apply` commits; `Escape` on the revert modal immediately reverts (never keeps); initial focus lands on **Revert Changes** (`btn-revert.focus()`), preventing blind confirmation on a broken display.
- **Gamepad**: `Y` applies staged changes; `B` discards or cancels the revert modal back to previous settings; `X` resets current tab to defaults with confirmation.
- **Touch**: Provide clear `>= 44px` **Keep Changes** and **Revert Now** buttons centered within the safe viewport regardless of the tested UI scale (never scale the revert dialog off-screen—lock the revert modal's scale to `1.0`!).
- **Screen Readers & XAG**: Use `tabular-nums` on the countdown (`15s`), announce the revert prompt via `role="alertdialog"`, and use `15s` (not `3s–5s`) with an optional **Pause Timer** control to satisfy `XAG-107` and `XAG-113`.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Store a duplicate `Dictionary` of `ProjectSettings` / `DisplayServer` values before calling `DisplayServer.window_set_mode()` or `get_tree().root.content_scale_factor`. Keep the Revert `AcceptDialog` in a dedicated `CanvasLayer` with `content_scale_factor` clamped or unscaled so it remains clickable even at bad scale settings, and drive the 15s countdown from a `Timer` (`ignore_time_scale = true`).
- **Unity (`UI Toolkit`)**: Keep the `RevertModal` in a separate `UIDocument` with `PanelSettings.scaleMode = ConstantPixelSize` (or clamped scale) so `Screen.SetResolution` / `PanelSettings.scale` changes cannot clip the revert prompt. Focus `btnRevert.Focus()` on `DisplayChanged`.
- **Unreal (`CommonUI`)**: Subclass `UGameSettingScreen` / `UCommonActivatableWidget`. Snapshot `UGameUserSettings`, call `ApplySettings(false)` without `SaveSettings()`, push `UConfirmDisplayRevertDialog` onto the top `CommonActivatableWidgetStack`, and call `RevertVideoMode()` if the `FTimerHandle` expires or `OnHandleBackAction()` fires.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"` or `"web-canvas"`**: Never apply `--ui-scale` to the `#revert-modal` layer itself; keep `#revert-modal` outside the scaled HUD wrapper so a `2.5x` or `0.4x` test scale never makes the Revert button unusable.
- **Fallback**: Under `a11yBaseline: "xag-strict"`, offer an explicit **"Pause Countdown"** toggle in the revert modal or extend the window to `20s`.
