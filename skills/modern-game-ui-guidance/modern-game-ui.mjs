#!/usr/bin/env node

// src/legacy-scan/scanner.ts
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, relative, resolve } from "node:path";

// src/legacy-scan/helpers.ts
function maskComments(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:\\])\/\/[^\n]*/g, (m, prefix) => {
    return prefix + " ".repeat(m.length - prefix.length);
  });
}
function maskHtmlComments(source) {
  return source.replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, " "));
}
function offsetToLineCol(content, offset) {
  const clamped = Math.max(0, Math.min(offset, content.length));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < clamped; i++) {
    if (content.charCodeAt(i) === 10) {
      line++;
      lastNewline = i;
    }
  }
  return {
    line,
    column: clamped - lastNewline
  };
}
function makeFinding(rule, file, offset, message, evidenceOverride) {
  const { line, column } = offsetToLineCol(file.content, offset);
  const rawLine = file.lines[line - 1] ?? "";
  const evidence = (evidenceOverride ?? rawLine).trim().slice(0, 180);
  return {
    ruleId: rule.id,
    severity: rule.severity,
    guideId: rule.guideId,
    file: file.relPath,
    line,
    column,
    message,
    evidence,
    keepWhen: rule.keepWhen,
    dropWhen: rule.dropWhen
  };
}
function extractStyleSpans(file) {
  if (file.ext === ".css" || file.ext === ".scss") {
    return [{ content: file.content, baseOffset: 0 }];
  }
  if (file.ext === ".html" || file.ext === ".svelte" || file.ext === ".vue") {
    const spans = [];
    const re = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
    let m;
    while ((m = re.exec(file.content)) !== null) {
      const inner = m[1] ?? "";
      const tagEnd = m[0].indexOf(">") + 1;
      spans.push({
        content: inner,
        baseOffset: m.index + tagEnd
      });
    }
    return spans;
  }
  return [];
}
function extractScriptSpans(file) {
  if (file.ext === ".ts" || file.ext === ".js" || file.ext === ".tsx" || file.ext === ".jsx" || file.ext === ".mjs") {
    return [{ content: file.content, baseOffset: 0 }];
  }
  if (file.ext === ".html" || file.ext === ".svelte" || file.ext === ".vue") {
    const spans = [];
    const re = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
    let m;
    while ((m = re.exec(file.content)) !== null) {
      const inner = m[1] ?? "";
      const tagEnd = m[0].indexOf(">") + 1;
      spans.push({
        content: inner,
        baseOffset: m.index + tagEnd
      });
    }
    return spans;
  }
  return [];
}
function parseCssBlocks(span) {
  const masked = maskComments(span.content);
  const blocks = [];
  const stack = [];
  let headerStart = 0;
  for (let i = 0; i < masked.length; i++) {
    const ch = masked[i];
    if (ch === "{") {
      const rawSel = masked.slice(headerStart, i).trim();
      stack.push({ headerStart, braceOpen: i, selector: rawSel });
      headerStart = i + 1;
    } else if (ch === "}") {
      const top = stack.pop();
      if (top) {
        const rawHeader = masked.slice(top.headerStart, top.braceOpen);
        const leadingWs = rawHeader.length - rawHeader.trimStart().length;
        const enclosingAtRules = stack.map((entry) => entry.selector).filter((sel) => sel.startsWith("@"));
        blocks.push({
          selector: top.selector,
          body: masked.slice(top.braceOpen + 1, i),
          startOffset: span.baseOffset + top.headerStart + leadingWs,
          endOffset: span.baseOffset + i + 1,
          enclosingAtRules
        });
      }
      headerStart = i + 1;
    } else if (ch === ";") {
      if (stack.length === 0 || !masked.slice(headerStart, i).includes("{")) {
        headerStart = i + 1;
      }
    }
  }
  return blocks;
}
function extractBraceBlock(source, openBraceIndex) {
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  for (let i = openBraceIndex; i < source.length; i++) {
    const ch = source[i];
    const prev = i > 0 ? source[i - 1] : "";
    if (prev === "\\") continue;
    if (!inDouble && !inBacktick && ch === "'") {
      inSingle = !inSingle;
      continue;
    }
    if (!inSingle && !inBacktick && ch === '"') {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble && ch === "`") {
      inBacktick = !inBacktick;
      continue;
    }
    if (inSingle || inDouble || inBacktick) continue;
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return source.slice(openBraceIndex, i + 1);
      }
    }
  }
  return source.slice(openBraceIndex);
}

