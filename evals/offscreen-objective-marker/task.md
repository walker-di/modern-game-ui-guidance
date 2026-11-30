# Benchmark Task: Offscreen Objective Marker (`offscreen-objective-marker`)

## Search Query
`world space markers offscreen indicators sixty fps dom hud translate3d`

## Target Guides
- `world-space-markers-and-offscreen-indicators`
- `sixty-fps-dom-hud-updates`
- `compositor-only-hit-feedback-and-shake`

## Prompt
Build a 2D world-space objective marker HUD that tracks targets on screen and clamps off-screen targets to the safe viewport perimeter:
1. **Compositor positioning**: Marker updates strictly via `transform: translate3d(...)`, never mutating `style.left` or `style.top`.
2. **Off-screen edge clamping**: When the camera pans away from the objective, the marker clamps inside a safe inset perimeter with `data-offscreen="true"` and rotates its directional arrow toward the target.
3. **On-screen unclamped tracking**: When the objective is inside the viewport, `data-offscreen="false"` and the marker tracks the projected world position.
4. **Tabular distance counter**: `#marker-distance` uses `font-variant-numeric: tabular-nums`.
5. **No rAF layout thrash**: Zero `raf-dom-layout-thrash` findings.
6. **Zero legacy anti-patterns**: Must pass `legacy-scan` with 0 errors.
