# Contributing to Modern Game UI Guidance

Thank you for helping improve Game UI engineering guidance and benchmarks!

## Repository Layout

- `guides/<category>/<id>/guide.md` (+ optional `demo.html`): Authoritative guidance documents.
- `src/core/`: `.mguirc` schema and shared TypeScript contracts.
- `src/rag/`: Hyphen-aware BM25 tokenizer, 256-dim `int8` feature-hashed embedder, and RRF search.
- `src/legacy-scan/`: 15 deterministic zero-LLM Game UI anti-pattern rules.
- `src/cli/`: Zero-runtime-dependency CLI entry and command handlers.
- `src/build/`: Deterministic guide compiler, index generator, `esbuild` bundler, and linter.
- `evals/`: 10 Playwright + AST benchmark tasks (`task.md`, `demo.html`, `negative-demo.html`, `grader.ts`).
- `dashboard/`: Static GitHub Pages evaluation dashboard.
- `skills/modern-game-ui-guidance/`: Compiled skill bundle (`SKILL.md`, `modern-game-ui.mjs`, `guides/`, `guide-chunks.*`).

## Guide Authoring Contract

Every guide under `guides/<category>/<id>/guide.md` must include YAML frontmatter:

```yaml
---
id: my-guide-id
title: "Human-Readable Title"
category: hud # hud | input-navigation | layout-scaling | menus-flows | motion-juice | accessibility
description: "Concise 1-2 sentence summary."
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
tags:
  - relevant-tag
xagRefs:
  - XAG-101
---
```

And every guide must contain these six concrete sections:
1. `The Problem (What AI Gets Wrong)`
2. `The Modern Pattern`
3. `Implementation (HTML/CSS/JS + Canvas)`
4. `Input & Accessibility Parity`
5. `Engine Adapter Notes (Godot / Unity / Unreal)`
6. `Target / Fallback Policy`

## Verification Before Opening a PR

Run the full local suite:

```bash
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm eval
```

Never hand-edit generated files inside `skills/modern-game-ui-guidance/guides/`, `guide-chunks.*`, or `modern-game-ui.mjs`; always regenerate them with `pnpm build`.
