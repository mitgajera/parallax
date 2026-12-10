"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ArrowRightLeft, BellRing, CornerDownLeft, LayoutGrid, Search, TrendingUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { type KeyboardEvent, useEffect, useId, useMemo, useState } from "react";
import { type PaletteAsset, type PaletteItem, searchPalette } from "@/lib/palette/search";

const ICONS = { page: LayoutGrid, asset: TrendingUp, trade: ArrowRightLeft, alert: BellRing } as const;

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
}

export function CommandPalette({ index }: { index: PaletteAsset[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const results = useMemo(() => searchPalette(query, index), [query, index]);
  const ids = { list: useId(), title: useId() };

  useEffect(() => {
    function onKey(event: globalThis.KeyboardEvent) {
      if ((event.key === "k" || event.key === "K") && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setOpen((value) => !value);
      } else if (event.key === "/" && !isTyping(event.target)) {
        event.preventDefault();
        setOpen(true);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function change(next: boolean) {
    setOpen(next);
    if (!next) {
      setQuery("");
      setActive(0);
    }
  }

  function go(item: PaletteItem | undefined) {
    if (!item) return;
    change(false);
    router.push(item.href);
  }

  function onInputKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((value) => (value + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      go(results[active]);
    }
  }

  const activeId = results[active] ? `${ids.list}-${active}` : undefined;

  return (
    <Dialog.Root open={open} onOpenChange={change}>
      <Dialog.Trigger
        aria-label="Search assets and pages"
        className="inline-flex size-9 shrink-0 items-center justify-center gap-2 rounded-full bg-card text-muted-foreground shadow-[0_0_0_1px_var(--border)] transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none xl:w-auto xl:px-3.5"
      >
        <Search aria-hidden className="size-4" />
        <span className="hidden text-sm xl:inline">Search</span>
        <kbd className="hidden rounded border px-1.5 font-mono text-[11px] text-muted-foreground xl:inline">Ctrl K</kbd>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/25 backdrop-blur-[3px] transition-opacity data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup
          aria-labelledby={ids.title}
          className="fixed top-[12vh] left-1/2 z-50 flex max-h-[70vh] w-[min(36rem,calc(100vw-2rem))] -translate-x-1/2 flex-col overflow-hidden rounded-2xl bg-popover text-popover-foreground shadow-[0_24px_60px_rgb(0_0_0/0.18),0_0_0_1px_rgb(0_0_0/0.06)] transition-[opacity,transform] data-[ending-style]:scale-[0.98] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.98] data-[starting-style]:opacity-0"
        >
          <Dialog.Title id={ids.title} className="sr-only">
            Search Parallax
          </Dialog.Title>
          <div className="flex items-center gap-2 border-b px-4">
            <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <input
              autoFocus
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onInputKey}
              role="combobox"
              aria-expanded
              aria-controls={ids.list}
              aria-activedescendant={activeId}
              aria-autocomplete="list"
              placeholder="Search a stock, token or page…"
              spellCheck={false}
              autoComplete="off"
              className="h-12 w-full bg-transparent text-base outline-none placeholder:text-muted-foreground sm:text-sm"
            />
            <kbd className="hidden rounded border px-1.5 font-mono text-[11px] text-muted-foreground sm:inline">Esc</kbd>
          </div>
          <ul id={ids.list} role="listbox" aria-label="Results" className="overflow-y-auto overscroll-contain p-1.5">
            {results.length === 0 ? (
              <li className="px-3 py-6 text-center text-sm text-muted-foreground">No match. Try a ticker like NVDA or TSLA.</li>
            ) : (
              results.map((item, position) => {
                const Icon = ICONS[item.kind];
                const selected = position === active;
                return (
                  <li
                    key={item.id}
                    id={`${ids.list}-${position}`}
                    role="option"
                    aria-selected={selected}
                    onMouseMove={() => setActive(position)}
                    onClick={() => go(item)}
                    className={`flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${selected ? "bg-muted text-foreground" : "text-muted-foreground"}`}
                  >
                    <Icon aria-hidden className="size-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">
                      <span className="text-foreground">{item.label}</span>
                      <span className="ml-2 text-xs">{item.hint}</span>
                    </span>
                    {selected ? <CornerDownLeft aria-hidden className="size-3.5 shrink-0" /> : null}
                  </li>
                );
              })
            )}
          </ul>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
