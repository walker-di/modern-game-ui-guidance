---
id: world-space-markers-and-offscreen-indicators
title: World-Space Markers & Offscreen Indicators
category: hud
description: Project 3D/2D world targets onto screen space accurately, handle behind-camera W-clipping, clamp offscreen edge arrows within safe margins, and cluster overlapping pins.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - hud
  - world-space
  - offscreen-indicator
  - waypoints
  - projection
  - safe-zone
xagRefs:
  - XAG-101
  - XAG-109
  - GAG-1.1.2
---

## The Problem (What AI Gets Wrong)

Projecting world waypoints or enemy pings onto a HUD looks simple until the camera rotates:

1. **Behind-camera mirror bug:** Naive `ndc = viewProj * worldPos; screen = (ndc.xy / ndc.w)` flips signs when `clip.w < 0`, causing targets behind the player to appear upside-down in the *middle* of the screen.
2. **Clipped screen-edge arrows:** Clamping indicators to `[0, viewportWidth]` leaves directional arrows half-cut off by notches, TV overscan, or corner HUD clusters.
3. **Unreadable pileups:** When 6 objectives sit at the same azimuth, icons stack on top of each other with unreadable overlapping distance labels.
4. **Layout thrashing:** Updating `style.left` and `style.top` on 15 marker `<div>`s every frame forces full document layout passes.

## The Modern Pattern

1. **Correct Behind-Camera Inversion:** Compute clip coordinates `clip = proj * view * vec4(worldPos, 1)`. If `clip.w <= 0.0001`, negate `ndc.x` and `ndc.y` (`ndc = -clip.xy / Math.abs(clip.w)`) and force the marker onto the bottom or perimeter edge vector away from screen center so it never ghosts into the forward view.
2. **Ellipse or Safe-Inset Rectangle Clamping:** Clamp offscreen markers to an inner safe box (`margin = max(48px, safeArea)`) or elliptical reticle around the center, and rotate only the arrow chevron (`atan2(dy, dx)`) while keeping the icon and distance text upright (`0deg`).
3. **Composited DOM or Canvas Layer:** Update DOM marker wrappers exclusively via `transform: translate3d(x, y, 0)` (with `opacity: 0` when hidden instead of toggling `display` every frame), or draw directly onto a HiDPI overlay `<canvas>` when rendering >15 markers.
4. **Distance & Azimuth Filtering:** Fade or cluster markers beyond a max distance, hide markers within a tiny dead-zone near the reticle if configured, and show distance in `tabular-nums`.

## Implementation (HTML/CSS/JS + Canvas)

### Projection Math + DOM Marker Pool

```html
<div class="marker-layer" id="marker-layer" aria-hidden="true"></div>
```

```css
.marker-layer {
  position: fixed;
  inset: 0;
  pointer-events: none;
  contain: layout size style;
  z-index: 12;
}

.world-marker {
  position: absolute;
  top: 0;
  left: 0;
  width: 44px;
  height: 44px;
  margin-left: -22px;
  margin-top: -22px;
  display: grid;
  place-items: center;
  will-change: transform, opacity;
  contain: layout style;
}

.world-marker__arrow {
  position: absolute;
  width: 12px;
  height: 12px;
  border-top: 3px solid #facc15;
  border-right: 3px solid #facc15;
  opacity: 0;
}

.world-marker[data-offscreen="true"] .world-marker__arrow {
  opacity: 1;
}

.world-marker__badge {
  padding: 2px 6px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid #facc15;
  color: #f8fafc;
  font-size: 11px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
```

