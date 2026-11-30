import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { dotInt8, EMBEDDING_DIM, embedText, quantizeInt8 } from "./embedder.ts";
import {
  clearRagIndexCache,
  loadRagIndex,
  writeRagIndex,
  type SerializedChunk,
  type SerializedRagIndex,
} from "./index-io.ts";
import { searchIndex } from "./search.ts";
import { termFrequencies, tokenize } from "./tokenizer.ts";

describe("rag tokenizer and hybrid int8 search", () => {
  it("preserves hyphenated terms and emits split sub-tokens", () => {
    const tokens = tokenize("Use font-variant-numeric: tabular-nums for tv-10ft HUD");
    assert.ok(tokens.includes("tabular-nums"));
    assert.ok(tokens.includes("tabular"));
    assert.ok(tokens.includes("nums"));
    assert.ok(tokens.includes("tv-10ft"));
    assert.ok(tokens.includes("10ft"));
    assert.ok(tokens.includes("hud"));
  });

  it("quantizes L2-normalized vectors into int8 with high cosine fidelity", () => {
    const a = embedText({
      title: "Delayed Damage Health Bar",
      text: "Show white ghost drain bar behind instant red fill for damage feedback.",
      tags: ["health-bar", "hud"],
    });
    const b = embedText({
      text: "hp bar delayed damage ghost drain meter",
    });
    const c = embedText({
      title: "Directional Subtitles",
      text: "Caption speaker direction arc and background opacity.",
      tags: ["captions", "accessibility"],
    });

    const qa = quantizeInt8(a);
    const qc = quantizeInt8(c);
    const matrix = new Int8Array(EMBEDDING_DIM * 2);
    matrix.set(qa.q, 0);
    matrix.set(qc.q, EMBEDDING_DIM);

    const simRelevant = dotInt8(b, matrix, 0, qa.scale);
    const simUnrelated = dotInt8(b, matrix, 1, qc.scale);
    assert.ok(
      simRelevant > simUnrelated,
      `Expected relevant similarity (${simRelevant}) > unrelated (${simUnrelated})`
    );
  });

  it("writes, loads, and searches index via RRF in under 50ms", () => {
    const tmp = mkdtempSync(join(tmpdir(), "mgui-rag-"));
    try {
      clearRagIndexCache();
      const rawChunks = [
        {
          chunkId: "delayed-damage-health-bar#0",
          guideId: "delayed-damage-health-bar",
          category: "hud" as const,
          title: "Delayed Damage Health Bar",
          heading: "The Modern Pattern",
          description: "Composite two-layer HP meter with delayed ghost drain.",
          targets: ["web-dom" as const, "web-canvas" as const],
          tags: ["health-bar", "damage", "hud"],
          xagRefs: ["XAG-101"],
          text: "Render instant foreground scaleX transform and trailing delayed ghost bar.",
        },
        {
          chunkId: "gamepad-spatial-focus-navigation#0",
          guideId: "gamepad-spatial-focus-navigation",
          category: "input-navigation" as const,
          title: "Gamepad Spatial Focus Navigation",
          heading: "The Modern Pattern",
          description: "Geometric 2D directional focus routing for D-pad and stick.",
          targets: ["web-dom" as const],
          tags: ["gamepad", "focus", "grid"],
          xagRefs: ["XAG-104"],
          text: "Compute directional cone score from bounding boxes for D-pad navigation.",
        },
      ];

      const chunks: SerializedChunk[] = rawChunks.map((c) => {
        const tokens = tokenize(
          `${c.title}\n${c.heading}\n${c.description}\n${c.tags.join(" ")}\n${c.text}`
        );
        return {
          ...c,
          tokenCount: tokens.length,
          tf: termFrequencies(tokens),
        };
      });

      const docFreq: Record<string, number> = {};
      let totalTokens = 0;
      for (const ch of chunks) {
        totalTokens += ch.tokenCount;
        for (const t of Object.keys(ch.tf)) {
          docFreq[t] = (docFreq[t] ?? 0) + 1;
        }
      }

      const embeddings = new Int8Array(chunks.length * EMBEDDING_DIM);
      const scales = new Float32Array(chunks.length);
      chunks.forEach((ch, idx) => {
        const vec = embedText({
          title: ch.title,
          heading: ch.heading,
          description: ch.description,
          tags: ch.tags,
          text: ch.text,
        });
        const q = quantizeInt8(vec);
        embeddings.set(q.q, idx * EMBEDDING_DIM);
        scales[idx] = q.scale;
      });

      const meta: SerializedRagIndex = {
        version: 1,
        dim: EMBEDDING_DIM,
        bm25: {
          k1: 1.5,
          b: 0.75,
          avgDocLen: totalTokens / chunks.length,
          totalDocs: chunks.length,
          docFreq,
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

      writeRagIndex(tmp, meta, embeddings, scales);
      const loaded = loadRagIndex(tmp);

      const t0 = performance.now();
      const hits = searchIndex(loaded, "health bar damage");
      const elapsed = performance.now() - t0;

      assert.ok(elapsed < 50, `Expected search < 50ms, got ${elapsed}ms`);
      assert.equal(hits[0]?.guideId, "delayed-damage-health-bar");

      const gamepadHits = searchIndex(loaded, "controller dpad focus", {
        category: "input-navigation",
      });
      assert.equal(gamepadHits[0]?.guideId, "gamepad-spatial-focus-navigation");
    } finally {
      clearRagIndexCache();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
