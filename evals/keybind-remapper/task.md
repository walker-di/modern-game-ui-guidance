# Benchmark Task: Keybind Remapper with Conflict Check (`keybind-remapper`)

## Search Query
`keybinding remapper conflict check escape cancel dynamic glyph prompt`

## Target Guides
- `keybinding-remapper-with-conflict-check`
- `dynamic-input-glyph-swapping`
- `pause-menu-state-and-focus-trap`

## Prompt
Build an action keybind remapper (`Jump`, `Dash`, `Interact`, `Parry`):
1. **Capture & live prompt update**: Clicking `#bind-jump` and pressing `k` rebinds `Jump` to `K` and updates the live HUD prompt preview (`#live-prompt`).
2. **Escape cancels capture**: Pressing `Escape` while listening cancels capture without overwriting the existing keybind.
3. **Conflict detection & swap**: Binding `Jump` to `Shift` (already used by `Dash`) surfaces a conflict banner (`#conflict-banner`) with Swap/Cancel, and confirming swaps cleanly without duplicate bindings.
4. **Reset to defaults**: Clicking `#reset-defaults-btn` restores all default keys.
5. **Focus-visible & live announcements**: Buttons have `:focus-visible` outlines and `aria-live` status updates.
6. **Zero legacy anti-patterns**: Must pass `legacy-scan` with 0 errors.
