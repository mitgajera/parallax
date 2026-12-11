"use client";

import { type ReactNode, useEffect, useId, useRef } from "react";
import { IssuerLogo } from "@/components/app/logo";
import { DEFAULT_DISPLAY, type DisplayPrefs } from "./display-prefs";
import { COLUMNS, type Direction, GROUPINGS, MIN_GAPS, ORDERINGS } from "./markets-model";

function Check() {
  return (
    <svg className="ck" viewBox="0 0 16 16" aria-hidden>
      <path d="m3.5 8.5 3 3 6-7" />
    </svg>
  );
}

interface PopoverProps {
  label: string;
  icon: ReactNode;
  badge?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}

export function Popover({ label, icon, badge, open, onOpenChange, children }: PopoverProps) {
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const change = useRef(onOpenChange);
  const id = useId();

  useEffect(() => {
    change.current = onOpenChange;
  });

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => wrap.current?.querySelector<HTMLElement>(".pop button")?.focus({ preventScroll: true }));
    const onDown = (event: PointerEvent) => {
      if (!wrap.current?.contains(event.target as Node)) change.current(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      change.current(false);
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

  return (
    <div ref={wrap} className={`pop-w${open ? " on" : ""}`}>
      <button ref={button} type="button" className="tb" aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={() => onOpenChange(!open)}>
        {icon}
        {label}
        <em>{badge ? badge : ""}</em>
        {badge ? <span className="sr">, {badge} active</span> : null}
      </button>
      <div id={id} className="pop" role="dialog" aria-label={label} inert={!open}>
        {children}
      </div>
    </div>
  );
}

export function FilterIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d="M2.5 4h11M4.5 8h7M6.5 12h3" />
    </svg>
  );
}

export function DisplayIcon() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d="M3 4.5h6M12 4.5h1M3 11.5h1M7 11.5h6" />
      <circle cx="10.5" cy="4.5" r="1.5" />
      <circle cx="5.5" cy="11.5" r="1.5" />
    </svg>
  );
}

interface FilterPanelProps {
  issuers: readonly [string, number][];
  selected: ReadonlySet<string>;
  direction: Direction;
  minGap: number;
  tradableOnly: boolean;
  onIssuer: (name: string) => void;
  onDirection: (direction: Direction) => void;
  onMinGap: (value: number) => void;
  onTradableOnly: () => void;
}

const DIRECTIONS: readonly (readonly [Direction, string])[] = [
  [null, "Any"],
  ["up", "▲ Above"],
  ["down", "▼ Below"],
];

export function FilterPanel(props: FilterPanelProps) {
  return (
    <>
      <div className="ps" role="group" aria-label="Issuer">
        <h5 aria-hidden>Issuer</h5>
        {props.issuers.map(([name, count]) => {
          const on = props.selected.has(name);
          return (
            <button key={name} type="button" className={`po${on ? " on" : ""}`} aria-pressed={on} onClick={() => props.onIssuer(name)}>
              <IssuerLogo name={name} size={16} />
              <span>{name}</span>
              <em>{count}</em>
              <Check />
            </button>
          );
        })}
      </div>
      <div className="ps" role="group" aria-label="Gap direction">
        <h5 aria-hidden>Gap direction</h5>
        <div className="pseg">
          {DIRECTIONS.map(([value, label]) => (
            <button key={label} type="button" aria-pressed={props.direction === value} onClick={() => props.onDirection(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="ps" role="group" aria-label="Gap at least">
        <h5 aria-hidden>Gap at least</h5>
        <div className="pseg">
          {MIN_GAPS.map((value) => (
            <button key={value} type="button" aria-pressed={props.minGap === value} onClick={() => props.onMinGap(value)}>
              {value ? `${value}%` : "Any"}
            </button>
          ))}
        </div>
      </div>
      <div className="ps">
        <button type="button" className="tog" aria-pressed={props.tradableOnly} onClick={props.onTradableOnly}>
          <span className="sw" aria-hidden />
          Tradable now only
        </button>
      </div>
    </>
  );
}

export function DisplayPanel({ prefs, onChange }: { prefs: DisplayPrefs; onChange: (next: DisplayPrefs) => void }) {
  return (
    <>
      <div className="ps two" role="group" aria-label="Ordering">
        <h5 aria-hidden>Ordering</h5>
        <div className="sel-l">
          {ORDERINGS.map(([value, label]) => {
            const on = prefs.ordering === value;
            return (
              <button key={value} type="button" className={`po${on ? " on" : ""}`} aria-pressed={on} onClick={() => onChange({ ...prefs, ordering: value })}>
                <span>{label}</span>
                <Check />
              </button>
            );
          })}
        </div>
      </div>
      <div className="ps" role="group" aria-label="Grouping">
        <h5 aria-hidden>Grouping</h5>
        <div className="pseg">
          {GROUPINGS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={prefs.grouping === value} onClick={() => onChange({ ...prefs, grouping: value })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="ps" role="group" aria-label="Density">
        <h5 aria-hidden>Density</h5>
        <div className="pseg">
          <button type="button" aria-pressed={!prefs.compact} onClick={() => onChange({ ...prefs, compact: false })}>
            Comfortable
          </button>
          <button type="button" aria-pressed={prefs.compact} onClick={() => onChange({ ...prefs, compact: true })}>
            Compact
          </button>
        </div>
      </div>
      <div className="ps" role="group" aria-label="Columns">
        <h5 aria-hidden>Columns</h5>
        <div className="pills">
          {COLUMNS.map(([key, label]) => (
            <button key={key} type="button" aria-pressed={prefs.cols[key]} onClick={() => onChange({ ...prefs, cols: { ...prefs.cols, [key]: !prefs.cols[key] } })}>
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="ps">
        <button type="button" className="tog" aria-pressed={prefs.thin} onClick={() => onChange({ ...prefs, thin: !prefs.thin })}>
          <span className="sw" aria-hidden />
          Show thin markets under $25K
        </button>
      </div>
      <div className="ps pf">
        <button type="button" className="lnk" onClick={() => onChange(DEFAULT_DISPLAY)}>
          Reset to default
        </button>
      </div>
    </>
  );
}
