---
id: tabular-numeric-counters
title: Tabular Numeric Counters Without Layout Jitter
category: hud
description: Prevent horizontal jitter and reflow in real-time timers, scores, ammo, and speedometers using tabular numerals, fixed-width slots, and throttled DOM commits.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - hud
  - typography
  - tabular-nums
  - counters
  - timers
  - performance
xagRefs:
  - XAG-101
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

AI-generated game timers, score tickers, and speedometers almost always use default proportional font metrics (`font-variant-numeric: normal`):

1. **Horizontal digit jitter ("dancing numbers"):** In proportional typefaces, `1` is narrower than `8` or `0`. A millisecond race timer (`01:24.189` -> `01:24.800`) visibly shakes left and right 60 times a second, destroying legibility in peripheral vision.
2. **Container reflow cascade:** When the counter sits inside a `display: flex` or `inline-block` pill without `min-width` or `ch` reservation, changing digit widths shifts adjacent icons, labels, and borders every frame.
3. **Font stack lacking `tnum` OpenType tables:** Even when developers add `font-variant-numeric: tabular-nums`, some decorative display fonts lack `tnum` glyphs and silently fall back to proportional spacing.
4. **Screen-reader flood:** Putting `aria-live="polite"` on a 60 Hz timer queues hundreds of stale announcements.

## The Modern Pattern

Lock every dynamic numeric HUD readout—timers, scores, combo multipliers, ammo counts, FPS readouts, speedometers—to **monospaced figure widths**:

- **Mandatory CSS properties:** Set `font-variant-numeric: tabular-nums;` alongside `font-feature-settings: "tnum" 1;` on all numeric HUD counters.
- **Explicit slot reservation:** Reserve width using `ch` units (`min-width: 8ch; text-align: right;` or `font-family` with verified `tnum` metrics) and isolate with `contain: layout style;` so digit swaps never affect neighboring HUD badges.
- **Zero-padding / fixed precision:** Format timers (`00:00.00`) and padded scores (`004,250`) consistently so the string length remains constant.
- **Pre-allocated / dirty-checked string updates:** Only write `textContent` when the formatted output string actually changes, or quantize updates (e.g., centiseconds at 10–30 Hz when 60 Hz decimal noise is unreadable).

## Implementation (HTML/CSS/JS + Canvas)

### DOM Implementation

```html
<div class="telemetry-strip">
  <div class="counter-badge">
    <span class="counter-label">TIME</span>
    <time class="counter-value counter-timer" id="lap-timer" aria-live="off">00:00.00</time>
  </div>
  <div class="counter-badge">
    <span class="counter-label">SCORE</span>
    <span class="counter-value counter-score" id="score-readout">000,000</span>
  </div>
  <div class="counter-badge">
    <span class="counter-label">AMMO</span>
    <span class="counter-value counter-ammo" id="ammo-readout">30 / 120</span>
  </div>
</div>
```

```css
.telemetry-strip {
  display: flex;
  gap: 12px;
  pointer-events: none;
}

.counter-badge {
  display: inline-flex;
  align-items: baseline;
  gap: 8px;
  padding: 6px 12px;
  background: rgba(10, 14, 23, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 6px;
  contain: layout style;
}

.counter-label {
  font-size: 0.75rem;
  letter-spacing: 0.08em;
  color: #94a3b8;
}

.counter-value {
  font-family: "Inter", "SF Pro Text", "Segoe UI", system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
  font-feature-settings: "tnum" 1;
  font-weight: 700;
  color: #f8fafc;
  text-align: right;
  white-space: nowrap;
}

.counter-timer { min-width: 8ch; }
.counter-score { min-width: 7ch; }
.counter-ammo  { min-width: 8ch; }
```

```js
export function formatLapTime(ms) {
  const clamped = Math.max(0, Math.floor(ms));
  const mins = Math.floor(clamped / 60000);
  const secs = Math.floor((clamped % 60000) / 1000);
  const centis = Math.floor((clamped % 1000) / 10);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(centis).padStart(2, "0")}`;
}

export function createTabularUpdater(el, formatter) {
  let prev = "";
  return (value) => {
    const next = formatter(value);
    if (next !== prev) {
      el.textContent = next;
      prev = next;
    }
  };
}
```

### Canvas 2D Implementation

Canvas `ctx.fillText()` does not apply CSS `font-variant-numeric` unless the loaded font face has `tnum` enabled or you use a monospace face / per-digit advance grid:

```js
function drawTabularNumber(ctx, text, xRight, y, cellWidth) {
  ctx.textAlign = "center";
  for (let i = 0; i < text.length; i++) {
    const ch = text[text.length - 1 - i];
    const cx = xRight - (i + 0.5) * cellWidth;
    ctx.fillText(ch, cx, y);
  }
}
```

Or load a `FontFace` with `featureSettings: '"tnum" 1'` so `ctx.font` uses tabular advances natively.

## Input & Accessibility Parity

- **Screen Readers:** Never place `aria-live="polite"` or `role="timer"` with live updates on a ticking millisecond readout. Instead, keep the visible readout `aria-live="off"` and expose a separate visually-hidden milestone element that announces only on checkpoints, wave completion, or low-ammo alerts (`< 20%`).
- **Readability & Contrast:** Ensure numeric readouts sit over an opaque or `>= 0.8` alpha dark scrim (`>= 4.5:1` contrast, `>= 7:1` under `xag-strict`), regardless of bright explosions behind the HUD.
- **Scale & Magnification:** Using `ch` units and `rem` sizing ensures `min-width` scales proportionally when the user increases HUD font scale.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** In a `Label` or `RichTextLabel`, assign a font variation (`FontVariation`) with `opentype_features = { "tnum": 1 }` (tag `1953396077`), or enable monospace spacing (`FontFile.fixed_size` / custom monospace numeral font). Set `custom_minimum_size.x` and `horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT` so parent `HBoxContainer` siblings never shift.
- **Unity (`UI Toolkit`):** Set `unity-font-definition` to a FontAsset whose OpenType features include `tnum`, or style digits with a monospace font class and `min-width` in `px`/`em` plus `-unity-text-align: middle-right`. Avoid `RichText` size tags per frame.
- **Unreal (`CommonUI`):** Use `UCommonNumericTextBlock`, which natively supports numeric interpolation, minimum integral/fractional digit padding, and Slate font material styling; pair it with a font asset configured with tabular figure glyphs or fixed-advance numerals inside a `USizeBox` (`MinDesiredWidth`).

## Target / Fallback Policy

- **Primary (`web-dom`):** `font-variant-numeric: tabular-nums` + `font-feature-settings: "tnum" 1` + `min-width: <N>ch` + `contain: layout style`.
- **Fallback (Display fonts without `tnum` glyphs):** Fall back `.counter-value` to `"ui-monospace", "SFMono-Regular", Menlo, Consolas, monospace` or render Canvas digits with fixed `cellWidth` horizontal advances (`drawTabularNumber`).
- **`.mguirc` `a11yBaseline: "xag-strict"`:** Enforce `>= 7:1` badge contrast and provide an option to hide sub-second fractional digits (`00:00` instead of `00:00.00`) to reduce visual noise.
