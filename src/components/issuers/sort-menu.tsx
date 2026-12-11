"use client";

import { useEffect, useId, useRef, useState } from "react";

export function SortMenu<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [value: T, label: string])[];
  value: T;
  onChange(value: T): void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useId();
  const current = options.find(([v]) => v === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('.dd-m [aria-selected="true"]')?.focus({ preventScroll: true }));
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const onMenuKey = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(root.current?.querySelectorAll<HTMLElement>(".dd-m button") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    items[(at + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
  };

  return (
    <div ref={root} className={`dd${open ? " openm" : ""}`}>
      <button ref={button} type="button" className="dd-b" aria-haspopup="listbox" aria-expanded={open} aria-controls={menu} onClick={() => setOpen((v) => !v)}>
        <small>{label}</small>
        {current[1]}
        <svg viewBox="0 0 16 16" aria-hidden>
          <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
        </svg>
      </button>
      <div id={menu} className="dd-m" role="listbox" aria-label={label} onKeyDown={onMenuKey} inert={!open}>
        {options.map(([v, text]) => (
          <button
            key={v}
            type="button"
            role="option"
            aria-selected={v === value}
            onClick={() => {
              onChange(v);
              setOpen(false);
              button.current?.focus();
            }}
          >
            {text}
            {v === value && (
              <svg viewBox="0 0 16 16" aria-hidden>
                <path d="m3.5 8.5 3 3 6-7" />
              </svg>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
