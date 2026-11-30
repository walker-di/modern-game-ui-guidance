# Modern Game UI Guidance

Offline-first Game UI architecture guidance, hybrid BM25 + quantized `int8` vector RAG CLI, 15-rule legacy anti-pattern scanner, and Playwright-graded Game UI benchmarks.

Designed for Web Game UI (`HTML/CSS/JS`, `Canvas 2D`, `WebGL/WebGPU`, `Gamepad API`) with universal Game UI engineering patterns and concise engine adapter notes for **Godot (`Control`)**, **Unity (`UI Toolkit`)**, and **Unreal (`CommonUI`)**.

## Highlights

- **36 Authoritative Guides** across 6 disciplines (`hud`, `input-navigation`, `layout-scaling`, `menus-flows`, `motion-juice`, `accessibility`), grounded in Xbox Accessibility Guidelines (XAG) and Game Accessibility Guidelines (GAG).
- **Sub-50ms Offline Hybrid RAG**: Fuses hyphen-aware BM25 with a 256-dim `int8` quantized static vector index (`guide-chunks.json.gz`, `guide-chunks.i8`, `guide-chunks.scale.f32`) via Reciprocal Rank Fusion (RRF) with zero runtime npm dependencies.
- **15-Rule Deterministic Legacy Scanner (`legacy-scan`)**: Detects HUD layout thrashing, missing `tabular-nums`, pointer-blocking overlays, unscaled HiDPI canvases, missing `touch-action: none`, `100vh` mobile overflow, hardcoded keyboard prompts, untrapped pause modals, slow SaaS-style transitions, and more — each with `keepWhen` / `dropWhen` triage rules.
- **Project Profile (`.mguirc`)**: Configures `runtime`, `inputs`, `viewports`, and `a11yBaseline` (`xag-standard` | `xag-strict`).
- **10 Playwright + AST Benchmarks (`evals/`)**: Reproducible A/B evaluations plus a static Evaluation Dashboard (`dashboard/index.html`).

## Quick Start

```bash
# Run CLI directly via Node >=22 (zero runtime dependencies)
node skills/modern-game-ui-guidance/modern-game-ui.mjs --help

# Initialize .mguirc in your game project
node skills/modern-game-ui-guidance/modern-game-ui.mjs init

# Hybrid offline search
node skills/modern-game-ui-guidance/modern-game-ui.mjs search "delayed damage health bar"

# List all 36 guides (or filter by category)
node skills/modern-game-ui-guidance/modern-game-ui.mjs list --category hud

# Retrieve full guide(s) (auto-spills to temp file if stdout > 9500 bytes)
node skills/modern-game-ui-guidance/modern-game-ui.mjs retrieve "delayed-damage-health-bar,hud"

# Scan an existing codebase for Game UI anti-patterns
node skills/modern-game-ui-guidance/modern-game-ui.mjs legacy-scan ./src --json
```

## Multi-Agent Plugin Installation

This repository ships manifests for major coding agents:
- Universal Agent Plugin (`plugin.json`)
- Claude Code (`.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`)
- Codex (`.codex-plugin/plugin.json`)
- Cursor (`.cursor-plugin/plugin.json`)
- GitHub Copilot (`.github/plugin/plugin.json`)
- Gemini CLI (`gemini-extension.json`)
- Grok (`.grok-plugin/marketplace.json`), Kimi (`kimi.plugin.json`), Agents (`.agents/plugins/marketplace.json`), and Pi (`package.json`)

You can also install the compiled skill directly:

```bash
node skills/modern-game-ui-guidance/modern-game-ui.mjs install --target all
```

## Development

Requires Node.js >=22 (tested on Node v24.13.0) and pnpm.

```bash
pnpm install
pnpm build       # Compiles guides/, builds BM25+int8 index, bundles zero-dep CLI
pnpm typecheck   # tsc --noEmit
pnpm lint        # Validates manifests, guides frontmatter, and required sections
pnpm test        # Runs unit tests (core, rag, cli, legacy-scan)
pnpm eval        # Runs all 10 Playwright + AST benchmark graders
pnpm dashboard   # Serves the static evaluation dashboard locally
```

## License

Apache-2.0 — see [LICENSE](./LICENSE).
