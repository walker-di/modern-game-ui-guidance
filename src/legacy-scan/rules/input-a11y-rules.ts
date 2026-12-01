import type { LegacyFinding } from "../../core/types.ts";
import {
  extractScriptSpans,
  extractStyleSpans,
  makeFinding,
  maskComments,
  maskHtmlComments,
  parseCssBlocks,
} from "../helpers.ts";
import type { LegacyRule, ScanFile } from "../types.ts";

const MARKUP_AND_SCRIPT_EXTENSIONS = [
  ".html",
  ".svelte",
  ".vue",
  ".ts",
  ".js",
  ".tsx",
  ".jsx",
] as const;

const DYNAMIC_GLYPH_INDICATORS_RE =
  /\b(?:getInputGlyph|resolveGlyph|glyphMap|inputGlyphs|inputDevice|activeDevice|inputMode|data-input-mode|gamepadConnected)\b/i;

const HARDCODED_PROMPT_RE =
  /(?:Press\s+(?:\[?\s*(?:E|F|Q|R|T|G|X|Z|C|V|Space|Spacebar|Enter|Return|Esc|Escape|Tab|Shift|Ctrl|Alt|WASD)\s*\]?)\s+to\b|Use\s+WASD\s+to\b|Click\s+(?:anywhere\s+|here\s+)?to\s+(?:continue|start|play|shoot|attack|interact|advance|skip))/gi;

export const hardcodedKeyboardPromptRule: LegacyRule = {
  id: "hardcoded-keyboard-prompt-strings",
  severity: "warn",
  guideId: "dynamic-input-glyph-swapping",
  title: "Hardcoded keyboard/mouse prompt string ignores gamepad/touch",
  keepWhen:
    "UI prompt string hardcodes keyboard-only instructions like 'Press E to interact', 'Press Space to jump', 'Click to continue', or 'WASD to move' without input-device glyph resolution",
  dropWhen:
    "String is inside a keyboard-specific rebinding table, unit test fixture, or resolved via an input-glyph formatter / <kbd> token map",
  extensions: MARKUP_AND_SCRIPT_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    if (DYNAMIC_GLYPH_INDICATORS_RE.test(file.content)) {
      return [];
    }
    const masked =
      file.ext === ".html" || file.ext === ".svelte" || file.ext === ".vue"
        ? maskHtmlComments(file.content)
        : maskComments(file.content);

    const findings: LegacyFinding[] = [];
    let m: RegExpExecArray | null;
    HARDCODED_PROMPT_RE.lastIndex = 0;
    while ((m = HARDCODED_PROMPT_RE.exec(masked)) !== null) {
      // Ignore if inside an explicit keyboard glyph map entry like `keyboard: "Press E..."`
      const lineStart = masked.lastIndexOf("\n", m.index) + 1;
      const lineText = masked.slice(lineStart, m.index);
      if (/\b(?:keyboard|kbm|mouseKeyboard)\s*:/i.test(lineText)) continue;

      findings.push(
        makeFinding(
          this,
          file,
          m.index,
          `Hardcoded prompt "${m[0]}" assumes mouse/keyboard; resolve prompts dynamically for gamepad & touch.`,
          m[0]
        )
      );
    }
    return findings;
  },
};

