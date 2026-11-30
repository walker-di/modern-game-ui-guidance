---
id: inventory-grid-and-item-comparison
title: Inventory Grid Navigation & Item Comparison
category: menus-flows
description: Build a 2D roving-tabindex inventory grid with synchronized mouse, keyboard, and gamepad selection plus stable side-by-side stat delta comparison against the equipped item.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - inventory
  - grid-navigation
  - roving-tabindex
  - item-comparison
  - tooltip
xagRefs:
  - XAG-101
  - XAG-103
  - XAG-108
---

# Inventory Grid Navigation & Item Comparison

## The Problem (What AI Gets Wrong)

When asked to build an RPG inventory, AI typically produces a CSS Grid of `<div>` cards with `onClick` handlers and floating hover tooltips:

1. **Keyboard & Gamepad Dead-Ends**: Every slot is either untabbable (`<div>`), or all 32 slots are tab stops (requiring 32 `Tab` presses just to reach the "Equip" button). Arrow keys and D-pad don't navigate in 2D (`row ± 1`, `col ± 1`).
2. **Hover-Only Stat Comparison**: Hover tooltips vanish when moving via keyboard or gamepad, and absolute-positioned tooltips clip off-screen at the edges of the grid.
3. **Color-Only Stat Deltas**: Stat changes (`+14 ATK`, `-8 DEF`) are shown using green/red text alone without `+` / `-` signs, directional chevrons, or explicit labels.
4. **Layout Jitter on Item Switch**: Inspector cards resize dynamically when switching between a short-description potion and a long-description weapon, jumping the grid or buttons underneath.

## The Modern Pattern

Use a **Roving Tabindex 2D Grid** coupled with a **Fixed Comparison Inspector Panel**:

- **Roving `tabindex` (`0` on active slot, `-1` on others)**: A single `Tab` enters the grid on the last focused slot, and a single `Tab` exits the grid to action buttons or category tabs.
- **2D Spatial Math (`index → (row, col)`)**: `ArrowLeft/Right/Up/Down` and Gamepad D-pad move across `cols` with clamped or row-wrapped edges, updating `activeIndex` and `.focus()`.
- **Unified Selection & Hover**: Hovering (`pointerenter`) or focusing (`focus`) updates `selectedIndex` so both mouse and controller see the exact same anchored comparison panel—no disappearing cursor-following popups.
- **Fixed-Height Comparison Pane with Delta Tokens**: Compare `candidate.stats` vs. `equipped[candidate.slot].stats` using `tabular-nums`, explicit `+`/`-` signs, directional arrows (`▲`/`▼`), and consistent panel dimensions so nothing shifts.

## Implementation (HTML/CSS/JS + Canvas)

```html
<section class="inventory-layout" aria-label="Inventory and Equipment">
  <div
    id="inv-grid"
    class="inv-grid"
    role="grid"
    aria-label="Backpack slots"
    data-cols="4"
  ></div>

  <aside id="item-inspector" class="inspector" aria-live="polite">
    <div class="inspector-header">
      <span id="ins-slot" class="badge"></span>
      <h2 id="ins-name">Select an item</h2>
    </div>
    <p id="ins-desc" class="inspector-desc"></p>
    <div id="ins-compare" class="compare-table"></div>
    <div class="inspector-actions">
      <button id="btn-equip" type="button" class="action-btn">Equip (Enter / A)</button>
      <button id="btn-compare-toggle" type="button" class="action-btn">Toggle Compare (C / Y)</button>
    </div>
  </aside>
</section>
```

