import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  LEGACY_RULES,
  formatLegacyScanReport,
  runLegacyScan,
  scanFileWithRules,
} from "./index.ts";
import type { ScanFile } from "./types.ts";

function makeScanFile(relPath: string, content: string): ScanFile {
  const dotIdx = relPath.lastIndexOf(".");
  const ext = dotIdx >= 0 ? relPath.slice(dotIdx).toLowerCase() : "";
  return {
    path: `/virtual/${relPath}`,
    relPath,
    ext,
    content,
    lines: content.split(/\r?\n/),
  };
}

function scanOne(ruleId: string, relPath: string, content: string) {
  const rule = LEGACY_RULES.find((r) => r.id === ruleId);
  assert.ok(rule, `Rule ${ruleId} must exist in LEGACY_RULES`);
  return scanFileWithRules(makeScanFile(relPath, content), [rule]);
}

describe("LEGACY_RULES registry", () => {
  it("exposes all 15 required rules with complete metadata", () => {
    assert.equal(LEGACY_RULES.length, 15);
    const expectedIds = [
      "missing-tabular-nums-on-hud-counter",
      "hud-overlay-blocks-pointer-events",
      "raf-dom-layout-thrash",
      "missing-touch-action-none",
      "legacy-100vh-game-viewport",
      "unscaled-canvas-hidpi",
      "hardcoded-keyboard-prompt-strings",
      "missing-reduced-motion-guard",
      "missing-safe-area-insets",
      "missing-focus-visible-game-menu",
      "slow-saas-menu-transitions",
      "non-composited-hud-animation",
      "color-only-status-indicator",
      "untrapped-pause-modal",
      "unthrottled-wheel-or-resize-hud",
    ];
    for (const id of expectedIds) {
      const rule = LEGACY_RULES.find((r) => r.id === id);
      assert.ok(rule, `Missing rule: ${id}`);
      assert.ok(rule.guideId.length > 0);
      assert.ok(rule.keepWhen.length > 10);
      assert.ok(rule.dropWhen.length > 10);
      assert.ok(["error", "warn", "info"].includes(rule.severity));
    }
  });
});

