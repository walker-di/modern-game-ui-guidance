---
id: dynamic-input-glyph-swapping
title: Dynamic Input Prompt & Glyph Swapping
category: input-navigation
description: Swap keyboard, Xbox, PlayStation, Switch, and touch button prompts instantaneously at runtime using semantic action tokens, inline SVG glyphs, and device-family detection.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - input-navigation
  - glyphs
  - prompts
  - gamepad
  - keyboard
  - localization
xagRefs:
  - XAG-104
  - XAG-105
  - GAG-1.2.1
---

## The Problem (What AI Gets Wrong)

AI-generated game tutorials and HUD prompts commonly hardcode strings directly in markup or JS:

1. **Hardcoded keyboard strings (`"Press [E] to Interact"`):** When the player picks up an Xbox, PlayStation, or Steam Deck controller—or plays on a mobile touchscreen—the UI still tells them to `"Press E"`.
2. **Wrong controller glyph family:** Even when controller prompts exist, showing Xbox `A / B / X / Y` to a DualSense player (`Cross / Circle / Square / Triangle`) or Nintendo Switch player (swapped `A/B` and `X/Y` positions!) causes constant confirm/cancel mistakes.
3. **Remap drift:** Prompts hardcoded as `[Space] Jump` lie to the player as soon as they rebind Jump to `Right Click` or `Shift`.
4. **Layout shift on prompt swap:** Swapping a compact circular `(A)` icon for `[Spacebar]` shifts adjacent prompt labels around unless glyph slots are consistently sized.

## The Modern Pattern

Never author raw key names in UI text. Author **Semantic Action Tokens** (`<action-glyph action="interact" />` or `data-action="interact"`):

1. **Action -> Binding -> Glyph Pipeline:**
   - Look up the player's current binding for `action` (e.g., `interact` -> `{ kbm: "KeyE", xbox: "FACE_S", ps: "CROSS", nintendo: "B", touch: "TAP" }`).
   - Resolve the active `deviceFamily` (`"kbm" | "xbox" | "playstation" | "nintendo" | "touch"`), inferred from `Gamepad.id` vendor/product substrings (`054c` / `DualSense` / `Wireless Controller` -> PlayStation, `057e` / `Pro Controller` / `Joy-Con` -> Nintendo, default -> Xbox) plus an explicit user override in Settings.
2. **Inline Crisp SVG / Keycap Badges:** Render controller buttons as clean vector badges (shapes/letters + distinct colors + ARIA `aria-label` like `"Press E"` or `"Press Cross button"`), and keyboard bindings as compact keycap chips.
3. **Zero-Debounce Instant Hot-Swap:** Subscribe UI glyph components to an `inputDeviceStore`. The moment the player nudges the mouse, presses a key, touches the screen, or clicks a gamepad button, every visible `<span data-glyph-action="...">` updates within the same frame.

## Implementation (HTML/CSS/JS + Canvas)

```html
<div class="prompt-bar" role="status">
  <span class="prompt-item">
    <span class="glyph-slot" data-action="confirm"></span>
    <span>Confirm</span>
  </span>
  <span class="prompt-item">
    <span class="glyph-slot" data-action="cancel"></span>
    <span>Back</span>
  </span>
  <span class="prompt-item">
    <span class="glyph-slot" data-action="interact"></span>
    <span>Interact</span>
  </span>
</div>
```

```css
.prompt-bar {
  display: inline-flex;
  gap: 18px;
  padding: 8px 14px;
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.16);
  border-radius: 8px;
  color: #f8fafc;
}

.prompt-item {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 0.9rem;
  font-weight: 600;
}

.glyph-slot {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 28px;
  height: 28px;
}

.glyph-keycap {
  padding: 2px 8px;
  border-radius: 5px;
  background: #1e293b;
  border: 1px solid #94a3b8;
  box-shadow: 0 2px 0 #475569;
  font-family: ui-monospace, monospace;
  font-size: 0.8rem;
  font-weight: 700;
}

.glyph-pad {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: inline-grid;
  place-items: center;
  font-size: 0.8rem;
  font-weight: 800;
  border: 2px solid currentColor;
  background: #020617;
}
```

