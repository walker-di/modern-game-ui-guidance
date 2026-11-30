---
id: typewriter-dialogue-and-branching-choices
title: Typewriter Dialogue & Branching Choices
category: menus-flows
description: Implement word-wrapped, non-reflowing typewriter dialogue with instant reveal on first press, advance on second press, auto-advance toggle, and accessible branching choices.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - dialogue
  - typewriter
  - branching-choices
  - text-reveal
  - layout-stability
xagRefs:
  - XAG-101
  - XAG-107
  - XAG-108
---

# Typewriter Dialogue & Branching Choices

## The Problem (What AI Gets Wrong)

Naive typewriter dialogue widgets append one character at a time into an empty `<p>` element. In real games, that fails in four ways:

1. **Mid-Word Line-Wrap Reflow**: As characters append, a word starts typing at the end of line 1 (`"extra..."`), overflows the box width, and abruptly snaps down to line 2 (`"extraordinary"`), distracting the reader's eye every few words.
2. **Broken Two-Step Skip**: Pressing Confirm/Click while text is mid-reveal either skips the whole line immediately (causing players to miss story text) or does nothing until the timer finishes.
3. **Screen-Reader Noise**: Updating `textContent` 30 times a second inside an `aria-live` region makes screen readers stutter or restart reading on every single character.
4. **Choice Focus Steal or Unintended Selection**: Branching choices pop in and immediately accept a held or buffered `Enter` / `A` press from skipping the typewriter line, picking Choice #1 accidentally.

## The Modern Pattern

Render the **full line layout upfront** and reveal characters progressively without altering geometry or screen-reader text:

- **Zero-Reflow Reveal**: Either pre-measure/place the complete string in transparent/invisible spans (`opacity: 0` or CSS `visibility: hidden` per character/word, or a hidden full-text ghost layer beneath/parallel) so every word already occupies its final line and column before character 1 reveals.
- **Strict Two-Stage Advance State Machine**:
  - `REVEALING`: Confirm (`Space` / `Enter` / `Click` / `Gamepad A`) snaps `revealedCount = totalChars` and enters `READY` (never skips the line).
  - `READY`: Next Confirm advances to the next node or focuses the first branching choice after a brief input-release / `120ms` choice-arm guard.
- **Screen-Reader Cleanliness**: Put the complete line once inside an `aria-live="polite"` visually-stable element (or reveal via CSS opacity over a semantic `<p>`), so assistive tech speaks the full sentence once without character-by-character interruption.
- **Speed & Reduced Motion Support**: Offer `Instant` text mode (`cps = Infinity`) and honor `prefers-reduced-motion: reduce` by revealing lines immediately.

## Implementation (HTML/CSS/JS + Canvas)

```html
<section class="dialogue-box" role="region" aria-label="Dialogue">
  <div class="dialogue-header">
    <span id="speaker-name" class="speaker-pill">Captain Mira</span>
    <button id="btn-instant" type="button" class="instant-toggle" aria-pressed="false">
      Instant Text: OFF
    </button>
  </div>

  <!-- Semantic full line for screen readers; visual layer reveals spans without reflow -->
  <div class="dialogue-body">
    <p id="sr-line" class="sr-only" aria-live="polite"></p>
    <p id="visual-line" class="visual-line" aria-hidden="true"></p>
  </div>

  <div id="choice-list" class="choice-list" role="group" aria-label="Dialogue responses" hidden></div>

  <div class="dialogue-footer">
    <span id="advance-hint" class="advance-hint">Space / Click: Reveal</span>
    <button id="btn-advance" type="button" class="advance-btn">Next</button>
  </div>
</section>
```