// src/legacy-scan/rules/hud-css-rules.ts
var STYLE_EXTENSIONS = [".css", ".scss", ".html", ".svelte", ".vue"];
var MARKUP_AND_STYLE_EXTENSIONS = [
  ".css",
  ".scss",
  ".html",
  ".svelte",
  ".vue",
  ".tsx",
  ".jsx"
];
var COUNTER_WORDS_RE = /\b(?:score|ammo|timer|stopwatch|clock|combo|fps|ping|gold|coins|credits|counter|hp-val|hp-text|health-val|health-text|speedometer|speed-val|lap-time|countdown|damage-num|hud-num)\b/i;
var COUNTER_CONTAINER_EXCLUDE_RE = /(?:-bar|-track|-fill|-wrap|-wrapper|-container|-panel|-box|-card|-icon|-label|-title|-row|-bg)\b/i;
var HUD_OR_ROOT_CONTAINER_RE = /^(?:\.hud(?:-root|-overlay|-layer|-container|-shell|-panel)?|#hud(?:-root|-overlay|-layer|-container)?|\.game-hud|\.overlay-hud|\[data-hud[^\]]*\]|:root|:host|body|html)$/i;
function isCounterSelector(selector) {
  const withoutAttrValues = selector.replace(/=\s*["'][^"']*["']/g, "");
  if (COUNTER_CONTAINER_EXCLUDE_RE.test(withoutAttrValues)) return false;
  if (/(?:\bsvg\b|:global\s*\(\s*svg\s*\)|(?:^|[\s>+~])h[1-6])\s*$/i.test(
    withoutAttrValues
  )) {
    return false;
  }
  const normalized = withoutAttrValues.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return COUNTER_WORDS_RE.test(normalized);
}
function extractRootElementSelectors(file) {
  const rootSelectors = /* @__PURE__ */ new Set();
  if (file.ext !== ".html" && file.ext !== ".svelte" && file.ext !== ".vue" && file.ext !== ".tsx" && file.ext !== ".jsx") {
    return rootSelectors;
  }
  const stripped = maskHtmlComments(file.content).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "").replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "").replace(/<!doctype[^>]*>/gi, "");
  const tagRe = /<([a-z][a-z0-9-]*)\b([^>]*)>/gi;
  let m;
  while ((m = tagRe.exec(stripped)) !== null) {
    const tagName = (m[1] ?? "").toLowerCase();
    if (tagName === "html" || tagName === "body") continue;
    const attrs = m[2] ?? "";
    const classMatch = /\bclass(?:Name)?=["']([^"']+)["']/i.exec(attrs);
    if (classMatch?.[1]) {
      for (const cls of classMatch[1].split(/\s+/)) {
        if (cls && !cls.includes("{")) {
          rootSelectors.add(`.${cls}`);
        }
      }
    }
    const idMatch = /\bid=["']([^"']+)["']/i.exec(attrs);
    if (idMatch?.[1] && !idMatch[1].includes("{")) {
      rootSelectors.add(`#${idMatch[1]}`);
    }
    break;
  }
  return rootSelectors;
}
var missingTabularNumsRule = {
  id: "missing-tabular-nums-on-hud-counter",
  severity: "warn",
  guideId: "tabular-numeric-counters",
  title: "Dynamic HUD numeric counter missing tabular-nums",
  keepWhen: "Element represents a dynamic numeric HUD counter (score, ammo, timer, HP, combo, FPS, gold) updating during gameplay",
  dropWhen: "Static narrative paragraph, marketing copy, or already declares or inherits font-variant-numeric: tabular-nums / font-feature-settings: 'tnum'",
  extensions: MARKUP_AND_STYLE_EXTENSIONS,
  scan(file) {
    const findings = [];
    const spans = extractStyleSpans(file);
    const rootElementSelectors = extractRootElementSelectors(file);
    const tabularSelectors = /* @__PURE__ */ new Set();
    let componentHasTabularRoot = false;
    const candidateBlocks = [];
    for (const span of spans) {
      const blocks = parseCssBlocks(span);
      for (const block of blocks) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        const hasInheritableTabular = /font-variant-numeric\s*:[^;]*\btabular-nums\b/i.test(block.body) || /font-feature-settings\s*:[^;]*["']tnum["']/i.test(block.body);
        const hasTabular = hasInheritableTabular || /(?:font-family|font)\s*:[^;]*\bmonospace\b/i.test(block.body);
        const overridesTabularNormal = /font-variant-numeric\s*:[^;]*\b(?:normal|proportional-nums)\b/i.test(
          block.body
        );
        const parts = block.selector.split(",").map((s) => s.trim()).filter(Boolean);
        if (hasTabular && !overridesTabularNormal) {
          for (const p of parts) {
            tabularSelectors.add(p);
            if (hasInheritableTabular && (HUD_OR_ROOT_CONTAINER_RE.test(p) || rootElementSelectors.has(p))) {
              componentHasTabularRoot = true;
            }
          }
          continue;
        }
        if (!isCounterSelector(block.selector)) continue;
        candidateBlocks.push({
          selector: block.selector,
          startOffset: block.startOffset,
          overridesTabularNormal
        });
      }
    }
    for (const cand of candidateBlocks) {
      const parts = cand.selector.split(",").map((s) => s.trim()).filter(Boolean);
      const isPartCovered = (part) => {
        if (tabularSelectors.has(part)) return true;
        if (cand.overridesTabularNormal) return false;
        if (componentHasTabularRoot) return true;
        const ancestors = part.split(/\s*(?:>|~|\+|\s)\s*/).slice(0, -1);
        return ancestors.some((anc) => tabularSelectors.has(anc));
      };
      const allCovered = parts.length > 0 && parts.every(isPartCovered);
      if (!allCovered) {
        findings.push(
          makeFinding(
            this,
            file,
            cand.startOffset,
            `HUD numeric selector "${cand.selector}" lacks font-variant-numeric: tabular-nums, causing horizontal layout jitter as digits change.`
          )
        );
      }
    }
    if (file.ext === ".html" || file.ext === ".svelte" || file.ext === ".vue" || file.ext === ".tsx" || file.ext === ".jsx") {
      const masked = maskHtmlComments(file.content);
      const inlineRe = /<[a-z0-9-]+\b([^>]*\b(?:class|id)=["'][^"']*\b(?:score|ammo|timer|combo|fps|counter|hp-val|health-val|countdown)\b[^"']*["'][^>]*\bstyle=["']([^"']*)["'][^>]*)>/gi;
      let m;
      while ((m = inlineRe.exec(masked)) !== null) {
        const styleAttr = m[2] ?? "";
        const overridesNormal = /font-variant-numeric\s*:[^;]*\b(?:normal|proportional-nums)\b/i.test(
          styleAttr
        );
        const hasInlineTabular = /tabular-nums/i.test(styleAttr) || /tnum/i.test(styleAttr) || /monospace/i.test(styleAttr);
        if (overridesNormal || !componentHasTabularRoot && !hasInlineTabular) {
          findings.push(
            makeFinding(
              this,
              file,
              m.index,
              "Inline-styled HUD numeric counter lacks font-variant-numeric: tabular-nums."
            )
          );
        }
      }
    }
    return findings;
  }
};
var HUD_OVERLAY_SELECTOR_RE = /(?:^|[\s,>])(?:\.hud(?:-overlay|-layer|-root)?|#hud(?:-overlay|-layer|-root)?|\.game-hud|\.overlay-hud|\[data-hud(?:-layer)?\])(?:\s|$|,|\{)/i;
var HUD_INTERACTIVE_EXCLUDE_RE = /(?:-btn|-button|-widget|-card|-interactive|button|\.pause|\.modal|\[role=["']dialog["']\])/i;
var hudOverlayBlocksPointerEventsRule = {
  id: "hud-overlay-blocks-pointer-events",
  severity: "error",
  guideId: "pointer-passthrough-hud-layer",
  title: "Full-viewport HUD overlay blocks canvas pointer events",
  keepWhen: "Full-viewport HUD overlay wrapper (.hud, #hud-overlay, [data-hud-layer]) sits over the game canvas without pointer-events: none",
  dropWhen: "Element is an interactive modal/pause menu, or sets pointer-events: none on the HUD root while enabling pointer-events: auto only on clickable widgets",
  extensions: STYLE_EXTENSIONS,
  scan(file) {
    const findings = [];
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        if (!HUD_OVERLAY_SELECTOR_RE.test(block.selector)) continue;
        if (HUD_INTERACTIVE_EXCLUDE_RE.test(block.selector)) continue;
        const isPositionedOverlay = /position\s*:\s*(?:fixed|absolute)/i.test(block.body) && (/inset\s*:\s*0/i.test(block.body) || /top\s*:\s*0/i.test(block.body) && /left\s*:\s*0/i.test(block.body) || /100vw|100dvw|100vh|100dvh|width\s*:\s*100%/i.test(block.body));
        if (!isPositionedOverlay) continue;
        const hasPointerNone = /pointer-events\s*:\s*none\b/i.test(block.body);
        const forcesPointerAuto = /pointer-events\s*:\s*auto\b/i.test(block.body);
        if (!hasPointerNone || forcesPointerAuto) {
          findings.push(
            makeFinding(
              this,
              file,
              block.startOffset,
              `Full-viewport HUD overlay "${block.selector}" lacks pointer-events: none, intercepting clicks and drags meant for the game canvas.`
            )
          );
        }
      }
    }
    return findings;
  }
};
var TOUCH_SURFACE_SELECTOR_RE = /(?:\.joystick|\.virtual-joystick|\.touch-stick|\.dpad|\.touch-pad|\.touch-zone|\.thumbstick|\[data-touch-control\])(?=$|[\s,.:{\[])/i;
var missingTouchActionNoneRule = {
  id: "missing-touch-action-none",
  severity: "error",
  guideId: "virtual-touch-joystick-and-buttons",
  title: "Touch game surface or virtual joystick missing touch-action: none",
  keepWhen: "Interactive game canvas, virtual joystick, d-pad, or touch action pad handles pointer/touch events without CSS touch-action: none (or manipulation)",
  dropWhen: "Element is a scrollable inventory/lore list that intentionally scrolls, or touch-action: none is set on the game surface / touch control",
  extensions: [
    ".css",
    ".scss",
    ".html",
    ".svelte",
    ".vue",
    ".ts",
    ".js",
    ".tsx",
    ".jsx"
  ],
  scan(file) {
    const findings = [];
    let foundCssTouchAction = /touch-action\s*:\s*(?:none|manipulation)\b/i.test(
      file.content
    );
    const hasJsTouchAction = /\.style\.touchAction\s*=\s*["'](?:none|manipulation)["']/.test(
      file.content
    );
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        if (!TOUCH_SURFACE_SELECTOR_RE.test(block.selector)) continue;
        if (/pointer-events\s*:\s*none\b/i.test(block.body)) continue;
        if (!/touch-action\s*:\s*(?:none|manipulation)\b/i.test(block.body)) {
          findings.push(
            makeFinding(
              this,
              file,
              block.startOffset,
              `Touch control "${block.selector}" is missing touch-action: none; browser pan/zoom gestures will hijack gameplay input.`
            )
          );
        } else {
          foundCssTouchAction = true;
        }
      }
    }
    if (!foundCssTouchAction && !hasJsTouchAction) {
      for (const span of extractScriptSpans(file)) {
        const masked = maskComments(span.content);
        const touchBindRe = /(?:canvas|joystick|stick|dpad|touchPad|gameSurface)[a-zA-Z0-9_$.]*\.addEventListener\(\s*["'](?:touchstart|touchmove|pointerdown|pointermove)["']/g;
        const m = touchBindRe.exec(masked);
        if (m) {
          findings.push(
            makeFinding(
              this,
              file,
              span.baseOffset + m.index,
              "Touch/pointer listener bound to game canvas or touch control without touch-action: none."
            )
          );
        }
      }
    }
    return findings;
  }
};
var legacy100vhRule = {
  id: "legacy-100vh-game-viewport",
  severity: "warn",
  guideId: "tv-ultrawide-and-notch-safe-zones",
  title: "Legacy 100vh game viewport clips under mobile browser chrome",
  keepWhen: "Game viewport or full-screen HUD shell uses raw 100vh without dynamic viewport units (100dvh / 100svh)",
  dropWhen: "100vh is only used as a progressive-enhancement fallback line immediately followed by 100dvh or 100svh, or inside a @supports not (...dvh) fallback block",
  extensions: MARKUP_AND_STYLE_EXTENSIONS,
  scan(file) {
    const findings = [];
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        const inSupportsNotDvh = block.enclosingAtRules?.some(
          (atRule) => /@supports\s+not\b[^;{}]*(?:dvh|svh)\b/i.test(atRule)
        );
        if (inSupportsNotDvh) continue;
        const vhMatch = /\b100vh\b/i.exec(block.body);
        if (!vhMatch) continue;
        if (/\b100(?:dvh|svh)\b/i.test(block.body)) continue;
        const offset = file.content.indexOf(vhMatch[0], block.startOffset) !== -1 ? file.content.indexOf(vhMatch[0], block.startOffset) : block.startOffset;
        findings.push(
          makeFinding(
            this,
            file,
            offset,
            `Selector "${block.selector}" uses 100vh without 100dvh/100svh override, causing bottom HUD clipping on mobile browsers.`
          )
        );
      }
    }
    return findings;
  }
};
var missingReducedMotionGuardRule = {
  id: "missing-reduced-motion-guard",
  severity: "warn",
  guideId: "hold-to-toggle-and-reduced-motion",
  title: "Animations or camera shake lack prefers-reduced-motion guard",
  keepWhen: "UI defines CSS @keyframes / animation or JS screen-shake / camera-flash / continuous HUD pulse without checking prefers-reduced-motion",
  dropWhen: "@media (prefers-reduced-motion: reduce) or window.matchMedia('(prefers-reduced-motion: reduce)') is present in the stylesheet/module",
  extensions: [
    ".css",
    ".scss",
    ".html",
    ".svelte",
    ".vue",
    ".ts",
    ".js",
    ".tsx",
    ".jsx"
  ],
  scan(file) {
    if (/prefers-reduced-motion/i.test(file.content)) {
      return [];
    }
    const findings = [];
    for (const span of extractStyleSpans(file)) {
      const masked = maskComments(span.content);
      const kfMatch = /@keyframes\s+([a-zA-Z0-9_-]+)/.exec(masked);
      if (kfMatch) {
        findings.push(
          makeFinding(
            this,
            file,
            span.baseOffset + kfMatch.index,
            `Keyframes "${kfMatch[1]}" defined without a @media (prefers-reduced-motion: reduce) guard.`
          )
        );
        return findings;
      }
      const animMatch = /animation(?:-name)?\s*:\s*(?!none\b)[a-zA-Z0-9_-]+/i.exec(
        masked
      );
      if (animMatch) {
        findings.push(
          makeFinding(
            this,
            file,
            span.baseOffset + animMatch.index,
            "CSS animation declared without a @media (prefers-reduced-motion: reduce) guard."
          )
        );
        return findings;
      }
    }
    for (const span of extractScriptSpans(file)) {
      const masked = maskComments(span.content);
      const shakeMatch = /\b(?:screenShake|cameraShake|triggerShake|shakeScreen|flashScreen)\b/.exec(
        masked
      );
      if (shakeMatch) {
        findings.push(
          makeFinding(
            this,
            file,
            span.baseOffset + shakeMatch.index,
            `Motion/shake effect "${shakeMatch[0]}" lacks a prefers-reduced-motion check.`
          )
        );
        return findings;
      }
    }
    return findings;
  }
};
var EDGE_HUD_SELECTOR_RE = /(?:hud|top-bar|bottom-bar|corner|minimap|radar|status-bar|touch-controls|action-bar|subtitle|dialogue-box|objective-panel)/i;
var missingSafeAreaInsetsRule = {
  id: "missing-safe-area-insets",
  severity: "warn",
  guideId: "tv-ultrawide-and-notch-safe-zones",
  title: "Edge-pinned HUD container lacks safe-area / overscan insets",
  keepWhen: "Edge-pinned HUD container (position: fixed with top: 0 / bottom: 0 / left: 0 / right: 0 or inset: 0) lacks env(safe-area-inset-*) or overscan safe-zone margin",
  dropWhen: "Container uses env(safe-area-inset-*) or CSS custom property safe-zone padding (--safe-top, --overscan, safe-area)",
  extensions: STYLE_EXTENSIONS,
  scan(file) {
    const fileHasSafeTokens = /safe-area-inset/i.test(file.content) || /--(?:safe|overscan)[a-z-]*\s*:/i.test(file.content);
    const findings = [];
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        if (!EDGE_HUD_SELECTOR_RE.test(block.selector)) continue;
        const isFixedEdge = /position\s*:\s*(?:fixed|absolute)/i.test(block.body) && /(?:inset|top|bottom|left|right)\s*:\s*0(?:px|rem|em|%)?(?:\s|;|$)/im.test(
          block.body
        );
        if (!isFixedEdge) continue;
        const blockUsesSafeArea = /safe-area-inset/i.test(block.body) || /var\(\s*--(?:safe|overscan)/i.test(block.body);
        if (!blockUsesSafeArea && !fileHasSafeTokens) {
          findings.push(
            makeFinding(
              this,
              file,
              block.startOffset,
              `Edge-pinned HUD "${block.selector}" does not account for env(safe-area-inset-*) or TV overscan safe zones.`
            )
          );
        }
      }
    }
    return findings;
  }
};
var INTERACTIVE_MENU_SELECTOR_RE = /(?:button|\.btn|\.menu|\.slot|\.item|\.tab|\.card|\.wheel|\.slice|\.option|\.focus|\.modal|\.pause|\.hud-btn|\[role=["'](?:menuitem|option|button|tab)["']\])/i;
var SLOW_TRANSITION_EXCLUDE_RE = /(?:damage-trail|delayed-damage|drain|ambient|loading|skeleton|shimmer|revert-bar|toast)/i;
var slowSaasMenuTransitionsRule = {
  id: "slow-saas-menu-transitions",
  severity: "warn",
  guideId: "game-ui-timing-and-interruptibility",
  title: "Interactive game UI transition >= 250ms feels sluggish",
  keepWhen: "Interactive game menu button, modal, radial slice, or focus highlight uses sluggish SaaS transition durations (>= 250ms, e.g. 300ms, 400ms, 500ms, 0.3s, 0.5s)",
  dropWhen: "Longer duration is exclusively for ambient background fade, loading screen crossfade, or delayed-damage drain bar rather than interactive menu input",
  extensions: STYLE_EXTENSIONS,
  scan(file) {
    const findings = [];
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        if (!INTERACTIVE_MENU_SELECTOR_RE.test(block.selector)) continue;
        if (SLOW_TRANSITION_EXCLUDE_RE.test(block.selector)) continue;
        const durRe = /(?:transition(?:-duration)?|animation(?:-duration)?)\s*:[^;]*?\b(\d+(?:\.\d+)?)(ms|s)\b/gi;
        let m;
        while ((m = durRe.exec(block.body)) !== null) {
          const val = Number(m[1]);
          const unit = (m[2] ?? "ms").toLowerCase();
          const ms = unit === "s" ? val * 1e3 : val;
          if (ms >= 250) {
            findings.push(
              makeFinding(
                this,
                file,
                block.startOffset,
                `Interactive selector "${block.selector}" uses ${val}${unit} transition; keep game UI response <= 150ms for crisp feel.`
              )
            );
            break;
          }
        }
      }
    }
    return findings;
  }
};
var HUD_ANIM_CONTEXT_RE = /(?:bar|fill|health|hp|stamina|mana|xp|hud|shake|marker|toast|banner|wheel|slider|dialog|menu|slot|meter|gauge|progress)/i;
var LAYOUT_PROP_RE = /\b(width|height|top|left|right|bottom|margin(?:-(?:top|left|right|bottom))?|padding(?:-(?:top|left|right|bottom))?|all)\b/i;
var nonCompositedHudAnimationRule = {
  id: "non-composited-hud-animation",
  severity: "error",
  guideId: "compositor-only-hit-feedback-and-shake",
  title: "HUD bar or animation transitions layout-triggering properties",
  keepWhen: "HUD bar, damage shake, or animated HUD element animates layout-triggering CSS properties (width, height, top, left, right, bottom, margin, padding) via transition or @keyframes",
  dropWhen: "Animation uses compositor-only properties (transform: scaleX/translate3d, opacity, clip-path) instead of layout geometry",
  extensions: STYLE_EXTENSIONS,
  scan(file) {
    const findings = [];
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector) continue;
        if (block.selector.startsWith("@keyframes")) {
          if (LAYOUT_PROP_RE.test(block.body)) {
            const prop = LAYOUT_PROP_RE.exec(block.body)?.[1] ?? "layout";
            findings.push(
              makeFinding(
                this,
                file,
                block.startOffset,
                `${block.selector} animates layout property "${prop}"; use transform/opacity for 60fps compositor-only animation.`
              )
            );
          }
          continue;
        }
        if (block.selector.startsWith("@")) continue;
        if (!HUD_ANIM_CONTEXT_RE.test(block.selector)) continue;
        const transRe = /transition(?:-property)?\s*:\s*([^;]+);/gi;
        let m;
        while ((m = transRe.exec(block.body)) !== null) {
          const decl = m[1] ?? "";
          if (/^\s*none\s*$/i.test(decl)) continue;
          const propMatch = LAYOUT_PROP_RE.exec(decl);
          if (propMatch) {
            findings.push(
              makeFinding(
                this,
                file,
                block.startOffset,
                `HUD selector "${block.selector}" transitions layout property "${propMatch[1]}"; animate transform: scaleX()/translate3d() instead.`
              )
            );
            break;
          }
        }
      }
    }
    return findings;
  }
};

