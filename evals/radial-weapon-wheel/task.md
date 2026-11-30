# Benchmark Task: Radial Weapon Wheel (`radial-weapon-wheel`)

## Search Query
`radial action wheel angular selection deadzone touch action none timing`

## Target Guides
- `radial-action-wheel`
- `pointer-passthrough-hud-layer`
- `game-ui-timing-and-interruptibility`

## Prompt
Build an 8-slice SVG radial weapon wheel opened via button or `Tab`:
1. **Open/close & equip**: Opening sets visible state; clicking/releasing a highlighted slice equips that weapon into `#equipped-weapon`.
2. **Angular vector selection**: Moving the pointer to top, right, bottom, and left sectors highlights distinct slices via `Math.atan2`.
3. **Center deadzone cancel**: Returning the pointer inside the wheel center radius clears selection (`Cancel` / `null`).
4. **`touch-action: none`**: Wheel surface prevents touch pan/zoom hijacking.
5. **Snappy response**: Slice highlight transitions `<= 150ms`.
6. **Reduced-motion & zero legacy errors**: Includes `prefers-reduced-motion` guard and 0 `legacy-scan` errors.
