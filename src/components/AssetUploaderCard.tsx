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
    <div
      className="rounded-lg p-3 space-y-2.5"
      style={{ background: "#14181C", border: "1px solid #323A44" }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-bold uppercase tracking-wider" style={{ color: "#C8A25A" }}>
          Portrait, Cut-In Banner & SFX
        </div>
        <button
          type="button"
          onClick={() => {
            const next = !muted;
            setSfxMuted(next);
            setMuted(next);
            if (!next) playInitiativeSound();
          }}
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] font-semibold cursor-pointer"
          style={{
            background: "#1E242B",
            border: "1px solid #323A44",
            color: muted ? "#9CA5B0" : "#E6C880",
          }}
          title="Toggle dice & combat sound effects"
        >
          {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          <span>{muted ? "Muted" : "SFX On"}</span>
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {/* Token Portrait 512x512 */}
        <div
          className="rounded p-2 flex flex-col gap-1.5"
          style={{ background: "#1E242B", border: "1px solid #323A44" }}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#F0EAE0]">
            <span>Portrait</span>
            <span className="text-[10px] text-[#9CA5B0]">512×512</span>
          </div>
          {portrait && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={portrait}
              alt="Character portrait preview"
              className="w-12 h-12 rounded object-cover border border-[#C8A25A]/50"
            />
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => portraitRef.current?.click()}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-semibold cursor-pointer"
              style={{ background: "#C8A25A", color: "#14181C" }}
            >
              <ImagePlus className="w-3 h-3" />
              Upload
            </button>
            {portrait && (
              <button
                type="button"
                onClick={() => {
                  savePortrait(null);
                  setPortrait(null);
                }}
                className="p-1 rounded hover:bg-white/10 text-[#9CA5B0] cursor-pointer"
                aria-label="Clear portrait"
              >
                <Trash2 className="w-3 h-3" />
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
        <div
          className="rounded p-2 flex flex-col gap-1.5"
          style={{ background: "#1E242B", border: "1px solid #323A44" }}
        >
          <div className="flex items-center justify-between text-[11px] font-semibold text-[#F0EAE0]">
            <span>Cut-In Banner</span>
            <span className="text-[10px] text-[#9CA5B0]">1024×320</span>
          </div>
          {banner && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={banner}
              alt="Cut-in banner preview"
              className="w-full h-12 rounded object-cover border border-[#C8A25A]/50"
            />
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => bannerRef.current?.click()}
              className="flex-1 inline-flex items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-semibold cursor-pointer"
              style={{ background: "#C8A25A", color: "#14181C" }}
            >
              <ImagePlus className="w-3 h-3" />
              Upload
            </button>
            {banner && (
              <button
                type="button"
                onClick={() => {
                  saveBanner(null);
                  setBanner(null);
                }}
                className="p-1 rounded hover:bg-white/10 text-[#9CA5B0] cursor-pointer"
                aria-label="Clear banner"
              >
                <Trash2 className="w-3 h-3" />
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
        <div className="text-[11px] font-medium" style={{ color: "#E6C880" }}>
          {status}
        </div>
      )}
    </div>
  );
}
