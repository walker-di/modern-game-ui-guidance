---
id: accessibility
title: Game UI Accessibility Discipline (XAG & GAG)
category: accessibility
description: Core principles from Xbox Accessibility Guidelines (XAG) and Game Accessibility Guidelines (GAG) for readable text, contrast, multi-channel cues, input flexibility, and motion safety.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - accessibility
  - xag
  - gag
  - contrast
  - subtitles
  - colorblind
  - reduced-motion
xagRefs:
  - XAG-101
  - XAG-102
  - XAG-103
  - XAG-104
  - XAG-106
  - XAG-107
  - XAG-108
  - XAG-109
---

# Game UI Accessibility Discipline (XAG & GAG)

## The Problem (What AI Gets Wrong)

Generic web accessibility snippets (`alt=""`, `aria-label` on buttons) cover only a fraction of what players need in real games, while standard AI game UI habits break fundamental **Xbox Accessibility Guidelines (XAG)** and **Game Accessibility Guidelines (GAG)**:

1. **Color-Only Mechanics**: Distinguishing allies vs. enemies, rarities, puzzle wires, or health states using green vs. red hues alone (`XAG-103` failure for ~8% of male players with red-green CVD).
2. **Tiny Decorative HUD Fonts**: Rendering status text at `10px–11px` over busy 3D/Canvas scenes with no backdrop scrim or scaling (`XAG-101`, `XAG-102` failure).
3. **Missing Focus Rings & Keyboard/Controller Gaps**: Calling `outline: none` in CSS without replacing it with a high-contrast `:focus-visible` ring, trapping players who rely on keyboard, switch devices, or gamepads (`XAG-108` failure).
4. **Timed Inputs & Motion Traps**: Mandatory button-mashing, hold-to-sprint/aim without a toggle option (`XAG-106`), unpausable menus, or screen shake/flashes ignoring `prefers-reduced-motion` (`XAG-109`).

## The Modern Pattern

Embed XAG & GAG baseline behaviors into your **UI Tokens, Component Primitives, and Accessibility Settings Store** from day one:

- **Dual-Channel Information (`XAG-103`)**: Never encode meaning with color alone—pair hue with distinct shapes (`▲`, `■`, `◆`), patterns/hatching, iconography, or text tags.
- **Legible Text & Contrast (`XAG-101`, `XAG-102`)**: Keep body/HUD UI `>= 14px` (scaled up to `28px+` for 10-foot TVs), provide `>= 4.5:1` text contrast (backed by translucent dark scrims `rgb(8 12 20 / 0.85)` over bright game art), and expose a **High Contrast** token override.
- **Universal Focus & Remapping (`XAG-106`, `XAG-108`)**: Ensure every interactive control has a `>= 3px` high-contrast `:focus-visible` indicator, zero focus dead-ends, full key/button remapping, and **Hold-to-Toggle** conversions.
- **Subtitles, Captions & Timing (`XAG-104`, `XAG-107`)**: Offer speaker-colored/labeled subtitles with directional audio cues, readable opaque/semi-opaque backdrops, manual dialogue advance, and generous revert timers (`>= 15s`).
- **Motion & Photosensitivity Guards (`XAG-109`)**: Honor `prefers-reduced-motion: reduce` automatically and expose independent toggles for UI animations, camera shake, and hit flashes.

## Implementation (HTML/CSS/JS + Canvas)

### Baseline Accessibility Token Sheet

```css
:root {
  --ui-scale: 1;
  --hud-scrim: rgb(9 13 22 / 0.84);
  --hud-border: #3b4f75;
  --hud-text: #f8fafc;
  --hud-muted: #cbd5e1;
  --focus-ring: #38bdf8;
  --ally-color: #38bdf8;
  --enemy-color: #f97316; /* Okabe-Ito-inspired orange vs cyan */
}

/* XAG-102 High Contrast Override */
[data-high-contrast="true"] {
  --hud-scrim: #000000;
  --hud-border: #ffffff;
  --hud-text: #ffffff;
  --hud-muted: #facc15;
  --focus-ring: #facc15;
}

.game-control:focus-visible {
  outline: 3px solid var(--focus-ring);
  outline-offset: 3px;
}

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
```

### Accessibility Preferences Store (`.mguirc` Aware)

```ts
export interface A11yPreferences {
  uiScale: number;          // 0.85 .. 1.5
  highContrast: boolean;    // XAG-102
  colorblindPreset: "none" | "deuteranopia" | "protanopia" | "tritanopia"; // XAG-103
  reducedMotion: boolean;   // XAG-109
  holdToToggle: {
    aim: boolean;
    crouch: boolean;
    sprint: boolean;
  };                        // XAG-106
  subtitles: {
    enabled: boolean;
    closedCaptions: boolean;
    directionalCues: boolean;
    backdropOpacity: number;
    fontSizePx: number;
  };                        // XAG-104
}

export function applyA11yPreferences(prefs: A11yPreferences, root = document.documentElement): void {
  root.style.setProperty("--ui-scale", String(prefs.uiScale));
  root.dataset.highContrast = String(prefs.highContrast);
  root.dataset.colorProfile = prefs.colorblindPreset;
  root.dataset.reducedMotion = String(prefs.reducedMotion);
}
```

## Input & Accessibility Parity

- **Keyboard / Switch / Gamepad**: Every HUD/menu action reachable by pointer is reachable by `Tab`/Arrow/D-pad with visible `:focus-visible` rings (`XAG-108`).
- **Colorblind & Low Vision (`XAG-101`, `XAG-102`, `XAG-103`)**: Combine color shifts with distinct geometric shapes, outline strokes, and scalable typography (`1.0x–1.5x`).
- **Deaf & Hard of Hearing (`XAG-104`)**: Pair every critical audio cue (footsteps, incoming warning, pickup chime) with visual/directional closed captions and HUD badges.
- **Motor & Cognitive (`XAG-106`, `XAG-107`, `XAG-109`)**: Replace mandatory holds with toggles, allow instant text reveal, pause during all configuration screens, and disable motion triggers when reduced motion is enabled.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Use `Theme` resources for focus `StyleBoxFlat` (`border_width = 3`, bright yellow/cyan), swap theme variations dynamically for High Contrast, adjust `Window.content_scale_factor` for UI Scale, and connect accessibility toggles to an `Autoload` `A11ySettings` singleton.
- **Unity (`UI Toolkit`)**: Maintain a root `.a11y-hc` and `.a11y-scale-*` USS class switcher on the `UIDocument.rootVisualElement`, verify `:focus` USS styles on every `Button`/`Toggle`/`Slider`, and integrate `InputSystem` Hold-vs-Toggle interaction processors dynamically.
- **Unreal (`CommonUI`)**: Swap `UCommonTextStyle` and `UCommonButtonStyle` data assets at runtime for High Contrast / Large Text (`XAG-101`), use `FSlateApplication::Get().SetApplicationScale()` for UI scale, and route UI narration through Unreal's Screen Reader (`ISlateAccessibilityManager`) plugin.

## Target / Fallback Policy

- **`.mguirc` `a11yBaseline: "xag-standard"`**: Requires `tabular-nums` counters, `:focus-visible` rings, `prefers-reduced-motion` guard, and non-color-only status indicators across all guides.
- **`.mguirc` `a11yBaseline: "xag-strict"`**: Additionally enforces an explicit in-game Accessibility panel exposing UI Scale (`>= 1.25x`), High Contrast mode, Hold-to-Toggle options, Directional Subtitles, and `0%` shake toggle—even if the OS has not set reduced motion.
