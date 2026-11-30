---
id: non-blocking-loading-and-title-flow
title: Non-Blocking Loading & Title-to-Gameplay Flow
category: menus-flows
description: Design responsive title screens with Press Any Input device detection, asynchronous non-blocking asset preloading, determinate progress, and warm seamless handoff into gameplay.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - loading-screen
  - title-screen
  - press-any-key
  - async-preload
  - onboarding
xagRefs:
  - XAG-107
  - XAG-108
---

# Non-Blocking Loading & Title-to-Gameplay Flow

## The Problem (What AI Gets Wrong)

Web games frequently borrow marketing splash screens or blocking `while` loops that ruin first impressions:

1. **Main-Thread Freeze on Start**: Clicking "Play" synchronously decodes audio, generates procedural textures, and parses large JSON levels on the UI thread, freezing the spinner and failing browser responsiveness checks.
2. **Hardcoded "Press Enter" Dead-Ends**: Title prompts display `"Press Enter to Start"` even when the player has a gamepad connected or is tapping on mobile, or they force an extra modal before showing Continue / New Game.
3. **Fake Indeterminate Spinners**: A generic spinner with no progress percentage, stage name, or cancel option leaves players guessing whether an asset bundle stalled.
4. **AudioContext Suspended on Launch**: Starting music automatically before the first user gesture fails browser autoplay policies silently until the player clicks later.

## The Modern Pattern

Split startup into **Title Attraction → User Gesture + Device Latch → Chunked Async Load → Warm Handoff**:

- **Press Any Input Latch**: Accept Keyboard, Pointer/Touch, or Gamepad `A`/`Start` on the Title screen. Detect which device triggered launch so the first menu/HUD glyph profile (`KBM` / `Gamepad` / `Touch`) is accurate immediately, and unlock Web `AudioContext.resume()` inside that exact gesture handler.
- **Time-Sliced / Worker-Backed Preload**: Fetch assets in parallel (`Promise.allSettled` with retry), and yield to the event loop between heavy decode/canvas-atlas steps (`scheduler.yield()` or `await new Promise(r => setTimeout(r, 0))`) so animations and tip cycling never stutter.
- **Determinate Progress (`tabular-nums`) + Meaningful Stages**: Show exact `0%–100%` byte/asset progress plus the active stage (`"Decoding audio"`, `"Warming shaders"`). Never freeze at `99%` while doing hidden synchronous init—include warm-up ticks in the progress budget.
- **Interruptible / Non-Blocking Tips**: Let players read or cycle lore/control tips during long loads, and optionally wait for a quick `"Press A / Click to Drop In"` or smoothly crossfade (`<= 150ms`) once ready.

## Implementation (HTML/CSS/JS + Canvas)

```js
class AsyncStageLoader {
  constructor(onProgress) {
    this.onProgress = onProgress;
  }

  async yieldFrame() {
    if ("scheduler" in window && typeof window.scheduler?.yield === "function") {
      await window.scheduler.yield();
    } else {
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }

  async runPipeline(tasks) {
    let completedWeight = 0;
    const totalWeight = tasks.reduce((sum, t) => sum + t.weight, 0);

    for (const task of tasks) {
      this.onProgress({
        stage: task.label,
        ratio: completedWeight / totalWeight,
      });

      await task.run((subProgress) => {
        const current = completedWeight + task.weight * Math.min(1, Math.max(0, subProgress));
        this.onProgress({
          stage: task.label,
          ratio: current / totalWeight,
        });
      });

      completedWeight += task.weight;
      await this.yieldFrame(); // keep 60fps progress bar alive
    }

    this.onProgress({ stage: "Ready", ratio: 1 });
  }
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: Any non-modifier key (`Space`, `Enter`, letters) or pointer click advances from Title; once the Main Menu appears, focus lands immediately on **Continue** (or **New Game**).
- **Gamepad**: Poll `navigator.getGamepads()` on the title screen so pressing `A` or `Start` latches `inputMode = "gamepad"` without ever touching a mouse.
- **Touch**: Treat tap anywhere on the Title prompt as the start gesture (unlocking Web Audio) and display touch-friendly menu buttons (`>= 44px` height).
- **Screen Readers & XAG**: Announce loading start and completion via a polite `aria-live="polite"` status message without spamming every 1% increment (throttle announcements to stage boundaries: `25%`, `50%`, `Ready`).

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Use `ResourceLoader.load_threaded_request(scene_path)` in `_ready()`, poll `ResourceLoader.load_threaded_get_status(scene_path, progress)` inside `_process()`, update a `ProgressBar` with `progress[0] * 100.0`, and call `get_tree().change_scene_to_packed(ResourceLoader.load_threaded_get(scene_path))` once `THREAD_LOAD_LOADED` fires.
- **Unity (`UI Toolkit`)**: Load scenes with `SceneManager.LoadSceneAsync(sceneName)` (`allowSceneActivation = false`), drive a UI Toolkit progress fill via `transform: scaleX()` (from `op.progress / 0.9f`), and set `allowSceneActivation = true` after shader/pool warmup completes.
- **Unreal (`CommonUI`)**: Use `UCommonLoadingScreenSubsystem` / `UGameViewportClient` async streaming (`LoadPackageAsync`) paired with a lightweight Slate `SOverlay` widget that ticks independently of the GameThread world tick during `OpenLevel` transitions.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"` or `"web-canvas"`**: Drive the progress fill via CSS `transform: scaleX(ratio)` (`transform-origin: left`) rather than animating `width`, avoiding layout recalculation during asset streaming.
- **Fallback**: If a browser lacks `scheduler.yield()`, fall back to `requestAnimationFrame` yielding between heavy initialization steps; if an asset fails to load, surface an inline **Retry Failed Assets** button instead of hanging indefinitely.
