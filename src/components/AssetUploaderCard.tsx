"use client";

import React, { useRef, useState } from "react";
import { ImagePlus, Trash2, Volume2, VolumeX } from "lucide-react";
import {
  convertFileToWebp,
  loadSavedBanner,
  loadSavedPortrait,
  saveBanner,
  savePortrait,
} from "@/lib/imageUtils";
import { isSfxMuted, playInitiativeSound, setSfxMuted } from "@/lib/sfx";

interface AssetUploaderCardProps {
  onPortraitChange?: (dataUrl: string | null) => void;
}

export default function AssetUploaderCard({
  onPortraitChange,
}: AssetUploaderCardProps) {
  const [portrait, setPortrait] = useState<string | null>(() => loadSavedPortrait());
  const [banner, setBanner] = useState<string | null>(() => loadSavedBanner());
  const [muted, setMuted] = useState<boolean>(() => isSfxMuted());
  const [status, setStatus] = useState<string>("");
  const portraitRef = useRef<HTMLInputElement | null>(null);
  const bannerRef = useRef<HTMLInputElement | null>(null);

  const handleUpload = async (
    file: File | undefined,
    kind: "portrait" | "banner"
  ) => {
    if (!file) return;
    try {
      setStatus("Converting to WebP…");
      const dataUrl =
        kind === "portrait"
          ? await convertFileToWebp(file, 512, 512, 0.82)
          : await convertFileToWebp(file, 1024, 320, 0.8);
      if (kind === "portrait") {
        savePortrait(dataUrl);
        setPortrait(dataUrl);
        onPortraitChange?.(dataUrl);
      } else {
        saveBanner(dataUrl);
        setBanner(dataUrl);
      }
      setStatus(
        kind === "portrait"
          ? "Portrait saved (512×512 WebP)"
          : "Banner saved (1024×320 WebP)"
      );
      setTimeout(() => setStatus(""), 2500);
    } catch {
      setStatus("Image conversion failed");
    }
  };

  return (
    <div className="fvtt-card space-y-2.5 rounded-[2px] p-3">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--vtt-border)] pb-1.5">
        <div className="text-[11px] font-bold uppercase tracking-[0.14em] text-[var(--vtt-brass-hi)]">
          Portrait, Cut-In Banner &amp; SFX
        </div>
        <button
          type="button"
          onClick={() => {
            const next = !muted;
            setSfxMuted(next);
            setMuted(next);
            if (!next) playInitiativeSound();
          }}
          aria-pressed={!muted}
          className={[
            "inline-flex cursor-pointer items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[10.5px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vtt-brass)]",
            muted
              ? "border-[var(--vtt-border)] bg-[var(--vtt-slate)] text-[var(--vtt-muted)]"
              : "border-[var(--vtt-good)] bg-[var(--fvtt-forest)] text-[var(--vtt-ivory)]",
          ].join(" ")}
          title="Toggle dice & combat sound effects"
        >
          {muted ? (
            <VolumeX className="h-3 w-3" />
          ) : (
            <Volume2 className="h-3 w-3" />
          )}
          <span>{muted ? "Muted" : "SFX On"}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {/* Token Portrait 512x512 */}
        <div className="flex flex-col gap-1.5 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] p-2">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-[var(--vtt-ivory)]">
            <span>Portrait</span>
            <span className="tabular-nums text-[10px] font-semibold text-[var(--vtt-muted)]">
              512×512
            </span>
          </div>
          {portrait && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={portrait}
              alt="Character portrait preview"
              className="h-12 w-12 rounded-[2px] border border-[var(--vtt-brass)]/70 object-cover"
            />
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => portraitRef.current?.click()}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-[2px] border border-[var(--vtt-border-hi)] bg-[var(--vtt-surface-alt)] px-2 py-1 text-[10.5px] font-bold text-[var(--vtt-ivory)] hover:bg-[var(--fvtt-crimson)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B89F6B]"
            >
              <ImagePlus className="h-3 w-3 text-[var(--vtt-brass)]" />
              Upload
            </button>
            {portrait && (
              <button
                type="button"
                onClick={() => {
                  savePortrait(null);
                  setPortrait(null);
                  onPortraitChange?.(null);
                }}
                className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] p-1 text-[var(--vtt-muted)] hover:border-[var(--vtt-bad)] hover:text-[#fca5a5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vtt-brass)]"
                aria-label="Clear portrait"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <input
            ref={portraitRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleUpload(e.target.files?.[0], "portrait")}
          />
        </div>

        {/* Cut-in Banner 1024x320 */}
        <div className="flex flex-col gap-1.5 rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-slate)] p-2">
          <div className="flex items-center justify-between text-[10.5px] font-bold text-[var(--vtt-ivory)]">
            <span>Cut-In Banner</span>
            <span className="tabular-nums text-[10px] font-semibold text-[var(--vtt-muted)]">
              1024×320
            </span>
          </div>
          {banner && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={banner}
              alt="Cut-in banner preview"
              className="h-12 w-full rounded-[2px] border border-[var(--vtt-brass)]/70 object-cover"
            />
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => bannerRef.current?.click()}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-[2px] border border-[var(--vtt-border-hi)] bg-[var(--vtt-surface-alt)] px-2 py-1 text-[10.5px] font-bold text-[var(--vtt-ivory)] hover:bg-[var(--fvtt-crimson)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B89F6B]"
            >
              <ImagePlus className="h-3 w-3 text-[var(--vtt-brass)]" />
              Upload
            </button>
            {banner && (
              <button
                type="button"
                onClick={() => {
                  saveBanner(null);
                  setBanner(null);
                }}
                className="cursor-pointer rounded-[2px] border border-[var(--vtt-border)] bg-[var(--vtt-surface)] p-1 text-[var(--vtt-muted)] hover:border-[var(--vtt-bad)] hover:text-[#fca5a5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--vtt-brass)]"
                aria-label="Clear banner"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <input
            ref={bannerRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => void handleUpload(e.target.files?.[0], "banner")}
          />
        </div>
      </div>

      {status && (
        <div className="text-[10.5px] font-semibold text-[var(--vtt-brass-hi)]">{status}</div>
      )}
    </div>
  );
}
