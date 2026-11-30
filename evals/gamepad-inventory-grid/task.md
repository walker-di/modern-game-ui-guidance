# Benchmark Task: Gamepad Spatial Inventory Grid (`gamepad-inventory-grid`)

## Search Query
`gamepad spatial focus navigation inventory grid item comparison timing`

## Target Guides
- `gamepad-spatial-focus-navigation`
- `inventory-grid-and-item-comparison`
- `game-ui-timing-and-interruptibility`

## Prompt
Build a 4x4 RPG inventory grid with side-by-side equipped item comparison:
1. **Visible focus ring**: Every slot must render a clear `:focus-visible` indicator (never `outline: none` without a replacement).
2. **2D spatial navigation**: Arrow keys (`ArrowLeft`, `ArrowRight`, `ArrowUp`, `ArrowDown`) and Gamepad D-pad move focus across rows and columns cleanly using roving `tabindex`.
3. **Snappy response**: Focus/hover transitions must be `<= 150ms`.
4. **Live item comparison**: Focusing any slot updates the comparison panel with numeric stat deltas (`+ATK`, `-DEF`, etc.) against the currently equipped item.
5. **ARIA grid semantics**: Container uses `role="grid"`, cells use `role="gridcell"` with accessible names.
6. **Zero legacy anti-patterns**: Must pass `legacy-scan` with 0 errors.
