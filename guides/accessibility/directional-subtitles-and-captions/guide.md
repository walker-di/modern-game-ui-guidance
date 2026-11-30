---
id: directional-subtitles-and-captions
title: Directional Subtitles & Closed Captions (XAG-104)
category: accessibility
description: Implement speaker-attributed dialogue subtitles and directional closed captions for sound effects with customizable font size, backdrop opacity, and spatial arrows.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - subtitles
  - closed-captions
  - directional-audio
  - xag-104
  - captions
xagRefs:
  - XAG-104
  - XAG-101
  - XAG-102
---

# Directional Subtitles & Closed Captions (XAG-104)

## The Problem (What AI Gets Wrong)

Most game subtitle boxes added by AI are bare white `<p>` tags slapped over the bottom of the canvas:

1. **Unreadable Over Bright Scenes**: White text with a thin drop-shadow disappears completely against explosions, snow levels, or skyboxes (`XAG-102`).
2. **Missing Speaker Attribution & Closed Captions**: Two off-screen characters talking look identical without speaker names/colors, and crucial gameplay sound effects (`[Turret charging]`, `[Footsteps behind left]`) are never captioned (`XAG-104`).
3. **No Directional Indicator**: Deaf or muted players cannot tell whether an explosion, sniper lock, or boss roar came from the left, right, or behind them.
4. **Wall-of-Text Lines**: Dumping 3+ sentences (> 42 characters/line, > 2 lines) onto the bottom center blocks gameplay controls and cannot be skimmed in combat.

## The Modern Pattern

Build a **Configurable Subtitle & Directional Caption Stack** adhering strictly to `XAG-104`:

- **Two-Line Cap (`<= 42 chars/line`) + Speaker Tag**: Format dialogue as `[Speaker]: Line` with a high-contrast speaker badge color + solid text contrast (`>= 4.5:1`), keeping lines concise and timed cleanly.
- **Backdrop Scrim Opacity Control**: Wrap captions in a rounded backdrop (`rgb(8 12 20 / var(--sub-bg-alpha))`) configurable from `0.5` to `1.0` (solid), plus selectable font size (`16px` / `20px` / `24px`).
- **Directional Sound Effect Badges**: Prefix or flank closed captions (`[Heavy footsteps]`) with explicit directional chevrons (`◀ Left`, `Right ▶`, `▲ Ahead`, `▼ Behind`) driven by the 2D/3D angle between camera forward and audio source.
- **Separate Non-Shaking Overlay Layer**: Mount the subtitle region outside the camera/HUD shake wrapper (`pointer-events: none`) so explosions never vibrate captions into illegibility.

## Implementation (HTML/CSS/JS + Canvas)

```js
export function formatDirectionIndicator(angleRad) {
  // angleRad relative to player forward: 0 = ahead, +PI/2 = right, -PI/2 = left
  const deg = ((angleRad * 180) / Math.PI + 360) % 360;
  if (deg >= 315 || deg < 45) return { arrow: "▲", label: "Ahead" };
  if (deg >= 45 && deg < 135) return { arrow: "▶", label: "Right" };
  if (deg >= 135 && deg < 225) return { arrow: "▼", label: "Behind" };
  return { arrow: "◀", label: "Left" };
}

export class CaptionManager {
  constructor(containerEl) {
    this.containerEl = containerEl;
    this.items = [];
  }

  pushDialogue(speaker, speakerColor, text, durationMs = 3500) {
    this.addEntry({ kind: "dialogue", speaker, speakerColor, text, expiresAt: performance.now() + durationMs });
  }

  pushSfxCaption(description, angleRad, durationMs = 2200) {
    const dir = formatDirectionIndicator(angleRad);
    this.addEntry({
      kind: "sfx",
      text: `[${description}]`,
      dir,
      expiresAt: performance.now() + durationMs,
    });
  }

  addEntry(entry) {
    this.items.push(entry);
    if (this.items.length > 3) this.items.shift(); // cap stack height
    this.render();
  }

  tick(now = performance.now()) {
    const prevLen = this.items.length;
    this.items = this.items.filter((item) => item.expiresAt > now);
    if (this.items.length !== prevLen) this.render();
  }
}
```

## Input & Accessibility Parity

- **Deaf / Hard-of-Hearing (`XAG-104`)**: Separate toggles for **Dialogue Subtitles** and **SFX Closed Captions**, plus **Directional Indicators** so players can keep dialogue on while optionally filtering ambient SFX or enabling full combat audio radar.
- **Screen Readers**: Use `aria-live="polite"` on the dialogue subtitle track so screen-reader players can optionally receive spoken descriptions without overlapping audio cues, and keep the container `pointer-events: none` so it never blocks canvas clicks.
- **Low Vision (`XAG-101`, `XAG-102`)**: Provide explicit Font Size (`Small 16px`, `Medium 20px`, `Large 26px`) and Background Opacity (`65%`, `85%`, `100% Solid`) presets.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Place a `VBoxContainer` inside a top-level `CanvasLayer` (`layer = 100`, unaffected by `Camera2D` shake) using `StyleBoxFlat` with adjustable `bg_color.a`, computing directional arrows from `camera_forward.angle_to(source_pos - listener_pos)`.
- **Unity (`UI Toolkit`)**: Drive a `UIDocument` caption stack with custom USS variables (`--caption-font-size`, `--caption-bg-alpha`), computing signed horizontal angle via `Vector3.SignedAngle(listener.forward, toSource, Vector3.up)` to place `◀` / `▶` / `▲` / `▼` badges.
- **Unreal (`CommonUI`)**: Leverage `USubtitleDisplay` (`CommonSubtitles`) or a `UCommonUserWidget` overlay driven by `USubtitleManager` / Sound Cue subtitle metadata, mapping `FVector::DotProduct` against `CameraRight` and `CameraForward` into directional Slate icons.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"` or `"web-canvas"`**: Render subtitles and closed captions in a dedicated DOM overlay (`pointer-events: none`) above the `<canvas>` so OS font smoothing, line wrapping, and `aria-live` semantics work cleanly without manual canvas text layout.
- **Fallback**: Under `a11yBaseline: "xag-strict"`, enable Dialogue Subtitles (`18px+`, `0.85` backdrop opacity) by default on first boot rather than hiding them behind a buried settings menu.
