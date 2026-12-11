"use client";

import { type CSSProperties, useLayoutEffect, useRef } from "react";
import { cn } from "@/lib/utils";

const DIGITS = "0123456789".split("");

export function Roll({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const strips = [...root.querySelectorAll<HTMLElement>(".strip")];
    strips.forEach((strip) => {
      strip.style.transition = "none";
      strip.style.setProperty("--d", "0");
    });
    void root.offsetHeight;
    const frame = requestAnimationFrame(() =>
      strips.forEach((strip) => {
        strip.style.transition = "";
        strip.style.setProperty("--d", strip.dataset.v ?? "0");
      }),
    );
    return () => cancelAnimationFrame(frame);
  }, []);

  const chars = [...value];
  return (
    <span ref={ref} className={cn("roll", className)}>
      <span className="sr">{value}</span>
      <span aria-hidden style={{ display: "contents" }}>
        {chars.map((char, index) => {
          const place = chars.length - index;
          if (!/\d/.test(char)) {
            return (
              <span key={`s${place}`} className={cn("sym", /[.,]/.test(char) && "p")}>
                {char}
              </span>
            );
          }
          return (
            <span key={`d${place}`} className="reel">
              <span className="strip" data-v={char} style={{ "--d": Number(char) } as CSSProperties}>
                {DIGITS.map((digit) => (
                  <span key={digit}>{digit}</span>
                ))}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
