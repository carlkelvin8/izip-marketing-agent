"use client";

import { useEffect, useRef } from "react";

/** Lights up the blueprint grid under the pointer. Mouse and pen only, and never for people who ask for less motion. */
export function HeroGlow({ className }: { className: string | undefined }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const glow = ref.current;
    const area = glow?.parentElement;
    if (!glow || !area) return;
    if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = area.getBoundingClientRect();
        glow.style.setProperty("--mx", `${e.clientX - box.left}px`);
        glow.style.setProperty("--my", `${e.clientY - box.top}px`);
        glow.dataset.on = "";
      });
    };
    const leave = () => {
      cancelAnimationFrame(frame);
      delete glow.dataset.on;
    };
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerleave", leave);
    };
  }, []);
  return <div ref={ref} aria-hidden="true" className={className} />;
}
