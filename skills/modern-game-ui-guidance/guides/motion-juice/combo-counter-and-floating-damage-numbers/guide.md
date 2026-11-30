---
id: combo-counter-and-floating-damage-numbers
title: Combo Counter & Pooled Floating Damage Numbers
category: motion-juice
description: Build a zero-GC pooled floating damage number system and tabular-nums combo gauge that batch cleanly without DOM layout thrashing or unreadable visual clutter.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - damage-numbers
  - combo-counter
  - object-pooling
  - canvas-overlay
  - tabular-nums
xagRefs:
  - XAG-101
  - XAG-103
  - XAG-109
---

# Combo Counter & Pooled Floating Damage Numbers

## The Problem (What AI Gets Wrong)

Bullet-hell, ARPG, and fighting UI demos break down immediately under rapid multi-hit combat:

1. **Per-Hit DOM Node Creation & Removal**: Calling `document.createElement("span")` on every projectile hit and animating `top`/`left` triggers continuous DOM allocations, style recalculations, and garbage-collection stutters.
2. **Jittering Combo Digits**: Rendering `"12x"` → `"13x"` in a proportional font shifts the `"x"` suffix left and right on every hit because `font-variant-numeric: tabular-nums` was omitted.
3. **Unreadable Overlapping Text Clouds**: Spawning 30 hits at the same `(x, y)` stacks numbers directly on top of one another, hiding enemy telegraphs.
4. **Crit Encoding by Color Only**: Marking critical hits solely with red vs. yellow text fails colorblind players (`XAG-103`).

## The Modern Pattern

Render high-frequency floating numbers on a **Pooled Canvas Overlay** (or fixed pre-allocated DOM pool using `translate3d` + `opacity` only), paired with a **Tabular-Nums Combo Anchor**:

- **Fixed-Size Object Pool (Zero Per-Hit GC)**: Pre-allocate `N = 64` slots (`{ active, x, y, vx, vy, age, life, value, isCrit }`). When full, recycle the oldest slot rather than allocating unbounded arrays.
- **Lateral Fan + Crit Scale Hierarchy**: Give each spawned number a slight horizontal spread (`vx`) and upward deceleration (`vy`), scaling crits larger (`1.35x`) with an explicit `"!"` / `"CRIT"` glyph or diamond badge—never color alone.
- **Tabular-Nums Combo Counter + Decay Bar**: Pin the combo badge cleanly (`font-variant-numeric: tabular-nums`), punch it with a short compositor `scale` (`<= 120ms`), and drive its timeout ring/bar via `transform: scaleX()`.
- **Reduced Motion Fallback**: When `prefers-reduced-motion: reduce` is enabled, suppress erratic arc velocities in favor of a calm, short vertical rise + fade, and disable combo bounce.

## Implementation (HTML/CSS/JS + Canvas)

```js
export class DamageNumberPool {
  constructor(capacity = 64) {
    this.slots = Array.from({ length: capacity }, () => ({
      active: false,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      age: 0,
      life: 0.7,
      text: "",
      isCrit: false,
    }));
    this.cursor = 0;
  }

  spawn(x, y, amount, isCrit = false, reducedMotion = false) {
    const slot = this.slots[this.cursor];
    this.cursor = (this.cursor + 1) % this.slots.length;

    slot.active = true;
    slot.x = x + (Math.random() - 0.5) * 22;
    slot.y = y - 10;
    slot.vx = reducedMotion ? 0 : (Math.random() - 0.5) * 65;
    slot.vy = reducedMotion ? -28 : isCrit ? -135 : -105;
    slot.age = 0;
    slot.life = isCrit ? 0.85 : 0.65;
    slot.text = isCrit ? `★ ${amount}!` : String(amount);
    slot.isCrit = isCrit;
  }

  stepAndDraw(ctx, dt, reducedMotion = false) {
    const safeDt = Math.min(dt, 0.05);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    for (const s of this.slots) {
      if (!s.active) continue;
      s.age += safeDt;
      if (s.age >= s.life) {
        s.active = false;
        continue;
      }

      s.x += s.vx * safeDt;
      s.y += s.vy * safeDt;
      if (!reducedMotion) {
        s.vy += 240 * safeDt; // gentle gravity arc
      }

      const progress = s.age / s.life;
      const alpha = progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;
      const scale = !reducedMotion && s.age < 0.09 ? 0.8 + (s.age / 0.09) * 0.35 : 1;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(s.x, s.y);
      ctx.scale(scale, scale);
      ctx.font = s.isCrit ? "800 22px system-ui, sans-serif" : "700 16px system-ui, sans-serif";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "rgba(8, 12, 22, 0.9)";
      ctx.strokeText(s.text, 0, 0);
      ctx.fillStyle = s.isCrit ? "#facc15" : "#f8fafc";
      ctx.fillText(s.text, 0, 0);
      ctx.restore();
    }
  }
}
```

## Input & Accessibility Parity

- **Pointer Pass-Through**: The floating damage `<canvas>` uses `pointer-events: none` so damage numbers never swallow aim clicks or touch drags.
- **Screen Readers & Noise Control**: Do **not** put every floating damage number in an `aria-live` region (which floods screen readers during multi-hit attacks). Optionally announce major combo milestones (`10x`, `25x`) politely or offer an **Aggregate DPS / Toggle Floating Numbers** accessibility setting.
- **Colorblind & Contrast (`XAG-101`, `XAG-103`)**: Stroke every number with a dark `4px` outline for readability over bright VFX, and differentiate Crits with `"★"` + larger bold typography (`22px` vs `16px`), not hue alone.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Pre-spawn a fixed pool of `Label` nodes (or draw pooled entries via `_draw()` / `draw_string()` inside one `Control` node to eliminate node churn), animating `position` and `modulate.a` via `Control` transforms without resizing containers.
- **Unity (`UI Toolkit`)**: Maintain a `Queue<Label>` pool of ~40 pre-created labels inside a `pickingMode = PickingMode.Ignore` HUD overlay; update `label.style.translate` and `label.style.opacity` (never `left`/`top`), and apply `font-variant` / monospace or `tabular-nums` alignment on the Combo `Label`.
- **Unreal (`CommonUI`)**: Avoid spawning `UUserWidget` actors per hit; instead use a pre-allocated widget pool in a `UCanvasPanel` updating `SetRenderTranslation()` / `SetRenderOpacity()` or render batched floating combat text in a single Slate `SLeafWidget::OnPaint` pass.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-canvas"`**: Draw pooled damage numbers directly in the single Canvas frame pass with `globalAlpha` + `translate`/`scale`, keeping zero DOM overhead.
- **`.mguirc` `runtime: "web-dom"`**: Keep the Combo Counter in semantic DOM with `font-variant-numeric: tabular-nums` and use either a sibling `pointer-events: none` `<canvas>` overlay or a fixed pool of `<= 32` `transform: translate3d()` spans for damage numbers.
- **Fallback**: Provide a **"Reduce / Hide Floating Numbers"** setting in Gameplay/Accessibility for players sensitive to visual clutter (`XAG-109`).
