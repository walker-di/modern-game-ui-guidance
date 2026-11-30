---
id: menus-flows
title: Game Menus, State Machines & Modal Flow Discipline
category: menus-flows
description: Architecture for deterministic game UI state stacks, strict pause isolation, focus restoration, and zero-dead-end menu navigation across keyboard, mouse, touch, and gamepad.
targets:
  - web-dom
  - web-canvas
  - engine-agnostic
  - godot
  - unity
  - unreal
tags:
  - state-machine
  - ui-stack
  - focus-management
  - pause-isolation
  - modal-flow
  - menus
xagRefs:
  - XAG-107
  - XAG-108
  - XAG-113
---

# Game Menus, State Machines & Modal Flow Discipline

## The Problem (What AI Gets Wrong)

When asked to build game menus, web-trained AI models treat screens like independent SaaS routes or scattered boolean flags (`isPaused`, `isInventoryOpen`, `isSettingsOpen`, `isConfirmOpen`). That produces five recurring failures:

1. **Boolean Soup & Soft-Locks**: Opening Settings from Pause and pressing Escape closes *both* or leaves gameplay frozen with no visible overlay.
2. **Focus Leaks Into Gameplay**: Clicking or pressing Arrow keys inside a modal triggers character movement, fires weapons on the underlying canvas, or moves DOM focus onto hidden HUD buttons behind a semi-transparent backdrop.
3. **Lost Focus Return**: Closing a nested sub-menu (e.g., Audio Settings → Pause Menu) drops focus onto `document.body`, forcing gamepad and keyboard players to tab from the top of the screen or soft-locking controller navigation.
4. **Slow Marketing Transitions**: Using `300ms–500ms` fade/slide-in transitions with `ease-in-out` causes players spamming Back/Confirm to accidentally trigger actions on the previous layer before it finishes animating out.
5. **Unbounded Input Bleed**: The input edge that opens or closes a menu (e.g. `Escape` or Gamepad `Start`) stays active on the very next frame and immediately re-toggles the menu or triggers an attack on resume.

## The Modern Pattern

Model menu navigation as an explicit **Modal Screen Stack** (Pushdown Automaton) paired with an **Input Routing Boundary**:

- **Pushdown UI Stack**: Every menu layer (`Gameplay`, `Pause`, `Inventory`, `Settings`, `ConfirmDialog`) is a stack frame with deterministic lifecycle hooks (`onEnter`, `onPause`, `onResume`, `onExit`) and a stored `previousFocusElement` / `previousFocusId`.
- **Single Active Input Consumer**: Only the top stack frame receives UI navigation/action events. Gameplay input is gated by `stack.isGameplayPaused()` (derived from stack state, never a separate boolean).
- **DOM `inert` + `aria-modal="true"` Isolation**: Every stack layer below the top modal receives the `inert` attribute (and `aria-hidden="true"` when covered by an opaque screen), making underlying buttons unreachable via Tab, spatial navigation, pointer clicks, or assistive technology.
- **Input Edge Debounce & Consume**: Consume the `keydown` / gamepad edge event (`event.preventDefault()`, `event.stopPropagation()`, plus a per-frame input consumption flag) so pressing `B` / `Escape` to close Pause never triggers a dodge roll or attack on the resume frame.
- **Fast, Interruptible Transitions (`<= 120ms`)**: State pushes and pops are logically synchronous; visual transitions are purely cosmetic, non-blocking, and interruptible.

## Implementation (HTML/CSS/JS + Canvas)

### Pushdown UI Stack Controller

```ts
export interface MenuScreen {
  id: string;
  pausesSimulation: boolean;
  opaque?: boolean;
  element: HTMLElement;
  defaultFocusSelector: string;
  onEnter?: (ctx: StackContext) => void;
  onExit?: (ctx: StackContext) => void;
  onCancel?: () => boolean; // return true if handled (e.g. dirty confirm)
}

interface StackEntry {
  screen: MenuScreen;
  returnFocus: HTMLElement | null;
}

export interface StackContext {
  stackDepth: number;
  paused: boolean;
}

export class GameMenuStack {
  private entries: StackEntry[] = [];
  private gameplayRoot: HTMLElement;
  private onPauseChange: (paused: boolean) => void;
  private inputConsumedThisFrame = false;

  constructor(gameplayRoot: HTMLElement, onPauseChange: (paused: boolean) => void) {
    this.gameplayRoot = gameplayRoot;
    this.onPauseChange = onPauseChange;
  }

  get top(): StackEntry | undefined {
    return this.entries[this.entries.length - 1];
  }

  get isSimulationPaused(): boolean {
    return this.entries.some((e) => e.screen.pausesSimulation);
  }

  beginFrame(): void {
    this.inputConsumedThisFrame = false;
  }

  canGameplayReadInput(): boolean {
    return !this.inputConsumedThisFrame && this.entries.length === 0;
  }

  push(screen: MenuScreen): void {
    if (this.entries.some((e) => e.screen.id === screen.id)) return;

    const returnFocus = document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;

    // Suspend previous top layer via inert so focus cannot leak
    if (this.top) {
      this.top.screen.element.inert = true;
      if (screen.opaque) {
        this.top.screen.element.setAttribute("aria-hidden", "true");
      }
    } else {
      this.gameplayRoot.inert = true;
    }

    this.entries.push({ screen, returnFocus });
    screen.element.hidden = false;
    screen.element.inert = false;
    screen.element.removeAttribute("aria-hidden");
    screen.element.dataset.state = "open";

    this.inputConsumedThisFrame = true;
    this.onPauseChange(this.isSimulationPaused);

    screen.onEnter?.({
      stackDepth: this.entries.length,
      paused: this.isSimulationPaused,
    });

    const initialTarget = screen.element.querySelector<HTMLElement>(screen.defaultFocusSelector);
    initialTarget?.focus({ preventScroll: true });
  }

  pop(): void {
    const popped = this.entries.pop();
    if (!popped) return;

    popped.screen.onExit?.({
      stackDepth: this.entries.length,
      paused: this.isSimulationPaused,
    });

    popped.screen.element.dataset.state = "closed";
    popped.screen.element.hidden = true;
    popped.screen.element.inert = true;

    this.inputConsumedThisFrame = true;

    if (this.top) {
      this.top.screen.element.inert = false;
      this.top.screen.element.removeAttribute("aria-hidden");
      popped.returnFocus?.focus({ preventScroll: true });
    } else {
      this.gameplayRoot.inert = false;
      this.gameplayRoot.focus({ preventScroll: true });
    }

    this.onPauseChange(this.isSimulationPaused);
  }

  handleCancel(): void {
    if (!this.top) return;
    const handled = this.top.screen.onCancel?.() ?? false;
    if (!handled) {
      this.pop();
    }
  }
}
```

