import type { MguiRc } from "../core/mguirc.ts";
import type { GuideCategory, SearchHit } from "../core/types.ts";
import { dotInt8, embedText } from "./embedder.ts";
import type { LoadedRagIndex } from "./index-io.ts";
import { expandDomainTokens, tokenize } from "./tokenizer.ts";

export interface SearchOptions {
  limit?: number;
  category?: GuideCategory;
  rc?: MguiRc;
  rrfK?: number;
}

function buildSnippet(text: string, queryTokens: readonly string[]): string {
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

export function searchIndex(
  loaded: LoadedRagIndex,
  query: string,
  options: SearchOptions = {}
): SearchHit[] {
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
  const eligibleIndices: number[] = [];

  for (let i = 0; i < chunks.length; i += 1) {
    const chunk = chunks[i];
    if (!chunk) continue;
    if (options.category && chunk.category !== options.category) continue;
    eligibleIndices.push(i);

    let bm25 = 0;
    const dl = Math.max(1, chunk.tokenCount);
    const normFactor = k1 * (1 - b + (b * dl) / Math.max(1, avgDocLen));
    for (const [term, qWeight] of queryTermWeights.entries()) {
      const tf = Object.hasOwn(chunk.tf, term) ? (chunk.tf[term] ?? 0) : 0;
      if (tf <= 0) continue;
      const df = Object.hasOwn(docFreq, term) ? (docFreq[term] ?? 0) : 0;
      const idf = Math.log(1 + (totalDocs - df + 0.5) / (df + 0.5));
      bm25 += qWeight * idf * ((tf * (k1 + 1)) / (tf + normFactor));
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

  const bm25Rank = new Map<number, number>();
  const vecRank = new Map<number, number>();

  for (let r = 0; r < bm25Sorted.length; r += 1) {
    const idx = bm25Sorted[r]!;
    if ((bm25Scores[idx] ?? 0) > 0) {
      bm25Rank.set(idx, r + 1);
    }
  }
  for (let r = 0; r < vecSorted.length; r += 1) {
    const idx = vecSorted[r]!;
    if ((vecScores[idx] ?? 0) > 0) {
      vecRank.set(idx, r + 1);
    }
  }

  const queryLower = query.toLowerCase();
  const guideBest = new Map<
    string,
    {
      score: number;
      bm25Rank?: number;
      vectorRank?: number;
      chunkIdx: number;
    }
  >();

  for (const idx of eligibleIndices) {
    const chunk = chunks[idx]!;
    const bRank = bm25Rank.get(idx);
    const vRank = vecRank.get(idx);

    let rrf = 0;
    if (bRank !== undefined) rrf += 1 / (rrfK + bRank);
    if (vRank !== undefined) rrf += 1 / (rrfK + vRank);

    // Light deterministic boosts for exact ID/title/tag hits and .mguirc affinity
    let boost = 0;
    if (chunk.guideId === queryLower || queryLower.includes(chunk.guideId)) {
      boost += 0.012;
    }
    if (rawTokens.some((t) => chunk.tags.includes(t))) {
      boost += 0.003;
    }
    if (options.rc && chunk.targets.includes(options.rc.runtime)) {
      boost += 0.0015;
    }

    const totalScore = rrf + boost;
    if (totalScore <= 0) continue;

    const existing = guideBest.get(chunk.guideId);
    if (!existing || totalScore > existing.score) {
      guideBest.set(chunk.guideId, {
        score: totalScore,
        bm25Rank: bRank,
        vectorRank: vRank,
        chunkIdx: idx,
      });
    }
  }

  const sortedGuides = [...guideBest.values()]
    .sort((aEntry, bEntry) => bEntry.score - aEntry.score)
    .slice(0, limit);

  return sortedGuides.map((entry) => {
    const chunk = chunks[entry.chunkIdx]!;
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
      snippet: buildSnippet(chunk.text, rawTokens),
    };
  });
}
