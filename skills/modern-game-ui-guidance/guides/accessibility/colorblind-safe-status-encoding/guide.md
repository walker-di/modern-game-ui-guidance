---
id: colorblind-safe-status-encoding
title: Colorblind-Safe Status Encoding (Shape, Pattern & Palette)
category: accessibility
description: Encode ally/enemy factions, item rarities, hazard telegraphs, and status bars using distinct silhouettes, patterns, and Okabe-Ito-safe palettes rather than color alone.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - colorblind
  - xag-103
  - shape-encoding
  - patterns
  - status-indicators
xagRefs:
  - XAG-102
  - XAG-103
---

# Colorblind-Safe Status Encoding (Shape, Pattern & Palette)

## The Problem (What AI Gets Wrong)

The single most common accessibility defect in AI-generated game HUDs, minimaps, and inventory cards is **color-only differentiation**:

1. **Red vs. Green Dots Everywhere**: Minimap blips, health/poison states, team markers, and "valid vs. invalid" placement grids rely solely on `#22c55e` vs. `#ef4444` circles—which collapse into indistinguishable brownish tones under Deuteranopia and Protanopia.
2. **Rarity Borders Without Labels or Icons**: Common, Uncommon, Rare, and Epic gear differ only by 1px border color (`#22c55e`, `#3b82f6`, `#a855f7`).
3. **Full-Screen Colorblind Filters as a Crutch**: Applying a crude CSS/shader Daltonization matrix washes out the entire game's art direction while still failing when two hues have identical luminance.

## The Modern Pattern

Apply **Redundant Multi-Channel Encoding** (`Color + Shape + Pattern + Label`):

- **Distinct Silhouettes per Semantic Role**:
  - **Ally / Friendly**: Circle `●` or Shield icon
  - **Enemy / Hazard**: Diamond `◆` or Triangle `▲`
  - **Objective / Quest**: Star `★` or Ringed Crosshair
  - **Buff / Debuff**: Upward chevron `▲` vs. Downward chevron `▼` with distinct hatch/stripe fills
- **Colorblind-Safe Default Palette (Okabe-Ito Inspired)**: Prefer high-luminance-contrast Sky Blue (`#38bdf8`) vs. Vermilion Orange (`#f97316`) or Amber (`#facc15`) over raw green-vs-red pairs, and let players customize **Ally / Enemy / Objective** swatches independently (`XAG-103`).
- **Patterned & Labeled Status Bars**: Add diagonal SVG/Canvas hatching or segmented ticks on shield/poison/absorption overlays so state differences survive even in grayscale.

## Implementation (HTML/CSS/JS + Canvas)

```js
export const FACTION_STYLE = {
  ally: {
    color: "#38bdf8",
    shape: "circle",
    glyph: "●",
    label: "ALLY",
    pattern: "solid",
  },
  enemy: {
    color: "#f97316",
    shape: "diamond",
    glyph: "◆",
    label: "HOSTILE",
    pattern: "diagonal",
  },
  objective: {
    color: "#facc15",
    shape: "triangle",
    glyph: "▲",
    label: "OBJECTIVE",
    pattern: "ring",
  },
};

export function drawEncodedMarker(ctx, x, y, kind, size = 10) {
  const spec = FACTION_STYLE[kind];
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = spec.color;
  ctx.strokeStyle = "#080d17";
  ctx.lineWidth = 2.5;

  ctx.beginPath();
  if (spec.shape === "circle") {
    ctx.arc(0, 0, size, 0, Math.PI * 2);
  } else if (spec.shape === "diamond") {
    ctx.moveTo(0, -size * 1.2);
    ctx.lineTo(size * 1.2, 0);
    ctx.lineTo(0, size * 1.2);
    ctx.lineTo(-size * 1.2, 0);
    ctx.closePath();
  } else {
    ctx.moveTo(0, -size * 1.25);
    ctx.lineTo(size * 1.15, size);
    ctx.lineTo(-size * 1.15, size);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();

  // Inner cutout/hatch ensures distinguishability even in monochrome
  if (spec.shape === "diamond") {
    ctx.beginPath();
    ctx.moveTo(-size * 0.45, -size * 0.45);
    ctx.lineTo(size * 0.45, size * 0.45);
    ctx.strokeStyle = "#080d17";
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.restore();
}
```

## Input & Accessibility Parity

- **Grayscale & CVD Simulation Resilient**: Every marker remains 100% distinguishable with zero color (pure luminance + geometry + pattern).
- **Keyboard / Gamepad / Screen Reader**: Status pills and minimap legend rows carry explicit text/ARIA labels (`"Hostile unit (Diamond)"`, `"Poisoned: 12s"`), never relying on colored dots alone.
- **Customizable Palette Presets**: Provide presets (`Default Okabe-Ito`, `Deuteranopia High-Sep`, `Protanopia`, `Tritanopia`, `Monochrome`) that update CSS custom properties and Canvas `FACTION_STYLE` simultaneously.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Use distinct `TextureRect` icon silhouettes (`ally_circle.svg`, `enemy_diamond.svg`, `quest_star.svg`) tinted via `modulate` from an `A11yPalette` resource, and add tiled diagonal stripe textures on status `ProgressBar` fills.
- **Unity (`UI Toolkit`)**: Pair `.status--poison` / `.status--shield` USS classes with both `background-color` and distinct SVG `background-image` vector icons + hatching patterns so status bars never rely on hue alone.
- **Unreal (`CommonUI`)**: Assign separate Slate brush icons (`FSlateBrush`) per team/rarity tier inside `UCommonLazyImage` and expose `FLinearColor` team palette slots in `UGameUserSettings` rather than applying a global post-process colorblind filter over UI.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"`**: Pair semantic badges (`●`, `◆`, `▲`, SVG icons, CSS `repeating-linear-gradient` stripes) with colorblind-safe CSS tokens.
- **`.mguirc` `runtime: "web-canvas"`**: Draw distinct vector primitives (circle, diamond, triangle, cross) with dark high-contrast outlines (`2.5px` `#080d17`) and internal geometric marks.
- **Fallback**: If custom user palettes are not persisted yet, default immediately to high-contrast Cyan (`#38bdf8`) vs. Orange (`#f97316`) + distinct shapes rather than Red vs. Green.
