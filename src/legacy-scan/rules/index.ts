import type { LegacyRule } from "../types.ts";
import {
  hudOverlayBlocksPointerEventsRule,
  legacy100vhRule,
  missingReducedMotionGuardRule,
  missingSafeAreaInsetsRule,
  missingTabularNumsRule,
  missingTouchActionNoneRule,
  nonCompositedHudAnimationRule,
  slowSaasMenuTransitionsRule,
} from "./hud-css-rules.ts";
import {
  colorOnlyStatusIndicatorRule,
  hardcodedKeyboardPromptRule,
  missingFocusVisibleGameMenuRule,
  untrappedPauseModalRule,
} from "./input-a11y-rules.ts";
import {
  rafDomLayoutThrashRule,
  unscaledCanvasHidpiRule,
  unthrottledWheelOrResizeHudRule,
} from "./script-perf-rules.ts";

export const LEGACY_RULES: readonly LegacyRule[] = [
  missingTabularNumsRule,
  hudOverlayBlocksPointerEventsRule,
  rafDomLayoutThrashRule,
  missingTouchActionNoneRule,
  legacy100vhRule,
  unscaledCanvasHidpiRule,
  hardcodedKeyboardPromptRule,
  missingReducedMotionGuardRule,
  missingSafeAreaInsetsRule,
  missingFocusVisibleGameMenuRule,
  slowSaasMenuTransitionsRule,
  nonCompositedHudAnimationRule,
  colorOnlyStatusIndicatorRule,
  untrappedPauseModalRule,
  unthrottledWheelOrResizeHudRule,
];

export {
  missingTabularNumsRule,
  hudOverlayBlocksPointerEventsRule,
  rafDomLayoutThrashRule,
  missingTouchActionNoneRule,
  legacy100vhRule,
  unscaledCanvasHidpiRule,
  hardcodedKeyboardPromptRule,
  missingReducedMotionGuardRule,
  missingSafeAreaInsetsRule,
  missingFocusVisibleGameMenuRule,
  slowSaasMenuTransitionsRule,
  nonCompositedHudAnimationRule,
  colorOnlyStatusIndicatorRule,
  untrappedPauseModalRule,
  unthrottledWheelOrResizeHudRule,
};
