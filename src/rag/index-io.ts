import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { GuideChunk, GuideRecord } from "../core/types.ts";

export interface SerializedChunk extends GuideChunk {
  tf: Record<string, number>;
}

export interface SerializedRagIndex {
  version: number;
  dim: number;
  bm25: {
    k1: number;
    b: number;
    avgDocLen: number;
    totalDocs: number;
    docFreq: Record<string, number>;
  };
  guides: GuideRecord[];
  chunks: SerializedChunk[];
}

export interface LoadedRagIndex {
  meta: SerializedRagIndex;
  embeddings: Int8Array;
  scales: Float32Array;
}

export const CHUNKS_GZ_FILE = "guide-chunks.json.gz";
export const EMBEDDINGS_I8_FILE = "guide-chunks.i8";
export const SCALES_F32_FILE = "guide-chunks.scale.f32";

export function writeRagIndex(
  outDir: string,
  meta: SerializedRagIndex,
  embeddings: Int8Array,
  scales: Float32Array
): void {
  const jsonBytes = Buffer.from(JSON.stringify(meta), "utf8");
  const gzBytes = gzipSync(jsonBytes, { level: 9 });
  writeFileSync(resolve(outDir, CHUNKS_GZ_FILE), gzBytes);

  const i8Buf = Buffer.from(
    embeddings.buffer,
    embeddings.byteOffset,
    embeddings.byteLength
  );
  writeFileSync(resolve(outDir, EMBEDDINGS_I8_FILE), i8Buf);

  const f32Buf = Buffer.from(
    scales.buffer,
    scales.byteOffset,
    scales.byteLength
  );
  writeFileSync(resolve(outDir, SCALES_F32_FILE), f32Buf);
}

const indexCache = new Map<string, LoadedRagIndex>();

export function clearRagIndexCache(): void {
  indexCache.clear();
}

export function loadRagIndex(skillsDir: string): LoadedRagIndex {
  const resolved = resolve(skillsDir);
  const cached = indexCache.get(resolved);
  if (cached) return cached;

  const gzBuf = readFileSync(resolve(resolved, CHUNKS_GZ_FILE));
  const meta = JSON.parse(gunzipSync(gzBuf).toString("utf8")) as SerializedRagIndex;

  const i8Buf = readFileSync(resolve(resolved, EMBEDDINGS_I8_FILE));
  const embeddings = new Int8Array(
    i8Buf.buffer,
    i8Buf.byteOffset,
    i8Buf.byteLength
  );

  const f32Buf = readFileSync(resolve(resolved, SCALES_F32_FILE));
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

  const loaded: LoadedRagIndex = { meta, embeddings, scales };
  indexCache.set(resolved, loaded);
  return loaded;
}
