---
id: ui-audio-and-gamepad-haptics
title: Procedural UI Audio & Gamepad Haptic Feedback
category: motion-juice
description: Synthesize crisp, polyphony-capped Web Audio UI cues with subtle pitch variation alongside optional Gamepad vibrationActuator dual-rumble impulses.
targets:
  - web-dom
  - web-canvas
  - godot
  - unity
  - unreal
tags:
  - ui-audio
  - web-audio
  - haptics
  - gamepad-rumble
  - tactile-feedback
xagRefs:
  - XAG-105
  - XAG-110
---

# Procedural UI Audio & Gamepad Haptic Feedback

## The Problem (What AI Gets Wrong)

Audio and controller rumble are often omitted or wired carelessly in browser games:

1. **Autoplay Policy Crashes**: Calling `new AudioContext()` on page load without a user gesture leaves the context permanently `"suspended"`, or plays distorted bursts when dozens of hover events fire at once.
2. **Fatiguing Identical Clicks**: Playing the exact same `mp3` clip at fixed pitch on every hover/scroll step feels robotic and clips the output bus if 10 items scroll in 200ms.
3. **Unthrottled Rumble & Missing Intensity Controls**: Calling `vibrationActuator.playEffect()` without checking capability, cooldowns, or an explicit Haptics Off/Intensity setting drains controller batteries or causes discomfort (`XAG-110`).
4. **Blocking `<audio>` Tag Spam**: Creating `new Audio("click.wav")` per button click allocates decoders every frame and introduces 40–100ms latency.

## The Modern Pattern

Pair a **Gesture-Unlocked, Cooldown-Gated Web Audio Synth/Bank** with a **User-Scaled Gamepad Haptic Bus**:

- **Lazy Resume on First Gesture**: Instantiate a single `AudioContext` routed through a master `DynamicsCompressorNode` + `GainNode` (`sfxVolume`), resuming safely on `pointerdown` / `keydown` / Gamepad press.
- **Rate-Limiting & Micro-Pitch Variation**: Enforce a `35ms` per-cue cooldown so rapid list scrolling sounds crisp instead of buzzing, and jitter frequency by `±4%` so repeated ticks stay organic.
- **Distinct Semantic Profiles**: Give `focus`, `confirm`, `cancel`, and `error` recognizably different pitch contours and envelope shapes (`<= 90ms` decay) so audio conveys UI state even without looking.
- **Optional Dual-Rumble Haptics (`XAG-110`)**: Check `gamepad.vibrationActuator?.playEffect` safely, scale `weakMagnitude` / `strongMagnitude` by `hapticScale` (`0.0–1.0`), and provide a top-level **Haptics Intensity** toggle.

## Implementation (HTML/CSS/JS + Canvas)

```js
export class UiFeedbackBus {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.lastPlayedAt = new Map();
    this.audioVolume = 0.7;
    this.hapticScale = 1.0;
  }

  unlock() {
    if (!this.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
      const compressor = this.ctx.createDynamicsCompressor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.audioVolume;
      this.masterGain.connect(compressor);
      compressor.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
  }

  playUiCue(type) {
    this.unlock();
    if (!this.ctx || this.audioVolume <= 0) return;

    const nowMs = performance.now();
    if (nowMs - (this.lastPlayedAt.get(type) ?? 0) < 35) return; // anti-buzz gate
    this.lastPlayedAt.set(type, nowMs);

    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    const jitter = 1 + (Math.random() - 0.5) * 0.06;

    if (type === "focus") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(520 * jitter, t);
      osc.frequency.exponentialRampToValueAtTime(660 * jitter, t + 0.035);
      env.gain.setValueAtTime(0.08, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.045);
      osc.stop(t + 0.05);
    } else if (type === "confirm") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(440, t);
      osc.frequency.exponentialRampToValueAtTime(880, t + 0.07);
      env.gain.setValueAtTime(0.14, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
      osc.stop(t + 0.095);
    } else if (type === "error") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(210, t);
      osc.frequency.exponentialRampToValueAtTime(140, t + 0.11);
      env.gain.setValueAtTime(0.11, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.stop(t + 0.13);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(340, t);
      osc.frequency.exponentialRampToValueAtTime(240, t + 0.06);
      env.gain.setValueAtTime(0.1, t);
      env.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
      osc.stop(t + 0.075);
    }

    osc.connect(env);
    env.connect(this.masterGain);
    osc.start(t);
  }

  pulseHaptics(strong = 0.25, weak = 0.45, durationMs = 45) {
    if (this.hapticScale <= 0 || !navigator.getGamepads) return;
    for (const gp of navigator.getGamepads()) {
      const actuator = gp?.vibrationActuator;
      if (actuator?.playEffect) {
        actuator.playEffect("dual-rumble", {
          startDelay: 0,
          duration: durationMs,
          strongMagnitude: Math.min(1, strong * this.hapticScale),
          weakMagnitude: Math.min(1, weak * this.hapticScale),
        }).catch(() => {});
      }
    }
  }
}
```

## Input & Accessibility Parity

- **Mouse & Keyboard**: Trigger `focus` audio cues on keyboard focus (`focus-visible`) and intentional pointer hover, and `confirm`/`cancel`/`error` on click or `Enter`/`Escape`.
- **Gamepad**: Trigger light high-frequency `weakMagnitude` (`0.15`, `20ms`) on D-pad focus moves and deeper `strongMagnitude` (`0.4`, `60ms`) on Confirm/Damage—always gated by `hapticScale`.
- **Touch**: Optionally fall back to `navigator.vibrate?.(12)` on Android browsers when `hapticScale > 0`, never relying on haptics as the sole confirmation of state (`XAG-105`).
- **XAG-105 & XAG-110**: Provide independent **UI Volume** and **Haptics Intensity (Off / 50% / 100%)** controls, and always pair audio/haptic cues with visual feedback so deaf or mute-mode players never miss an error or confirmation.

## Engine Adapter Notes (Godot / Unity / Unreal)

- **Godot (`Control`)**: Route all UI `AudioStreamPlayer` nodes to a dedicated `"UI"` AudioBus (`process_mode = PROCESS_MODE_ALWAYS` so sounds play while paused), randomize `pitch_scale` (`randf_range(0.96, 1.04)`), and call `Input.start_joy_vibration(device, weak * scale, strong * scale, duration)` only when `haptics_enabled`.
- **Unity (`UI Toolkit`)**: Play cached `AudioClip`s through an `AudioSource` with `ignoreListenerPause = true` and `pitch = Random.Range(0.96f, 1.04f)` (throttled via `Time.unscaledTime`), and pulse `Gamepad.current?.SetMotorSpeeds(low * scale, high * scale)` reset via a short coroutine using `WaitForSecondsRealtime`.
- **Unreal (`CommonUI`)**: Configure `UCommonButtonStyle` `PressedSlateSound` and `HoveredSlateSound` pointing to MetaSound assets with subtle pitch modulation, and route controller force feedback through `APlayerController::PlayDynamicForceFeedback` gated by user haptic settings.

## Target / Fallback Policy

- **`.mguirc` `runtime: "web-dom"` or `"web-canvas"`**: Synthesize lightweight UI cues via Web Audio (zero asset fetch delay) or pre-decoded `AudioBuffer`s—never spawn `<audio>` elements per click.
- **Fallback**: In browsers or controllers lacking `gamepad.vibrationActuator` (e.g., iOS Safari or older HID drivers), catch and ignore unsupported promises silently while relying on visual + Web Audio confirmation.
