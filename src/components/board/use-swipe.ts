"use client";

import { type PointerEvent, type MouseEvent, useRef, useState } from "react";

export const SWIPE_THRESHOLD = 72;
const MAX_TRAVEL = 112;
const LOCK_DISTANCE = 8;

interface Gesture {
  x: number;
  y: number;
  horizontal: boolean | null;
}

export function useSwipeRight(onSwipe: () => void) {
  const [offset, setOffset] = useState(0);
  const gesture = useRef<Gesture | null>(null);
  const swallowClick = useRef(false);

  function end() {
    if (gesture.current?.horizontal && offset >= SWIPE_THRESHOLD) {
      onSwipe();
      navigator.vibrate?.(8);
    }
    gesture.current = null;
    setOffset(0);
  }

  return {
    offset,
    handlers: {
      onPointerDown(event: PointerEvent) {
        if (event.pointerType !== "touch") return;
        gesture.current = { x: event.clientX, y: event.clientY, horizontal: null };
        swallowClick.current = false;
      },
      onPointerMove(event: PointerEvent) {
        const current = gesture.current;
        if (!current) return;
        const dx = event.clientX - current.x;
        const dy = event.clientY - current.y;
        if (current.horizontal === null) {
          if (Math.hypot(dx, dy) < LOCK_DISTANCE) return;
          current.horizontal = dx > 0 && Math.abs(dx) > Math.abs(dy) * 1.2;
          if (current.horizontal) swallowClick.current = true;
        }
        if (current.horizontal) setOffset(Math.max(0, Math.min(MAX_TRAVEL, dx < SWIPE_THRESHOLD ? dx : SWIPE_THRESHOLD + (dx - SWIPE_THRESHOLD) * 0.35)));
      },
      onPointerUp: end,
      onPointerCancel: end,
      onClickCapture(event: MouseEvent) {
        if (!swallowClick.current) return;
        swallowClick.current = false;
        event.preventDefault();
        event.stopPropagation();
      },
    },
  };
}
