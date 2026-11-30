import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  DEFAULT_MGUIRC,
  loadMguiRc,
  saveMguiRc,
  validateMguiRc,
} from "./mguirc.ts";

describe("mguirc", () => {
  it("validates and deduplicates valid config", () => {
    const cfg = validateMguiRc({
      runtime: "web-canvas",
      inputs: ["gamepad", "gamepad", "touch"],
      viewports: ["handheld", "tv-10ft"],
      a11yBaseline: "xag-strict",
    });
    assert.equal(cfg.runtime, "web-canvas");
    assert.deepEqual(cfg.inputs, ["gamepad", "touch"]);
    assert.deepEqual(cfg.viewports, ["handheld", "tv-10ft"]);
    assert.equal(cfg.a11yBaseline, "xag-strict");
  });

  it("rejects invalid runtime or empty arrays", () => {
    assert.throws(() => validateMguiRc({ ...DEFAULT_MGUIRC, runtime: "flash" }));
    assert.throws(() => validateMguiRc({ ...DEFAULT_MGUIRC, inputs: [] }));
    assert.throws(() =>
      validateMguiRc({ ...DEFAULT_MGUIRC, a11yBaseline: "wcag-1" })
    );
  });

  it("saves and discovers .mguirc from nested subdirectories", () => {
    const tmp = mkdtempSync(join(tmpdir(), "mgui-rc-"));
    try {
      const nested = join(tmp, "src", "hud");
      mkdirSync(nested, { recursive: true });
      const written = saveMguiRc(
        { ...DEFAULT_MGUIRC, a11yBaseline: "xag-strict" },
        tmp
      );
      const loaded = loadMguiRc(nested);
      assert.equal(loaded.path, written);
      assert.equal(loaded.config.a11yBaseline, "xag-strict");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
