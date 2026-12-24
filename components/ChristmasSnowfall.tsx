"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { SnowIntensity } from "@/lib/site-settings";

interface ChristmasSnowfallProps {
  intensity: SnowIntensity;
}

interface Flake {
  x: number;
  y: number;
  r: number;
  speedY: number;
  driftPhase: number;
  driftSpeed: number;
  driftAmp: number;
  opacity: number;
  isCrystal: boolean;
  rotation: number;
  rotSpeed: number;
}

const SNOW_PAUSED_STORAGE_KEY = "uma_xmas_snow_paused_v1";
const emptySubscribe = () => () => {};

function drawSnowCrystal(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  rotation: number,
  opacity: number,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.strokeStyle = `rgba(255, 255, 255, ${opacity})`;
  ctx.lineWidth = Math.max(0.8, radius * 0.2);
  ctx.lineCap = "round";

  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -radius);
    // Tiny crystal branches
    const branchY = -radius * 0.58;
    const branchLen = radius * 0.34;
    ctx.moveTo(0, branchY);
    ctx.lineTo(-branchLen * 0.7, branchY - branchLen * 0.7);
    ctx.moveTo(0, branchY);
    ctx.lineTo(branchLen * 0.7, branchY - branchLen * 0.7);
    ctx.stroke();
  }

  ctx.restore();
}

export default function ChristmasSnowfall({
  intensity,
}: ChristmasSnowfallProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isHydrated = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  // Only pause if the visitor explicitly clicked the Snow Off button
  const [paused, setPaused] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      return window.localStorage.getItem(SNOW_PAUSED_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!isHydrated || intensity === "off" || paused) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();

    const isMobile = width < 640;
    const baseCount =
      intensity === "festive"
        ? isMobile
          ? 56
          : 110
        : isMobile
          ? 36
          : 72;
    const count = prefersReducedMotion
      ? Math.max(20, Math.round(baseCount * 0.45))
      : baseCount;
    const speedFactor = prefersReducedMotion ? 0.35 : 1;

    const createFlake = (randomY: boolean): Flake => {
      const isCrystal = Math.random() < 0.22;
      const r = isCrystal
        ? 4.2 + Math.random() * 4.5
        : 1.4 + Math.random() * 3.1;
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -14 - Math.random() * 36,
        r,
        speedY: (0.45 + (r / 6.5) * 0.95 + Math.random() * 0.35) * speedFactor,
        driftPhase: Math.random() * Math.PI * 2,
        driftSpeed: (0.009 + Math.random() * 0.016) * speedFactor,
        driftAmp: (0.35 + Math.random() * 0.65) * speedFactor,
        opacity: isCrystal
          ? 0.45 + Math.random() * 0.4
          : 0.42 + Math.random() * 0.5,
        isCrystal,
        rotation: Math.random() * Math.PI * 2,
        rotSpeed: (Math.random() - 0.5) * 0.018 * speedFactor,
      };
    };

    const flakes: Flake[] = Array.from({ length: count }, () =>
      createFlake(true),
    );

    let rafId = 0;
    let lastTime = performance.now();

    const render = (now: number) => {
      if (document.hidden) {
        lastTime = now;
        rafId = window.requestAnimationFrame(render);
        return;
      }

      const dt = Math.min((now - lastTime) / 16.667, 2.2);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < flakes.length; i++) {
        const f = flakes[i];
        f.driftPhase += f.driftSpeed * dt;
        f.y += f.speedY * dt;
        f.x += Math.sin(f.driftPhase) * f.driftAmp * dt;
        f.rotation += f.rotSpeed * dt;

        if (f.y > height + 18) {
          flakes[i] = createFlake(false);
          continue;
        }
        if (f.x < -18) f.x = width + 18;
        if (f.x > width + 18) f.x = -18;

        if (f.isCrystal) {
          drawSnowCrystal(ctx, f.x, f.y, f.r, f.rotation, f.opacity);
        } else {
          // Soft snowy halo + pure white center
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r * 1.45, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(224, 242, 254, ${f.opacity * 0.25})`;
          ctx.fill();

          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(255, 255, 255, ${f.opacity})`;
          ctx.fill();
        }
      }

      rafId = window.requestAnimationFrame(render);
    };

    rafId = window.requestAnimationFrame(render);
    window.addEventListener("resize", resize, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      ctx.clearRect(0, 0, width, height);
    };
  }, [isHydrated, intensity, paused]);

  if (!isHydrated || intensity === "off") return null;

  const toggleSnow = () => {
    setPaused((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SNOW_PAUSED_STORAGE_KEY, next ? "1" : "0");
      } catch {}
      return next;
    });
  };

  return (
    <>
      {!paused && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="fixed inset-0 z-30 pointer-events-none"
        />
      )}

      {/* Compact unobtrusive circular Snow toggle at bottom-left */}
      <button
        type="button"
        onClick={toggleSnow}
        className={`fixed bottom-4 left-4 z-40 w-9 h-9 rounded-full border flex items-center justify-center backdrop-blur-md shadow-lg transition-all active:scale-95 cursor-pointer ${
          paused
            ? "bg-[#0b1622]/80 border-white/15 text-[#7f9bb5] hover:text-white opacity-75 hover:opacity-100"
            : "bg-sky-100/15 border-sky-100/45 text-white hover:bg-sky-100/25 shadow-[0_0_16px_rgba(224,242,254,0.28)]"
        }`}
        title={paused ? "Snowfall paused — click to turn ON" : "Snowfall active — click to pause"}
        aria-label={paused ? "Resume snowfall effect" : "Pause snowfall effect"}
      >
        <span className={`text-sm leading-none ${paused ? "opacity-45" : ""}`}>
          ❄️
        </span>
      </button>
    </>
  );
}
