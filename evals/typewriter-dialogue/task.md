# Benchmark Task: Typewriter Dialogue & Branching Choices (`typewriter-dialogue`)

## Search Query
`typewriter dialogue branching choices skip to complete dynamic glyph reduced motion`

## Target Guides
- `typewriter-dialogue-and-branching-choices`
- `dynamic-input-glyph-swapping`
- `hold-to-toggle-and-reduced-motion`

## Prompt
Build an RPG NPC dialogue panel with progressive text reveal and branching responses:
1. **Skip-to-complete**: Pressing `Space` while a line is still revealing completes 100% of the current line immediately without skipping to the next line.
2. **Second press advances**: Pressing `Space` after completion reveals branching dialogue choices.
3. **Branching keyboard/gamepad nav**: `ArrowDown` + `Enter` selects a choice and advances the story branch.
4. **Dynamic glyph swapping**: Prompt adapts between Keyboard (`[Space]`) and Gamepad (`(A)`) without hardcoded keyboard-only strings.
5. **Reduced-motion instant reveal**: Under `prefers-reduced-motion: reduce`, the full line is visible immediately without waiting for typewriter animation.
6. **Zero legacy anti-patterns**: Must pass `legacy-scan` with 0 errors.
