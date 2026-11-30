---
id: delayed-damage-health-bar
title: Delayed-Damage Health & Resource Bars
category: hud
description: Build responsive two-layer health and stamina bars using GPU-composited scaleX transforms, delayed white/amber damage trails, and reduced-motion fallbacks.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - hud
  - health-bar
  - animation
  - compositor
  - combat-feedback
  - reduced-motion
xagRefs:
  - XAG-101
  - XAG-103
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

Standard web tutorials implement a game health bar by animating CSS `width: 65%` with `transition: width 300ms ease`:

1. **Layout thrashing on every hit:** Mutating `width` forces browser layout recalculation and repaint across the bar and any flex/grid neighbors on every tick of a continuous burn, poison, or healing effect.
2. **Sluggish hit perception:** Adding a `300ms` CSS transition directly to the primary fill makes instant damage feel mushy—players cannot tell immediately how much HP they lost on impact.
3. **Missing damage trail ("ghost bar"):** Without a secondary trailing fill that holds briefly (`150–250ms` hang time) before catching up, big spike hits blur together and combo bursts lose readability.
4. **Ignoring healing vs. damage asymmetry:** When healing, the trail should snap or lead cleanly rather than lagging behind in an inverted "ghost" color.

## The Modern Pattern

Use a **two-layer compositor-only bar**:

1. **Primary Fill (`scaleX`):** Snaps immediately (`0 ms` or `<= 60 ms`) to the true `hp / maxHp` ratio via `transform: scaleX(ratio)` with `transform-origin: left center`. Never mutate `width`.
2. **Delayed Trail ("Damage Ghost"):** A sibling layer stacked directly underneath the primary fill (`#f59e0b` amber or `#f8fafc` white). On damage, it stays at the pre-hit ratio for a `220 ms` hold window, then eases down smoothly (`320 ms`) via `scaleX()` driven in `requestAnimationFrame` (or a compositor-friendly CSS transform transition). On heal, the trail snaps immediately to `max(trail, current)` so no phantom bar appears above health.
3. **Low-Health Signifier (Multi-Cue):** Below `25%` HP, convey danger through **color + icon/border pulse + numeric badge**—never color alone.

## Implementation (HTML/CSS/JS + Canvas)

### DOM + Compositor `scaleX` Implementation

```html
<div
  class="health-bar"
  id="health-bar"
  role="progressbar"
  aria-label="Player Health"
  aria-valuemin="0"
  aria-valuemax="100"
  aria-valuenow="100"
>
  <div class="health-bar__track">
    <div class="health-bar__trail" id="hp-trail"></div>
    <div class="health-bar__fill" id="hp-fill"></div>
  </div>
  <div class="health-bar__meta">
    <span class="health-bar__tag" id="hp-state">OK</span>
    <span class="health-bar__value" id="hp-numeric">100 / 100</span>
  </div>
</div>
```

```css
.health-bar {
  width: 280px;
  contain: layout style;
  pointer-events: none;
}

.health-bar__track {
  position: relative;
  height: 16px;
  background: rgba(15, 23, 42, 0.9);
  border: 2px solid rgba(255, 255, 255, 0.25);
  border-radius: 4px;
  overflow: hidden;
}

.health-bar__trail,
.health-bar__fill {
  position: absolute;
  inset: 0;
  transform-origin: left center;
  will-change: transform;
}

.health-bar__trail {
  background: #fbbf24;
}

.health-bar__fill {
  background: #22c55e;
}

.health-bar[data-critical="true"] .health-bar__fill {
  background: #ef4444;
}

.health-bar[data-critical="true"] .health-bar__track {
  border-color: #ef4444;
}

.health-bar__meta {
  display: flex;
  justify-content: space-between;
  margin-top: 4px;
  font-size: 0.8125rem;
  font-weight: 700;
  color: #f8fafc;
}

.health-bar__value {
  font-variant-numeric: tabular-nums;
  font-feature-settings: "tnum" 1;
}
```