const INTERACTIVE_FOCUS_SELECTOR_RE =
  /(?:^|[\s,>+~:])(?:button|a|input|select|textarea|summary)(?=$|[\s,.:#\[>+~])|\[(?:tabindex|role\s*=\s*["']?(?:button|link|menuitem|option|tab|gridcell|slider|switch|checkbox|radio|combobox|listbox|textbox)["']?)\b|[.#](?:stage|menu|dialog)(?:[-_][a-z0-9_-]+)?(?=$|[\s,.:#\[>+~])|(?:^|[\s,>+~.#])(?:[a-z0-9_-]*[-_])?(?:btn|button|stage|menu|dialog|slot|tab|option|choice|control|trigger|focusable)(?=$|[\s,.:#\[>+~])|:(?:focus|focus-within)\b/i;

export const missingFocusVisibleGameMenuRule: LegacyRule = {
  id: "missing-focus-visible-game-menu",
  severity: "error",
  guideId: "gamepad-spatial-focus-navigation",
  title: "Menu removes focus outline without :focus-visible replacement",
  keepWhen:
    "Interactive game menu control or focusable stage/dialog (button, a, input, select, [role='button'], [tabindex], .stage, .menu, .dialog) suppresses focus indicators (outline: none or outline: 0) without :focus-visible styling",
  dropWhen:
    "outline: none is paired with :focus-visible styling (ring, border, box-shadow, transform, or outline) or applied to non-interactive visual graphics",
  extensions: [".css", ".scss", ".html", ".svelte", ".vue"],
  scan(file: ScanFile): LegacyFinding[] {
    const hasFocusVisibleStyle =
      /:focus-visible\s*(?:,|\{)[^}]*(?:outline\s*:\s*(?!none|0)|box-shadow|border|ring|transform)/is.test(
        file.content
      ) || /\[data-gamepad-focus/i.test(file.content);

    if (hasFocusVisibleStyle) {
      return [];
    }

    const findings: LegacyFinding[] = [];
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        const isInteractiveTarget =
          INTERACTIVE_FOCUS_SELECTOR_RE.test(block.selector) ||
          /cursor\s*:\s*pointer\b/i.test(block.body);
        if (!isInteractiveTarget) continue;
        if (/outline\s*:\s*(?:none|0)\b/i.test(block.body)) {
          findings.push(
            makeFinding(
              this,
              file,
              block.startOffset,
              `Selector "${block.selector}" suppresses outline without a :focus-visible indicator for keyboard & gamepad navigation.`
            )
          );
        }
      }
    }
    return findings;
  },
};

export const colorOnlyStatusIndicatorRule: LegacyRule = {
  id: "color-only-status-indicator",
  severity: "warn",
  guideId: "colorblind-safe-status-encoding",
  title: "Status or minimap indicator relies on color alone",
  keepWhen:
    "Status indicator, minimap blip, rarity tier, or health/ally/enemy badge encodes state strictly via color class/style without secondary shape, icon, pattern, or text label",
  dropWhen:
    "Indicator pairs color with an SVG shape/icon, symbol, pattern, aria-label/visible text, or distinct geometry",
  extensions: MARKUP_AND_SCRIPT_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    const findings: LegacyFinding[] = [];
    const maskedHtml = maskHtmlComments(file.content);

    // 1. Empty DOM status dots / blips without shape, icon, or label
    const dotRe =
      /<(span|div|i)\b([^>]*\bclass=["'][^"']*\b(?:status-dot|blip|rarity-dot|team-dot|health-dot|status-indicator)\b[^"']*["'][^>]*)>([\s\S]*?)<\/\1>/gi;
    let m: RegExpExecArray | null;
    while ((m = dotRe.exec(maskedHtml)) !== null) {
      const attrs = m[2] ?? "";
      const inner = (m[3] ?? "").trim();
      const hasShapeOrIcon =
        /<(?:svg|img|path|polygon)\b/i.test(inner) ||
        inner.length > 0 ||
        /\bdata-shape=/i.test(attrs) ||
        /\bshape-/i.test(attrs);
      if (!hasShapeOrIcon) {
        findings.push(
          makeFinding(
            this,
            file,
            m.index,
            "Status/minimap dot conveys state by color alone; pair with distinct shape, SVG icon, pattern, or text label."
          )
        );
      }
    }

    // 2. Canvas minimap drawing that varies fillStyle by team/status but draws only uniform arc() circles
    for (const span of extractScriptSpans(file)) {
      const masked = maskComments(span.content);
      const hasStatusColorSwitch =
        /fillStyle\s*=\s*[^;\n]*(?:enemy|ally|hostile|friendly|objective|danger|critical)/i.test(
          masked
        );
      if (!hasStatusColorSwitch) continue;
      const drawsCircle = /\.arc\s*\(/.test(masked);
      const drawsOtherShape =
        /\.moveTo\s*\(/.test(masked) ||
        /\.fillRect\s*\(/.test(masked) ||
        /\.strokeRect\s*\(/.test(masked) ||
        /\.fillText\s*\(/.test(masked) ||
        /drawShape|drawTriangle|drawDiamond|drawCross|drawMarkerShape/i.test(masked);
      if (drawsCircle && !drawsOtherShape) {
        const idx = masked.search(/fillStyle\s*=/);
        findings.push(
          makeFinding(
            this,
            file,
            span.baseOffset + Math.max(0, idx),
            "Canvas radar/minimap changes fillStyle by faction/status while drawing identical circles; encode distinct shapes per entity type."
          )
        );
      }
    }

    return findings;
  },
};

export const untrappedPauseModalRule: LegacyRule = {
  id: "untrapped-pause-modal",
  severity: "error",
  guideId: "pause-menu-state-and-focus-trap",
  title: "Pause menu or modal dialog lacks aria-modal and focus trap",
  keepWhen:
    "Non-<dialog> pause menu or modal dialog (role=\"dialog\" / .pause-menu / #pause-modal) lacks aria-modal=\"true\", focus trapping / inert background, or Escape/Start close handler",
  dropWhen:
    "Uses native <dialog> element (with .showModal() / browser top-layer) or explicitly manages aria-modal=\"true\" + inert/focus-trap + focus restoration on close",
  extensions: MARKUP_AND_SCRIPT_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    const masked = maskHtmlComments(file.content);
    const dialogOrPauseRe =
      /<([a-z0-9-]+)\b([^>]*(?:\brole=["']dialog["']|\b(?:class|id)=["'][^"']*(?:pause-menu|pause-modal|pause-overlay|pauseMenu|pauseModal)[^"']*["'])[^>]*)>/gi;

    const hasShowModal = /\.showModal\s*\(/.test(file.content);
    const hasTrapOrInert =
      /\binert\b/.test(file.content) ||
      /trapFocus|focusTrap|wrapFocus/i.test(file.content) ||
      (/["']Tab["']/.test(file.content) && /\.focus\s*\(/.test(file.content));

    let m: RegExpExecArray | null;
    while ((m = dialogOrPauseRe.exec(masked)) !== null) {
      const tagName = (m[1] ?? "").toLowerCase();
      if (tagName === "dialog") continue;

      const openTag = m[0];
      const hasAriaModal = /\baria-modal=["']true["']/i.test(openTag);
      if (!hasShowModal && (!hasAriaModal || !hasTrapOrInert)) {
        return [
          makeFinding(
            this,
            file,
            m.index,
            'Pause/dialog modal lacks proper trapping (use native <dialog> with showModal() or aria-modal="true" with inert background & Tab focus trap).'
          ),
        ];
      }
    }
    return [];
  },
};
