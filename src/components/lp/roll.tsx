"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";
import { useInView } from "./use-in-view";

const DIGITS = "0123456789".split("");

export function Roll({ value, className }: { value: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, 0.1);
  const [phase, setPhase] = useState<"rest" | "zero" | "roll">("rest");

  useEffect(() => {
    if (!seen || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      setPhase("zero");
      second = requestAnimationFrame(() => setPhase("roll"));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [seen]);

  const chars = [...value];
  return (
    <span ref={ref} className={className ? `roll ${className}` : "roll"}>
      <span className="sr-only">{value}</span>
      {chars.map((char, index) => {
        const place = chars.length - index;
        if (!/\d/.test(char)) {
          return (
            <span key={`s${place}`} aria-hidden className={/[.,]/.test(char) ? "sym p" : "sym"}>
              {char}
            </span>
          );
        }
        const style = { "--d": phase === "zero" ? 0 : Number(char), transition: phase === "zero" ? "none" : undefined } as CSSProperties;
        return (
          <span key={`d${place}`} aria-hidden className="reel">
            <span className="strip" style={style}>
              {DIGITS.map((digit) => (
                <span key={digit}>{digit}</span>
              ))}
            </span>
          </span>
        );
      })}
    </span>
  );
}
