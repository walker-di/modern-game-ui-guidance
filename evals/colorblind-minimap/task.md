# Benchmark Task: Colorblind-Safe HiDPI Minimap (`colorblind-minimap`)

## Search Query
`colorblind safe status encoding minimap radar hidpi canvas rendering`

## Target Guides
- `colorblind-safe-status-encoding`
- `minimap-and-radar-layering`
- `hidpi-canvas-hud-rendering`

## Prompt
Build a HiDPI 2D canvas tactical minimap with colorblind-safe shape encoding and legend:
1. **HiDPI canvas backing store**: Under `deviceScaleFactor: 2`, `#minimap-canvas` scales `width` and `height` by `devicePixelRatio` (`>= 2x` CSS size).
2. **Distinct entity shapes**: Allies (square), Enemies (triangle), Objectives (diamond), and Player (chevron) render distinct geometric shapes rather than uniform circles.
3. **Accessible legend**: Every legend item pairs a distinct SVG shape with a visible text label (no color-only dots).
4. **Palette & CVD simulation toggle**: Switching `#palette-select` updates high-contrast / Okabe-Ito colors while preserving shape encoding.
5. **Safe-area corner framing**: Minimap dock respects `env(safe-area-inset-*)` margins.
6. **Zero legacy anti-patterns**: Must pass `legacy-scan` with 0 errors.
