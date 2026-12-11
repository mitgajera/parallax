"use client";

import { useRouter } from "next/navigation";
import { type KeyboardEvent as ReactKeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";

const Chevron = () => (
  <svg viewBox="0 0 16 16" aria-hidden>
    <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
  </svg>
);

export function Dropdown<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (value: T) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const current = options.find(([v]) => v === value);

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus({ preventScroll: true });
    const onDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const onMenuKey = (event: ReactKeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [...(menu.current?.querySelectorAll<HTMLButtonElement>("button") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    items[(at + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  };

  return (
    <div ref={root} className={`dd${open ? " openm" : ""}`}>
      <button ref={button} type="button" className="dd-b" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <small>{label}</small>
        {current?.[1]}
        <Chevron />
      </button>
      <div ref={menu} className="dd-m" role="listbox" aria-label={label} inert={!open} onKeyDown={onMenuKey}>
        {options.map(([v, text]) => (
          <button
            key={String(v)}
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

export function Seg<T extends string>({
  label,
  items,
  value,
  onChange,
}: {
  label: string;
  items: readonly { key: T; label: ReactNode; count?: number }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const ind = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const pressed = root.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!pressed || !ind.current) return;
      ind.current.style.width = `${pressed.offsetWidth}px`;
      ind.current.style.transform = `translateX(${pressed.offsetLeft}px)`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  });

  return (
    <div ref={root} className="seg" role="group" aria-label={label}>
      <span ref={ind} className="ind" aria-hidden />
      {items.map((item) => (
        <button key={item.key} type="button" aria-pressed={item.key === value} onClick={() => onChange(item.key)}>
          {item.label}
          {item.count !== undefined && <em>{item.count}</em>}
        </button>
      ))}
    </div>
  );
}

export function DataTip() {
  const tip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = tip.current;
    if (!el) return;
    const hide = () => el.classList.remove("on");
    const show = (event: Event) => {
      const target = (event.target as Element | null)?.closest?.<HTMLElement>("[data-tip]");
      if (!target?.dataset.tip) return;
      const box = target.getBoundingClientRect();
      el.textContent = target.dataset.tip;
      el.classList.add("on");
      const width = el.offsetWidth;
      const left = Math.max(8, Math.min(box.left + box.width / 2 - width / 2, window.innerWidth - width - 8));
      el.style.transform = `translate(${left}px, ${box.bottom + 8}px)`;
    };
    const out = (event: PointerEvent) => {
      const from = (event.target as Element | null)?.closest?.("[data-tip]");
      const to = (event.relatedTarget as Element | null)?.closest?.("[data-tip]");
      if (from && !to) hide();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    document.addEventListener("pointerover", show);
    document.addEventListener("focusin", show);
    document.addEventListener("focusout", hide);
    document.addEventListener("pointerout", out);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", hide, true);
    return () => {
      document.removeEventListener("pointerover", show);
      document.removeEventListener("focusin", show);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("pointerout", out);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", hide, true);
    };
  }, []);

  return <div ref={tip} className="tip" role="tooltip" />;
}

export function Retry() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button type="button" className="btn" style={{ flex: "none", padding: "0 16px" }} disabled={pending} aria-busy={pending} onClick={() => startTransition(() => router.refresh())}>
      {pending ? "Retrying" : "Try again"}
    </button>
  );
}

export const nb = (value: string) => value.replace(/ /g, " ");