describe("15 deterministic legacy-scan rules (positive + negative)", () => {
  it("1. missing-tabular-nums-on-hud-counter", () => {
    const pos = scanOne(
      "missing-tabular-nums-on-hud-counter",
      "hud.css",
      `.hud-score { font-size: 28px; font-weight: 700; color: #fff; }`
    );
    assert.equal(pos.length, 1);
    assert.equal(pos[0]?.ruleId, "missing-tabular-nums-on-hud-counter");
    assert.equal(pos[0]?.guideId, "tabular-numeric-counters");

    const neg = scanOne(
      "missing-tabular-nums-on-hud-counter",
      "hud.css",
      `.hud-score { font-size: 28px; font-variant-numeric: tabular-nums; }`
    );
    assert.equal(neg.length, 0);
  });

  it("2. hud-overlay-blocks-pointer-events", () => {
    const pos = scanOne(
      "hud-overlay-blocks-pointer-events",
      "hud.html",
      `<style>.hud-overlay { position: fixed; inset: 0; z-index: 10; }</style>`
    );
    assert.equal(pos.length, 1);
    assert.equal(pos[0]?.severity, "error");

    const neg = scanOne(
      "hud-overlay-blocks-pointer-events",
      "hud.html",
      `<style>.hud-overlay { position: fixed; inset: 0; pointer-events: none; }</style>`
    );
    assert.equal(neg.length, 0);
  });

  it("3. raf-dom-layout-thrash", () => {
    const pos = scanOne(
      "raf-dom-layout-thrash",
      "hud.ts",
      `function tick() {
        scoreEl.textContent = String(score);
        const rect = marker.getBoundingClientRect();
        marker.style.transform = \`translate3d(\${rect.width}px, 0, 0)\`;
      }
      requestAnimationFrame(tick);`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "raf-dom-layout-thrash",
      "hud.ts",
      `function tick() {
        const rect = cachedRect;
        marker.style.transform = \`translate3d(\${rect.width}px, 0, 0)\`;
        scoreEl.textContent = String(score);
      }
      requestAnimationFrame(tick);`
    );
    assert.equal(neg.length, 0);
  });

  it("4. missing-touch-action-none", () => {
    const pos = scanOne(
      "missing-touch-action-none",
      "touch.html",
      `<style>.virtual-joystick { position: fixed; width: 120px; height: 120px; }</style>`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "missing-touch-action-none",
      "touch.html",
      `<style>.virtual-joystick { position: fixed; width: 120px; height: 120px; touch-action: none; }</style>`
    );
    assert.equal(neg.length, 0);
  });

  it("5. legacy-100vh-game-viewport", () => {
    const pos = scanOne(
      "legacy-100vh-game-viewport",
      "shell.css",
      `.game-shell { width: 100vw; height: 100vh; overflow: hidden; }`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "legacy-100vh-game-viewport",
      "shell.css",
      `.game-shell { width: 100vw; height: 100vh; height: 100dvh; overflow: hidden; }`
    );
    assert.equal(neg.length, 0);
  });

  it("6. unscaled-canvas-hidpi", () => {
    const pos = scanOne(
      "unscaled-canvas-hidpi",
      "radar.ts",
      `const ctx = canvas.getContext("2d");
       canvas.width = canvas.clientWidth;
       canvas.height = canvas.clientHeight;`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "unscaled-canvas-hidpi",
      "radar.ts",
      `const ctx = canvas.getContext("2d");
       const dpr = Math.min(window.devicePixelRatio || 1, 2);
       canvas.width = Math.floor(canvas.clientWidth * dpr);
       canvas.height = Math.floor(canvas.clientHeight * dpr);
       ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);`
    );
    assert.equal(neg.length, 0);
  });

  it("7. hardcoded-keyboard-prompt-strings", () => {
    const pos = scanOne(
      "hardcoded-keyboard-prompt-strings",
      "prompt.html",
      `<div class="interact-prompt">Press E to open chest</div>`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "hardcoded-keyboard-prompt-strings",
      "prompt.ts",
      `const label = getInputGlyph("interact") + " Open chest";`
    );
    assert.equal(neg.length, 0);
  });

  it("8. missing-reduced-motion-guard", () => {
    const pos = scanOne(
      "missing-reduced-motion-guard",
      "shake.css",
      `@keyframes hit-shake { 0% { transform: translate3d(-4px,0,0); } 100% { transform: none; } }
       .hud-root { animation: hit-shake 120ms ease-out; }`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "missing-reduced-motion-guard",
      "shake.css",
      `@keyframes hit-shake { 0% { transform: translate3d(-4px,0,0); } 100% { transform: none; } }
       @media (prefers-reduced-motion: reduce) { .hud-root { animation: none; } }`
    );
    assert.equal(neg.length, 0);
  });

  it("9. missing-safe-area-insets", () => {
    const pos = scanOne(
      "missing-safe-area-insets",
      "hud.css",
      `.hud-top-bar { position: fixed; top: 0; left: 0; right: 0; padding: 12px; }`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "missing-safe-area-insets",
      "hud.css",
      `.hud-top-bar { position: fixed; top: 0; left: 0; right: 0; padding: max(16px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)); }`
    );
    assert.equal(neg.length, 0);
  });

  it("10. missing-focus-visible-game-menu", () => {
    const pos = scanOne(
      "missing-focus-visible-game-menu",
      "menu.css",
      `.menu-btn { background: #1e293b; color: #fff; outline: none; }`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "missing-focus-visible-game-menu",
      "menu.css",
      `.menu-btn { background: #1e293b; color: #fff; outline: none; }
       .menu-btn:focus-visible { outline: 3px solid #facc15; outline-offset: 2px; }`
    );
    assert.equal(neg.length, 0);
  });

  it("11. slow-saas-menu-transitions", () => {
    const pos = scanOne(
      "slow-saas-menu-transitions",
      "menu.css",
      `.menu-btn { transition: transform 400ms ease, background 350ms ease; }`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "slow-saas-menu-transitions",
      "menu.css",
      `.menu-btn { transition: transform 110ms cubic-bezier(0.2, 0.9, 0.3, 1); }`
    );
    assert.equal(neg.length, 0);
  });

  it("12. non-composited-hud-animation", () => {
    const pos = scanOne(
      "non-composited-hud-animation",
      "bars.css",
      `.health-bar-fill { transition: width 140ms ease-out; }`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "non-composited-hud-animation",
      "bars.css",
      `.health-bar-fill { transform-origin: left center; transition: transform 140ms ease-out; }`
    );
    assert.equal(neg.length, 0);
  });

  it("13. color-only-status-indicator", () => {
    const pos = scanOne(
      "color-only-status-indicator",
      "minimap.html",
      `<span class="status-dot enemy"></span>`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "color-only-status-indicator",
      "minimap.html",
      `<span class="status-dot enemy" data-shape="triangle"><svg viewBox="0 0 12 12"><polygon points="6,1 11,11 1,11"/></svg>Enemy</span>`
    );
    assert.equal(neg.length, 0);
  });

  it("14. untrapped-pause-modal", () => {
    const pos = scanOne(
      "untrapped-pause-modal",
      "pause.html",
      `<div class="pause-modal"><button>Resume</button></div>`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "untrapped-pause-modal",
      "pause.html",
      `<div class="pause-modal" role="dialog" aria-modal="true"><button>Resume</button></div>
       <script>gameRoot.inert = true; function trapFocus(e) { if (e.key === "Tab") btn.focus(); }</script>`
    );
    assert.equal(neg.length, 0);
  });

  it("15. unthrottled-wheel-or-resize-hud", () => {
    const pos = scanOne(
      "unthrottled-wheel-or-resize-hud",
      "resize.ts",
      `window.addEventListener("resize", () => {
        hudRoot.style.transform = \`scale(\${window.innerWidth / 1920})\`;
      });`
    );
    assert.equal(pos.length, 1);

    const neg = scanOne(
      "unthrottled-wheel-or-resize-hud",
      "resize.ts",
      `let rafId = 0;
      window.addEventListener("resize", () => {
        if (rafId) return;
        rafId = requestAnimationFrame(() => {
          rafId = 0;
          hudRoot.style.transform = \`scale(\${window.innerWidth / 1920})\`;
        });
      });`
    );
    assert.equal(neg.length, 0);
  });
});

