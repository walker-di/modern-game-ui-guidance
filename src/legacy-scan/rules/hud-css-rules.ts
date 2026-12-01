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

const STYLE_EXTENSIONS = [".css", ".scss", ".html", ".svelte", ".vue"] as const;
const MARKUP_AND_STYLE_EXTENSIONS = [
  ".css",
  ".scss",
  ".html",
  ".svelte",
  ".vue",
  ".tsx",
  ".jsx",
] as const;

const COUNTER_WORDS_RE =
  /\b(?:score|ammo|timer|stopwatch|clock|combo|fps|ping|gold|coins|credits|counter|hp-val|hp-text|health-val|health-text|speedometer|speed-val|lap-time|countdown|damage-num|hud-num)\b/i;
const COUNTER_CONTAINER_EXCLUDE_RE =
  /(?:-bar|-track|-fill|-wrap|-wrapper|-container|-panel|-box|-card|-icon|-label|-title|-row|-bg)\b/i;
const HUD_OR_ROOT_CONTAINER_RE =
  /^(?:\.hud(?:-root|-overlay|-layer|-container|-shell|-panel)?|#hud(?:-root|-overlay|-layer|-container)?|\.game-hud|\.overlay-hud|\[data-hud[^\]]*\]|:root|:host|body|html)$/i;

function isCounterSelector(selector: string): boolean {
  const withoutAttrValues = selector.replace(/=\s*["'][^"']*["']/g, "");
  if (COUNTER_CONTAINER_EXCLUDE_RE.test(withoutAttrValues)) return false;
  if (
    /(?:\bsvg\b|:global\s*\(\s*svg\s*\)|(?:^|[\s>+~])h[1-6])\s*$/i.test(
      withoutAttrValues
    )
  ) {
    return false;
  }
  const normalized = withoutAttrValues.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return COUNTER_WORDS_RE.test(normalized);
}

function extractRootElementSelectors(file: ScanFile): Set<string> {
  const rootSelectors = new Set<string>();
  if (
    file.ext !== ".html" &&
    file.ext !== ".svelte" &&
    file.ext !== ".vue" &&
    file.ext !== ".tsx" &&
    file.ext !== ".jsx"
  ) {
    return rootSelectors;
  }
  const stripped = maskHtmlComments(file.content)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, "")
    .replace(/<!doctype[^>]*>/gi, "");

  const tagRe = /<([a-z][a-z0-9-]*)\b([^>]*)>/gi;
  let m: RegExpExecArray | null;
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

export const missingTabularNumsRule: LegacyRule = {
  id: "missing-tabular-nums-on-hud-counter",
  severity: "warn",
  guideId: "tabular-numeric-counters",
  title: "Dynamic HUD numeric counter missing tabular-nums",
  keepWhen:
    "Element represents a dynamic numeric HUD counter (score, ammo, timer, HP, combo, FPS, gold) updating during gameplay",
  dropWhen:
    "Static narrative paragraph, marketing copy, or already declares or inherits font-variant-numeric: tabular-nums / font-feature-settings: 'tnum'",
  extensions: MARKUP_AND_STYLE_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    const findings: LegacyFinding[] = [];
    const spans = extractStyleSpans(file);
    const rootElementSelectors = extractRootElementSelectors(file);
    const tabularSelectors = new Set<string>();
    let componentHasTabularRoot = false;
    const candidateBlocks: Array<{
      selector: string;
      startOffset: number;
      overridesTabularNormal: boolean;
    }> = [];

    for (const span of spans) {
      const blocks = parseCssBlocks(span);
      for (const block of blocks) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        const hasInheritableTabular =
          /font-variant-numeric\s*:[^;]*\btabular-nums\b/i.test(block.body) ||
          /font-feature-settings\s*:[^;]*["']tnum["']/i.test(block.body);
        const hasTabular =
          hasInheritableTabular ||
          /(?:font-family|font)\s*:[^;]*\bmonospace\b/i.test(block.body);
        const overridesTabularNormal =
          /font-variant-numeric\s*:[^;]*\b(?:normal|proportional-nums)\b/i.test(
            block.body
          );
        const parts = block.selector
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
        if (hasTabular && !overridesTabularNormal) {
          for (const p of parts) {
            tabularSelectors.add(p);
            if (
              hasInheritableTabular &&
              (HUD_OR_ROOT_CONTAINER_RE.test(p) || rootElementSelectors.has(p))
            ) {
              componentHasTabularRoot = true;
            }
          }
          continue;
        }
        if (!isCounterSelector(block.selector)) continue;
        candidateBlocks.push({
          selector: block.selector,
          startOffset: block.startOffset,
          overridesTabularNormal,
        });
      }
    }

    for (const cand of candidateBlocks) {
      const parts = cand.selector
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const isPartCovered = (part: string): boolean => {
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

    if (
      file.ext === ".html" ||
      file.ext === ".svelte" ||
      file.ext === ".vue" ||
      file.ext === ".tsx" ||
      file.ext === ".jsx"
    ) {
      const masked = maskHtmlComments(file.content);
      const inlineRe =
        /<[a-z0-9-]+\b([^>]*\b(?:class|id)=["'][^"']*\b(?:score|ammo|timer|combo|fps|counter|hp-val|health-val|countdown)\b[^"']*["'][^>]*\bstyle=["']([^"']*)["'][^>]*)>/gi;
      let m: RegExpExecArray | null;
      while ((m = inlineRe.exec(masked)) !== null) {
        const styleAttr = m[2] ?? "";
        const overridesNormal =
          /font-variant-numeric\s*:[^;]*\b(?:normal|proportional-nums)\b/i.test(
            styleAttr
          );
        const hasInlineTabular =
          /tabular-nums/i.test(styleAttr) ||
          /tnum/i.test(styleAttr) ||
          /monospace/i.test(styleAttr);
        if (overridesNormal || (!componentHasTabularRoot && !hasInlineTabular)) {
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
  },
};

const HUD_OVERLAY_SELECTOR_RE =
  /(?:^|[\s,>])(?:\.hud(?:-overlay|-layer|-root)?|#hud(?:-overlay|-layer|-root)?|\.game-hud|\.overlay-hud|\[data-hud(?:-layer)?\])(?:\s|$|,|\{)/i;
const HUD_INTERACTIVE_EXCLUDE_RE =
  /(?:-btn|-button|-widget|-card|-interactive|button|\.pause|\.modal|\[role=["']dialog["']\])/i;

export const hudOverlayBlocksPointerEventsRule: LegacyRule = {
  id: "hud-overlay-blocks-pointer-events",
  severity: "error",
  guideId: "pointer-passthrough-hud-layer",
  title: "Full-viewport HUD overlay blocks canvas pointer events",
  keepWhen:
    "Full-viewport HUD overlay wrapper (.hud, #hud-overlay, [data-hud-layer]) sits over the game canvas without pointer-events: none",
  dropWhen:
    "Element is an interactive modal/pause menu, or sets pointer-events: none on the HUD root while enabling pointer-events: auto only on clickable widgets",
  extensions: STYLE_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    const findings: LegacyFinding[] = [];
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        if (!HUD_OVERLAY_SELECTOR_RE.test(block.selector)) continue;
        if (HUD_INTERACTIVE_EXCLUDE_RE.test(block.selector)) continue;

        const isPositionedOverlay =
          /position\s*:\s*(?:fixed|absolute)/i.test(block.body) &&
          (/inset\s*:\s*0/i.test(block.body) ||
            (/top\s*:\s*0/i.test(block.body) && /left\s*:\s*0/i.test(block.body)) ||
            /100vw|100dvw|100vh|100dvh|width\s*:\s*100%/i.test(block.body));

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
  },
};

const TOUCH_SURFACE_SELECTOR_RE =
  /(?:\.joystick|\.virtual-joystick|\.touch-stick|\.dpad|\.touch-pad|\.touch-zone|\.thumbstick|\[data-touch-control\])(?=$|[\s,.:{\[])/i;

export const missingTouchActionNoneRule: LegacyRule = {
  id: "missing-touch-action-none",
  severity: "error",
  guideId: "virtual-touch-joystick-and-buttons",
  title: "Touch game surface or virtual joystick missing touch-action: none",
  keepWhen:
    "Interactive game canvas, virtual joystick, d-pad, or touch action pad handles pointer/touch events without CSS touch-action: none (or manipulation)",
  dropWhen:
    "Element is a scrollable inventory/lore list that intentionally scrolls, or touch-action: none is set on the game surface / touch control",
  extensions: [
    ".css",
    ".scss",
    ".html",
    ".svelte",
    ".vue",
    ".ts",
    ".js",
    ".tsx",
    ".jsx",
  ],
  scan(file: ScanFile): LegacyFinding[] {
    const findings: LegacyFinding[] = [];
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
        const touchBindRe =
          /(?:canvas|joystick|stick|dpad|touchPad|gameSurface)[a-zA-Z0-9_$.]*\.addEventListener\(\s*["'](?:touchstart|touchmove|pointerdown|pointermove)["']/g;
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
  },
};

export const legacy100vhRule: LegacyRule = {
  id: "legacy-100vh-game-viewport",
  severity: "warn",
  guideId: "tv-ultrawide-and-notch-safe-zones",
  title: "Legacy 100vh game viewport clips under mobile browser chrome",
  keepWhen:
    "Game viewport or full-screen HUD shell uses raw 100vh without dynamic viewport units (100dvh / 100svh)",
  dropWhen:
    "100vh is only used as a progressive-enhancement fallback line immediately followed by 100dvh or 100svh, or inside a @supports not (...dvh) fallback block",
  extensions: MARKUP_AND_STYLE_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    const findings: LegacyFinding[] = [];
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        const inSupportsNotDvh = block.enclosingAtRules?.some((atRule) =>
          /@supports\s+not\b[^;{}]*(?:dvh|svh)\b/i.test(atRule)
        );
        if (inSupportsNotDvh) continue;
        const vhMatch = /\b100vh\b/i.exec(block.body);
        if (!vhMatch) continue;
        if (/\b100(?:dvh|svh)\b/i.test(block.body)) continue;
        const offset =
          file.content.indexOf(vhMatch[0], block.startOffset) !== -1
            ? file.content.indexOf(vhMatch[0], block.startOffset)
            : block.startOffset;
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
  },
};

export const missingReducedMotionGuardRule: LegacyRule = {
  id: "missing-reduced-motion-guard",
  severity: "warn",
  guideId: "hold-to-toggle-and-reduced-motion",
  title: "Animations or camera shake lack prefers-reduced-motion guard",
  keepWhen:
    "UI defines CSS @keyframes / animation or JS screen-shake / camera-flash / continuous HUD pulse without checking prefers-reduced-motion",
  dropWhen:
    "@media (prefers-reduced-motion: reduce) or window.matchMedia('(prefers-reduced-motion: reduce)') is present in the stylesheet/module",
  extensions: [
    ".css",
    ".scss",
    ".html",
    ".svelte",
    ".vue",
    ".ts",
    ".js",
    ".tsx",
    ".jsx",
  ],
  scan(file: ScanFile): LegacyFinding[] {
    if (/prefers-reduced-motion/i.test(file.content)) {
      return [];
    }
    const findings: LegacyFinding[] = [];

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
      const shakeMatch =
        /\b(?:screenShake|cameraShake|triggerShake|shakeScreen|flashScreen)\b/.exec(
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
  },
};

const EDGE_HUD_SELECTOR_RE =
  /(?:hud|top-bar|bottom-bar|corner|minimap|radar|status-bar|touch-controls|action-bar|subtitle|dialogue-box|objective-panel)/i;

export const missingSafeAreaInsetsRule: LegacyRule = {
  id: "missing-safe-area-insets",
  severity: "warn",
  guideId: "tv-ultrawide-and-notch-safe-zones",
  title: "Edge-pinned HUD container lacks safe-area / overscan insets",
  keepWhen:
    "Edge-pinned HUD container (position: fixed with top: 0 / bottom: 0 / left: 0 / right: 0 or inset: 0) lacks env(safe-area-inset-*) or overscan safe-zone margin",
  dropWhen:
    "Container uses env(safe-area-inset-*) or CSS custom property safe-zone padding (--safe-top, --overscan, safe-area)",
  extensions: STYLE_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    const fileHasSafeTokens =
      /safe-area-inset/i.test(file.content) ||
      /--(?:safe|overscan)[a-z-]*\s*:/i.test(file.content);
    const findings: LegacyFinding[] = [];

    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        if (!EDGE_HUD_SELECTOR_RE.test(block.selector)) continue;
        const isFixedEdge =
          /position\s*:\s*(?:fixed|absolute)/i.test(block.body) &&
          (/(?:inset|top|bottom|left|right)\s*:\s*0(?:px|rem|em|%)?(?:\s|;|$)/im.test(
            block.body
          ));
        if (!isFixedEdge) continue;

        const blockUsesSafeArea =
          /safe-area-inset/i.test(block.body) ||
          /var\(\s*--(?:safe|overscan)/i.test(block.body);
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
  },
};

const INTERACTIVE_MENU_SELECTOR_RE =
  /(?:button|\.btn|\.menu|\.slot|\.item|\.tab|\.card|\.wheel|\.slice|\.option|\.focus|\.modal|\.pause|\.hud-btn|\[role=["'](?:menuitem|option|button|tab)["']\])/i;
const SLOW_TRANSITION_EXCLUDE_RE =
  /(?:damage-trail|delayed-damage|drain|ambient|loading|skeleton|shimmer|revert-bar|toast)/i;

export const slowSaasMenuTransitionsRule: LegacyRule = {
  id: "slow-saas-menu-transitions",
  severity: "warn",
  guideId: "game-ui-timing-and-interruptibility",
  title: "Interactive game UI transition >= 250ms feels sluggish",
  keepWhen:
    "Interactive game menu button, modal, radial slice, or focus highlight uses sluggish SaaS transition durations (>= 250ms, e.g. 300ms, 400ms, 500ms, 0.3s, 0.5s)",
  dropWhen:
    "Longer duration is exclusively for ambient background fade, loading screen crossfade, or delayed-damage drain bar rather than interactive menu input",
  extensions: STYLE_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    const findings: LegacyFinding[] = [];
    for (const span of extractStyleSpans(file)) {
      for (const block of parseCssBlocks(span)) {
        if (!block.selector || block.selector.startsWith("@")) continue;
        if (!INTERACTIVE_MENU_SELECTOR_RE.test(block.selector)) continue;
        if (SLOW_TRANSITION_EXCLUDE_RE.test(block.selector)) continue;

        const durRe =
          /(?:transition(?:-duration)?|animation(?:-duration)?)\s*:[^;]*?\b(\d+(?:\.\d+)?)(ms|s)\b/gi;
        let m: RegExpExecArray | null;
        while ((m = durRe.exec(block.body)) !== null) {
          const val = Number(m[1]);
          const unit = (m[2] ?? "ms").toLowerCase();
          const ms = unit === "s" ? val * 1000 : val;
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
  },
};

const HUD_ANIM_CONTEXT_RE =
  /(?:bar|fill|health|hp|stamina|mana|xp|hud|shake|marker|toast|banner|wheel|slider|dialog|menu|slot|meter|gauge|progress)/i;
const LAYOUT_PROP_RE =
  /\b(width|height|top|left|right|bottom|margin(?:-(?:top|left|right|bottom))?|padding(?:-(?:top|left|right|bottom))?|all)\b/i;

export const nonCompositedHudAnimationRule: LegacyRule = {
  id: "non-composited-hud-animation",
  severity: "error",
  guideId: "compositor-only-hit-feedback-and-shake",
  title: "HUD bar or animation transitions layout-triggering properties",
  keepWhen:
    "HUD bar, damage shake, or animated HUD element animates layout-triggering CSS properties (width, height, top, left, right, bottom, margin, padding) via transition or @keyframes",
  dropWhen:
    "Animation uses compositor-only properties (transform: scaleX/translate3d, opacity, clip-path) instead of layout geometry",
  extensions: STYLE_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    const findings: LegacyFinding[] = [];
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
        let m: RegExpExecArray | null;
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
  },
};
