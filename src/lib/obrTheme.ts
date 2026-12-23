"use client";

import OBR, { Theme } from "@owlbear-rodeo/sdk";
import { waitForObrReady } from "./obrSync";

export function applyObrTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const isLight = theme.mode === "LIGHT";

  root.dataset.obrTheme = isLight ? "light" : "dark";
  root.style.setProperty(
    "--obr-bg",
    theme.background?.default || (isLight ? "#F1F3F9" : "#1E2231")
  );
  root.style.setProperty(
    "--obr-paper",
    theme.background?.paper || (isLight ? "#FFFFFF" : "#262B3D")
  );
  root.style.setProperty(
    "--obr-surface",
    isLight ? "#E8ECF4" : "#2E344A"
  );
  root.style.setProperty(
    "--obr-border",
    isLight ? "rgba(30, 34, 49, 0.14)" : "rgba(255, 255, 255, 0.10)"
  );
  root.style.setProperty(
    "--obr-primary",
    theme.primary?.main || (isLight ? "#6C4CE6" : "#BB99FF")
  );
  root.style.setProperty(
    "--obr-primary-contrast",
    theme.primary?.contrastText || (isLight ? "#FFFFFF" : "#141724")
  );
  root.style.setProperty(
    "--obr-secondary",
    theme.secondary?.main || (isLight ? "#D97706" : "#F0B45B")
  );
  root.style.setProperty(
    "--obr-text",
    theme.text?.primary || (isLight ? "#1B1F2E" : "#E8ECF4")
  );
  root.style.setProperty(
    "--obr-text-muted",
    theme.text?.secondary || (isLight ? "#525B72" : "#9BA4B8")
  );
}

/**
 * Syncs the extension's CSS variables with Owlbear Rodeo's live host theme (Dark or Light).
 * Returns an unsubscribe cleanup function.
 */
export function subscribeObrTheme(): () => void {
  let unsub: (() => void) | null = null;
  let cancelled = false;

  const init = async () => {
    const ready = await waitForObrReady(3500);
    if (!ready || cancelled) return;
    try {
      const current = await OBR.theme.getTheme();
      if (!cancelled) applyObrTheme(current);
      unsub = OBR.theme.onChange((next) => {
        if (!cancelled) applyObrTheme(next);
      });
    } catch {
      // Keep native Owlbear dark fallback from globals.css
    }
  };

  void init();

  return () => {
    cancelled = true;
    unsub?.();
  };
}