describe("runLegacyScan directory & formatting API", () => {
  it("scans a directory recursively, supports rule filtering, and formats output", () => {
    const dir = mkdtempSync(join(tmpdir(), "mgui-scan-test-"));
    try {
      writeFileSync(
        join(dir, "bad-hud.html"),
        `<style>
          .hud-overlay { position: fixed; inset: 0; }
          .hud-score { font-size: 24px; }
        </style>`,
        "utf8"
      );
      writeFileSync(
        join(dir, "good-hud.css"),
        `.hud-overlay { position: fixed; inset: 0; pointer-events: none; padding: env(safe-area-inset-top); }
         .hud-score { font-variant-numeric: tabular-nums; }`,
        "utf8"
      );

      const full = runLegacyScan(dir);
      assert.equal(full.filesScanned, 2);
      assert.equal(full.summary.total, 3);
      assert.equal(full.summary.error, 1);
      assert.equal(full.summary.warn, 2);

      const filtered = runLegacyScan(dir, {
        rules: ["hud-overlay-blocks-pointer-events"],
      });
      assert.equal(filtered.summary.total, 1);
      assert.equal(
        filtered.findings[0]?.ruleId,
        "hud-overlay-blocks-pointer-events"
      );

      const report = formatLegacyScanReport(full);
      assert.match(report, /hud-overlay-blocks-pointer-events/);
      assert.match(report, /keepWhen:/);
      assert.match(report, /dropWhen:/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
