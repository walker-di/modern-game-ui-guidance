---
id: ten-foot-and-handheld-typography
title: 10-Foot TV, Handheld & Desktop Typography
category: layout-scaling
description: Enforce legible font sizes, line lengths, contrast scrims, and viewing-distance type scales across desktop monitors, Steam Deck/mobile handhelds, and 10-foot living-room TVs.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - layout-scaling
  - typography
  - 10-foot
  - handheld
  - readability
  - contrast
xagRefs:
  - XAG-101
  - XAG-102
  - GAG-1.1.1
---

## The Problem (What AI Gets Wrong)

Web typography defaults (`12px` captions, `14px` body, thin `300`-weight fonts, no background scrim) break down outside a close-up desktop office chair:

1. **Sub-minimum body & HUD text (`10px–12px`):** Text that looks crisp at 50 cm on a MacBook becomes illegible glare on a 7-inch handheld (Steam Deck / Switch / phone) or from 3 meters away on a 55-inch 10-foot TV.
2. **Thin serif/display strokes over motion:** Using `font-weight: 300` or ornate condensed fonts over a moving 3D background causes anti-aliased strokes to shimmer and vanish.
3. **Unbacked floating text:** Rendering white text directly over bright snow, sky, or muzzle flashes fails WCAG/XAG contrast (`< 4.5:1`), even with a weak `1px` drop shadow.
4. **Unbounded prose lines:** Dialogue boxes and lore codices spanning `100%` of a `1920px` screen create `140`-character lines that fatigue the eye.

## The Modern Pattern

Apply **Viewing-Distance Type Floors**, **High-Contrast Backing Scrims**, and **Measured Line Widths**:

1. **Minimum Size Floors by Viewport Profile (`XAG-101`):**
   - **Desktop (`~60 cm`):** `>= 14px` secondary HUD/captions, `>= 16px` body/dialogue, `>= 20px` subtitles.
   - **Handheld / Mobile (`~35 cm`, small physical screen):** `>= 15px` secondary HUD, `>= 17px` body/dialogue (or `>= 22px` equivalent at `1080p` logical canvas), bold `>= 500` weights.
   - **TV 10-Foot (`~2.5–3 m`):** `>= 24px` (`28px` recommended at `1080p` reference) for all readable text, `>= 36px` headings, `>= 42px` subtitles (`XAG-101` recommends `>= 28px` at `1080p` for TV).
2. **Scrim-Backed Legibility (`>= 4.5:1` / `>= 7:1`):** Place text inside translucent dark plates (`rgba(10, 15, 28, 0.86)`) with a subtle `1px` inner highlight or crisp `2px` outline rather than relying on bare drop shadows.
3. **Measure & Weight Discipline:** Constrain readable paragraphs (quest descriptions, dialogue, tutorials) to `45ch`–`65ch` (`max-width: 60ch; line-height: 1.45`), avoid thin `< 400` weights on dark UI, and use `tabular-nums` for any live metrics.

## Implementation (HTML/CSS/JS + Canvas)

```css
:root {
  --text-hud-min: 14px;
  --text-body-min: 16px;
  --text-sub-min: 20px;
  --text-title-min: 24px;
  --text-scale: 1;
}

[data-view-profile="handheld"],
[data-view-profile="mobile"] {
  --text-hud-min: 15px;
  --text-body-min: 17px;
  --text-sub-min: 22px;
  --text-title-min: 26px;
}

[data-view-profile="tv-10ft"] {
  --text-hud-min: 22px;
  --text-body-min: 26px;
  --text-sub-min: 34px;
  --text-title-min: 40px;
}

.game-text-body {
  font-family: "Inter", "Segoe UI", system-ui, -apple-system, sans-serif;
  font-size: calc(clamp(var(--text-body-min), 1.5vw, 32px) * var(--text-scale));
  font-weight: 500;
  line-height: 1.45;
  max-width: 60ch;
  color: #f8fafc;
}

.game-text-hud {
  font-size: calc(clamp(var(--text-hud-min), 1.25vw, 26px) * var(--text-scale));
  font-weight: 700;
  line-height: 1.25;
  letter-spacing: 0.02em;
  color: #f8fafc;
}

.game-scrim-plate {
  background: rgba(10, 15, 28, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 8px;
  padding: 12px 16px;
}

.game-subtitle {
  font-size: calc(clamp(var(--text-sub-min), 2.1vw, 44px) * var(--text-scale));
  font-weight: 600;
  line-height: 1.35;
  max-width: 46ch;
  padding: 8px 16px;
  border-radius: 6px;
  background: rgba(2, 6, 23, 0.86);
  color: #ffffff;
}
```

