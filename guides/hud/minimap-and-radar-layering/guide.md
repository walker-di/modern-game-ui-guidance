---
id: minimap-and-radar-layering
title: Minimap & Radar Layering Architecture
category: hud
description: Build high-FPS minimaps and radar overlays by separating static terrain caching, clipped dynamic entity blips, and optional player-centered rotation with accessible shape encoding.
targets:
  - web-canvas
  - web-dom
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - hud
  - minimap
  - radar
  - canvas
  - layering
  - colorblind-safe
xagRefs:
  - XAG-101
  - XAG-102
  - XAG-109
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

Minimap implementations generated from scratch often burn half the frame budget or break navigation:

1. **Redrawing static map geometry every frame:** Iterating over hundreds of walls, roads, and fog-of-war tiles inside `requestAnimationFrame` wastes CPU/GPU work when the static terrain barely changes.
2. **Unclipped overflow or jittering rotation:** Drawing rotated map strokes without `ctx.clip()` leaks geometry outside the radar bezel, while rotating `<div>` blips with DOM layout properties stutters.
3. **Color-only blip differentiation:** Using tiny green vs. red dots for allies vs. enemies makes the radar unusable for deuteranopia/protanopia players and illegible at 10-foot TV distance.
4. **No north-lock / rotating-map toggle:** Hardcoding either player-up or north-up frustrates players who rely on fixed-north orientation (or vice versa) for spatial orientation.

## The Modern Pattern

Split the minimap into **three distinct layers** and render onto a HiDPI `<canvas>` (or offscreen terrain buffer + live composite canvas):

1. **Layer 0 — Cached Static Terrain (`OffscreenCanvas` / cached `<canvas>`):** Draw map walls, terrain contours, and grid lines once per level load (or only when zoomed/fog-updated).
2. **Layer 1 — Clipped World Transform + Dynamic Blips:** Clip to the circular or rounded-square radar aperture (`ctx.arc()` + `ctx.clip()`), translate/rotate by player pose (`northUp` vs. `rotateWithPlayer`), blit the cached terrain slice, then draw **shape-coded blips** (circle = ally, triangle/diamond = enemy, star/flag = objective) in crisp screen-aligned orientation.
3. **Layer 2 — Fixed Bezel, FOV Cone & North Indicator:** Restore the transform (`ctx.restore()`) and draw the static bezel, player arrow at center (or rotating player arrow in north-up mode), and an `N` compass tag that orbits cleanly in player-up mode.

## Implementation (HTML/CSS/JS + Canvas)

```html
<section class="minimap-shell" aria-label="Minimap">
  <canvas id="minimap-canvas" width="180" height="180" aria-hidden="true"></canvas>
  <button type="button" class="minimap-toggle" id="minimap-mode-btn" aria-pressed="false">
    North-Up
  </button>
</section>
```

```css
.minimap-shell {
  position: fixed;
  top: max(16px, env(safe-area-inset-top));
  right: max(16px, env(safe-area-inset-right));
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
  pointer-events: none;
  z-index: 12;
  contain: layout style;
}

#minimap-canvas {
  width: 180px;
  height: 180px;
  border-radius: 50%;
  box-shadow: 0 4px 20px rgba(0, 0, 0, 0.55);
  pointer-events: none;
}

.minimap-toggle {
  pointer-events: auto;
  min-height: 36px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid rgba(255, 255, 255, 0.3);
  background: rgba(15, 23, 42, 0.88);
  color: #f8fafc;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}

.minimap-toggle:focus-visible {
  outline: 3px solid #38bdf8;
  outline-offset: 2px;
}
```