// src/legacy-scan/rules/input-a11y-rules.ts
var MARKUP_AND_SCRIPT_EXTENSIONS = [
  ".html",
  ".svelte",
  ".vue",
  ".ts",
  ".js",
  ".tsx",
  ".jsx"
];
var DYNAMIC_GLYPH_INDICATORS_RE = /\b(?:getInputGlyph|resolveGlyph|glyphMap|inputGlyphs|inputDevice|activeDevice|inputMode|data-input-mode|gamepadConnected)\b/i;
var HARDCODED_PROMPT_RE = /(?:Press\s+(?:\[?\s*(?:E|F|Q|R|T|G|X|Z|C|V|Space|Spacebar|Enter|Return|Esc|Escape|Tab|Shift|Ctrl|Alt|WASD)\s*\]?)\s+to\b|Use\s+WASD\s+to\b|Click\s+(?:anywhere\s+|here\s+)?to\s+(?:continue|start|play|shoot|attack|interact|advance|skip))/gi;
var hardcodedKeyboardPromptRule = {
  id: "hardcoded-keyboard-prompt-strings",
  severity: "warn",
  guideId: "dynamic-input-glyph-swapping",
  title: "Hardcoded keyboard/mouse prompt string ignores gamepad/touch",
  keepWhen: "UI prompt string hardcodes keyboard-only instructions like 'Press E to interact', 'Press Space to jump', 'Click to continue', or 'WASD to move' without input-device glyph resolution",
  dropWhen: "String is inside a keyboard-specific rebinding table, unit test fixture, or resolved via an input-glyph formatter / <kbd> token map",
  extensions: MARKUP_AND_SCRIPT_EXTENSIONS,
  scan(file) {
    if (DYNAMIC_GLYPH_INDICATORS_RE.test(file.content)) {
      return [];
    }
    const masked = file.ext === ".html" || file.ext === ".svelte" || file.ext === ".vue" ? maskHtmlComments(file.content) : maskComments(file.content);
    const findings = [];
    let m;
    HARDCODED_PROMPT_RE.lastIndex = 0;
    while ((m = HARDCODED_PROMPT_RE.exec(masked)) !== null) {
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
  }
};
var INTERACTIVE_FOCUS_SELECTOR_RE = /(?:^|[\s,>+~:])(?:button|a|input|select|textarea|summary)(?=$|[\s,.:#\[>+~])|\[(?:tabindex|role\s*=\s*["']?(?:button|link|menuitem|option|tab|gridcell|slider|switch|checkbox|radio|combobox|listbox|textbox)["']?)\b|[.#](?:stage|menu|dialog)(?:[-_][a-z0-9_-]+)?(?=$|[\s,.:#\[>+~])|(?:^|[\s,>+~.#])(?:[a-z0-9_-]*[-_])?(?:btn|button|stage|menu|dialog|slot|tab|option|choice|control|trigger|focusable)(?=$|[\s,.:#\[>+~])|:(?:focus|focus-within)\b/i;
var missingFocusVisibleGameMenuRule = {
  id: "missing-focus-visible-game-menu",
  severity: "error",
  guideId: "gamepad-spatial-focus-navigation",
  title: "Menu removes focus outline without :focus-visible replacement",
  keepWhen: "Interactive game menu control or focusable stage/dialog (button, a, input, select, [role='button'], [tabindex], .stage, .menu, .dialog) suppresses focus indicators (outline: none or outline: 0) without :focus-visible styling",
  dropWhen: "outline: none is paired with :focus-visible styling (ring, border, box-shadow, transform, or outline) or applied to non-interactive visual graphics",
  extensions: [".css", ".scss", ".html", ".svelte", ".vue"],
  scan(file) {
    const hasFocusVisibleStyle = /:focus-visible\s*(?:,|\{)[^}]*(?:outline\s*:\s*(?!none|0)|box-shadow|border|ring|transform)/is.test(
      file.content
    ) || /\[data-gamepad-focus/i.test(file.content);
    if (hasFocusVisibleStyle) {
      return [];
    }
    const findings = [];
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        const isInteractiveTarget = INTERACTIVE_FOCUS_SELECTOR_RE.test(block.selector) || /cursor\s*:\s*pointer\b/i.test(block.body);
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
  }
};
var colorOnlyStatusIndicatorRule = {
  id: "color-only-status-indicator",
  severity: "warn",
  guideId: "colorblind-safe-status-encoding",
  title: "Status or minimap indicator relies on color alone",
  keepWhen: "Status indicator, minimap blip, rarity tier, or health/ally/enemy badge encodes state strictly via color class/style without secondary shape, icon, pattern, or text label",
  dropWhen: "Indicator pairs color with an SVG shape/icon, symbol, pattern, aria-label/visible text, or distinct geometry",
  extensions: MARKUP_AND_SCRIPT_EXTENSIONS,
  scan(file) {
    const findings = [];
    const maskedHtml = maskHtmlComments(file.content);
    const dotRe = /<(span|div|i)\b([^>]*\bclass=["'][^"']*\b(?:status-dot|blip|rarity-dot|team-dot|health-dot|status-indicator)\b[^"']*["'][^>]*)>([\s\S]*?)<\/\1>/gi;
    let m;
    while ((m = dotRe.exec(maskedHtml)) !== null) {
      const attrs = m[2] ?? "";
      const inner = (m[3] ?? "").trim();
      const hasShapeOrIcon = /<(?:svg|img|path|polygon)\b/i.test(inner) || inner.length > 0 || /\bdata-shape=/i.test(attrs) || /\bshape-/i.test(attrs);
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
    for (const span of extractScriptSpans(file)) {
      const masked = maskComments(span.content);
      const hasStatusColorSwitch = /fillStyle\s*=\s*[^;\n]*(?:enemy|ally|hostile|friendly|objective|danger|critical)/i.test(
        masked
      );
      if (!hasStatusColorSwitch) continue;
      const drawsCircle = /\.arc\s*\(/.test(masked);
      const drawsOtherShape = /\.moveTo\s*\(/.test(masked) || /\.fillRect\s*\(/.test(masked) || /\.strokeRect\s*\(/.test(masked) || /\.fillText\s*\(/.test(masked) || /drawShape|drawTriangle|drawDiamond|drawCross|drawMarkerShape/i.test(masked);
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
  }
};
var untrappedPauseModalRule = {
  id: "untrapped-pause-modal",
  severity: "error",
  guideId: "pause-menu-state-and-focus-trap",
  title: "Pause menu or modal dialog lacks aria-modal and focus trap",
  keepWhen: 'Non-<dialog> pause menu or modal dialog (role="dialog" / .pause-menu / #pause-modal) lacks aria-modal="true", focus trapping / inert background, or Escape/Start close handler',
  dropWhen: 'Uses native <dialog> element (with .showModal() / browser top-layer) or explicitly manages aria-modal="true" + inert/focus-trap + focus restoration on close',
  extensions: MARKUP_AND_SCRIPT_EXTENSIONS,
  scan(file) {
    const masked = maskHtmlComments(file.content);
    const dialogOrPauseRe = /<([a-z0-9-]+)\b([^>]*(?:\brole=["']dialog["']|\b(?:class|id)=["'][^"']*(?:pause-menu|pause-modal|pause-overlay|pauseMenu|pauseModal)[^"']*["'])[^>]*)>/gi;
    const hasShowModal = /\.showModal\s*\(/.test(file.content);
    const hasTrapOrInert = /\binert\b/.test(file.content) || /trapFocus|focusTrap|wrapFocus/i.test(file.content) || /["']Tab["']/.test(file.content) && /\.focus\s*\(/.test(file.content);
    let m;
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
          )
        ];
      }
    }
    return [];
  }
};

// src/legacy-scan/rules/script-perf-rules.ts
var SCRIPT_EXTENSIONS = [
  ".ts",
  ".js",
  ".tsx",
  ".jsx",
  ".mjs",
  ".html",
  ".svelte",
  ".vue"
];
var LAYOUT_READ_RE = /(?:\.getBoundingClientRect\s*\(|\.(?:offset|client|scroll)(?:Width|Height|Top|Left)\b|\bgetComputedStyle\s*\()/g;
var DOM_WRITE_RE = /(?:\.style\.[a-zA-Z]+\s*=|\.style\.setProperty\s*\(|\.textContent\s*=|\.innerHTML\s*=|\.classList\.(?:add|remove|toggle)\s*\(|\.setAttribute\s*\()/g;
function hasInterleavedOrLoopedThrash(body) {
  LAYOUT_READ_RE.lastIndex = 0;
  DOM_WRITE_RE.lastIndex = 0;
  let firstWriteIndex = Infinity;
  const writeMatch = DOM_WRITE_RE.exec(body);
  if (writeMatch) {
    firstWriteIndex = writeMatch.index;
  }
  let readMatch;
  LAYOUT_READ_RE.lastIndex = 0;
  while ((readMatch = LAYOUT_READ_RE.exec(body)) !== null) {
    if (readMatch.index > firstWriteIndex) {
      return readMatch.index;
    }
  }
  const loopRe = /\b(?:for|while)\s*\([^)]*\)\s*\{|\.forEach\s*\([^)]*=>\s*\{/g;
  let loopMatch;
  while ((loopMatch = loopRe.exec(body)) !== null) {
    const braceIdx = body.indexOf("{", loopMatch.index);
    if (braceIdx === -1) continue;
    const loopBody = extractBraceBlock(body, braceIdx);
    LAYOUT_READ_RE.lastIndex = 0;
    DOM_WRITE_RE.lastIndex = 0;
    const lr = LAYOUT_READ_RE.exec(loopBody);
    const dw = DOM_WRITE_RE.exec(loopBody);
    if (lr && dw) {
      return braceIdx + lr.index;
    }
  }
  return null;
}
var rafDomLayoutThrashRule = {
  id: "raf-dom-layout-thrash",
  severity: "error",
  guideId: "sixty-fps-dom-hud-updates",
  title: "requestAnimationFrame loop interleaves DOM writes and layout reads",
  keepWhen: "Inside requestAnimationFrame / tick / frame loop callback, code reads synchronous DOM layout metrics (getBoundingClientRect, offsetWidth/Height/Top/Left, clientWidth/Height, scrollWidth/Height) after or interleaved with DOM style/content writes",
  dropWhen: "All DOM reads are batched before writes, or values are cached outside the animation loop / resize observer",
  extensions: SCRIPT_EXTENSIONS,
  scan(file) {
    const findings = [];
    for (const span of extractScriptSpans(file)) {
      const masked = maskComments(span.content);
      const inlineRafRe = /\brequestAnimationFrame\s*\(\s*(?:\([^)]*\)|[a-zA-Z_$][a-zA-Z0-9_$]*)\s*=>\s*\{|\brequestAnimationFrame\s*\(\s*function(?:\s+[a-zA-Z_$][a-zA-Z0-9_$]*)?\s*\([^)]*\)\s*\{/g;
      let m;
      while ((m = inlineRafRe.exec(masked)) !== null) {
        const braceIdx = masked.indexOf("{", m.index);
        if (braceIdx === -1) continue;
        const body = extractBraceBlock(masked, braceIdx);
        const thrashOffset = hasInterleavedOrLoopedThrash(body);
        if (thrashOffset !== null) {
          findings.push(
            makeFinding(
              this,
              file,
              span.baseOffset + braceIdx + thrashOffset,
              "Synchronous DOM layout read inside requestAnimationFrame after/interleaved with DOM writes causes forced reflow."
            )
          );
        }
      }
      const namedRafRe = /\brequestAnimationFrame\s*\(\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\)/g;
      const checkedNames = /* @__PURE__ */ new Set();
      while ((m = namedRafRe.exec(masked)) !== null) {
        const fnName = m[1];
        if (!fnName || checkedNames.has(fnName)) continue;
        checkedNames.add(fnName);
        const fnDeclRe = new RegExp(
          `(?:function\\s+${fnName}\\s*\\([^)]*\\)\\s*\\{|\\b(?:const|let)\\s+${fnName}\\s*=\\s*(?:\\([^)]*\\)|[a-zA-Z_$][a-zA-Z0-9_$]*)\\s*=>\\s*\\{)`
        );
        const fnMatch = fnDeclRe.exec(masked);
        if (!fnMatch) continue;
        const braceIdx = masked.indexOf("{", fnMatch.index);
        if (braceIdx === -1) continue;
        const body = extractBraceBlock(masked, braceIdx);
        const thrashOffset = hasInterleavedOrLoopedThrash(body);
        if (thrashOffset !== null) {
          findings.push(
            makeFinding(
              this,
              file,
              span.baseOffset + braceIdx + thrashOffset,
              `Animation loop "${fnName}" forces synchronous layout reflow by reading DOM geometry after/interleaved with DOM writes.`
            )
          );
        }
      }
    }
    return findings;
  }
};
var TEST_FILE_RE = /\.(?:spec|test|e2e)\.[^./]+$/i;
var OFFSCREEN_CANVAS_CREATE_RE = /\bdocument\.createElement\s*\(\s*["']canvas["']\s*\)|\bnew\s+OffscreenCanvas\b/;
var DOM_SIZE_MEASUREMENT_RE = /\b(?:clientWidth|clientHeight|offsetWidth|offsetHeight|innerWidth|innerHeight)\b|\bgetBoundingClientRect\s*\(/;
var unscaledCanvasHidpiRule = {
  id: "unscaled-canvas-hidpi",
  severity: "warn",
  guideId: "hidpi-canvas-hud-rendering",
  title: "Canvas backing buffer sized without devicePixelRatio scaling",
  keepWhen: "On-screen 2D or WebGL HUD/game canvas sizes backing buffer from clientWidth/offsetWidth/innerWidth or fixed DOM element dimensions without multiplying by window.devicePixelRatio",
  dropWhen: "Offscreen/headless canvas (2D textures, sprite atlases, image exports, XR surfaces without DOM layout sizing), test files, or sizing already multiplies by devicePixelRatio",
  extensions: SCRIPT_EXTENSIONS,
  scan(file) {
    if (TEST_FILE_RE.test(file.relPath)) {
      return [];
    }
    const findings = [];
    for (const span of extractScriptSpans(file)) {
      const masked = maskComments(span.content);
      const hasCanvasContext = /\.getContext\s*\(\s*["'](?:2d|webgl|webgl2)["']\s*\)/.test(masked) || /\bcanvas\.(?:width|height)\s*=/.test(masked);
      if (!hasCanvasContext) continue;
      if (/devicePixelRatio|\bdpr\b/i.test(masked)) continue;
      if (OFFSCREEN_CANVAS_CREATE_RE.test(masked) && !DOM_SIZE_MEASUREMENT_RE.test(masked)) {
        continue;
      }
      const sizeAssignRe = /[a-zA-Z0-9_$]+\.(?:width|height)\s*=\s*([^;\n]+)/g;
      let m;
      while ((m = sizeAssignRe.exec(masked)) !== null) {
        const linePrefix = masked.slice(
          Math.max(0, m.index - 40),
          m.index + m[0].length
        );
        if (/canvas|ctx|el|hud|minimap|radar|buffer/i.test(linePrefix)) {
          findings.push(
            makeFinding(
              this,
              file,
              span.baseOffset + m.index,
              "Canvas backing store width/height is assigned without window.devicePixelRatio scaling, causing blurry Retina/4K HUD rendering."
            )
          );
          break;
        }
      }
    }
    return findings;
  }
};
var THROTTLE_INDICATORS_RE = /\b(?:requestAnimationFrame|rafId|ResizeObserver|debounce|throttle|setTimeout|scheduled|pendingFrame)\b/i;
var unthrottledWheelOrResizeHudRule = {
  id: "unthrottled-wheel-or-resize-hud",
  severity: "warn",
  guideId: "resolution-independent-hud-scaling",
  title: "Unthrottled window resize or wheel listener updates HUD directly",
  keepWhen: "Global window resize or wheel listener updates HUD layout/canvas directly on every raw event without requestAnimationFrame scheduling, ResizeObserver, or debounce/throttle",
  dropWhen: "Listener coalesces updates via requestAnimationFrame, ResizeObserver, debounce, or throttle",
  extensions: SCRIPT_EXTENSIONS,
  scan(file) {
    const findings = [];
    for (const span of extractScriptSpans(file)) {
      const masked = maskComments(span.content);
      const listenerRe = /(?:window\.)?addEventListener\s*\(\s*["'](resize|wheel)["']\s*,\s*([^,)]+)/g;
      let m;
      while ((m = listenerRe.exec(masked)) !== null) {
        const eventName = m[1] ?? "resize";
        const argChunk = m[2] ?? "";
        let body = "";
        if (argChunk.includes("{") || masked.slice(m.index, m.index + 160).includes("=>")) {
          const braceIdx = masked.indexOf("{", m.index);
          if (braceIdx !== -1 && braceIdx < m.index + 180) {
            body = extractBraceBlock(masked, braceIdx);
          }
        } else {
          const fnName = argChunk.trim();
          if (/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(fnName)) {
            if (THROTTLE_INDICATORS_RE.test(fnName)) continue;
            const fnDeclRe = new RegExp(
              `(?:function\\s+${fnName}\\s*\\([^)]*\\)\\s*\\{|\\b(?:const|let)\\s+${fnName}\\s*=\\s*(?:\\([^)]*\\)|[a-zA-Z_$][a-zA-Z0-9_$]*)\\s*=>\\s*\\{)`
            );
            const fnMatch = fnDeclRe.exec(masked);
            if (fnMatch) {
              const braceIdx = masked.indexOf("{", fnMatch.index);
              if (braceIdx !== -1) {
                body = extractBraceBlock(masked, braceIdx);
              }
            }
          }
        }
        if (!body) continue;
        if (THROTTLE_INDICATORS_RE.test(body)) continue;
        const mutatesHud = /\.style\.|\.width\s*=|\.height\s*=|getBoundingClientRect|innerWidth|innerHeight|scale|zoom|update|layout|resize/i.test(
          body
        );
        if (mutatesHud) {
          findings.push(
            makeFinding(
              this,
              file,
              span.baseOffset + m.index,
              `Raw "${eventName}" listener updates HUD/canvas synchronously without requestAnimationFrame, ResizeObserver, or debounce/throttle.`
            )
          );
        }
      }
    }
    return findings;
  }
};

// src/legacy-scan/rules/index.ts
var LEGACY_RULES = [
  missingTabularNumsRule,
  hudOverlayBlocksPointerEventsRule,
  rafDomLayoutThrashRule,
  missingTouchActionNoneRule,
  legacy100vhRule,
  unscaledCanvasHidpiRule,
  hardcodedKeyboardPromptRule,
  missingReducedMotionGuardRule,
  missingSafeAreaInsetsRule,
  missingFocusVisibleGameMenuRule,
  slowSaasMenuTransitionsRule,
  nonCompositedHudAnimationRule,
  colorOnlyStatusIndicatorRule,
  untrappedPauseModalRule,
  unthrottledWheelOrResizeHudRule
];

// src/legacy-scan/scanner.ts
var DEFAULT_IGNORE_DIRS = /* @__PURE__ */ new Set([
  "node_modules",
  ".git",
  "dist",
  ".svelte-kit",
  ".next",
  "coverage",
  "skills"
]);
var SCANNABLE_EXTENSIONS = new Set(
  LEGACY_RULES.flatMap((rule) => rule.extensions)
);
var MAX_FILE_BYTES = 2 * 1024 * 1024;
function toPosixPath(p) {
  return p.replaceAll("\\", "/");
}
function collectFiles(rootPath, ignoreDirs) {
  const resolvedRoot = resolve(rootPath);
  if (!existsSync(resolvedRoot)) {
    throw new Error(`Scan target does not exist: ${resolvedRoot}`);
  }
  const rootStat = statSync(resolvedRoot);
  const filePaths = [];
  if (rootStat.isFile()) {
    filePaths.push(resolvedRoot);
  } else if (rootStat.isDirectory()) {
    const walk = (dir) => {
      const entries = readdirSync(dir, { withFileTypes: true }).sort(
        (a, b) => a.name.localeCompare(b.name)
      );
      for (const entry of entries) {
        if (entry.isDirectory()) {
          if (ignoreDirs.has(entry.name)) continue;
          walk(resolve(dir, entry.name));
        } else if (entry.isFile()) {
          const full = resolve(dir, entry.name);
          const ext = extname(entry.name).toLowerCase();
          if (SCANNABLE_EXTENSIONS.has(ext)) {
            filePaths.push(full);
          }
        }
      }
    };
    walk(resolvedRoot);
  }
  const scanFiles = [];
  for (const filePath of filePaths) {
    const stat = statSync(filePath);
    if (stat.size > MAX_FILE_BYTES) continue;
    const ext = extname(filePath).toLowerCase();
    if (!SCANNABLE_EXTENSIONS.has(ext)) continue;
    const content = readFileSync(filePath, "utf8");
    const relPath = rootStat.isFile() ? toPosixPath(relative(resolve(resolvedRoot, ".."), filePath)) : toPosixPath(relative(resolvedRoot, filePath));
    scanFiles.push({
      path: filePath,
      relPath: relPath || filePath,
      ext,
      content,
      lines: content.split(/\r?\n/)
    });
  }
  return scanFiles;
}
function scanFileWithRules(file, rules = LEGACY_RULES) {
  const findings = [];
  for (const rule of rules) {
    if (!rule.extensions.includes(file.ext)) continue;
    findings.push(...rule.scan(file));
  }
  return findings;
}
function runLegacyScan(targetPath, options = {}) {
  const resolvedTarget = resolve(targetPath);
  const ignoreDirs = new Set(DEFAULT_IGNORE_DIRS);
  if (options.ignoreDirs) {
    for (const dir of options.ignoreDirs) {
      ignoreDirs.add(dir);
    }
  }
  const selectedRules = options.rules && options.rules.length > 0 ? LEGACY_RULES.filter((r) => options.rules?.includes(r.id)) : LEGACY_RULES;
  const files = collectFiles(resolvedTarget, ignoreDirs);
  const findings = [];
  for (const file of files) {
    findings.push(...scanFileWithRules(file, selectedRules));
  }
  findings.sort((a, b) => {
    const fileCmp = a.file.localeCompare(b.file);
    if (fileCmp !== 0) return fileCmp;
    if (a.line !== b.line) return a.line - b.line;
    if (a.column !== b.column) return a.column - b.column;
    return a.ruleId.localeCompare(b.ruleId);
  });
  let error = 0;
  let warn = 0;
  let info = 0;
  for (const f of findings) {
    if (f.severity === "error") error++;
    else if (f.severity === "warn") warn++;
    else info++;
  }
  return {
    targetPath: resolvedTarget,
    filesScanned: files.length,
    findings,
    summary: {
      error,
      warn,
      info,
      total: findings.length
    }
  };
}

// src/cli/commands.ts
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync as existsSync3,
  mkdirSync,
  readFileSync as readFileSync4,
  rmSync,
  writeFileSync as writeFileSync3
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve as resolve4 } from "node:path";
import { fileURLToPath } from "node:url";

// src/core/mguirc.ts
import { existsSync as existsSync2, readFileSync as readFileSync2, writeFileSync } from "node:fs";
import { resolve as resolve2 } from "node:path";
var RUNTIME_TARGETS = [
  "web-dom",
  "web-canvas",
  "engine-agnostic"
];
var INPUT_DEVICES = [
  "mouse-keyboard",
  "gamepad",
  "touch"
];
var VIEWPORT_PROFILES = [
  "desktop",
  "handheld",
  "mobile",
  "tv-10ft"
];
var A11Y_BASELINES = [
  "xag-standard",
  "xag-strict"
];
var DEFAULT_MGUIRC = {
  runtime: "web-dom",
  inputs: ["mouse-keyboard", "gamepad", "touch"],
  viewports: ["desktop", "handheld", "mobile", "tv-10ft"],
  a11yBaseline: "xag-standard"
};
function validateMguiRc(raw) {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error(".mguirc must be a JSON object");
  }
  const obj = raw;
  if (typeof obj.runtime !== "string" || !RUNTIME_TARGETS.includes(obj.runtime)) {
    throw new Error(
      `Invalid .mguirc.runtime: expected one of ${RUNTIME_TARGETS.join(", ")}`
    );
  }
  if (!Array.isArray(obj.inputs) || obj.inputs.length === 0 || obj.inputs.some((v) => !INPUT_DEVICES.includes(v))) {
    throw new Error(
      `Invalid .mguirc.inputs: expected non-empty array of ${INPUT_DEVICES.join(", ")}`
    );
  }
  if (!Array.isArray(obj.viewports) || obj.viewports.length === 0 || obj.viewports.some((v) => !VIEWPORT_PROFILES.includes(v))) {
    throw new Error(
      `Invalid .mguirc.viewports: expected non-empty array of ${VIEWPORT_PROFILES.join(", ")}`
    );
  }
  if (typeof obj.a11yBaseline !== "string" || !A11Y_BASELINES.includes(obj.a11yBaseline)) {
    throw new Error(
      `Invalid .mguirc.a11yBaseline: expected one of ${A11Y_BASELINES.join(", ")}`
    );
  }
  return {
    runtime: obj.runtime,
    inputs: [...new Set(obj.inputs)],
    viewports: [...new Set(obj.viewports)],
    a11yBaseline: obj.a11yBaseline
  };
}
function findMguiRc(startDir = process.cwd()) {
  let current = resolve2(startDir);
  while (true) {
    const candidate = resolve2(current, ".mguirc");
    if (existsSync2(candidate)) {
      return candidate;
    }
    const parent = resolve2(current, "..");
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}
function loadMguiRc(startDir = process.cwd()) {
  const found = findMguiRc(startDir);
  if (!found) {
    return { config: { ...DEFAULT_MGUIRC }, path: null };
  }
  const parsed = JSON.parse(readFileSync2(found, "utf8"));
  return { config: validateMguiRc(parsed), path: found };
}
function saveMguiRc(config, targetDir = process.cwd()) {
  const validated = validateMguiRc(config);
  const outPath = resolve2(targetDir, ".mguirc");
  writeFileSync(outPath, `${JSON.stringify(validated, null, 2)}
`, "utf8");
  return outPath;
}

// src/core/types.ts
var GUIDE_CATEGORIES = [
  "hud",
  "input-navigation",
  "layout-scaling",
  "menus-flows",
  "motion-juice",
  "accessibility"
];

// src/rag/index-io.ts
import { readFileSync as readFileSync3, writeFileSync as writeFileSync2 } from "node:fs";
import { resolve as resolve3 } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
var CHUNKS_GZ_FILE = "guide-chunks.json.gz";
var EMBEDDINGS_I8_FILE = "guide-chunks.i8";
var SCALES_F32_FILE = "guide-chunks.scale.f32";
var indexCache = /* @__PURE__ */ new Map();
function loadRagIndex(skillsDir) {
  const resolved = resolve3(skillsDir);
  const cached = indexCache.get(resolved);
  if (cached) return cached;
  const gzBuf = readFileSync3(resolve3(resolved, CHUNKS_GZ_FILE));
  const meta = JSON.parse(gunzipSync(gzBuf).toString("utf8"));
  const i8Buf = readFileSync3(resolve3(resolved, EMBEDDINGS_I8_FILE));
  const embeddings = new Int8Array(
    i8Buf.buffer,
    i8Buf.byteOffset,
    i8Buf.byteLength
  );
  const f32Buf = readFileSync3(resolve3(resolved, SCALES_F32_FILE));
  const scalesCopy = new Uint8Array(f32Buf.byteLength);
  scalesCopy.set(f32Buf);
  const scales = new Float32Array(scalesCopy.buffer);
  if (scales.length !== meta.chunks.length) {
    throw new Error(
      `Corrupt RAG index: scale length (${scales.length}) != chunk count (${meta.chunks.length})`
    );
  }
  if (embeddings.length !== meta.chunks.length * meta.dim) {
    throw new Error(
      `Corrupt RAG index: embedding length (${embeddings.length}) != chunks*dim (${meta.chunks.length * meta.dim})`
    );
  }
  const loaded = { meta, embeddings, scales };
  indexCache.set(resolved, loaded);
  return loaded;
}

// src/rag/tokenizer.ts
var STOPWORDS = /* @__PURE__ */ new Set([
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "from",
  "into",
  "your",
  "are",
  "was",
  "were",
  "will",
  "have",
  "has",
  "not",
  "but",
  "can",
  "use",
  "using",
  "when",
  "where",
  "what",
  "how",
  "all",
  "any",
  "per",
  "its",
  "only",
  "also",
  "than",
  "then",
  "them",
  "they",
  "their",
  "there",
  "these",
  "those",
  "should",
  "must",
  "may",
  "each",
  "both",
  "such",
  "more",
  "most",
  "over",
  "under"
]);
var GAME_UI_SYNONYMS = {
  health: ["hp", "damage", "bar", "meter", "hitpoints", "vital"],
  hp: ["health", "damage", "bar", "meter"],
  damage: ["health", "hp", "hit", "feedback", "delayed", "numbers"],
  bar: ["meter", "gauge", "progress", "health"],
  counter: ["tabular", "nums", "score", "ammo", "timer", "digits"],
  tabular: ["tabular-nums", "monospace", "counter", "digits", "jitter"],
  gamepad: ["controller", "joypad", "dpad", "stick", "focus", "glyph"],
  controller: ["gamepad", "dpad", "stick", "glyph", "focus"],
  dpad: ["gamepad", "controller", "spatial", "focus", "navigation"],
  focus: ["focus-visible", "navigation", "spatial", "trap", "gamepad", "ring"],
  grid: ["inventory", "spatial", "navigation", "slots"],
  inventory: ["grid", "tooltip", "comparison", "slots", "items"],
  pointer: ["passthrough", "pointer-events", "click", "mouse", "canvas"],
  passthrough: ["pointer-events", "pointer", "hud", "overlay", "none"],
  touch: ["mobile", "joystick", "virtual", "touch-action", "gesture"],
  mobile: ["touch", "handheld", "viewport", "safe-area", "dvh"],
  handheld: ["mobile", "typography", "ten-foot", "scaling", "viewport"],
  tv: ["10ft", "ten-foot", "overscan", "safe-area", "console"],
  "10ft": ["tv", "ten-foot", "overscan", "console", "typography"],
  overscan: ["safe-area", "safe", "zones", "inset", "tv"],
  safe: ["safe-area", "overscan", "notch", "inset", "zones"],
  canvas: ["hidpi", "dpr", "devicepixelratio", "webgl", "web-canvas"],
  hidpi: ["dpr", "devicepixelratio", "retina", "canvas", "crisp"],
  minimap: ["radar", "compass", "map", "layers", "hud"],
  radar: ["minimap", "compass", "offscreen", "markers"],
  wheel: ["radial", "pie", "wedge", "stick", "selection"],
  radial: ["wheel", "pie", "wedge", "menu"],
  pause: ["modal", "trap", "escape", "state", "freeze"],
  settings: ["revert", "timer", "options", "display", "confirm"],
  keybind: ["keymap", "remapper", "rebind", "conflict", "input"],
  remap: ["keybind", "remapper", "conflict", "binding"],
  dialogue: ["typewriter", "subtitle", "branching", "narrative", "text"],
  typewriter: ["dialogue", "character", "reveal", "skip"],
  subtitle: ["captions", "directional", "speaker", "dialogue", "xag"],
  captions: ["subtitles", "directional", "audio", "xag", "accessibility"],
  colorblind: ["accessibility", "xag", "status", "shape", "contrast", "icon"],
  contrast: ["accessibility", "xag", "high-contrast", "readability"],
  motion: ["reduced-motion", "prefers-reduced-motion", "animation", "shake"],
  shake: ["feedback", "hit", "compositor", "transform", "motion"],
  haptics: ["rumble", "vibration", "audio", "feedback", "gamepad"],
  timing: ["interruptible", "snappy", "150ms", "transition", "duration"],
  loading: ["non-blocking", "title", "async", "progress", "flow"]
};
function splitCamelCase(input) {
  return input.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}
function tokenize(text) {
  if (!text) return [];
  const expanded = splitCamelCase(text).toLowerCase();
  const rawMatches = expanded.match(/[a-z0-9]+(?:[-_/][a-z0-9]+)*/g);
  if (!rawMatches) return [];
  const tokens = [];
  for (const raw of rawMatches) {
    const clean = raw.replace(/^[-_/]+|[-_/]+$/g, "");
    if (clean.length < 2) continue;
    if (clean.includes("-") || clean.includes("_") || clean.includes("/")) {
      const normalizedCompound = clean.replace(/[_/]/g, "-");
      if (!STOPWORDS.has(normalizedCompound)) {
        tokens.push(normalizedCompound);
      }
      const parts = clean.split(/[-_/]+/);
      for (const part of parts) {
        if (part.length >= 2 && !STOPWORDS.has(part)) {
          tokens.push(part);
        }
      }
    } else if (!STOPWORDS.has(clean)) {
      tokens.push(clean);
    }
  }
  return tokens;
}
function expandDomainTokens(tokens) {
  const weights = /* @__PURE__ */ new Map();
  for (const token of tokens) {
    weights.set(token, (weights.get(token) ?? 0) + 1);
    if (Object.hasOwn(GAME_UI_SYNONYMS, token)) {
      const synonyms = GAME_UI_SYNONYMS[token];
      if (synonyms) {
        for (const syn of synonyms) {
          weights.set(syn, (weights.get(syn) ?? 0) + 0.45);
        }
      }
    }
  }
  return weights;
}
function extractCharTrigrams(token) {
  if (token.length < 3) return [];
  const padded = `^${token}$`;
  const grams = [];
  for (let i = 0; i <= padded.length - 3; i += 1) {
    grams.push(padded.slice(i, i + 3));
  }
  return grams;
}

// src/rag/embedder.ts
var EMBEDDING_DIM = 256;
function fnv1a32(input, seed = 2166136261) {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}
function addWeightedFeature(vec, feature, weight) {
  const h1 = fnv1a32(feature, 2166136261);
  const h2 = fnv1a32(feature, 2654435769);
  const idx1 = h1 % EMBEDDING_DIM;
  const sign1 = (h1 & 2147483648) === 0 ? 1 : -1;
  const idx2 = h2 % EMBEDDING_DIM;
  const sign2 = (h2 & 2147483648) === 0 ? 1 : -1;
  vec[idx1] = (vec[idx1] ?? 0) + sign1 * weight;
  vec[idx2] = (vec[idx2] ?? 0) + sign2 * weight * 0.7;
}
function embedText(input) {
  const vec = new Float32Array(EMBEDDING_DIM);
  const addSection = (raw, sectionBoost) => {
    if (!raw) return;
    const tokens = tokenize(raw);
    const expanded = expandDomainTokens(tokens);
    for (const [term, w] of expanded.entries()) {
      const scaled = Math.log1p(w) * sectionBoost;
      addWeightedFeature(vec, `u:${term}`, scaled);
      for (const tri of extractCharTrigrams(term)) {
        addWeightedFeature(vec, `c:${tri}`, scaled * 0.28);
      }
    }
    for (let i = 0; i < tokens.length - 1; i += 1) {
      const a = tokens[i];
      const b = tokens[i + 1];
      if (a && b) {
        addWeightedFeature(vec, `b:${a}_${b}`, sectionBoost * 0.65);
      }
    }
  };
  addSection(input.title, 2.4);
  addSection(input.heading, 1.8);
  addSection(input.description, 1.6);
  if (input.tags && input.tags.length > 0) {
    addSection(input.tags.join(" "), 2.1);
  }
  addSection(input.text, 1);
  let normSq = 0;
  for (let i = 0; i < EMBEDDING_DIM; i += 1) {
    const v = vec[i] ?? 0;
    normSq += v * v;
  }
  if (normSq > 0) {
    const invNorm = 1 / Math.sqrt(normSq);
    for (let i = 0; i < EMBEDDING_DIM; i += 1) {
      vec[i] = (vec[i] ?? 0) * invNorm;
    }
  }
  return vec;
}
function dotInt8(queryVec, matrix, chunkIdx, scale, dim = EMBEDDING_DIM) {
  const offset = chunkIdx * dim;
  let sum = 0;
  for (let i = 0; i < dim; i += 1) {
    sum += (queryVec[i] ?? 0) * (matrix[offset + i] ?? 0);
  }
  return sum * scale;
}

// src/rag/search.ts
function buildSnippet(text, queryTokens) {
  const compact = text.replace(/```[\s\S]*?```/g, " ").replace(/\s+/g, " ").trim();
  if (compact.length <= 200) return compact;
  const lower = compact.toLowerCase();
  let bestPos = 0;
  for (const token of queryTokens) {
    const idx = lower.indexOf(token);
    if (idx !== -1) {
      bestPos = Math.max(0, idx - 40);
      break;
    }
  }
  const slice = compact.slice(bestPos, bestPos + 200).trim();
  return `${bestPos > 0 ? "..." : ""}${slice}${bestPos + 200 < compact.length ? "..." : ""}`;
}
function searchIndex(loaded, query, options = {}) {
  const { meta, embeddings, scales } = loaded;
  const limit = options.limit ?? 8;
  const rrfK = options.rrfK ?? 60;
  const chunks = meta.chunks;
  if (chunks.length === 0) return [];
  const rawTokens = tokenize(query);
  const queryTermWeights = expandDomainTokens(rawTokens);
  const queryVec = embedText({ text: query });
  const { k1, b, avgDocLen, totalDocs, docFreq } = meta.bm25;
  const bm25Scores = new Float64Array(chunks.length);
  const vecScores = new Float64Array(chunks.length);
  const eligibleIndices = [];
  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    if (!chunk) continue;
    if (options.category && chunk.category !== options.category) continue;
    eligibleIndices.push(i);
    let bm25 = 0;
    const dl = Math.max(1, chunk.tokenCount);
    const normFactor = k1 * (1 - b + b * dl / Math.max(1, avgDocLen));
    for (const [term, qWeight] of queryTermWeights.entries()) {
      const tf = Object.hasOwn(chunk.tf, term) ? chunk.tf[term] ?? 0 : 0;
      if (tf <= 0) continue;
      const df = Object.hasOwn(docFreq, term) ? docFreq[term] ?? 0 : 0;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      bm25 += qWeight * idf * (tf * (k1 + 1) / (tf + normFactor));
    }
    bm25Scores[i] = bm25;
    vecScores[i] = dotInt8(queryVec, embeddings, i, scales[i] ?? 1, meta.dim);
  }
  const bm25Sorted = [...eligibleIndices].sort(
    (a, bIdx) => (bm25Scores[bIdx] ?? 0) - (bm25Scores[a] ?? 0)
  );
  const vecSorted = [...eligibleIndices].sort(
    (a, bIdx) => (vecScores[bIdx] ?? 0) - (vecScores[a] ?? 0)
  );
  const bm25Rank = /* @__PURE__ */ new Map();
  const vecRank = /* @__PURE__ */ new Map();
  for (let r = 0; r < bm25Sorted.length; r += 1) {
    const idx = bm25Sorted[r];
    if ((bm25Scores[idx] ?? 0) > 0) {
      bm25Rank.set(idx, r + 1);
    }
  }
  for (let r = 0; r < vecSorted.length; r += 1) {
    const idx = vecSorted[r];
    if ((vecScores[idx] ?? 0) > 0) {
      vecRank.set(idx, r + 1);
    }
  }
  const queryLower = query.toLowerCase();
  const guideBest = /* @__PURE__ */ new Map();
  for (const idx of eligibleIndices) {
    const chunk = chunks[idx];
    const bRank = bm25Rank.get(idx);
    const vRank = vecRank.get(idx);
    let rrf = 0;
    if (bRank !== void 0) rrf += 1 / (rrfK + bRank);
    if (vRank !== void 0) rrf += 1 / (rrfK + vRank);
    let boost = 0;
    if (chunk.guideId === queryLower || queryLower.includes(chunk.guideId)) {
      boost += 0.012;
    }
    if (rawTokens.some((t) => chunk.tags.includes(t))) {
      boost += 3e-3;
    }
    if (options.rc && chunk.targets.includes(options.rc.runtime)) {
      boost += 15e-4;
    }
    const totalScore = rrf + boost;
    if (totalScore <= 0) continue;
    const existing = guideBest.get(chunk.guideId);
    if (!existing || totalScore > existing.score) {
      guideBest.set(chunk.guideId, {
        score: totalScore,
        bm25Rank: bRank,
        vectorRank: vRank,
        chunkIdx: idx
      });
    }
  }
  const sortedGuides = [...guideBest.values()].sort((aEntry, bEntry) => bEntry.score - aEntry.score).slice(0, limit);
  return sortedGuides.map((entry) => {
    const chunk = chunks[entry.chunkIdx];
    return {
      guideId: chunk.guideId,
      title: chunk.title,
      category: chunk.category,
      description: chunk.description,
      targets: chunk.targets,
      tags: chunk.tags,
      xagRefs: chunk.xagRefs,
      score: Number(entry.score.toFixed(6)),
      bm25Rank: entry.bm25Rank,
      vectorRank: entry.vectorRank,
      matchedHeading: chunk.heading,
      snippet: buildSnippet(chunk.text, rawTokens)
    };
  });
}

// src/cli/commands.ts
var CLI_VERSION = "0.1.0";
var SPILL_THRESHOLD_BYTES = 9500;
function resolveSkillsDir(customDir) {
  if (customDir) return resolve4(customDir);
  const thisDir = dirname(fileURLToPath(import.meta.url));
  const direct = thisDir;
  if (existsSync3(join(direct, CHUNKS_GZ_FILE))) {
    return direct;
  }
  const fromSrc = resolve4(thisDir, "..", "..", "skills", "modern-game-ui-guidance");
  if (existsSync3(join(fromSrc, CHUNKS_GZ_FILE))) {
    return fromSrc;
  }
  const fromRoot = resolve4(process.cwd(), "skills", "modern-game-ui-guidance");
  if (existsSync3(join(fromRoot, CHUNKS_GZ_FILE))) {
    return fromRoot;
  }
  return fromSrc;
}
function formatHelp() {
  return `modern-game-ui-guidance v${CLI_VERSION}
Offline-first Game UI architecture guidance, hybrid RAG search, and legacy anti-pattern scanner.

Usage:
  modern-game-ui-guidance <command> [options]

Commands:
  search <query>           Hybrid BM25 + int8 vector search across all guides
    --category <cat>       Filter by category (${GUIDE_CATEGORIES.join("|")})
    --limit <n>            Max results (default: 8)
    --json                 Output JSON

  list                     List all available guides
    --category <cat>       Filter by category
    --json                 Output JSON

  retrieve <ids>           Retrieve full markdown for comma/space-separated guide IDs
                           (auto-spills to a temp file when output exceeds ${SPILL_THRESHOLD_BYTES} bytes)
    --no-spill             Always print full output to stdout
    --json                 Output JSON

  legacy-scan [path]       Scan source/HTML/CSS/JS/TS files for 15 Game UI anti-patterns
  audit [path]             Alias for legacy-scan
    --json                 Output structured JSON findings
    --fail-on-error        Exit with code 1 if any error-severity findings are reported

  init                     Create .mguirc in the current directory
    --runtime <val>        ${RUNTIME_TARGETS.join(" | ")}
    --inputs <list>        Comma-separated: ${INPUT_DEVICES.join(",")}
    --viewports <list>     Comma-separated: ${VIEWPORT_PROFILES.join(",")}
    --a11y <val>           ${A11Y_BASELINES.join(" | ")}
    --force                Overwrite existing .mguirc

  install                  Install skill bundle to agent skill directories
    --target <name>        claude | codex | cursor | gemini | agents | all (default: agents)
    --project              Install into project-local directory instead of home
    --dir <path>           Install into explicit directory
    --dry-run              Preview changes without writing

  uninstall                Remove installed skill bundle from target directories
  update                   Refresh installed skill bundles in place

Options:
  -h, --help               Show this help message
  -v, --version            Show version
`;
}
function parseFlagArgs(argv) {
  const positional = [];
  const flags = /* @__PURE__ */ new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--") {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        flags.set(arg.slice(2, eq), arg.slice(eq + 1));
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next !== void 0 && !next.startsWith("-") && key !== "json" && key !== "force" && key !== "project" && key !== "dry-run" && key !== "no-spill" && key !== "fail-on-error" && key !== "help" && key !== "version") {
          flags.set(key, next);
          i += 1;
        } else {
          flags.set(key, true);
        }
      }
    } else if (arg === "-h") {
      flags.set("help", true);
    } else if (arg === "-v") {
      flags.set("version", true);
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}
function parseCategoryFlag(raw) {
  if (typeof raw !== "string") return void 0;
  if (!GUIDE_CATEGORIES.includes(raw)) {
    throw new Error(
      `Invalid category "${raw}". Expected one of: ${GUIDE_CATEGORIES.join(", ")}`
    );
  }
  return raw;
}
var INSTALL_TARGETS = [
  "claude",
  "codex",
  "cursor",
  "gemini",
  "agents"
];
function resolveInstallDestinations(targetFlag, projectMode, customDir, cwd, homeDir) {
  if (customDir) {
    return [resolve4(cwd, customDir)];
  }
  const targets = targetFlag === "all" ? [...INSTALL_TARGETS] : [
    INSTALL_TARGETS.includes(targetFlag) ? targetFlag : (() => {
      throw new Error(
        `Invalid --target "${targetFlag}". Expected claude|codex|cursor|gemini|agents|all`
      );
    })()
  ];
  const base = projectMode ? cwd : homeDir;
  return targets.map((t) => join(base, `.${t}`, "skills", "modern-game-ui-guidance"));
}
async function runCli(argv, ctx = {}) {
  const cwd = resolve4(ctx.cwd ?? process.cwd());
  const home = resolve4(ctx.homeDir ?? homedir());
  const spillDir = resolve4(ctx.spillDir ?? tmpdir());
  const out = ctx.stdout ?? ((text) => process.stdout.write(text));
  const errOut = ctx.stderr ?? ((text) => process.stderr.write(text));
  if (argv.length === 0) {
    out(formatHelp());
    return 0;
  }
  const { positional, flags } = parseFlagArgs(argv);
  if (flags.get("help") && positional.length === 0) {
    out(formatHelp());
    return 0;
  }
  if (flags.get("version") && positional.length === 0) {
    out(`${CLI_VERSION}
`);
    return 0;
  }
  const cmd = positional[0];
  if (!cmd || flags.get("help")) {
    out(formatHelp());
    return 0;
  }
  if (flags.get("version")) {
    out(`${CLI_VERSION}
`);
    return 0;
  }
  try {
    switch (cmd) {
      case "search": {
        const query = positional.slice(1).join(" ").trim();
        if (!query) {
          errOut("Usage: modern-game-ui-guidance search <query>\n");
          return 1;
        }
        const category = parseCategoryFlag(flags.get("category"));
        const limitRaw = flags.get("limit");
        const limit = typeof limitRaw === "string" ? Math.max(1, Number.parseInt(limitRaw, 10) || 8) : 8;
        const jsonMode = flags.get("json") === true;
        const skillsDir = resolveSkillsDir(ctx.skillsDir);
        const index = loadRagIndex(skillsDir);
        const { config } = loadMguiRc(cwd);
        const t0 = performance.now();
        const hits = searchIndex(index, query, { limit, category, rc: config });
        const elapsedMs = Number((performance.now() - t0).toFixed(2));
        if (jsonMode) {
          out(`${JSON.stringify({ query, elapsedMs, hits }, null, 2)}
`);
          return 0;
        }
        if (hits.length === 0) {
          out(`No guides matched "${query}" (${elapsedMs}ms).
`);
          return 0;
        }
        const lines = [
          `Found ${hits.length} guide(s) for "${query}" in ${elapsedMs}ms:`,
          ""
        ];
        for (let i = 0; i < hits.length; i += 1) {
          const hit = hits[i];
          const xag = hit.xagRefs.length > 0 ? ` | ${hit.xagRefs.join(", ")}` : "";
          lines.push(
            `${i + 1}. [${hit.category}] ${hit.guideId} \u2014 ${hit.title} (score: ${hit.score.toFixed(4)}${xag})`
          );
          lines.push(`   Section: ${hit.matchedHeading}`);
          lines.push(`   ${hit.description}`);
        }
        lines.push("");
        lines.push(
          `Next: run \`modern-game-ui-guidance retrieve "${hits.slice(0, 3).map((h) => h.guideId).join(",")}"\``
        );
        out(`${lines.join("\n")}
`);
        return 0;
      }
      case "list": {
        const category = parseCategoryFlag(flags.get("category"));
        const jsonMode = flags.get("json") === true;
        const skillsDir = resolveSkillsDir(ctx.skillsDir);
        const index = loadRagIndex(skillsDir);
        const guides = index.meta.guides.filter(
          (g) => !category || g.category === category
        );
        if (jsonMode) {
          out(`${JSON.stringify({ count: guides.length, guides }, null, 2)}
`);
          return 0;
        }
        const byCategory = /* @__PURE__ */ new Map();
        for (const guide of guides) {
          const arr = byCategory.get(guide.category) ?? [];
          arr.push(guide);
          byCategory.set(guide.category, arr);
        }
        const lines = [`Modern Game UI Guides (${guides.length} total):`];
        for (const [cat, items] of byCategory.entries()) {
          lines.push("");
          lines.push(`## ${cat} (${items.length})`);
          for (const g of items) {
            const demoBadge = g.hasDemo ? " [demo]" : "";
            const kindBadge = g.kind === "discipline" ? " (discipline)" : "";
            lines.push(`- ${g.id}${kindBadge}${demoBadge}: ${g.title}`);
            lines.push(`  ${g.description}`);
          }
        }
        out(`${lines.join("\n")}
`);
        return 0;
      }
      case "retrieve": {
        const rawIds = positional.slice(1).flatMap((token) => token.split(",")).map((s) => s.trim()).filter((s) => s.length > 0);
        const uniqueIds = [...new Set(rawIds)];
        if (uniqueIds.length === 0) {
          errOut("Usage: modern-game-ui-guidance retrieve <id1,id2,...>\n");
          return 1;
        }
        const skillsDir = resolveSkillsDir(ctx.skillsDir);
        const index = loadRagIndex(skillsDir);
        const guideMap = new Map(index.meta.guides.map((g) => [g.id, g]));
        const retrieved = [];
        for (const id of uniqueIds) {
          const rec = guideMap.get(id);
          if (!rec) {
            errOut(
              `Unknown guide id "${id}". Run "modern-game-ui-guidance list" to see valid IDs.
`
            );
            return 1;
          }
          const guidePath = join(skillsDir, "guides", rec.category, rec.id, "guide.md");
          const content = readFileSync4(guidePath, "utf8");
          retrieved.push({ record: rec, content });
        }
        const jsonMode = flags.get("json") === true;
        const noSpill = flags.get("no-spill") === true;
        const payload = jsonMode ? `${JSON.stringify(
          retrieved.map((r) => ({
            id: r.record.id,
            category: r.record.category,
            title: r.record.title,
            hasDemo: r.record.hasDemo,
            content: r.content
          })),
          null,
          2
        )}
` : `${retrieved.map((r) => `<!-- guide: ${r.record.category}/${r.record.id} -->
${r.content.trim()}`).join("\n\n---\n\n")}
`;
        const byteLength = Buffer.byteLength(payload, "utf8");
        if (!noSpill && byteLength > SPILL_THRESHOLD_BYTES) {
          mkdirSync(spillDir, { recursive: true });
          const digest = createHash("sha256").update(uniqueIds.join(",")).digest("hex").slice(0, 10);
          const ext = jsonMode ? "json" : "md";
          const spillPath = join(spillDir, `mgui-retrieve-${digest}.${ext}`);
          writeFileSync3(spillPath, payload, "utf8");
          const summary = [
            `Retrieved ${retrieved.length} guide(s) (${byteLength} bytes > ${SPILL_THRESHOLD_BYTES} byte stdout limit).`,
            `Full content written to: ${spillPath}`,
            "",
            "Included guides:",
            ...retrieved.map(
              (r) => `- ${r.record.id} (${r.record.category}): ${r.record.title} [${Buffer.byteLength(r.content, "utf8")} bytes]`
            )
          ].join("\n");
          out(`${summary}
`);
          return 0;
        }
        out(payload);
        return 0;
      }
      case "legacy-scan":
      case "audit": {
        const targetArg = positional[1] ?? ".";
        const targetPath = resolve4(cwd, targetArg);
        if (!existsSync3(targetPath)) {
          errOut(`Target path does not exist: ${targetPath}
`);
          return 1;
        }
        const jsonMode = flags.get("json") === true;
        const failOnError = flags.get("fail-on-error") === true;
        const scanner = ctx.runLegacyScan;
        if (!scanner) {
          errOut("Legacy scanner is not wired into this CLI runtime.\n");
          return 1;
        }
        const result = await scanner(targetPath, { json: jsonMode });
        if (jsonMode) {
          out(`${JSON.stringify(result, null, 2)}
`);
        } else {
          const lines = [
            `Legacy Game UI Scan: ${result.targetPath}`,
            `Files scanned: ${result.filesScanned} | Findings: ${result.summary.total} (${result.summary.error} error, ${result.summary.warn} warn, ${result.summary.info} info)`
          ];
          for (const f of result.findings) {
            lines.push("");
            lines.push(
              `[${f.severity.toUpperCase()}] ${f.ruleId} -> guide:${f.guideId}`
            );
            lines.push(`  ${f.file}:${f.line}:${f.column} \u2014 ${f.message}`);
            lines.push(`  keepWhen: ${f.keepWhen}`);
            lines.push(`  dropWhen: ${f.dropWhen}`);
          }
          out(`${lines.join("\n")}
`);
        }
        if (failOnError && result.summary.error > 0) {
          return 1;
        }
        return 0;
      }
      case "init": {
        const rcPath = join(cwd, ".mguirc");
        const force = flags.get("force") === true;
        if (existsSync3(rcPath) && !force) {
          errOut(`.mguirc already exists at ${rcPath}. Pass --force to overwrite.
`);
          return 1;
        }
        const runtimeFlag = flags.get("runtime");
        const inputsFlag = flags.get("inputs");
        const viewportsFlag = flags.get("viewports");
        const a11yFlag = flags.get("a11y");
        const candidate = validateMguiRc({
          runtime: typeof runtimeFlag === "string" ? runtimeFlag : DEFAULT_MGUIRC.runtime,
          inputs: typeof inputsFlag === "string" ? inputsFlag.split(",").map((s) => s.trim()).filter(Boolean) : DEFAULT_MGUIRC.inputs,
          viewports: typeof viewportsFlag === "string" ? viewportsFlag.split(",").map((s) => s.trim()).filter(Boolean) : DEFAULT_MGUIRC.viewports,
          a11yBaseline: typeof a11yFlag === "string" ? a11yFlag : DEFAULT_MGUIRC.a11yBaseline
        });
        const written = saveMguiRc(candidate, cwd);
        out(`Wrote ${written}
${JSON.stringify(candidate, null, 2)}
`);
        return 0;
      }
      case "install": {
        const skillsDir = resolveSkillsDir(ctx.skillsDir);
        const targetFlag = typeof flags.get("target") === "string" ? flags.get("target") : "agents";
        const projectMode = flags.get("project") === true;
        const customDir = typeof flags.get("dir") === "string" ? flags.get("dir") : void 0;
        const dryRun = flags.get("dry-run") === true;
        const dests = resolveInstallDestinations(
          targetFlag,
          projectMode,
          customDir,
          cwd,
          home
        );
        for (const dest of dests) {
          if (!dryRun) {
            mkdirSync(dirname(dest), { recursive: true });
            cpSync(skillsDir, dest, { recursive: true, force: true });
          }
          out(`${dryRun ? "[dry-run] Would install" : "Installed"} -> ${dest}
`);
        }
        return 0;
      }
      case "uninstall": {
        const targetFlag = typeof flags.get("target") === "string" ? flags.get("target") : "agents";
        const projectMode = flags.get("project") === true;
        const customDir = typeof flags.get("dir") === "string" ? flags.get("dir") : void 0;
        const dryRun = flags.get("dry-run") === true;
        const dests = resolveInstallDestinations(
          targetFlag,
          projectMode,
          customDir,
          cwd,
          home
        );
        for (const dest of dests) {
          if (existsSync3(dest)) {
            if (!dryRun) {
              rmSync(dest, { recursive: true, force: true });
            }
            out(`${dryRun ? "[dry-run] Would remove" : "Removed"} ${dest}
`);
          } else {
            out(`Not installed at ${dest}
`);
          }
        }
        return 0;
      }
      case "update": {
        const skillsDir = resolveSkillsDir(ctx.skillsDir);
        const targetFlag = typeof flags.get("target") === "string" ? flags.get("target") : "all";
        const projectMode = flags.get("project") === true;
        const customDir = typeof flags.get("dir") === "string" ? flags.get("dir") : void 0;
        const dryRun = flags.get("dry-run") === true;
        const dests = resolveInstallDestinations(
          targetFlag,
          projectMode,
          customDir,
          cwd,
          home
        );
        let updated = 0;
        for (const dest of dests) {
          if (existsSync3(dest) || customDir) {
            if (!dryRun) {
              mkdirSync(dirname(dest), { recursive: true });
              cpSync(skillsDir, dest, { recursive: true, force: true });
            }
            out(`${dryRun ? "[dry-run] Would update" : "Updated"} ${dest} (v${CLI_VERSION})
`);
            updated += 1;
          }
        }
        if (updated === 0) {
          out("No existing skill installations found. Run `modern-game-ui-guidance install` first.\n");
        }
        return 0;
      }
      default:
        errOut(`Unknown command "${cmd}". Run --help for usage.
`);
        return 1;
    }
  } catch (err) {
    errOut(`Error: ${err instanceof Error ? err.message : String(err)}
`);
    return 1;
  }
}

// src/cli/modern-game-ui.ts
runCli(process.argv.slice(2), { runLegacyScan }).then((code) => {
  process.exitCode = code;
});
