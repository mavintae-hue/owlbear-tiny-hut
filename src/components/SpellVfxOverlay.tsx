"use client";

import React, { useEffect, useRef, useState } from "react";
import { getJb2aBeamUrl, getJb2aUrl, SpellVfxEntry } from "@/lib/jb2aIndex";

interface SpellVfxOverlayProps {
  spell: SpellVfxEntry | null;
  playKey: string;
  angleDeg?: number;
  originRatio?: { x: number; y: number };
  targetRatio?: { x: number; y: number };
  onFinished?: () => void;
}

/**
 * Embers-Grade Dual-Layer Spell VFX Overlay:
 * 1) Plays verified JB2A .webm clips directly over the Owlbear battlemap (`mix-blend-mode: screen`).
 * 2) For two-stage spells (e.g. Fireball), fires the rotated caster->target beam .webm first,
 *    then triggers the explosion/AoE .webm at the exact impact coordinates.
 * 3) Renders a fast procedural 2D canvas caster-flash while the CDN buffers (up to 2500ms,
 *    never killing the video at 300ms) and gracefully falls back if offline or errored.
 */
export default function SpellVfxOverlay({
  spell,
  playKey,
  angleDeg = 0,
  originRatio,
  targetRatio,
  onFinished,
}: SpellVfxOverlayProps) {
  const [videoState, setVideoState] = useState<"loading" | "ready" | "failed">(() =>
    spell?.path ? "loading" : "failed"
  );
  const [beamFailed, setBeamFailed] = useState(false);
  const [beamReady, setBeamReady] = useState(false);
  const [beamDone, setBeamDone] = useState(false);
  const [prevKey, setPrevKey] = useState(`${spell?.id ?? ""}|${playKey}`);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoStateRef = useRef<"loading" | "ready" | "failed">(
    spell?.path ? "loading" : "failed"
  );
  const canvasDoneRef = useRef(false);
  const finishedRef = useRef(false);
  const onFinishedRef = useRef(onFinished);

  useEffect(() => {
    videoStateRef.current = videoState;
  }, [videoState]);

  useEffect(() => {
    onFinishedRef.current = onFinished;
  }, [onFinished]);

  const currentKey = `${spell?.id ?? ""}|${playKey}`;
  if (currentKey !== prevKey) {
    const initial = spell?.path ? "loading" : "failed";
    setPrevKey(currentKey);
    setVideoState(initial);
    setBeamFailed(false);
    setBeamReady(false);
    setBeamDone(false);
  }

  useEffect(() => {
    finishedRef.current = false;
    canvasDoneRef.current = false;
    videoStateRef.current = spell?.path ? "loading" : "failed";
  }, [currentKey, spell?.path]);

  const markFinished = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onFinishedRef.current?.();
  };

  const beamUrlForTimer = spell ? getJb2aBeamUrl(spell) : null;
  const hasActiveBeam = Boolean(beamUrlForTimer && originRatio && targetRatio && !beamFailed && !beamDone);

  // Safety timeout for Stage 1 beam so a slow/stalled beam never blocks Stage 2 impact indefinitely
  useEffect(() => {
    if (!hasActiveBeam) return;
    const timer = setTimeout(() => setBeamDone(true), 1200);
    return () => clearTimeout(timer);
  }, [hasActiveBeam, currentKey]);

  // Allow up to 2500ms for cold jsDelivr CDN load AFTER Stage 2 video actually mounts
  useEffect(() => {
    if (!spell?.path || hasActiveBeam) return;
    const timer = setTimeout(() => {
      setVideoState((cur) => {
        if (cur === "loading") {
          if (canvasDoneRef.current) markFinished();
          return "failed";
        }
        return cur;
      });
    }, 2500);
    return () => clearTimeout(timer);
  }, [spell, playKey, hasActiveBeam]);

  useEffect(() => {
    if (!spell) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const tx = (targetRatio?.x ?? 0.5) * w;
    const ty = (targetRatio?.y ?? 0.5) * h;
    const hasProjectile = Boolean(
      originRatio &&
        targetRatio &&
        Math.hypot((targetRatio.x - originRatio.x) * w, (targetRatio.y - originRatio.y) * h) > 36
    );
    const ox = (originRatio?.x ?? 0.5) * w;
    const oy = (originRatio?.y ?? 0.5) * h;
    const flightAngle = hasProjectile ? Math.atan2(ty - oy, tx - ox) : (angleDeg * Math.PI) / 180;
    const rad =
      hasProjectile && (spell.aoeShape === "cone" || spell.aoeShape === "line")
        ? flightAngle
        : (angleDeg * Math.PI) / 180;

    const color = spell.accentColor || "#D9A441";
    const maxR = Math.min(w, h) * 0.28;
    const flightSplit = hasProjectile ? 0.36 : 0;
    const duration = hasProjectile ? 1650 : 1250;
    const start = performance.now();

    const particles = Array.from({ length: 24 }, (_, i) => {
      const ang = (Math.PI * 2 * i) / 24 + (Math.random() - 0.5) * 0.25;
      const spd = 0.55 + Math.random() * 0.65;
      const size = 2.5 + Math.random() * 4;
      return { ang, spd, size };
    });

    let raf = 0;
    let clearTimer: ReturnType<typeof setTimeout> | null = null;

    const draw = (now: number) => {
      const rawT = reduceMotion ? 0.65 : Math.min(1, (now - start) / duration);
      ctx.clearRect(0, 0, w, h);

      // Phase 1: Projectile trail from caster -> target (gives instant feedback while CDN buffers)
      if (hasProjectile && rawT < flightSplit && !reduceMotion) {
        const pt = rawT / flightSplit;
        const ease = 1 - Math.pow(1 - pt, 2);
        const px = ox + (tx - ox) * ease;
        const py = oy + (ty - oy) * ease;
        const tailX = ox + (tx - ox) * Math.max(0, ease - 0.22);
        const tailY = oy + (ty - oy) * Math.max(0, ease - 0.22);

        ctx.save();
        const trail = ctx.createLinearGradient(tailX, tailY, px, py);
        trail.addColorStop(0, "transparent");
        trail.addColorStop(0.65, color);
        trail.addColorStop(1, "#FFFFFF");
        ctx.strokeStyle = trail;
        ctx.lineWidth = 10;
        ctx.lineCap = "round";
        ctx.shadowColor = color;
        ctx.shadowBlur = 20;
        ctx.beginPath();
        ctx.moveTo(tailX, tailY);
        ctx.lineTo(px, py);
        ctx.stroke();

        ctx.fillStyle = "#FFFFFF";
        ctx.beginPath();
        ctx.arc(px, py, 8, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        raf = requestAnimationFrame(draw);
        return;
      }

      // Phase 2: Impact / AoE procedural layer (subdued when real JB2A video is playing)
      const t = reduceMotion
        ? 0.45
        : Math.max(0, Math.min(1, (rawT - flightSplit) / (1 - flightSplit)));
      const easeOut = 1 - Math.pow(1 - t, 3);
      const baseAlpha = reduceMotion ? 0.55 : Math.max(0, 1 - Math.pow(t, 1.55));
      const alpha = videoStateRef.current === "ready" ? baseAlpha * 0.25 : baseAlpha;

      ctx.save();
      ctx.globalAlpha = alpha;

      if (spell.aoeShape === "cone") {
        ctx.save();
        ctx.translate(hasProjectile ? ox : tx, hasProjectile ? oy : ty);
        ctx.rotate(rad);
        const fanLen = maxR * 1.45 * easeOut;
        const grad = ctx.createRadialGradient(0, 0, 8, 0, 0, Math.max(10, fanLen));
        grad.addColorStop(0, "#FFFFFF");
        grad.addColorStop(0.28, color);
        grad.addColorStop(1, "transparent");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, fanLen, -0.46, 0.46);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "#F9F7F2";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      } else if (spell.aoeShape === "line") {
        const len = hasProjectile
          ? Math.hypot(tx - ox, ty - oy) * easeOut
          : Math.min(w, h) * 0.8 * easeOut;
        ctx.save();
        ctx.translate(hasProjectile ? ox : tx - len / 2, hasProjectile ? oy : ty);
        ctx.rotate(rad);
        ctx.strokeStyle = color;
        ctx.lineWidth = 14 * (1 - t * 0.5);
        ctx.shadowColor = color;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        const segs = 14;
        for (let i = 1; i <= segs; i++) {
          const px = (len * i) / segs;
          const jitter = i === segs ? 0 : Math.sin(now * 0.04 + i * 2.1) * 16;
          ctx.lineTo(px, jitter);
        }
        ctx.stroke();
        ctx.strokeStyle = "#FFFFFF";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      } else if (spell.aoeShape === "cube") {
        const side = maxR * 1.55 * easeOut;
        ctx.strokeStyle = color;
        ctx.lineWidth = 6 * (1 - t * 0.6);
        ctx.shadowColor = color;
        ctx.shadowBlur = 20;
        ctx.strokeRect(tx - side / 2, ty - side / 2, side, side);
        ctx.fillStyle = `${color}28`;
        ctx.fillRect(tx - side / 2, ty - side / 2, side, side);
      } else {
        const r = maxR * easeOut;
        const grad = ctx.createRadialGradient(tx, ty, r * 0.08, tx, ty, Math.max(10, r));
        grad.addColorStop(0, `${color}AA`);
        grad.addColorStop(0.55, `${color}40`);
        grad.addColorStop(1, "transparent");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(tx, ty, r, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = color;
        ctx.lineWidth = 5 * (1 - t * 0.65);
        ctx.shadowColor = color;
        ctx.shadowBlur = 18;
        ctx.beginPath();
        ctx.arc(tx, ty, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (videoStateRef.current !== "ready") {
        ctx.shadowBlur = 8;
        ctx.fillStyle = "#F9F7F2";
        for (const p of particles) {
          const dist = maxR * 1.15 * easeOut * p.spd;
          const px = tx + Math.cos(p.ang) * dist;
          const py = ty + Math.sin(p.ang) * dist;
          const sz = p.size * (1 - t * 0.55);
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(p.ang);
          ctx.fillRect(-sz, -sz * 0.35, sz * 2, sz * 0.7);
          ctx.restore();
        }
      }

      ctx.restore();

      if (!reduceMotion && rawT < 1) {
        raf = requestAnimationFrame(draw);
      } else if (reduceMotion) {
        clearTimer = setTimeout(() => {
          canvasDoneRef.current = true;
          ctx.clearRect(0, 0, w, h);
          if (videoStateRef.current !== "ready") markFinished();
        }, 900);
      } else {
        canvasDoneRef.current = true;
        if (videoStateRef.current === "failed") {
          markFinished();
        }
      }
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      if (clearTimer) clearTimeout(clearTimer);
    };
  }, [spell, playKey, angleDeg, originRatio, targetRatio]);

  if (!spell) return null;

  const beamUrl = getJb2aBeamUrl(spell);
  const showBeam = Boolean(beamUrl && originRatio && targetRatio && !beamFailed && !beamDone);
  const waitingForBeam = Boolean(beamUrl && originRatio && targetRatio && !beamFailed && !beamDone);
  const txPct = (targetRatio?.x ?? 0.5) * 100;
  const tyPct = (targetRatio?.y ?? 0.5) * 100;
  const midXPct = showBeam && originRatio ? ((originRatio.x + (targetRatio?.x ?? 0.5)) / 2) * 100 : txPct;
  const midYPct = showBeam && originRatio ? ((originRatio.y + (targetRatio?.y ?? 0.5)) / 2) * 100 : tyPct;
  const dxPx =
    originRatio && targetRatio && typeof window !== "undefined"
      ? (targetRatio.x - originRatio.x) * window.innerWidth
      : 0;
  const dyPx =
    originRatio && targetRatio && typeof window !== "undefined"
      ? (targetRatio.y - originRatio.y) * window.innerHeight
      : 0;
  const beamDistPx = Math.hypot(dxPx, dyPx);
  const beamAngle =
    dxPx === 0 && dyPx === 0 ? angleDeg : (Math.atan2(dyPx, dxPx) * 180) / Math.PI;

  const isDirectional =
    spell.aoeShape === "cone" || spell.aoeShape === "line" || spell.aoeShape === "single";

  return (
    <div
      key={playKey}
      className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center overflow-hidden"
    >
      <canvas ref={canvasRef} className="fixed inset-0 h-full w-full" />

      {/* Stage 1: Optional Embers-style caster->target beam .webm */}
      {showBeam && beamUrl && (
        <video
          src={beamUrl}
          autoPlay
          muted
          playsInline
          crossOrigin="anonymous"
          onCanPlay={() => setBeamReady(true)}
          onEnded={() => setBeamDone(true)}
          onError={() => {
            setBeamFailed(true);
            setBeamDone(true);
          }}
          style={{
            position: "fixed",
            left: `${midXPct}%`,
            top: `${midYPct}%`,
            width: beamDistPx > 0 ? `${Math.max(120, beamDistPx)}px` : undefined,
            transform: `translate(-50%, -50%) rotate(${beamAngle}deg)`,
            mixBlendMode: "screen",
          }}
          className={[
            "max-h-[45vh] max-w-[90vw] object-fill transition-opacity duration-150",
            beamReady ? "opacity-95" : "opacity-0",
          ].join(" ")}
        />
      )}

      {/* Stage 2: Primary verified JB2A .webm effect at target (plays after Stage 1 beam finishes) */}
      {!waitingForBeam && spell.path && videoState !== "failed" && (
        <video
          src={getJb2aUrl(spell)}
          autoPlay
          muted
          playsInline
          crossOrigin="anonymous"
          onCanPlay={() => setVideoState("ready")}
          onError={() => {
            setVideoState("failed");
            if (canvasDoneRef.current) markFinished();
          }}
          onEnded={markFinished}
          style={{
            position: "fixed",
            left: `${txPct}%`,
            top: `${tyPct}%`,
            transform: isDirectional
              ? `translate(-50%, -50%) rotate(${angleDeg}deg)`
              : "translate(-50%, -50%)",
            mixBlendMode: "screen",
          }}
          className={[
            "max-h-[68vh] max-w-[68vw] object-contain drop-shadow-2xl transition-opacity duration-200",
            videoState === "ready" ? "opacity-95" : "opacity-0",
          ].join(" ")}
        />
      )}
    </div>
  );
}
