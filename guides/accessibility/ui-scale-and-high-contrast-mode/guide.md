---
id: ui-scale-and-high-contrast-mode
title: Independent UI Scale & High Contrast Mode (XAG-101 / XAG-102)
category: accessibility
description: Provide token-driven HUD/text scaling (0.85x to 1.5x) without breaking viewport edges or safe areas, paired with an instant High Contrast semantic theme override.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - ui-scale
  - high-contrast
  - xag-101
  - xag-102
  - typography
xagRefs:
  - XAG-101
  - XAG-102
---

# Independent UI Scale & High Contrast Mode (XAG-101 / XAG-102)

## The Problem (What AI Gets Wrong)

When asked for UI scaling or high contrast, AI implementations commonly reach for brittle global hacks:

1. **Zooming `<body>` Breaks Viewport & Overflow**: Setting `transform: scale(1.4)` on `body` or root HUD panels pushes corner widgets off-screen (`left`/`right` clip out of `100vw`) and blurs rasterized text.
2. **Fixed Pixel Heights Clip Scaled Text**: Buttons with `height: 36px; overflow: hidden` chop off scaled labels when a low-vision player bumps text scale to `1.4x`.
3. **Half-Baked High Contrast**: Turning background panels pure black while leaving borders `#1e293b` or muted labels `#475569` fails `4.5:1` / `3:1` contrast ratios (`XAG-102`).

## The Modern Pattern

Drive **Semantic CSS Custom Properties (`--hud-scale`, `--font-base`)** with **Edge-Anchored Flex/Grid Layouts** and **High-Contrast Token Overrides**:

- **Scale Typography & Padding Inside Edge-Safe Anchors**: Multiply `--font-base` (`calc(15px * var(--hud-scale))`), icon sizes, and `min-height` via CSS variables inside corner/edge containers pinned with `env(safe-area-inset-*)` and `max-width: calc(100vw - 32px)`. Panels grow inward toward screen center—never off-screen!
- **Never Fix Rigid Heights on Text Containers**: Use `min-height` (`calc(44px * var(--hud-scale))`) and `flex-wrap: wrap` so `1.4x–1.5x` UI scale stays crisp and unclipped.
- **High-Contrast Semantic Token Swap (`XAG-102`)**: Override scrim backgrounds to solid `#000000`, borders to `#ffffff` (`2px`), primary text to `#ffffff` (`21:1` contrast), secondary text to `#fde047` / `#e2e8f0` (`>= 10:1`), and focus rings to `#facc15` (`>= 3px`). Also honor OS `@media (forced-colors: active)` and `@media (prefers-contrast: more)`.

## Implementation (HTML/CSS/JS + Canvas)

```css
:root {
  --hud-scale: 1;
  --panel-bg: rgb(15 23 42 / 0.86);
  --panel-border: #334155;
  --border-w: 1px;
  --text-primary: #f8fafc;
  --text-secondary: #cbd5e1;
  --accent: #38bdf8;
  --focus-color: #38bdf8;
}

[data-high-contrast="true"] {
  --panel-bg: #000000;
  --panel-border: #ffffff;
  --border-w: 2px;
  --text-primary: #ffffff;
  --text-secondary: #fde047;
  --accent: #facc15;
  --focus-color: #facc15;
}

@media (prefers-contrast: more) {
  :root:not([data-high-contrast="false"]) {
    --panel-bg: #000000;
    --panel-border: #ffffff;
    --border-w: 2px;
    --focus-color: #facc15;
  }
}

.hud-anchor {
  position: fixed;
  top: max(16px, env(safe-area-inset-top));
  left: max(16px, env(safe-area-inset-left));
  max-width: calc(100vw - 32px);
  background: var(--panel-bg);
  border: var(--border-w) solid var(--panel-border);
  border-radius: calc(12px * var(--hud-scale));
  padding: calc(12px * var(--hud-scale)) calc(16px * var(--hud-scale));
  font-size: calc(15px * var(--hud-scale));
  color: var(--text-primary);
}
```

## Input & Accessibility Parity

- **TV 10-Foot & Handheld Viewports**: Default `--hud-scale` to `1.15–1.25` on `tv-10ft` and `handheld` profiles (`XAG-101` minimum comfortable viewing size) while permitting `0.85x` to `1.5x` user overrides.
- **Zero Clipping & Overlap**: Because HUD cards grow *inward* from safe-area anchors with `min-height` instead of `transform: scale()` on fixed boxes, buttons stay sharp, crisp, and clickable at `1.5x`.
- **OS High Contrast / Forced Colors**: Automatically respect `window.matchMedia("(prefers-contrast: more)")` and `@media (forced-colors: active)` (`ButtonText` / `Highlight` system keywords) as initial defaults.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Anchor HUD panels with corner presets (`Top Left`, `Bottom Right`) using `Grow Direction` pointing inward (`GROW_DIRECTION_END` / `GROW_DIRECTION_BEGIN`), adjust `get_tree().root.content_scale_factor` or font `theme_override_font_sizes` cleanly, and swap `Theme` resources for High Contrast `StyleBoxFlat` borders.
- **Unity (`UI Toolkit`)**: Update `PanelSettings.scale` (with `ScaleWithScreenSize` + user multiplier) for resolution-independent scaling, and toggle a `.hc-theme` root USS class swapping background/border/text tokens without duplicating UXML layouts.
- **Unreal (`CommonUI`)**: Bind `UCommonUserWidget` text blocks to `UCommonTextStyle` assets that swap between Standard and High-Contrast styles, and drive `UGameViewportClient` DPI curve scaling (`UUserInterfaceSettings::ApplicationScale`) with inward-aligned `UCanvasPanel` / `USafeZone` anchors.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"`**: Use CSS `calc(... * var(--hud-scale))` typography & padding tokens inside `100dvh` / `env(safe-area-inset-*)` containers so text remains subpixel-sharp at any scale.
- **`.mguirc` `runtime: "web-canvas"`**: Multiply Canvas HUD font sizes, padding, and stroke widths by `uiScale` while anchoring coordinates relative to `canvasCssWidth - safeMargin` (never scaling the entire `<canvas>` CSS box).
- **Fallback**: Clamp `--hud-scale` (`0.85` to `1.5`) so extreme user/test values cannot overflow narrow mobile viewports (`360px` wide).
