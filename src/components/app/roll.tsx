"use client";

import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

const DIGITS = "0123456789".split("");

export function Roll({ value, className, still = false }: { value: string; className?: string; still?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || still || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

const TICK_MS = 1200;

export function Tick({ value, num, className }: { value: string; num: number | null; className?: string }) {
  const prev = useRef(num);
  const [dir, setDir] = useState<{ up: boolean; at: number } | null>(null);
  useEffect(() => {
    const before = prev.current;
    prev.current = num;
    if (before === null || num === null || before === num) return;
    const next = { up: num > before, at: Date.now() };
    const show = setTimeout(() => setDir(next), 0);
    const hide = setTimeout(() => setDir((d) => (d === next ? null : d)), TICK_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [num]);
  return <Roll still value={value} className={cn("tick", dir && (dir.up ? "tick-up" : "tick-down"), className)} />;
}
