const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "this",
  "that",
  "from",
  "into",
  "your",
  "are",
  "was",
  "were",
  "will",
  "have",
  "has",
  "not",
  "but",
  "can",
  "use",
  "using",
  "when",
  "where",
  "what",
  "how",
  "all",
  "any",
  "per",
  "its",
  "only",
  "also",
  "than",
  "then",
  "them",
  "they",
  "their",
  "there",
  "these",
  "those",
  "should",
  "must",
  "may",
  "each",
  "both",
  "such",
  "more",
  "most",
  "over",
  "under",
]);

const GAME_UI_SYNONYMS: Record<string, readonly string[]> = {
  health: ["hp", "damage", "bar", "meter", "hitpoints", "vital"],
  hp: ["health", "damage", "bar", "meter"],
  damage: ["health", "hp", "hit", "feedback", "delayed", "numbers"],
  bar: ["meter", "gauge", "progress", "health"],
  counter: ["tabular", "nums", "score", "ammo", "timer", "digits"],
  tabular: ["tabular-nums", "monospace", "counter", "digits", "jitter"],
  gamepad: ["controller", "joypad", "dpad", "stick", "focus", "glyph"],
  controller: ["gamepad", "dpad", "stick", "glyph", "focus"],
  dpad: ["gamepad", "controller", "spatial", "focus", "navigation"],
  focus: ["focus-visible", "navigation", "spatial", "trap", "gamepad", "ring"],
  grid: ["inventory", "spatial", "navigation", "slots"],
  inventory: ["grid", "tooltip", "comparison", "slots", "items"],
  pointer: ["passthrough", "pointer-events", "click", "mouse", "canvas"],
  passthrough: ["pointer-events", "pointer", "hud", "overlay", "none"],
  touch: ["mobile", "joystick", "virtual", "touch-action", "gesture"],
  mobile: ["touch", "handheld", "viewport", "safe-area", "dvh"],
  handheld: ["mobile", "typography", "ten-foot", "scaling", "viewport"],
  tv: ["10ft", "ten-foot", "overscan", "safe-area", "console"],
  "10ft": ["tv", "ten-foot", "overscan", "console", "typography"],
  overscan: ["safe-area", "safe", "zones", "inset", "tv"],
  safe: ["safe-area", "overscan", "notch", "inset", "zones"],
  canvas: ["hidpi", "dpr", "devicepixelratio", "webgl", "web-canvas"],
  hidpi: ["dpr", "devicepixelratio", "retina", "canvas", "crisp"],
  minimap: ["radar", "compass", "map", "layers", "hud"],
  radar: ["minimap", "compass", "offscreen", "markers"],
  wheel: ["radial", "pie", "wedge", "stick", "selection"],
  radial: ["wheel", "pie", "wedge", "menu"],
  pause: ["modal", "trap", "escape", "state", "freeze"],
  settings: ["revert", "timer", "options", "display", "confirm"],
  keybind: ["keymap", "remapper", "rebind", "conflict", "input"],
  remap: ["keybind", "remapper", "conflict", "binding"],
  dialogue: ["typewriter", "subtitle", "branching", "narrative", "text"],
  typewriter: ["dialogue", "character", "reveal", "skip"],
  subtitle: ["captions", "directional", "speaker", "dialogue", "xag"],
  captions: ["subtitles", "directional", "audio", "xag", "accessibility"],
  colorblind: ["accessibility", "xag", "status", "shape", "contrast", "icon"],
  contrast: ["accessibility", "xag", "high-contrast", "readability"],
  motion: ["reduced-motion", "prefers-reduced-motion", "animation", "shake"],
  shake: ["feedback", "hit", "compositor", "transform", "motion"],
  haptics: ["rumble", "vibration", "audio", "feedback", "gamepad"],
  timing: ["interruptible", "snappy", "150ms", "transition", "duration"],
  loading: ["non-blocking", "title", "async", "progress", "flow"],
};

function splitCamelCase(input: string): string {
  return input.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
}

/**
 * Tokenizes text for BM25 and vector indexing.
 * Preserves compound hyphenated identifiers (e.g. `tabular-nums`, `tv-10ft`)
 * AND emits split sub-tokens (`tabular`, `nums`, `tv`, `10ft`).
 */
export function tokenize(text: string): string[] {
  if (!text) return [];
  const expanded = splitCamelCase(text).toLowerCase();
  const rawMatches = expanded.match(/[a-z0-9]+(?:[-_/][a-z0-9]+)*/g);
  if (!rawMatches) return [];

  const tokens: string[] = [];
  for (const raw of rawMatches) {
    const clean = raw.replace(/^[-_/]+|[-_/]+$/g, "");
    if (clean.length < 2) continue;

    if (clean.includes("-") || clean.includes("_") || clean.includes("/")) {
      const normalizedCompound = clean.replace(/[_/]/g, "-");
      if (!STOPWORDS.has(normalizedCompound)) {
        tokens.push(normalizedCompound);
      }
      const parts = clean.split(/[-_/]+/);
      for (const part of parts) {
        if (part.length >= 2 && !STOPWORDS.has(part)) {
          tokens.push(part);
        }
      }
    } else if (!STOPWORDS.has(clean)) {
      tokens.push(clean);
    }
  }
  return tokens;
}

export function termFrequencies(tokens: readonly string[]): Record<string, number> {
  const tf: Record<string, number> = Object.create(null) as Record<string, number>;
  for (const token of tokens) {
    tf[token] = (tf[token] ?? 0) + 1;
  }
  return tf;
}

export function expandDomainTokens(tokens: readonly string[]): Map<string, number> {
  const weights = new Map<string, number>();
  for (const token of tokens) {
    weights.set(token, (weights.get(token) ?? 0) + 1.0);
    if (Object.hasOwn(GAME_UI_SYNONYMS, token)) {
      const synonyms = GAME_UI_SYNONYMS[token];
      if (synonyms) {
        for (const syn of synonyms) {
          weights.set(syn, (weights.get(syn) ?? 0) + 0.45);
        }
      }
    }
  }
  return weights;
}

export function extractCharTrigrams(token: string): string[] {
  if (token.length < 3) return [];
  const padded = `^${token}$`;
  const grams: string[] = [];
  for (let i = 0; i <= padded.length - 3; i += 1) {
    grams.push(padded.slice(i, i + 3));
  }
  return grams;
}