```js
class TypewriterDialogue {
  constructor(nodes) {
    this.nodes = nodes;
    this.nodeIndex = 0;
    this.revealed = 0;
    this.state = "REVEALING"; // REVEALING | READY | CHOICES
    this.instantMode = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.cps = 48;
    this.choiceUnlockAt = 0;
  }

  mountLine(node) {
    srLine.textContent = node.text;
    // Wrap each word so words never split across lines while characters reveal
    visualLine.innerHTML = "";
    this.charSpans = [];

    for (const token of node.text.split(/(\s+)/)) {
      const wordWrap = document.createElement("span");
      wordWrap.className = /^\s+$/.test(token) ? "ws" : "word";
      for (const ch of token) {
        const charSpan = document.createElement("span");
        charSpan.className = "char";
        charSpan.textContent = ch;
        wordWrap.appendChild(charSpan);
        this.charSpans.push(charSpan);
      }
      visualLine.appendChild(wordWrap);
    }

    this.revealed = this.instantMode ? this.charSpans.length : 0;
    this.state = this.instantMode ? "READY" : "REVEALING";
    this.paintChars();
  }

  paintChars() {
    const count = Math.floor(this.revealed);
    for (let i = 0; i < this.charSpans.length; i++) {
      this.charSpans[i].classList.toggle("is-visible", i < count);
    }
  }

  triggerPrimaryAction(now = performance.now()) {
    if (this.state === "REVEALING") {
      this.revealed = this.charSpans.length;
      this.state = "READY";
      this.paintChars();
      this.syncFooter();
      return;
    }

    if (this.state === "READY") {
      const node = this.nodes[this.nodeIndex];
      if (node.choices?.length) {
        this.state = "CHOICES";
        this.choiceUnlockAt = now + 140; // guard against buffered double-tap
        this.renderChoices(node.choices);
      } else if (node.next !== null) {
        this.nodeIndex = node.next;
        this.mountLine(this.nodes[this.nodeIndex]);
      }
    }
  }
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: Clicking inside the dialogue text area or pressing `Space`/`Enter` skips to full reveal first, then advances on the second press; `ArrowUp`/`ArrowDown` (or `1`–`4` hotkeys) select branching choices once armed.
- **Gamepad**: `A` / `South` acts identically to Confirm (reveal first, advance second); `B` / `East` can fast-forward or toggle Auto; D-pad chooses dialogue branches.
- **Touch**: The entire dialogue card acts as a single forgiving tap target to reveal/advance, while branching choice buttons stay `>= 44px` tall with `8px` spacing and a `140ms` arming delay so tapping to finish text never accidentally selects Option 1.
- **Screen Readers & XAG**: Updating `#sr-line` once per dialogue node (instead of per character) provides clean narration; `Instant Text` toggle and `prefers-reduced-motion` satisfy `XAG-107` reading-speed parity.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Assign the full formatted BBCode text to `RichTextLabel.text` immediately, then animate `RichTextLabel.visible_characters` from `0` to `get_total_character_count()`. Godot computes word wrapping once from the full string, guaranteeing zero line-wrap snapping.
- **Unity (`UI Toolkit`)**: Pre-layout the line with transparent `<alpha=#00>` rich-text tags inserted at `revealedIndex` inside a `Label` (`enableRichText = true`), shifting the tag forward each frame so the word-wrapping engine already reserves exact multi-line bounds.
- **Unreal (`CommonUI`)**: In UMG / `URichTextBlock`, either measure wrapped line breaks via `FSlateFontMeasure` upfront or use `UCommonTextBlock` with a material/shader character-mask or invisible trailing rich-text run so word wrapping never shifts mid-reveal.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"`**: Word-grouped `<span>` reveal (`opacity: 0` → `1`) paired with a single `sr-only` `aria-live="polite"` line.
- **`.mguirc` `runtime: "web-canvas"`**: Pre-wrap lines once using `ctx.measureText(word)` into an array of `{ line, x, y }` segments on node mount, then draw `slice(0, revealedInLine)` per line so words never jump lines mid-sentence.
- **Fallback**: When `a11yBaseline === "xag-strict"` or `prefers-reduced-motion: reduce`, default `Instant Text` to `ON` on initial launch while keeping the toggle accessible.
