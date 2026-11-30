---
id: keybinding-remapper-with-conflict-check
title: Keybinding Remapper with Conflict Detection & Swap
category: menus-flows
description: Implement physical key-code remapping (`event.code`) with reserved-key guards, automatic conflict swap/clear prompts, Escape cancel safety, and reset-to-defaults.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - keybindings
  - remapping
  - conflict-detection
  - input-rebinding
  - keyboard-layout
xagRefs:
  - XAG-106
  - XAG-108
---

# Keybinding Remapper with Conflict Detection & Swap

## The Problem (What AI Gets Wrong)

AI-authored keybind editors fail players with non-QWERTY layouts, controllers, or conflicting actions:

1. **Binding `event.key` Instead of `event.code`**: Binding `event.key` (`"w"`, `"a"`, `"s"`, `"d"`) breaks AZERTY (`ZQSD`), Dvorak, and Shift-modified inputs (`"W"` vs `"w"`), whereas `event.code` (`"KeyW"`) tracks the physical switch position and formats a localized label when supported.
2. **Duplicate Silent Collisions**: Letting two actions bind `"Space"` silently causes Jump to also trigger Interact on every frame, or overwrites the old action without telling the player.
3. **Trapped Listening State**: Entering "Press any key..." mode captures `Escape` as the new Jump key instead of cancelling the rebind, or lets browser shortcuts (`Tab`, `F5`) fire mid-capture.
4. **No Reserved-Key Guard or Reset**: Allowing players to bind Left Click or `Escape` onto an obscure action locks them out of navigating menus with no one-click Reset to Defaults.

## The Modern Pattern

Build an explicit **Capture → Validate → Resolve Conflict** pipeline:

- **Physical Key Storage (`event.code`) + Display Labels**: Store `event.code` (e.g., `KeyW`, `Space`, `ShiftLeft`, `Mouse0`) and map to readable glyphs (`W`, `Space`, `L-Shift`, `LMB`) via `navigator.keyboard?.getLayoutMap()` when available, with clean fallbacks.
- **Reserved System Keys & Cancel Key**: `Escape` (or Gamepad `Start`) always cancels capture cleanly without modifying the binding. Reject reserved OS/browser keys (`MetaLeft`, `Tab`, `F11`, `F12`) with an inline accessible status message.
- **Explicit Conflict Resolution (Swap or Clear)**: When a captured key already belongs to another action, offer **Swap Bindings** (default safe choice for 1-to-1 actions) or **Unbind Previous**, highlighting the affected row clearly.
- **Per-Device Binding Columns & Full Reset**: Keep Keyboard/Mouse and Gamepad bindings cleanly separated, and provide an accessible **Reset All to Defaults** action.

## Implementation (HTML/CSS/JS + Canvas)

```js
const RESERVED_CODES = new Set(["Escape", "MetaLeft", "MetaRight", "Tab", "F11", "F12"]);

const DEFAULT_BINDS = {
  moveUp: "KeyW",
  moveDown: "KeyS",
  jump: "Space",
  dash: "ShiftLeft",
  interact: "KeyE",
  pause: "Escape",
};

const CODE_LABELS = {
  Space: "Space",
  ShiftLeft: "L-Shift",
  ShiftRight: "R-Shift",
  ControlLeft: "L-Ctrl",
  Enter: "Enter",
  ArrowUp: "↑",
  ArrowDown: "↓",
  ArrowLeft: "←",
  ArrowRight: "→",
};

function formatCodeLabel(code) {
  if (!code) return "Unbound";
  if (CODE_LABELS[code]) return CODE_LABELS[code];
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  return code;
}

function findConflict(bindings, targetAction, candidateCode) {
  for (const [action, boundCode] of Object.entries(bindings)) {
    if (action !== targetAction && boundCode === candidateCode) {
      return action;
    }
  }
  return null;
}

function applyBindingWithSwap(bindings, targetAction, newCode, mode = "swap") {
  const previousCode = bindings[targetAction];
  const conflictingAction = findConflict(bindings, targetAction, newCode);

  if (conflictingAction) {
    bindings[conflictingAction] = mode === "swap" ? previousCode : null;
  }
  bindings[targetAction] = newCode;
  return conflictingAction;
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: Enter capture with `Enter` / `Space` / Click on a binding row; press `Escape` to cancel capture; press `Delete` / `Backspace` on a focused row (outside capture) to clear an optional secondary bind.
- **Gamepad**: Support simultaneous Gamepad button capture (`gamepad.buttons.findIndex(b => b.pressed)` on fresh edge) in a separate Gamepad column; `Start` cancels capture.
- **Touch**: Provide a clear **Cancel Capture** button visible during listening mode so touch or assistive-switch users are never stuck if they don't have a physical `Escape` key.
- **Screen Readers & XAG**: Announce `"Listening for new key for Jump. Press Escape to cancel."` and conflict results (`"Space swapped with Dash"`) in an `aria-live="assertive"` status banner. Meets `XAG-106` full remapping guidelines.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Capture `_input(event)` when `listening_action != ""`, accept `InputEventKey` (using `event.physical_keycode` for layout independence) and `InputEventMouseButton`, call `get_viewport().set_input_as_handled()`, and update `InputMap.action_erase_events()` / `InputMap.action_add_event()` while checking all other actions in `InputMap.get_actions()` for duplicates.
- **Unity (`UI Toolkit`)**: Use Unity Input System's `InputActionRebindingExtensions.PerformInteractiveRebinding(action)` with `.WithCancelingThrough("<Keyboard>/escape")` and `.WithControlsExcluding("Mouse/position")`, then scan sibling actions in the `InputActionMap` to swap or clear matching `effectivePath` bindings.
- **Unreal (`CommonUI`)**: Use `UEnhancedInputUserSettings` (`MapPlayerKey` / `FindMappingsInRow`), validating against `FKey` conflicts in the active `UPlayerMappableInputConfig` and presenting an `UCommonActivatableWidget` prompt if `Key == EKeys::Escape` (cancel) or duplicate key exists.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"` or `"web-canvas"`**: Capture `event.code` in `window.addEventListener("keydown", ..., { capture: true })` while `listeningAction !== null`, calling `event.preventDefault()` and `event.stopPropagation()` so global shortcuts don't fire during rebinding.
- **Fallback**: If `navigator.keyboard?.getLayoutMap` is unavailable (e.g., Firefox/Safari), format `Key*`/`Digit*` codes cleanly via `CODE_LABELS` and allow players to inspect both physical location and printed glyph.
