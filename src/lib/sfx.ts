"use client";

const SFX_MUTE_KEY = "tinyhut_sfx_muted_v1";

export function isSfxMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SFX_MUTE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setSfxMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SFX_MUTE_KEY, muted ? "1" : "0");
  } catch {
    // ignore
  }
}

let sharedCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined" || isSfxMuted()) return null;
  try {
    if (!sharedCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return null;
      sharedCtx = new Ctor();
    }
    if (sharedCtx.state === "suspended") {
      void sharedCtx.resume();
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function playTone(
  freq: number,
  duration: number,
  type: OscillatorType = "triangle",
  gainPeak = 0.08,
  delay = 0,
  freqEnd?: number
): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  } catch {
    // ignore audio errors
  }
}

export function playRollSound(): void {
  playTone(220, 0.06, "triangle", 0.05, 0, 140);
  playTone(310, 0.05, "triangle", 0.045, 0.08, 190);
  playTone(260, 0.05, "triangle", 0.04, 0.16, 160);
}

export function playLandSound(): void {
  playTone(130, 0.1, "sine", 0.07, 0, 75);
}

export function playNat20Sound(): void {
  playTone(392, 0.25, "triangle", 0.08, 0); // G4
  playTone(494, 0.28, "triangle", 0.08, 0.07); // B4
  playTone(587, 0.35, "triangle", 0.09, 0.14); // D5
  playTone(784, 0.55, "sine", 0.09, 0.22); // G5
}

export function playNat1Sound(): void {
  playTone(220, 0.22, "sawtooth", 0.045, 0, 165);
  playTone(155, 0.42, "sawtooth", 0.05, 0.16, 95);
}

export function playInitiativeSound(): void {
  playTone(196, 0.38, "sawtooth", 0.04, 0); // G3
  playTone(294, 0.42, "triangle", 0.07, 0.05); // D4
  playTone(392, 0.58, "triangle", 0.08, 0.14); // G4
}

export function playSpellSound(): void {
  playTone(520, 0.26, "sine", 0.055, 0, 980);
  playTone(780, 0.3, "triangle", 0.04, 0.08, 390);
}
