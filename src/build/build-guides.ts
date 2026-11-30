import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import esbuild from "esbuild";
import { EMBEDDING_DIM, embedText, quantizeInt8 } from "../rag/embedder.ts";
import {
  writeRagIndex,
  type SerializedChunk,
  type SerializedRagIndex,
} from "../rag/index-io.ts";
import { termFrequencies, tokenize } from "../rag/tokenizer.ts";
import { chunkGuide, getPackageRoot, loadAllGuides } from "./guide-loader.ts";

export interface BuildOptions {
  rootDir?: string;
  silent?: boolean;
}

export interface BuildStats {
  guidesCount: number;
  chunksCount: number;
  bundleBytes: number;
}

export async function buildGuidanceArtifacts(
  options: BuildOptions = {}
): Promise<BuildStats> {
  const rootDir = resolve(options.rootDir ?? getPackageRoot(import.meta.url));
  const guidesSourceDir = join(rootDir, "guides");
  const skillsOutDir = join(rootDir, "skills", "modern-game-ui-guidance");
  const compiledGuidesDir = join(skillsOutDir, "guides");
  const cliEntry = join(rootDir, "src", "cli", "modern-game-ui.ts");
  const cliOut = join(skillsOutDir, "modern-game-ui.mjs");

  mkdirSync(skillsOutDir, { recursive: true });
  rmSync(compiledGuidesDir, { recursive: true, force: true });
  mkdirSync(compiledGuidesDir, { recursive: true });

  const guides = loadAllGuides(guidesSourceDir);
  const allChunks: SerializedChunk[] = [];
  const docFreq: Record<string, number> = Object.create(null) as Record<
    string,
    number
  >;
  let totalTokens = 0;

  for (const guide of guides) {
    const outGuideDir = join(
      compiledGuidesDir,
      guide.record.category,
      guide.record.id
    );
    mkdirSync(outGuideDir, { recursive: true });
    writeFileSync(join(outGuideDir, "guide.md"), guide.rawContent, "utf8");
    if (guide.demoContent !== undefined) {
      const srcDemo = join(
        guidesSourceDir,
        guide.record.category,
        guide.record.id,
        "demo.html"
      );
      cpSync(srcDemo, join(outGuideDir, "demo.html"));
    }

    const chunks = chunkGuide(guide);
    for (const chunk of chunks) {
      const fullText = [
        chunk.title,
        chunk.heading,
        chunk.description,
        chunk.tags.join(" "),
        chunk.xagRefs.join(" "),
        chunk.text,
      ].join("\n");
      const tokens = tokenize(fullText);
      const tf = termFrequencies(tokens);
      totalTokens += tokens.length;

      for (const term of Object.keys(tf)) {
        docFreq[term] = (docFreq[term] ?? 0) + 1;
      }

      allChunks.push({
        ...chunk,
        tokenCount: tokens.length,
        tf,
      });
    }
  }

  const sortedDocFreq: Record<string, number> = {};
  for (const key of Object.keys(docFreq).sort()) {
    sortedDocFreq[key] = docFreq[key]!;
  }

  const embeddings = new Int8Array(allChunks.length * EMBEDDING_DIM);
  const scales = new Float32Array(allChunks.length);

  for (let i = 0; i < allChunks.length; i += 1) {
    const chunk = allChunks[i]!;
    const vec = embedText({
      title: chunk.title,
      heading: chunk.heading,
      description: chunk.description,
      tags: chunk.tags,
      text: `${chunk.xagRefs.join(" ")}\n${chunk.text}`,
    });
    const { q, scale } = quantizeInt8(vec);
    embeddings.set(q, i * EMBEDDING_DIM);
    scales[i] = scale;
  }

  const indexMeta: SerializedRagIndex = {
    version: 1,
    dim: EMBEDDING_DIM,
    bm25: {
      k1: 1.5,
      b: 0.75,
      avgDocLen: allChunks.length > 0 ? totalTokens / allChunks.length : 1,
      totalDocs: allChunks.length,
      docFreq: sortedDocFreq,
    },
    guides: guides.map((g) => g.record),
    chunks: allChunks,
  };

  writeRagIndex(skillsOutDir, indexMeta, embeddings, scales);

  if (existsSync(cliEntry)) {
    const result = await esbuild.build({
      entryPoints: [cliEntry],
      outfile: cliOut,
      bundle: true,
      platform: "node",
      format: "esm",
      target: "node22",
      minify: false,
      sourcemap: false,
      banner: {
        js: "#!/usr/bin/env node",
      },
      external: ["node:*"],
      metafile: true,
    });
    chmodSync(cliOut, 0o755);
    const outKey = Object.keys(result.metafile?.outputs ?? {})[0];
    const bundleBytes = outKey ? (result.metafile?.outputs[outKey]?.bytes ?? 0) : 0;

    if (!options.silent) {
      console.log(
        `Built ${guides.length} guides, ${allChunks.length} chunks, bundle ${bundleBytes} bytes -> ${cliOut}`
      );
    }
    return {
      guidesCount: guides.length,
      chunksCount: allChunks.length,
      bundleBytes,
    };
  }

  if (!options.silent) {
    console.log(
      `Built ${guides.length} guides, ${allChunks.length} chunks (CLI entrypoint not yet present)`
    );
  }
  return {
    guidesCount: guides.length,
    chunksCount: allChunks.length,
    bundleBytes: 0,
  };
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isMain) {
  buildGuidanceArtifacts().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