```js
export class DelayedHealthBar {
  constructor(root, fillEl, trailEl, numericEl, stateEl, maxHp = 100) {
    this.root = root;
    this.fillEl = fillEl;
    this.trailEl = trailEl;
    this.numericEl = numericEl;
    this.stateEl = stateEl;
    this.maxHp = maxHp;
    this.hp = maxHp;
    this.trailHp = maxHp;
    this.holdUntil = 0;
    this.lastCommittedFill = -1;
    this.lastCommittedTrail = -1;
    this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  }

  applyDamage(amount, now = performance.now()) {
    const next = Math.max(0, this.hp - amount);
    if (next < this.hp) {
      this.holdUntil = now + 220; // hang time before trail drains
    }
    this.hp = next;
  }

  heal(amount) {
    this.hp = Math.min(this.maxHp, this.hp + amount);
    if (this.trailHp < this.hp) {
      this.trailHp = this.hp;
    }
  }

  tick(dtSeconds, now = performance.now()) {
    if (this.reducedMotion.matches) {
      this.trailHp = this.hp;
    } else if (this.trailHp > this.hp && now >= this.holdUntil) {
      const drainRate = this.maxHp * 0.55;
      this.trailHp = Math.max(this.hp, this.trailHp - drainRate * dtSeconds);
    }

    const fillRatio = this.hp / this.maxHp;
    const trailRatio = this.trailHp / this.maxHp;

    if (Math.abs(fillRatio - this.lastCommittedFill) > 0.0005) {
      this.fillEl.style.transform = `scaleX(${fillRatio.toFixed(4)})`;
      this.lastCommittedFill = fillRatio;
      const hpInt = Math.ceil(this.hp);
      this.numericEl.textContent = `${hpInt} / ${this.maxHp}`;
      this.root.setAttribute("aria-valuenow", String(hpInt));
      const critical = fillRatio > 0 && fillRatio <= 0.25;
      this.root.dataset.critical = String(critical);
      this.stateEl.textContent = hpInt === 0 ? "DOWN" : critical ? "LOW HP" : "OK";
    }

    if (Math.abs(trailRatio - this.lastCommittedTrail) > 0.0005) {
      this.trailEl.style.transform = `scaleX(${trailRatio.toFixed(4)})`;
      this.lastCommittedTrail = trailRatio;
    }
  }
}
```

### Canvas 2D Implementation

```js
function drawDelayedHealthBar(ctx, x, y, w, h, hpRatio, trailRatio, critical) {
  ctx.fillStyle = "rgba(15, 23, 42, 0.9)";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#fbbf24";
  ctx.fillRect(x, y, w * trailRatio, h);
  ctx.fillStyle = critical ? "#ef4444" : "#22c55e";
  ctx.fillRect(x, y, w * hpRatio, h);
  ctx.strokeStyle = critical ? "#ef4444" : "rgba(255,255,255,0.35)";
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
}
```

## Input & Accessibility Parity

- **Multi-Cue Critical State:** Never signal low health with red fill alone; pair it with a bold text tag (`LOW HP`), high-contrast border change, and optional subtle audio cue.
- **Screen Readers:** Update `aria-valuenow` on discrete hits/heals rather than continuous intermediate trail ticks; announce `LOW HP` crossing once via a polite status region.
- **Reduced Motion:** When `prefers-reduced-motion: reduce` is active, disable the delayed trail animation and any critical-state border pulse (`this.trailHp = this.hp`).
- **Colorblind Safety:** Choose green/amber/red combinations with distinct luminance (`#22c55e` fill vs. `#fbbf24` bright trail vs. dark `#0f172a` track) so deuteranopia/protanopia players still distinguish active HP from recent damage.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Stack two `TextureProgressBar` nodes (or `ColorRect`s with `pivot_offset = Vector2.ZERO`). Update the foreground bar immediately on `health_changed`, start a `0.22s` `SceneTreeTimer`, and tween the background trail bar's `value` (or `scale.x`) over `0.3s` with `Tween.TRANS_QUAD`.
- **Unity (`UI Toolkit`):** Stack two child `VisualElement`s inside a `overflow: hidden` track (`position: absolute; left: 0; top: 0; bottom: 0; width: 100%; transform-origin: left center`). Drive `trail.style.scale = new Scale(new Vector3(trailRatio, 1, 1))`—never `style.width`—to keep Yoga layout dirty-free.
- **Unreal (`CommonUI`):** Use a `UProgressBar` (or custom `UMaterialInstanceDynamic` with `PrimaryPercent` and `TrailPercent` scalar parameters inside a single `UImage` draw call) so the entire delayed bar renders in one GPU quad without extra widget layout passes.

## Target / Fallback Policy

- **Primary (`web-dom`):** Composited `transform: scaleX()` on both fill and trail layers with `will-change: transform` and dirty-checked JS commits.
- **Canvas (`web-canvas`):** Single-pass `fillRect` bars on a HiDPI canvas when rendering dozens of enemy health plates above world-space units.
- **Fallback (`prefers-reduced-motion: reduce`):** Collapse `trailHp` immediately to `hp` and suppress pulsing animations while keeping numeric and `LOW HP` text indicators active.
