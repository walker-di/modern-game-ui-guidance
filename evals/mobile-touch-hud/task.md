# Benchmark Task: Mobile Landscape Touch HUD (`mobile-touch-hud`)

## Search Query
`virtual touch joystick buttons touch action none 100dvh safe area insets`

## Target Guides
- `virtual-touch-joystick-and-buttons`
- `tv-ultrawide-and-notch-safe-zones`
- `hud`

## Prompt
Build a mobile landscape touch control HUD (`844x390`) with a virtual thumbstick and action buttons:
1. **Dynamic viewport `100dvh`**: Game shell uses `100dvh` (not raw `100vh` without override).
2. **`touch-action: none`**: Both `#game-canvas` and `.virtual-joystick` declare `touch-action: none`.
3. **Minimum 44x44px hit targets**: All `.touch-action-btn` controls measure at least `44px x 44px`.
4. **Joystick drag & deadzone**: Tiny 2px micro-jitter stays `(0, 0)`, while a 36px drag produces normalized vector `|v| > 0.5`.
5. **Safe-area insets**: Edge HUD containers declare `env(safe-area-inset-*)` margins/padding.
6. **Zero legacy anti-patterns**: Must pass `legacy-scan` with 0 errors.
