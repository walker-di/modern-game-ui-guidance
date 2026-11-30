import {
  expandDomainTokens,
  extractCharTrigrams,
  tokenize,
} from "./tokenizer.ts";

export const EMBEDDING_DIM = 256;

function fnv1a32(input: string, seed = 0x811c9dc5): number {
  let hash = seed >>> 0;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function addWeightedFeature(
  vec: Float32Array,
  feature: string,
  weight: number
): void {
  const h1 = fnv1a32(feature, 0x811c9dc5);
  const h2 = fnv1a32(feature, 0x9e3779b9);
  const idx1 = h1 % EMBEDDING_DIM;
  const sign1 = (h1 & 0x80000000) === 0 ? 1 : -1;
  const idx2 = h2 % EMBEDDING_DIM;
  const sign2 = (h2 & 0x80000000) === 0 ? 1 : -1;
  vec[idx1] = (vec[idx1] ?? 0) + sign1 * weight;
  vec[idx2] = (vec[idx2] ?? 0) + sign2 * weight * 0.7;
}

export interface EmbedInput {
  text: string;
  title?: string;
  heading?: string;
  description?: string;
  tags?: readonly string[];
}

export function embedText(input: EmbedInput): Float32Array {
  const vec = new Float32Array(EMBEDDING_DIM);

  const addSection = (raw: string | undefined, sectionBoost: number): void => {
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
  addSection(input.text, 1.0);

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

export function quantizeInt8(vec: Float32Array): {
  q: Int8Array;
  scale: number;
} {
  let maxAbs = 0;
  for (let i = 0; i < vec.length; i += 1) {
    const abs = Math.abs(vec[i] ?? 0);
    if (abs > maxAbs) maxAbs = abs;
  }
  const scale = maxAbs > 1e-8 ? maxAbs / 127 : 1;
  const q = new Int8Array(vec.length);
  for (let i = 0; i < vec.length; i += 1) {
    const scaled = Math.round((vec[i] ?? 0) / scale);
    q[i] = Math.max(-127, Math.min(127, scaled));
  }
  return { q, scale };
}

export function dotInt8(
  queryVec: Float32Array,
  matrix: Int8Array,
  chunkIdx: number,
  scale: number,
  dim: number = EMBEDDING_DIM
): number {
  const offset = chunkIdx * dim;
  let sum = 0;
  for (let i = 0; i < dim; i += 1) {
    sum += (queryVec[i] ?? 0) * (matrix[offset + i] ?? 0);
  }
  return sum * scale;
}
