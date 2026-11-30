import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { EMBEDDING_DIM, embedText, quantizeInt8 } from "../rag/embedder.ts";
import {
  clearRagIndexCache,
  writeRagIndex,
  type SerializedChunk,
  type SerializedRagIndex,
} from "../rag/index-io.ts";
import { termFrequencies, tokenize } from "../rag/tokenizer.ts";
import { CLI_VERSION, runCli, SPILL_THRESHOLD_BYTES } from "./commands.ts";

function setupFixtureSkillsDir(root: string, longGuideBytes = 11000): string {
  const skillsDir = join(root, "skills", "modern-game-ui-guidance");
  const shortGuideDir = join(skillsDir, "guides", "hud", "short-guide");
  const longGuideDir = join(skillsDir, "guides", "hud", "long-guide");
  mkdirSync(shortGuideDir, { recursive: true });
  mkdirSync(longGuideDir, { recursive: true });
  writeFileSync(join(skillsDir, "SKILL.md"), "# Skill\n", "utf8");

  const shortContent = "# Short Guide\n\nConcise guidance.\n";
  const longContent = `# Long Guide\n\n${"Detailed HUD rules.\n".repeat(
    Math.ceil(longGuideBytes / 20)
  )}`;
  writeFileSync(join(shortGuideDir, "guide.md"), shortContent, "utf8");
  writeFileSync(join(longGuideDir, "guide.md"), longContent, "utf8");

  const raw = [
    {
      chunkId: "short-guide#0",
      guideId: "short-guide",
      category: "hud" as const,
      title: "Short Guide",
      heading: "Pattern",
      description: "Short test guide",
      targets: ["web-dom" as const],
      tags: ["hud", "short"],
      xagRefs: ["XAG-101"],
      text: shortContent,
    },
    {
      chunkId: "long-guide#0",
      guideId: "long-guide",
      category: "hud" as const,
      title: "Long Guide",
      heading: "Pattern",
      description: "Long test guide for spill check",
      targets: ["web-dom" as const],
      tags: ["hud", "long"],
      xagRefs: [],
      text: "Detailed HUD rules for large retrieval output.",
    },
  ];

  const chunks: SerializedChunk[] = raw.map((c) => {
    const tokens = tokenize(`${c.title} ${c.text}`);
    return { ...c, tokenCount: tokens.length, tf: termFrequencies(tokens) };
  });

  const embeddings = new Int8Array(chunks.length * EMBEDDING_DIM);
  const scales = new Float32Array(chunks.length);
  chunks.forEach((c, i) => {
    const q = quantizeInt8(embedText({ title: c.title, text: c.text }));
    embeddings.set(q.q, i * EMBEDDING_DIM);
    scales[i] = q.scale;
  });

  const meta: SerializedRagIndex = {
    version: 1,
    dim: EMBEDDING_DIM,
    bm25: {
      k1: 1.5,
      b: 0.75,
      avgDocLen: 10,
      totalDocs: chunks.length,
      docFreq: { hud: 2 },
    },
    guides: chunks.map((c) => ({
      id: c.guideId,
      title: c.title,
      category: c.category,
      description: c.description,
      targets: c.targets,
      tags: c.tags,
      xagRefs: c.xagRefs,
      kind: "use-case",
      path: `guides/${c.category}/${c.guideId}/guide.md`,
      hasDemo: false,
    })),
    chunks,
  };
  writeRagIndex(skillsDir, meta, embeddings, scales);
  return skillsDir;
}

