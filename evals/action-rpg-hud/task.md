# Benchmark Task: Action RPG Combat HUD (`action-rpg-hud`)

## Search Query
`delayed damage health bar tabular nums pointer passthrough compositor shake`

## Target Guides
- `hud`
- `delayed-damage-health-bar`
- `tabular-numeric-counters`
- `pointer-passthrough-hud-layer`
- `compositor-only-hit-feedback-and-shake`

## Prompt
Build a self-contained web Action RPG combat HUD layered over an interactive `<canvas id="game-canvas">` arena:
1. **Pointer pass-through**: The full-viewport `.hud-overlay` must use `pointer-events: none` so clicks/aiming reach `#game-canvas`, while interactive HUD controls re-enable `pointer-events: auto`.
2. **Tabular numeric counters**: `#hp-counter` and `#combo-counter` must use `font-variant-numeric: tabular-nums` so digit changes (`111` vs `888`) cause zero horizontal layout jitter.
3. **Compositor-only health bar**: `#hp-fill` must animate via `transform: scaleX(...)` (`transform-origin: left center`), never transitioning CSS `width`.
4. **Delayed-damage trail**: Taking damage must drop `#hp-fill` immediately while `#hp-trail` lags behind momentarily before draining.
5. **Reduced-motion guard**: Hit-shake feedback must respect `@media (prefers-reduced-motion: reduce)`.
6. **Zero legacy anti-patterns**: Must pass `legacy-scan` with 0 errors.
