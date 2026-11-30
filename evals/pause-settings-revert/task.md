# Benchmark Task: Pause Menu, Focus Trap & Settings Revert Timer (`pause-settings-revert`)

## Search Query
`pause menu state focus trap settings screen revert timer`

## Target Guides
- `pause-menu-state-and-focus-trap`
- `settings-screen-with-revert-timer`
- `menus-flows`

## Prompt
Build a game shell with a live simulation counter, a Pause modal, and a Display Settings panel:
1. **Pause freezes simulation**: Opening the pause modal halts background game ticks (`#sim-tick`).
2. **Modal semantics & inert background**: Pause modal uses `role="dialog"` + `aria-modal="true"` (or `dialog.showModal()`) and sets `inert` on `#game-stage`.
3. **Focus trap & restoration**: Pressing `Tab` cycles strictly inside the pause modal; pressing `Escape` closes it and restores focus to `#pause-btn`.
4. **Settings revert timer**: Changing `#resolution-select` activates a live countdown (`#revert-countdown` with `tabular-nums`) plus `#keep-settings-btn` and `#revert-settings-btn`.
5. **Revert restores previous value**: Clicking `#revert-settings-btn` restores the prior resolution setting.
6. **Zero legacy anti-patterns**: Must pass `legacy-scan` with 0 errors.