```js
export function inferViewingProfile() {
  const coarse = window.matchMedia("(pointer: coarse)").matches;
  const w = window.innerWidth;
  if (coarse && w <= 1024) return "handheld";
  if (w >= 1920 && window.matchMedia("(hover: none)").matches) return "tv-10ft";
  return "desktop";
}

export function setTypographyProfile(profile, textScale = 1) {
  document.documentElement.dataset.viewProfile = profile;
  document.documentElement.style.setProperty("--text-scale", String(Math.max(0.85, Math.min(1.6, textScale))));
}
```

## Input & Accessibility Parity

- **User-Selectable Viewing Preset + Font Size Slider:** Auto-detection cannot tell a desktop HDMI cable plugged into a living-room TV from a 27-inch monitor. Always let players pick `Desktop / Handheld / TV (10-ft)` or drag a `Text Size` slider (`85%`–`160%`).
- **XAG-101 / XAG-102 Compliance:** Keep normal text `>= 4.5:1` (`>= 7:1` under `xag-strict`), avoid pure `#FFFFFF` on `#000000` halation where `#F8FAFC` on `#0A0F1C` reduces glare while preserving `> 15:1` contrast, and keep line lengths `<= 60ch`.
- **Dyslexia / Sans-Serif Clarity:** Default to clean sans-serif faces with open counters (`Inter`, `Segoe UI`, `Atkinson Hyperlegible`, or system UI sans) and reserve stylized display fonts strictly for large decorative headings.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Define separate `Theme` resource overrides (`DesktopTheme`, `HandheldTheme`, `TenFootTheme`) or scale `Theme.default_font_size` dynamically, using MSDF fonts (`FontFile.multichannel_signed_distance_field = true`) so large 10-foot titles and small handheld badges stay razor-sharp.
- **Unity (`UI Toolkit`):** Load profile USS stylesheets (`.profile-tv .body-text { font-size: 28px; }`) switched on `rootVisualElement`, and bake TextCore SDF FontAssets with padding `>= 6px` for clean dark outlines/shadows behind subtitles.
- **Unreal (`CommonUI`):** Subclass `UCommonTextStyle` (`Style_Body_Desktop`, `Style_Body_TV`, `Style_HUD_Bold`) and swap styles or apply `UCommonTextBlock::SetStyle()` driven by platform/user viewing-distance profile.

## Target / Fallback Policy

- **Primary (`web-dom`):** Profile-driven CSS custom properties (`--text-*-min`) + `clamp()` + `--text-scale` + `rgba(10, 15, 28, 0.88)` scrims + `max-width: 60ch`.
- **Canvas (`web-canvas`):** Read resolved profile font sizes (`parseFloat(getComputedStyle(root).getPropertyValue("--text-hud-min")) * textScale`) so Canvas text honors the exact same viewing-distance floor and scale slider.
- **`.mguirc` `a11yBaseline: "xag-strict"`:** Enforce `>= 16px` minimum HUD size on desktop (`>= 26px` on `tv-10ft`), opaque/semi-opaque dark scrims (`>= 0.88` alpha), and mandatory Text Scale control (`100%`–`150%`).