```js
const COLS = 4;
let activeIndex = 0;
let compareEnabled = true;

function moveGridCursor(deltaCol, deltaRow, totalItems) {
  const row = Math.floor(activeIndex / COLS);
  const col = activeIndex % COLS;
  const maxRow = Math.floor((totalItems - 1) / COLS);

  const nextRow = Math.max(0, Math.min(maxRow, row + deltaRow));
  let nextCol = Math.max(0, Math.min(COLS - 1, col + deltaCol));
  let nextIndex = nextRow * COLS + nextCol;
  if (nextIndex >= totalItems) {
    nextIndex = totalItems - 1;
  }
  setActiveSlot(nextIndex, true);
}

function setActiveSlot(index, shouldFocus) {
  activeIndex = index;
  const cells = gridEl.querySelectorAll("[role='gridcell']");
  cells.forEach((cell, i) => {
    cell.tabIndex = i === activeIndex ? 0 : -1;
    cell.setAttribute("aria-selected", String(i === activeIndex));
  });
  if (shouldFocus) {
    cells[activeIndex]?.focus({ preventScroll: true });
  }
  renderInspector(items[activeIndex]);
}

function renderDelta(label, candidateVal, equippedVal) {
  const diff = candidateVal - equippedVal;
  const sign = diff > 0 ? `+${diff}` : `${diff}`;
  const trend = diff > 0 ? "up" : diff < 0 ? "down" : "flat";
  const glyph = diff > 0 ? "▲" : diff < 0 ? "▼" : "•";
  return `
    <div class="stat-row">
      <span>${label}</span>
      <span class="stat-val">${candidateVal}</span>
      <span class="stat-delta stat-delta--${trend}" aria-label="${label} change ${sign}">
        ${glyph} ${sign}
      </span>
    </div>
  `;
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: Click or hover (`pointerenter`) updates selection without stealing focus unexpectedly; `Arrow` keys move `activeIndex` in 2D; `Home`/`End` jump to start/end of row; `Enter`/`Space` equips the item; `C` toggles comparison with the equipped slot.
- **Gamepad**: D-pad / Left Stick navigates the 2D grid; `A` equips; `Y` toggles side-by-side comparison; `LB`/`RB` switches category tabs without leaving the inventory.
- **Touch**: Slots are at least `56x56px` with `8px` gap (`touch-action: pan-y` inside scrollable bags), and tapping once inspects while double-tap or the pinned `Equip` button equips safely without accidental equipment swaps.
- **Screen Readers & XAG**: `role="grid"` with `role="gridcell"`, `aria-selected`, and `aria-label` containing item name, rarity, and slot; stat deltas pair color with `▲`/`▼` symbols and `+`/`-` numeric prefixes (`tabular-nums`).

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Place slots inside a `GridContainer` (`columns = 4`). Call `slot.grab_focus()` on the active cell and connect `focus_entered` (for keyboard/gamepad) and `mouse_entered` (calling `grab_focus()`) to a single `update_inspector(item_data)` signal handler so mouse and controller share one comparison panel.
- **Unity (`UI Toolkit`)**: Set `focusable = true` on the active slot only (`tabIndex = 0` vs `-1`), or manage 2D `NavigationMoveEvent` (`e.direction`) explicitly on the grid container to compute `(row, col)` math instead of relying on automatic geometric focus heuristics over irregular rows.
- **Unreal (`CommonUI`)**: Use `UCommonTileView` backed by a `UListView` data array; override `OnItemSelectionChanged` and `OnItemHovered` to feed a fixed `UItemComparisonPanel` widget, and bind `CompareAction` (`InputAction`) in `CommonUI` so `Y`/`C` toggles comparison visibility consistently.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"`**: Semantic `role="grid"` with roving `tabindex` and fixed CSS Grid inspector pane (`min-height` locked to avoid CLS).
- **`.mguirc` `runtime: "web-canvas"`**: If item icons use Canvas/WebGL shaders (e.g., 3D weapon previews), render the preview inside a `<canvas>` inside the inspector while keeping slot focus and stat text in semantic DOM for screen-reader and keyboard parity.
- **Fallback**: On narrow mobile viewports (`< 640px`), stack the inspector below or as a sticky bottom sheet (`max-height: 40dvh`) rather than shrinking grid cells below `48x48px`.