```js
export function detectGamepadFamily(gamepadId = "") {
  const id = gamepadId.toLowerCase();
  if (id.includes("054c") || id.includes("dualsense") || id.includes("dualshock") || id.includes("playstation")) {
    return "playstation";
  }
  if (id.includes("057e") || id.includes("nintendo") || id.includes("joy-con") || id.includes("pro controller")) {
    return "nintendo";
  }
  return "xbox";
}

const GLYPH_MAP = {
  confirm: {
    kbm: { label: "Enter", kind: "key" },
    xbox: { label: "A", color: "#22c55e", aria: "A button" },
    playstation: { label: "✕", color: "#60a5fa", aria: "Cross button" },
    nintendo: { label: "A", color: "#ef4444", aria: "A button" },
    touch: { label: "Tap", kind: "key" },
  },
  cancel: {
    kbm: { label: "Esc", kind: "key" },
    xbox: { label: "B", color: "#ef4444", aria: "B button" },
    playstation: { label: "◯", color: "#fb7185", aria: "Circle button" },
    nintendo: { label: "B", color: "#facc15", aria: "B button" },
    touch: { label: "Back", kind: "key" },
  },
  interact: {
    kbm: { label: "E", kind: "key" },
    xbox: { label: "X", color: "#38bdf8", aria: "X button" },
    playstation: { label: "☐", color: "#e879f9", aria: "Square button" },
    nintendo: { label: "Y", color: "#22c55e", aria: "Y button" },
    touch: { label: "Use", kind: "key" },
  },
};

export function renderActionGlyphs(family, bindingsOverride = {}) {
  const slots = document.querySelectorAll("[data-action]");
  for (const slot of slots) {
    const action = slot.dataset.action;
    const spec = GLYPH_MAP[action]?.[family];
    if (!spec) continue;
    const label = family === "kbm" && bindingsOverride[action] ? bindingsOverride[action] : spec.label;

    if (spec.kind === "key") {
      slot.innerHTML = `<kbd class="glyph-keycap"></kbd>`;
      slot.firstChild.textContent = label;
      slot.setAttribute("aria-label", label);
    } else {
      slot.innerHTML = `<span class="glyph-pad"></span>`;
      const padEl = slot.firstChild;
      padEl.textContent = label;
      padEl.style.color = spec.color;
      slot.setAttribute("aria-label", spec.aria || label);
    }
  }
}
```

## Input & Accessibility Parity

- **Manual Override Setting:** `Gamepad.id` strings vary across third-party adapters and Bluetooth drivers; always provide a Settings dropdown (`Auto / Xbox / PlayStation / Switch / Keyboard`) so players can force their preferred glyph set.
- **Symbol + Color:** PlayStation (`✕`, `◯`, `☐`, `△`) and Xbox/Switch (`A`, `B`, `X`, `Y`) glyphs always carry a distinct character or shape inside high-contrast badges—never rely on colored circles alone.
- **Screen-Reader Clarity:** Populate `aria-label` with spoken names (`"Cross button"`, `"Square button"`) instead of letting screen readers pronounce Unicode symbols strangely or ignore SVG icons.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Store an `InputMap` -> texture atlas dictionary keyed by `(action_name, device_family)` where `Input.get_joy_name(0)` detects DualSense/Nintendo vs. XInput. Emit a `signal input_device_changed(family)` from an autoload so custom `ActionGlyph` `TextureRect`s swap icons immediately.
- **Unity (`UI Toolkit`):** Query `Gamepad.current?.name` / `InputControlPath.ToHumanReadableString()` from the Input System and bind an icon sprite table to custom `VisualElement` glyph badges whenever `InputUser.onChange` fires.
- **Unreal (`CommonUI`):** `UCommonInputSubsystem` + `UCommonInputBaseControllerData` subclasses (Xbox, PS5, Switch, KBM) automatically resolve `FDataTableRowHandle` action tags inside `UCommonActionWidget` whenever the active `ECommonInputType` changes.

## Target / Fallback Policy

- **Primary (`web-dom`):** Semantic `[data-action]` slots backed by a central `GLYPH_MAP` + `detectGamepadFamily(pad.id)` + player remapping overrides.
- **Fallback (Unknown `Gamepad.id`):** Default unknown controllers to standard Xbox/ABXY layout while letting the player switch glyph families in Settings.
- **Fallback (`touch`):** Hide keyboard/gamepad button prompts on touch-only sessions or map them to direct on-screen action labels (`Tap`, `Hold`).
