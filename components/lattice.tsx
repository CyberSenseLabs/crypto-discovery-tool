"use client";

import { useEffect, useRef } from "react";

/*
 * Landing hero motif: a two-dimensional point lattice with a slowly moving target.
 * The line joins the target to its closest lattice point. Finding that point is
 * easy in two dimensions and believed hard in hundreds, which is the problem that
 * ML-KEM and ML-DSA rest on. Decorative only; hidden from assistive technology.
 */

// Lattice basis vectors in CSS pixels: deliberately not square.
const B1 = { x: 46, y: 0 };
const B2 = { x: 17, y: 40 };
const DET = B1.x * B2.y - B2.x * B1.y;

function closestPoint(px: number, py: number) {
  // Coordinates of the target in the lattice basis, then check nearby candidates.
  const a = (px * B2.y - B2.x * py) / DET;
  const b = (B1.x * py - px * B1.y) / DET;
  let best = { x: 0, y: 0, d: Infinity };
  for (let i = Math.floor(a) - 1; i <= Math.floor(a) + 2; i++) {
    for (let j = Math.floor(b) - 1; j <= Math.floor(b) + 2; j++) {
      const x = i * B1.x + j * B2.x;
      const y = i * B1.y + j * B2.y;
      const d = (x - px) ** 2 + (y - py) ** 2;
      if (d < best.d) best = { x, y, d };
    }
  }
  return best;
}

export function Lattice({ className = "" }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const style = getComputedStyle(document.documentElement);
    const dot = style.getPropertyValue("--muted").trim() || "#9db0c9";
    const accent = style.getPropertyValue("--accent").trim() || "#35d6cf";
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

    let width = 0;
    let height = 0;
    let frame = 0;
    let visible = true;
    let lastSeconds = 14;

    const draw = (seconds: number) => {
      ctx.clearRect(0, 0, width, height);

      // Lattice points.
      ctx.fillStyle = dot;
      ctx.globalAlpha = 0.6;
      const rows = Math.ceil(height / B2.y) + 1;
      for (let j = -1; j <= rows; j++) {
        const offset = j * B2.x;
        const first = Math.floor(-offset / B1.x) - 1;
        const last = Math.ceil((width - offset) / B1.x) + 1;
        for (let i = first; i <= last; i++) {
          ctx.beginPath();
          ctx.arc(i * B1.x + offset, j * B2.y, 1.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Target wanders on a slow closed path in the right-hand part of the canvas.
      const tx = width * (0.62 + 0.22 * Math.sin(seconds * 0.11));
      const ty = height * (0.5 + 0.3 * Math.sin(seconds * 0.17 + 1.3));
      const near = closestPoint(tx, ty);

      ctx.globalAlpha = 1;
      ctx.strokeStyle = accent;
      ctx.fillStyle = accent;
      ctx.lineWidth = 1.5;

      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(near.x, near.y);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(near.x, near.y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.arc(near.x, near.y, 11, 0, Math.PI * 2);
      ctx.stroke();

      // The target itself: an open cross, so it differs from lattice points by shape.
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.moveTo(tx - 7, ty);
      ctx.lineTo(tx + 7, ty);
      ctx.moveTo(tx, ty - 7);
      ctx.lineTo(tx, ty + 7);
      ctx.stroke();
    };

    const resize = () => {
      const ratio = window.devicePixelRatio || 1;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      // Always paint one frame, so the lattice shows even when animation is paused.
      draw(lastSeconds);
    };

    const tick = (ms: number) => {
      lastSeconds = ms / 1000;
      draw(lastSeconds);
      frame = requestAnimationFrame(tick);
    };

    const start = () => {
      cancelAnimationFrame(frame);
      if (reduceMotion.matches || !visible || document.hidden) return;
      frame = requestAnimationFrame(tick);
    };

    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(canvas);
    const viewObserver = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      start();
    });
    viewObserver.observe(canvas);
    document.addEventListener("visibilitychange", start);
    reduceMotion.addEventListener("change", start);

    resize();
    start();

    return () => {
      cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      viewObserver.disconnect();
      document.removeEventListener("visibilitychange", start);
      reduceMotion.removeEventListener("change", start);
    };
  }, []);

  return <canvas ref={canvasRef} aria-hidden="true" className={className} />;
}
