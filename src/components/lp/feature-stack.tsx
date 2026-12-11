"use client";

import { type ReactNode, useEffect, useRef } from "react";

export function FeatureStack({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cards = [...root.querySelectorAll<HTMLElement>(".fcard")];
    let frame = 0;
    const update = () => {
      frame = 0;
      cards.forEach((card, index) => {
        const next = cards[index + 1];
        if (!next) return;
        const k = Math.min(1, Math.max(0, 1 - (next.getBoundingClientRect().top - 96) / 400));
        card.style.transform = `scale(${1 - k * 0.04})`;
        card.style.filter = `brightness(${1 - k * 0.03})`;
      });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <div id="fcards" ref={ref}>
      {children}
    </div>
  );
}
