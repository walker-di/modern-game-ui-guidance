import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export type RuntimeTarget = "web-dom" | "web-canvas" | "engine-agnostic";
export type InputDevice = "mouse-keyboard" | "gamepad" | "touch";
export type ViewportProfile = "desktop" | "handheld" | "mobile" | "tv-10ft";
export type A11yBaseline = "xag-standard" | "xag-strict";

export interface MguiRc {
  runtime: RuntimeTarget;
  inputs: InputDevice[];
  viewports: ViewportProfile[];
  a11yBaseline: A11yBaseline;
}

export const RUNTIME_TARGETS: readonly RuntimeTarget[] = [
  "web-dom",
  "web-canvas",
  "engine-agnostic",
];

export const INPUT_DEVICES: readonly InputDevice[] = [
  "mouse-keyboard",
  "gamepad",
  "touch",
];

export const VIEWPORT_PROFILES: readonly ViewportProfile[] = [
  "desktop",
  "handheld",
  "mobile",
  "tv-10ft",
];

export const A11Y_BASELINES: readonly A11yBaseline[] = [
  "xag-standard",
  "xag-strict",
];

export const DEFAULT_MGUIRC: MguiRc = {
  runtime: "web-dom",
  inputs: ["mouse-keyboard", "gamepad", "touch"],
  viewports: ["desktop", "handheld", "mobile", "tv-10ft"],
  a11yBaseline: "xag-standard",
};

export function validateMguiRc(raw: unknown): MguiRc {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new Error(".mguirc must be a JSON object");
  }
  const obj = raw as Record<string, unknown>;

  if (
    typeof obj.runtime !== "string" ||
    !RUNTIME_TARGETS.includes(obj.runtime as RuntimeTarget)
  ) {
    throw new Error(
      `Invalid .mguirc.runtime: expected one of ${RUNTIME_TARGETS.join(", ")}`
    );
  }

  if (
    !Array.isArray(obj.inputs) ||
    obj.inputs.length === 0 ||
    obj.inputs.some((v) => !INPUT_DEVICES.includes(v as InputDevice))
  ) {
    throw new Error(
      `Invalid .mguirc.inputs: expected non-empty array of ${INPUT_DEVICES.join(", ")}`
    );
  }

  if (
    !Array.isArray(obj.viewports) ||
    obj.viewports.length === 0 ||
    obj.viewports.some((v) => !VIEWPORT_PROFILES.includes(v as ViewportProfile))
  ) {
    throw new Error(
      `Invalid .mguirc.viewports: expected non-empty array of ${VIEWPORT_PROFILES.join(", ")}`
    );
  }

  if (
    typeof obj.a11yBaseline !== "string" ||
    !A11Y_BASELINES.includes(obj.a11yBaseline as A11yBaseline)
  ) {
    throw new Error(
      `Invalid .mguirc.a11yBaseline: expected one of ${A11Y_BASELINES.join(", ")}`
    );
  }

  return {
    runtime: obj.runtime as RuntimeTarget,
    inputs: [...new Set(obj.inputs as InputDevice[])],
    viewports: [...new Set(obj.viewports as ViewportProfile[])],
    a11yBaseline: obj.a11yBaseline as A11yBaseline,
  };
}

export function findMguiRc(startDir: string = process.cwd()): string | null {
  let current = resolve(startDir);
  while (true) {
    const candidate = resolve(current, ".mguirc");
    if (existsSync(candidate)) {
      return candidate;
    }
    const parent = resolve(current, "..");
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

export function loadMguiRc(startDir: string = process.cwd()): {
  config: MguiRc;
  path: string | null;
} {
  const found = findMguiRc(startDir);
  if (!found) {
    return { config: { ...DEFAULT_MGUIRC }, path: null };
  }
  const parsed: unknown = JSON.parse(readFileSync(found, "utf8"));
  return { config: validateMguiRc(parsed), path: found };
}

export function saveMguiRc(
  config: MguiRc,
  targetDir: string = process.cwd()
): string {
  const validated = validateMguiRc(config);
  const outPath = resolve(targetDir, ".mguirc");
  writeFileSync(outPath, `${JSON.stringify(validated, null, 2)}\n`, "utf8");
  return outPath;
}