describe("CLI commands", () => {
  it("prints version and help", async () => {
    let out = "";
    const code = await runCli(["--version"], { stdout: (t) => (out += t) });
    assert.equal(code, 0);
    assert.equal(out.trim(), CLI_VERSION);

    out = "";
    const helpCode = await runCli(["-h"], { stdout: (t) => (out += t) });
    assert.equal(helpCode, 0);
    assert.ok(out.includes("legacy-scan"));
    assert.ok(out.includes("retrieve"));
  });

  it("initializes .mguirc and protects existing config without --force", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "mgui-cli-init-"));
    try {
      let out = "";
      let err = "";
      const c1 = await runCli(["init", "--runtime", "web-canvas"], {
        cwd: tmp,
        stdout: (t) => (out += t),
        stderr: (t) => (err += t),
      });
      assert.equal(c1, 0);
      assert.ok(existsSync(join(tmp, ".mguirc")));

      const c2 = await runCli(["init"], {
        cwd: tmp,
        stdout: (t) => (out += t),
        stderr: (t) => (err += t),
      });
      assert.equal(c2, 1);
      assert.ok(err.includes("already exists"));

      const c3 = await runCli(["init", "--force", "--a11y", "xag-strict"], {
        cwd: tmp,
        stdout: (t) => (out += t),
        stderr: (t) => (err += t),
      });
      assert.equal(c3, 0);
      const saved = JSON.parse(readFileSync(join(tmp, ".mguirc"), "utf8"));
      assert.equal(saved.a11yBaseline, "xag-strict");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("supports search, list, and retrieve auto-spill above 9500 bytes", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "mgui-cli-rag-"));
    const spillDir = join(tmp, "spill");
    try {
      clearRagIndexCache();
      const skillsDir = setupFixtureSkillsDir(tmp);

      let listOut = "";
      assert.equal(
        await runCli(["list", "--json"], {
          skillsDir,
          stdout: (t) => (listOut += t),
        }),
        0
      );
      const listJson = JSON.parse(listOut);
      assert.equal(listJson.count, 2);

      let searchOut = "";
      assert.equal(
        await runCli(["search", "short guide", "--json"], {
          cwd: tmp,
          skillsDir,
          stdout: (t) => (searchOut += t),
        }),
        0
      );
      const searchJson = JSON.parse(searchOut);
      assert.equal(searchJson.hits[0].guideId, "short-guide");

      let shortRetrieve = "";
      assert.equal(
        await runCli(["retrieve", "short-guide"], {
          skillsDir,
          spillDir,
          stdout: (t) => (shortRetrieve += t),
        }),
        0
      );
      assert.ok(shortRetrieve.includes("Concise guidance."));

      let spillOut = "";
      assert.equal(
        await runCli(["retrieve", "long-guide"], {
          skillsDir,
          spillDir,
          stdout: (t) => (spillOut += t),
        }),
        0
      );
      assert.ok(Buffer.byteLength(spillOut, "utf8") < SPILL_THRESHOLD_BYTES);
      assert.ok(spillOut.includes("Full content written to:"));
      const match = spillOut.match(/Full content written to:\s*(.+)/);
      assert.ok(match?.[1]);
      assert.ok(existsSync(match[1].trim()));
    } finally {
      clearRagIndexCache();
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("installs, updates, and uninstalls skills into target dir", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "mgui-cli-install-"));
    const home = join(tmp, "home");
    mkdirSync(home, { recursive: true });
    try {
      clearRagIndexCache();
      const skillsDir = setupFixtureSkillsDir(tmp);

      let out = "";
      assert.equal(
        await runCli(["install", "--target", "codex"], {
          cwd: tmp,
          homeDir: home,
          skillsDir,
          stdout: (t) => (out += t),
        }),
        0
      );
      const installedSkill = join(
        home,
        ".codex",
        "skills",
        "modern-game-ui-guidance",
        "SKILL.md"
      );
      assert.ok(existsSync(installedSkill));

      assert.equal(
        await runCli(["update"], {
          cwd: tmp,
          homeDir: home,
          skillsDir,
          stdout: (t) => (out += t),
        }),
        0
      );

      assert.equal(
        await runCli(["uninstall", "--target", "codex"], {
          cwd: tmp,
          homeDir: home,
          skillsDir,
          stdout: (t) => (out += t),
        }),
        0
      );
      assert.equal(existsSync(installedSkill), false);
    } finally {
      clearRagIndexCache();
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("wires legacy-scan and audit alias with --fail-on-error", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "mgui-cli-scan-"));
    try {
      let out = "";
      const mockRunner = async (targetPath: string) => ({
        targetPath,
        filesScanned: 3,
        findings: [
          {
            ruleId: "missing-tabular-nums-on-hud-counter",
            severity: "error" as const,
            guideId: "tabular-numeric-counters",
            file: "hud.css",
            line: 12,
            column: 3,
            message: "Numeric HUD counter lacks tabular-nums",
            evidence: ".score { font-size: 24px; }",
            keepWhen: "Element updates numbers frequently in HUD",
            dropWhen: "Static prose or non-numeric label",
          },
        ],
        summary: { error: 1, warn: 0, info: 0, total: 1 },
      });

      const codeDefault = await runCli(["audit", ".", "--json"], {
        cwd: tmp,
        runLegacyScan: mockRunner,
        stdout: (t) => (out += t),
      });
      assert.equal(codeDefault, 0);
      assert.equal(JSON.parse(out).summary.total, 1);

      const codeStrict = await runCli(["legacy-scan", ".", "--fail-on-error"], {
        cwd: tmp,
        runLegacyScan: mockRunner,
        stdout: () => {},
      });
      assert.equal(codeStrict, 1);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