```js
export function createMinimapRenderer(canvas, worldData, sizeCss = 180) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(sizeCss * dpr);
  canvas.height = Math.round(sizeCss * dpr);
  const ctx = canvas.getContext("2d");

  // Layer 0: pre-render static map once into an offscreen buffer
  const terrainBuffer = document.createElement("canvas");
  terrainBuffer.width = worldData.width;
  terrainBuffer.height = worldData.height;
  const tCtx = terrainBuffer.getContext("2d");
  tCtx.fillStyle = "#0f172a";
  tCtx.fillRect(0, 0, worldData.width, worldData.height);
  tCtx.strokeStyle = "rgba(148, 163, 184, 0.25)";
  tCtx.lineWidth = 2;
  for (let g = 0; g < worldData.width; g += 80) {
    tCtx.beginPath();
    tCtx.moveTo(g, 0);
    tCtx.lineTo(g, worldData.height);
    tCtx.stroke();
    tCtx.beginPath();
    tCtx.moveTo(0, g);
    tCtx.lineTo(worldData.width, g);
    tCtx.stroke();
  }
  tCtx.fillStyle = "#334155";
  for (const wall of worldData.walls) {
    tCtx.fillRect(wall.x, wall.y, wall.w, wall.h);
  }

  function drawBlip(kind, x, y) {
    ctx.save();
    ctx.translate(x, y);
    if (kind === "enemy") {
      // Diamond + orange-red (color + shape)
      ctx.fillStyle = "#f97316";
      ctx.strokeStyle = "#0b0f17";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(6, 0);
      ctx.lineTo(0, 6);
      ctx.lineTo(-6, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (kind === "objective") {
      // Square star-frame + yellow
      ctx.fillStyle = "#facc15";
      ctx.strokeStyle = "#0b0f17";
      ctx.lineWidth = 1.5;
      ctx.fillRect(-5, -5, 10, 10);
      ctx.strokeRect(-5, -5, 10, 10);
    } else {
      // Circle + cyan
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.arc(0, 0, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  return function render(player, entities, options = { northUp: true, zoom: 1.2 }) {
    const r = sizeCss * 0.5;
    const zoom = options.zoom;
    const mapAngle = options.northUp ? 0 : -player.angle - Math.PI / 2;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, sizeCss, sizeCss);

    ctx.save();
    ctx.beginPath();
    ctx.arc(r, r, r - 3, 0, Math.PI * 2);
    ctx.clip();

    ctx.fillStyle = "#0b1220";
    ctx.fillRect(0, 0, sizeCss, sizeCss);

    // Layer 1: transformed terrain + entities
    ctx.save();
    ctx.translate(r, r);
    ctx.rotate(mapAngle);
    ctx.scale(zoom, zoom);
    ctx.drawImage(terrainBuffer, -player.x, -player.y);
    ctx.restore();

    // Draw entity blips in radar coordinates, keeping blip shapes upright
    const cos = Math.cos(mapAngle);
    const sin = Math.sin(mapAngle);
    for (const ent of entities) {
      const dx = (ent.x - player.x) * zoom;
      const dy = (ent.y - player.y) * zoom;
      let bx = dx * cos - dy * sin;
      let by = dx * sin + dy * cos;
      const dist = Math.hypot(bx, by);
      const maxDist = r - 11;
      if (dist > maxDist) {
        bx = (bx / dist) * maxDist;
        by = (by / dist) * maxDist;
      }
      drawBlip(ent.kind, r + bx, r + by);
    }

    // Player cone + chevron
    ctx.save();
    ctx.translate(r, r);
    ctx.rotate(options.northUp ? player.angle + Math.PI / 2 : 0);
    ctx.fillStyle = "rgba(248, 250, 252, 0.16)";
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 48, -Math.PI / 2 - 0.45, -Math.PI / 2 + 0.45);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.restore(); // end circular clip

    // Layer 2: Crisp bezel & North badge
    ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r, r, r - 2, 0, Math.PI * 2);
    ctx.stroke();

    const northAngle = options.northUp ? -Math.PI / 2 : -Math.PI / 2 + mapAngle;
    const nx = r + Math.cos(northAngle) * (r - 12);
    const ny = r + Math.sin(northAngle) * (r - 12);
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(nx, ny, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#facc15";
    ctx.font = "700 10px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("N", nx, ny + 0.5);
  };
}
```

## Input & Accessibility Parity

- **Colorblind-Safe Encoding:** Every blip category has a distinct geometric silhouette (`diamond` = hostile, `square` = objective, `circle` = ally) plus high-contrast dark stroke outlines so blips stay readable over light terrain.
- **North-Up vs. Rotating Toggle:** Provide a `North-Up` / `Rotate` toggle accessible by click, keyboard, or settings screen (`aria-pressed`).
- **Interactive Map Pings:** If the minimap supports click-to-ping, opt in `pointer-events: auto` on `#minimap-canvas` and provide a keyboard/gamepad full-map cursor alternative (`M` / `View` button).

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Set `clip_contents = true` (or attach a `StyleBoxFlat` corner radius / shader circular mask) on a container, cache terrain in a static `SubViewport` or `ImageTexture`, and rotate/position child `TextureRect` blips via `pivot_offset` without `Container` auto-layout.
- **Unity (`UI Toolkit`):** Apply `overflow: hidden; border-radius: 50%;` on the radar frame, render static terrain via a `RenderTexture` or `Painter2D` background pass, and drive blip `style.translate` in `LateUpdate()`.
- **Unreal (`CommonUI`):** Render the terrain texture in a `UMaterialInstanceDynamic` with UV rotation/pan parameters (`RetainerBox` or circular alpha mask) inside `UImage`, and position pooled shape-coded blip widgets inside an `UOverlay` using `SetRenderTranslation()`.

## Target / Fallback Policy

- **Primary (`web-canvas`):** Pre-rendered terrain buffer (`<canvas>` / `OffscreenCanvas`) + single clipped HiDPI radar `<canvas>` with shape-coded blips.
- **Fallback (Reduced Motion):** Provide a `North-Up` lock as the default under `prefers-reduced-motion: reduce` so the surrounding world does not continuously spin for motion-sensitive players.
- **`.mguirc` `viewports: ["tv-10ft"]`:** Scale radar diameter to `220–260px` (`~14–16%` of vertical height) and enlarge blip icons (`>= 12px`) so silhouettes read cleanly from 10 feet.
