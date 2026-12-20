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

export default function AssetUploaderCard() {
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
    <div className="space-y-2.5 rounded-xl border border-[#3E2F25] bg-[#1C1614] p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-bold uppercase tracking-wider text-[#D9A441]">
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
            "inline-flex cursor-pointer items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]",
            muted
              ? "border-[#3E2F25] bg-[#120E0D] text-[#B5A48B]"
              : "border-[#D9A441]/60 bg-[#261E1A] text-[#F5ECD7]",
          ].join(" ")}
          title="Toggle dice & combat sound effects"
        >
          {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5 text-[#D9A441]" />}
          <span>{muted ? "Muted" : "SFX On"}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {/* Token Portrait 512x512 */}
        <div className="flex flex-col gap-1.5 rounded-lg border border-[#3E2F25] bg-[#120E0D] p-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#F5ECD7]">
            <span>Portrait</span>
            <span className="text-[11px] text-[#B5A48B]">512×512</span>
          </div>
          {portrait && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={portrait}
              alt="Character portrait preview"
              className="h-12 w-12 rounded-md border border-[#D9A441]/50 object-cover"
            />
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => portraitRef.current?.click()}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-md bg-[#D9A441] px-2 py-1 text-[11px] font-bold text-[#120E0D] hover:bg-[#E7B657] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5ECD7]"
            >
              <ImagePlus className="h-3 w-3" />
              Upload
            </button>
            {portrait && (
              <button
                type="button"
                onClick={() => {
                  savePortrait(null);
                  setPortrait(null);
                }}
                className="cursor-pointer rounded-md p-1.5 text-[#B5A48B] hover:bg-[#261E1A] hover:text-[#F5ECD7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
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
        <div className="flex flex-col gap-1.5 rounded-lg border border-[#3E2F25] bg-[#120E0D] p-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#F5ECD7]">
            <span>Cut-In Banner</span>
            <span className="text-[11px] text-[#B5A48B]">1024×320</span>
          </div>
          {banner && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={banner}
              alt="Cut-in banner preview"
              className="h-12 w-full rounded-md border border-[#D9A441]/50 object-cover"
            />
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => bannerRef.current?.click()}
              className="inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-md bg-[#D9A441] px-2 py-1 text-[11px] font-bold text-[#120E0D] hover:bg-[#E7B657] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F5ECD7]"
            >
              <ImagePlus className="h-3 w-3" />
              Upload
            </button>
            {banner && (
              <button
                type="button"
                onClick={() => {
                  saveBanner(null);
                  setBanner(null);
                }}
                className="cursor-pointer rounded-md p-1.5 text-[#B5A48B] hover:bg-[#261E1A] hover:text-[#F5ECD7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D9A441]"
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
        <div className="text-[11px] font-medium text-[#D9A441]">{status}</div>
      )}
    </div>
  );
}