```js
export function projectWorldTarget(worldPos, camera, viewportW, viewportH, safeMargin = 56) {
  // Camera-relative coordinates: forward = +Z, right = +X, up = +Y
  const dx = worldPos.x - camera.x;
  const dy = worldPos.y - camera.y;
  const dz = worldPos.z - camera.z;

  const cosY = Math.cos(camera.yaw);
  const sinY = Math.sin(camera.yaw);
  const camX = dx * cosY - dz * sinY;
  const camZ = dx * sinY + dz * cosY;
  const camY = dy;

  const dist = Math.hypot(dx, dy, dz);
  const halfW = viewportW * 0.5;
  const halfH = viewportH * 0.5;
  const focal = halfH / Math.tan(camera.fovRad * 0.5);

  const behind = camZ <= 0.05;
  const denom = Math.max(0.05, Math.abs(camZ));
  let sx = halfW + (camX / denom) * focal;
  let sy = halfH - (camY / denom) * focal;

  if (behind) {
    // Flip projected vector through center and push out past perimeter
    const vx = sx - halfW;
    const vy = sy - halfH;
    const len = Math.hypot(vx, vy) || 1;
    sx = halfW - (vx / len) * Math.max(viewportW, viewportH);
    sy = halfH + Math.abs(vy / len) * Math.max(viewportW, viewportH);
  }

  const minX = safeMargin;
  const maxX = viewportW - safeMargin;
  const minY = safeMargin;
  const maxY = viewportH - safeMargin;

  const offscreen = behind || sx < minX || sx > maxX || sy < minY || sy > maxY;
  let clampedX = sx;
  let clampedY = sy;

  if (offscreen) {
    // Ray-clamp from center so directional angle remains accurate
    const vx = sx - halfW;
    const vy = sy - halfH;
    const scaleX = vx !== 0 ? ((vx > 0 ? maxX : minX) - halfW) / vx : Infinity;
    const scaleY = vy !== 0 ? ((vy > 0 ? maxY : minY) - halfH) / vy : Infinity;
    const t = Math.min(Math.abs(scaleX), Math.abs(scaleY));
    clampedX = halfW + vx * t;
    clampedY = halfH + vy * t;
  }

  const angleRad = Math.atan2(clampedY - halfH, clampedX - halfW);
  return { x: clampedX, y: clampedY, offscreen, angleRad, dist };
}
```

```js
export function applyMarkerTransform(el, arrowEl, distEl, proj) {
  el.style.transform = `translate3d(${proj.x.toFixed(1)}px, ${proj.y.toFixed(1)}px, 0)`;
  el.dataset.offscreen = String(proj.offscreen);
  if (proj.offscreen) {
    const deg = (proj.angleRad * 180) / Math.PI + 45;
    arrowEl.style.transform = `translate3d(${(Math.cos(proj.angleRad) * 24).toFixed(1)}px, ${(Math.sin(proj.angleRad) * 24).toFixed(1)}px, 0) rotate(${deg.toFixed(1)}deg)`;
  }
  distEl.textContent = `${Math.round(proj.dist)}m`;
}
```

## Input & Accessibility Parity

- **Shape + Color Differentiation:** Distinguish friendly, objective, and hostile markers by shape (diamond vs. circle vs. triangle) and label text in addition to hue.
- **Screen-Reader / Cognitive Load:** Mark decorative moving markers `aria-hidden="true"` and expose a compass/objective summary in a clean HUD or pause map list (`"Objective A: 45 meters ahead-right"`) so screen-reader and low-vision users are not overwhelmed.
- **Safe Margins Across Viewports:** Add `env(safe-area-inset-*)` to `safeMargin` so edge-clamped arrows never sit under a phone notch or TV overscan border.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`):** Use `Camera3D.is_position_behind(world_pos)` before `unproject_position(world_pos)`. When behind, transform `world_pos` into camera local space (`camera.global_transform.affine_inverse() * world_pos`), mirror `(local.x, local.y)` onto the safe viewport rectangle edge, and update `marker.position` (no `Container` parent).
- **Unity (`UI Toolkit`):** Compute `RuntimePanelUtils.CameraTransformWorldToPanel(panel, worldPos, camera)` after checking `Vector3.Dot(camera.transform.forward, worldPos - camera.transform.position) <= 0`. Clamp to `[safeMargin, panelWidth - safeMargin]` and drive `marker.style.translate`.
- **Unreal (`CommonUI`):** Use `UGameplayStatics::ProjectWorldToScreen` or `UWidgetLayoutLibrary::ProjectWorldLocationToWidgetPosition`; for offscreen/behind-camera fallback, project into view space and clamp to `FSlateRect` inset by safe-zone margins, applying `SetRenderTranslation()` on the pooled marker widget.

## Target / Fallback Policy

- **Primary (`web-dom`):** Pooled marker nodes (`<= 15`) driven by `translate3d` and ray-clamped safe-margin math.
- **High-density (`web-canvas`):** Render `> 15` simultaneous world-space nameplates/indicators on a single HiDPI overlay `<canvas>` to avoid DOM node bloat.
- **`.mguirc` `a11yBaseline: "xag-strict"`:** Increase minimum badge contrast (`>= 7:1`), enlarge `safeMargin` to `>= 64px`, and include an optional opacity slider (`0.2`–`1.0`) for nearby markers near the aiming reticle.
