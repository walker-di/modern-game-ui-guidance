import type { LegacyFinding } from "../../core/types.ts";
import {
  extractBraceBlock,
  extractScriptSpans,
  makeFinding,
  maskComments,
} from "../helpers.ts";
import type { LegacyRule, ScanFile } from "../types.ts";

const SCRIPT_EXTENSIONS = [
  ".ts",
  ".js",
  ".tsx",
  ".jsx",
  ".mjs",
  ".html",
  ".svelte",
  ".vue",
] as const;

const LAYOUT_READ_RE =
  /(?:\.getBoundingClientRect\s*\(|\.(?:offset|client|scroll)(?:Width|Height|Top|Left)\b|\bgetComputedStyle\s*\()/g;
const DOM_WRITE_RE =
  /(?:\.style\.[a-zA-Z]+\s*=|\.style\.setProperty\s*\(|\.textContent\s*=|\.innerHTML\s*=|\.classList\.(?:add|remove|toggle)\s*\(|\.setAttribute\s*\()/g;

function hasInterleavedOrLoopedThrash(body: string): number | null {
  LAYOUT_READ_RE.lastIndex = 0;
  DOM_WRITE_RE.lastIndex = 0;

  let firstWriteIndex = Infinity;
  const writeMatch = DOM_WRITE_RE.exec(body);
  if (writeMatch) {
    firstWriteIndex = writeMatch.index;
  }

  let readMatch: RegExpExecArray | null;
  LAYOUT_READ_RE.lastIndex = 0;
  while ((readMatch = LAYOUT_READ_RE.exec(body)) !== null) {
    if (readMatch.index > firstWriteIndex) {
      return readMatch.index;
    }
  }

  // Also check loops inside the rAF callback that mix layout reads and writes
  const loopRe = /\b(?:for|while)\s*\([^)]*\)\s*\{|\.forEach\s*\([^)]*=>\s*\{/g;
  let loopMatch: RegExpExecArray | null;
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

export const rafDomLayoutThrashRule: LegacyRule = {
  id: "raf-dom-layout-thrash",
  severity: "error",
  guideId: "sixty-fps-dom-hud-updates",
  title: "requestAnimationFrame loop interleaves DOM writes and layout reads",
  keepWhen:
    "Inside requestAnimationFrame / tick / frame loop callback, code reads synchronous DOM layout metrics (getBoundingClientRect, offsetWidth/Height/Top/Left, clientWidth/Height, scrollWidth/Height) after or interleaved with DOM style/content writes",
  dropWhen:
    "All DOM reads are batched before writes, or values are cached outside the animation loop / resize observer",
  extensions: SCRIPT_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    const findings: LegacyFinding[] = [];
    for (const span of extractScriptSpans(file)) {
      const masked = maskComments(span.content);

      // 1. Inline requestAnimationFrame(() => { ... }) or requestAnimationFrame(function() { ... })
      const inlineRafRe =
        /\brequestAnimationFrame\s*\(\s*(?:\([^)]*\)|[a-zA-Z_$][a-zA-Z0-9_$]*)\s*=>\s*\{|\brequestAnimationFrame\s*\(\s*function(?:\s+[a-zA-Z_$][a-zA-Z0-9_$]*)?\s*\([^)]*\)\s*\{/g;
      let m: RegExpExecArray | null;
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

      // 2. Named callback passed to requestAnimationFrame(tick)
      const namedRafRe = /\brequestAnimationFrame\s*\(\s*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\)/g;
      const checkedNames = new Set<string>();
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
  },
};

const TEST_FILE_RE = /\.(?:spec|test|e2e)\.[^./]+$/i;
const OFFSCREEN_CANVAS_CREATE_RE =
  /\bdocument\.createElement\s*\(\s*["']canvas["']\s*\)|\bnew\s+OffscreenCanvas\b/;
const DOM_SIZE_MEASUREMENT_RE =
  /\b(?:clientWidth|clientHeight|offsetWidth|offsetHeight|innerWidth|innerHeight)\b|\bgetBoundingClientRect\s*\(/;

export const unscaledCanvasHidpiRule: LegacyRule = {
  id: "unscaled-canvas-hidpi",
  severity: "warn",
  guideId: "hidpi-canvas-hud-rendering",
  title: "Canvas backing buffer sized without devicePixelRatio scaling",
  keepWhen:
    "On-screen 2D or WebGL HUD/game canvas sizes backing buffer from clientWidth/offsetWidth/innerWidth or fixed DOM element dimensions without multiplying by window.devicePixelRatio",
  dropWhen:
    "Offscreen/headless canvas (2D textures, sprite atlases, image exports, XR surfaces without DOM layout sizing), test files, or sizing already multiplies by devicePixelRatio",
  extensions: SCRIPT_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    if (TEST_FILE_RE.test(file.relPath)) {
      return [];
    }

    const findings: LegacyFinding[] = [];
    for (const span of extractScriptSpans(file)) {
      const masked = maskComments(span.content);
      const hasCanvasContext =
        /\.getContext\s*\(\s*["'](?:2d|webgl|webgl2)["']\s*\)/.test(masked) ||
        /\bcanvas\.(?:width|height)\s*=/.test(masked);
      if (!hasCanvasContext) continue;

      if (/devicePixelRatio|\bdpr\b/i.test(masked)) continue;

      if (
        OFFSCREEN_CANVAS_CREATE_RE.test(masked) &&
        !DOM_SIZE_MEASUREMENT_RE.test(masked)
      ) {
        continue;
      }

      const sizeAssignRe = /[a-zA-Z0-9_$]+\.(?:width|height)\s*=\s*([^;\n]+)/g;
      let m: RegExpExecArray | null;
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
  },
};

const THROTTLE_INDICATORS_RE =
  /\b(?:requestAnimationFrame|rafId|ResizeObserver|debounce|throttle|setTimeout|scheduled|pendingFrame)\b/i;

export const unthrottledWheelOrResizeHudRule: LegacyRule = {
  id: "unthrottled-wheel-or-resize-hud",
  severity: "warn",
  guideId: "resolution-independent-hud-scaling",
  title: "Unthrottled window resize or wheel listener updates HUD directly",
  keepWhen:
    "Global window resize or wheel listener updates HUD layout/canvas directly on every raw event without requestAnimationFrame scheduling, ResizeObserver, or debounce/throttle",
  dropWhen:
    "Listener coalesces updates via requestAnimationFrame, ResizeObserver, debounce, or throttle",
  extensions: SCRIPT_EXTENSIONS,
  scan(file: ScanFile): LegacyFinding[] {
    const findings: LegacyFinding[] = [];
    for (const span of extractScriptSpans(file)) {
      const masked = maskComments(span.content);
      const listenerRe =
        /(?:window\.)?addEventListener\s*\(\s*["'](resize|wheel)["']\s*,\s*([^,)]+)/g;
      let m: RegExpExecArray | null;
      while ((m = listenerRe.exec(masked)) !== null) {
        const eventName = m[1] ?? "resize";
        const argChunk = m[2] ?? "";

        // Determine callback body: inline arrow/function or named function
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

        const mutatesHud =
          /\.style\.|\.width\s*=|\.height\s*=|getBoundingClientRect|innerWidth|innerHeight|scale|zoom|update|layout|resize/i.test(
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
  },
};