### Canvas & Simulation Loop Integration

```ts
// Never gate simulation with scattered booleans—read the stack directly.
function tick(now: number) {
  menuStack.beginFrame();

  pollGamepadAndKeyboard(menuStack);

  if (!menuStack.isSimulationPaused) {
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    if (menuStack.canGameplayReadInput()) {
      applyPlayerInput(dt);
    }
    stepWorldSimulation(dt);
  }

  lastTime = now;
  renderWorld();
  requestAnimationFrame(tick);
}
```

### Snappy CSS Layering & Focus Styling

```css
.game-viewport {
  position: relative;
  width: 100vw;
  height: 100dvh;
  overflow: hidden;
}

.menu-layer {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  padding: max(16px, env(safe-area-inset-top))
    max(16px, env(safe-area-inset-right))
    max(16px, env(safe-area-inset-bottom))
    max(16px, env(safe-area-inset-left));
  background: rgb(8 11 18 / 0.72);
  backdrop-filter: blur(6px);
  opacity: 1;
  transform: scale(1);
  transition: opacity 110ms cubic-bezier(0.2, 0.9, 0.3, 1),
    transform 110ms cubic-bezier(0.2, 0.9, 0.3, 1);
}

.menu-layer[hidden] {
  display: none;
}

.menu-layer[data-state="closed"] {
  opacity: 0;
  transform: scale(0.985);
}

.menu-btn:focus-visible {
  outline: 3px solid #38bdf8;
  outline-offset: 3px;
}

@media (prefers-reduced-motion: reduce) {
  .menu-layer {
    transition: none;
  }
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: `Escape` pops the top screen (`handleCancel`); `Tab` / `Arrow` keys move exclusively within the non-`inert` top dialog; pointer events on the backdrop never fall through to the `<canvas>` beneath.
- **Gamepad**: `Start` / `Menu` pushes or pops `Pause`; `B` / `East` calls `handleCancel()`; `A` / `South` activates the focused control via `.click()`. Edge-detect button presses (`pressed && !prevPressed`) so holding `B` never unwinds multiple stack frames in one hold.
- **Touch**: Provide visible, `>= 44x44px` Cancel / Back buttons in the top-left or top-right safe area; never require Escape or hardware back gestures exclusively.
- **Screen Readers & XAG-108**: Each modal sets `role="dialog"`, `aria-modal="true"`, and `aria-labelledby`; `inert` on lower stack layers guarantees virtual cursors cannot escape into paused HUD elements.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Set the root pause container's `process_mode = PROCESS_MODE_WHEN_PAUSED` while setting `get_tree().paused = true`. Maintain a `Stack[Control]` array; call `previous.release_focus()` and set `mouse_filter = MOUSE_FILTER_IGNORE` (or disable `focus_mode`) on occluded layers, and store `last_focused_control` before pushing so `pop()` calls `grab_focus()` back onto the exact button.
- **Unity (`UI Toolkit`)**: Keep a `Stack<VisualElement>` of screen roots. Disable focusability on suspended layers with `element.SetEnabled(false)` (or `pickingMode = PickingMode.Ignore` + `focusable = false`) and call `root.Q<Button>(defaultName).Focus()` on push; restore saved `VisualElement` focus on pop. Drive simulation pause from `stack.Count > 0` rather than independent `Time.timeScale = 0` calls inside buttons.
- **Unreal (`CommonUI`)**: Use `UCommonActivatableWidgetStack` (`AddWidget` / `RemoveWidget`). Override `NativeGetDesiredFocusTarget()` on each `UCommonActivatableWidget` so CommonUI automatically routes Slate and gamepad focus to the right child widget on push and restores focus to the underlying widget on deactivation, while `FCommonInputMode` isolates gameplay input.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"`**: Full `HTMLElement.inert` + `<dialog>` / `role="dialog"` stack with CSS `110ms` `transform`/`opacity` transitions.
- **`.mguirc` `runtime: "web-canvas"`**: Render the gameplay world in `<canvas>`, and mount the menu stack in a sibling DOM overlay root (`pointer-events: auto` only when `entries.length > 0`) so screen readers, IME, and `inert` work natively without reinventing text/focus widgets in Canvas.
- **Fallback (browsers lacking `inert`, though broadly supported since 2023)**: Maintain a fallback focus-trap `keydown` handler on `Tab` / `Shift+Tab` inside the top screen's focusable element list and set `tabindex="-1"` on suspended layers if `!("inert" in HTMLElement.prototype)`.
