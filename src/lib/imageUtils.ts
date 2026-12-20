"use client";

/**
 * Resizes an uploaded image client-side into a lightweight WebP data URL.
 * Tokens: 512x512 square cover crop. Banners: 1024x320 wide cover crop.
 */
export async function convertFileToWebp(
  file: File,
  targetW: number,
  targetH: number,
  quality = 0.82
): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Failed to read file"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Invalid image file"));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable"));
          return;
        }
        // Cover crop so image fills frame cleanly without stretching
        const srcRatio = img.width / img.height;
        const dstRatio = targetW / targetH;
        let sx = 0;
        let sy = 0;
        let sw = img.width;
        let sh = img.height;
        if (srcRatio > dstRatio) {
          sw = img.height * dstRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / dstRatio;
          sy = (img.height - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL("image/webp", quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const PORTRAIT_STORE_KEY = "tinyhut_character_portrait_webp";
const BANNER_STORE_KEY = "tinyhut_character_banner_webp";

export function loadSavedPortrait(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(PORTRAIT_STORE_KEY);
  } catch {
    return null;
  }
}

export function savePortrait(dataUrl: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (dataUrl) window.localStorage.setItem(PORTRAIT_STORE_KEY, dataUrl);
    else window.localStorage.removeItem(PORTRAIT_STORE_KEY);
  } catch {
    // ignore storage quota errors
  }
}

export function loadSavedBanner(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(BANNER_STORE_KEY);
  } catch {
    return null;
  }
}

export function saveBanner(dataUrl: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (dataUrl) window.localStorage.setItem(BANNER_STORE_KEY, dataUrl);
    else window.localStorage.removeItem(BANNER_STORE_KEY);
  } catch {
    // ignore storage quota errors
  }
}
