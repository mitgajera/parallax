"use client";

import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { BareLogo } from "./company-logo";

const CYCLE_MS = 5000;
const SWAP_MS = 200;
const MIN_RESUME_MS = 800;

interface Rotation {
  index: number;
  shown: number;
  swapping: boolean;
  setPaused: (paused: boolean) => void;
}

const RotationContext = createContext<Rotation>({ index: 0, shown: 0, swapping: false, setPaused: () => {} });

export function useRotation(): Rotation {
  return useContext(RotationContext);
}

export function HeroRotation({ count, children }: { count: number; children: ReactNode }) {
  const [state, setState] = useState({ index: 0, shown: 0 });
  const [paused, setPausedState] = useState(false);
  const remaining = useRef(CYCLE_MS);

  useEffect(() => {
    if (paused || count < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const since = Date.now();
    let fired = false;
    const timer = setTimeout(() => {
      fired = true;
      remaining.current = CYCLE_MS;
      setState((current) => ({ ...current, index: (current.index + 1) % count }));
    }, remaining.current);
    return () => {
      clearTimeout(timer);
      if (!fired) remaining.current = Math.max(MIN_RESUME_MS, remaining.current - (Date.now() - since));
    };
  }, [state.index, paused, count]);

  useEffect(() => {
    if (state.index === state.shown) return;
    const timer = setTimeout(() => setState((current) => ({ ...current, shown: current.index })), SWAP_MS);
    return () => clearTimeout(timer);
  }, [state.index, state.shown]);

  const setPaused = useCallback((value: boolean) => setPausedState(value), []);
  const value = { index: state.index, shown: state.shown, swapping: state.index !== state.shown, setPaused };

  return (
    <RotationContext value={value}>
      <div className={cn("herogrid", count === 0 && "solo")}>{children}</div>
    </RotationContext>
  );
}

export interface HeroMark {
  ticker: string;
  name: string;
  image: string | null;
}

export function HeroH1Logo({ marks }: { marks: HeroMark[] }) {
  const { shown, swapping } = useRotation();
  const mark = marks[shown];
  if (!mark) return null;
  return (
    <span
      id="h1dbl"
      title={mark.name}
      style={{
        transition: "opacity 220ms, transform 320ms var(--out)",
        opacity: swapping ? 0 : 1,
        transform: swapping ? "scale(.8) rotate(-8deg)" : "none",
      }}
    >
      <BareLogo ticker={mark.ticker} image={mark.image} />
    </span>
  );
}
