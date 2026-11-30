# Benchmark Task: Directional Subtitles & Captions (`directional-subtitles`)

## Search Query
`directional subtitles captions ui scale high contrast mode xag`

## Target Guides
- `directional-subtitles-and-captions`
- `ui-scale-and-high-contrast-mode`
- `accessibility`

## Prompt
Build a game subtitle and directional SFX caption overlay over a bright/variable gameplay background:
1. **Speaker prefix & directional indicator**: Emitting a left/right sound event displays `[Speaker]` plus directional chevron (`◀ Left` / `Right ▶`).
2. **WCAG contrast ratio >= 4.5**: Subtitle text vs backdrop plate achieves at least 4.5:1 computed contrast.
3. **Font scale controls**: Switching subtitle scale (`100%` -> `150%`) scales computed `fontSize` proportionally (`>= 1.4x`).
4. **Opaque high-contrast backdrop**: High-contrast backdrop plate maintains alpha `>= 0.85`.
5. **`aria-live` & safe-area**: Caption region uses `aria-live="polite"` and safe-area bottom insets.
6. **Zero legacy anti-patterns**: Must pass `legacy-scan` with 0 errors.
