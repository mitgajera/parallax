"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

interface ToastState {
  id: number;
  text: string;
  undo?: () => void;
}

let current: ToastState | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => fn());

export function toast(text: string, undo?: () => void) {
  current = { id: ++seq, text, undo };
  emit();
}

function dismiss(id: number) {
  if (current?.id !== id) return;
  current = null;
  emit();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function ToastHost() {
  const item = useSyncExternalStore(subscribe, () => current, () => null);
  const [shown, setShown] = useState<ToastState | null>(null);

  useEffect(() => {
    if (!item) return;
    const enter = requestAnimationFrame(() => setShown(item));
    const leave = window.setTimeout(() => dismiss(item.id), item.undo ? 6000 : 4000);
    return () => {
      cancelAnimationFrame(enter);
      window.clearTimeout(leave);
    };
  }, [item]);

  const on = item !== null && shown?.id === item.id;
  const view = item ?? shown;
  return (
    <div className={`toast${on ? " on" : ""}`} role="status" aria-live="polite">
      {view && (
        <>
          <span>{view.text}</span>
          {view.undo && (
            <button
              type="button"
              onClick={() => {
                view.undo?.();
                dismiss(view.id);
              }}
            >
              Undo
            </button>
          )}
        </>
      )}
    </div>
  );
}
