---
name: modern-game-ui-guidance
description: Offline-first Game UI architecture guidance, hybrid BM25 + int8 vector RAG search, .mguirc profile verification, and deterministic 15-rule legacy anti-pattern scanner for web and engine-agnostic game interfaces.
---

# Modern Game UI Guidance

Use this skill whenever designing, implementing, reviewing, or refactoring **Game UI** — HUDs, health/resource bars, counters, minimaps, world-space markers, gamepad/keyboard/touch navigation, radial wheels, safe zones, pause/inventory/settings/keybind/dialogue flows, UI juice/motion, or XAG accessibility features.

All guidance and search indexes live offline inside this skill directory. Invoke the bundled zero-dependency CLI via `modern-game-ui-guidance` or `node <skill-dir>/modern-game-ui.mjs`.

## Workflow A: Building or Updating Game UI (4 Steps)

### Step 1: Search
Run hybrid BM25 + quantized `int8` vector search for every distinct UI mechanic you are building:

```bash
node <skill-dir>/modern-game-ui.mjs search "delayed damage health bar"
node <skill-dir>/modern-game-ui.mjs search "gamepad spatial focus inventory grid"
```

Use `--category <cat>` (`hud`, `input-navigation`, `layout-scaling`, `menus-flows`, `motion-juice`, `accessibility`) or `list` to browse all 36 guides.

### Step 2: Retrieve
Fetch the complete markdown guides for the top matching IDs before writing code:

```bash
node <skill-dir>/modern-game-ui.mjs retrieve "delayed-damage-health-bar,hud"
```

> **Auto-spill rule:** If combined stdout exceeds **9,500 bytes**, the CLI automatically writes the full retrieved content to a temporary file and prints that path. Read the spilled file completely instead of truncating or guessing.

### Step 3: Verify Compliance Against `.mguirc`
Read `.mguirc` in the project root (or create one with `node <skill-dir>/modern-game-ui.mjs init`). Verify your implementation satisfies every active constraint:
- **`runtime`** (`web-dom` | `web-canvas` | `engine-agnostic`): Follow the matching Target / Fallback Policy and avoid DOM layout thrashing in `requestAnimationFrame`.
- **`inputs`** (`mouse-keyboard`, `gamepad`, `touch`): Ensure full input parity (visible `:focus-visible` / gamepad focus ring, dynamic glyph swapping, `touch-action: none` on touch controls, pointer pass-through on HUD shells).
- **`viewports`** (`desktop`, `handheld`, `mobile`, `tv-10ft`): Enforce `100dvh` / safe-area `env(safe-area-inset-*)` + overscan margins and legible 10ft/handheld typography.
- **`a11yBaseline`** (`xag-standard` | `xag-strict`): Satisfy referenced `xagRefs` (non-color status encoding, `prefers-reduced-motion`, directional captions, focus traps, hold-to-toggle).

### Step 4: Disclose
Include a `### Modern Game UI Guidance` section in your final response listing:
- Retrieved guide IDs applied
- Active `.mguirc` profile (`runtime`, `inputs`, `viewports`, `a11yBaseline`)
- Verified `xagRefs` and any intentional runtime fallbacks

---

## Workflow B: Auditing Existing Code with `legacy-scan` (4 Steps)

### Step 1: Run `legacy-scan`
Scan a project or subdirectory with the deterministic 15-rule scanner (alias `audit`):

```bash
node <skill-dir>/modern-game-ui.mjs legacy-scan ./src --json
```

### Step 2: Filter Findings Using `keepWhen` and `dropWhen`
Every finding includes `ruleId`, `severity`, `guideId`, `keepWhen`, and `dropWhen`. Triage each finding explicitly:
- **Keep** the finding when the code matches `keepWhen` (e.g., an active HUD overlay without `pointer-events: none`, a numeric HUD counter without `tabular-nums`, or a `requestAnimationFrame` callback reading layout properties after DOM writes).
- **Drop** the finding when `dropWhen` applies (e.g., an intentional full-screen modal backdrop that must block pointer input, static documentation pages, or a pre-throttled/offscreen utility).

### Step 3: Retrieve & Remediate
For all kept findings, retrieve their mapped `guideId`s and apply the modern pattern:

```bash
node <skill-dir>/modern-game-ui.mjs retrieve "<guideId-1,guideId-2>"
```

### Step 4: Re-scan & Disclose
Re-run `legacy-scan` to confirm zero kept `error` findings remain, and summarize kept vs. dropped findings under `### Modern Game UI Guidance`.
