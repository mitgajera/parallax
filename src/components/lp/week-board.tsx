"use client";

import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { etClock, WEEK_DAYS } from "./week-time";

const TICK_MS = 30_000;
const AXIS = [0, 6, 9.5, 16, 24];
const TITLE = "168 hours this week";

function cellKind(day: number, hour: number): string {
  if (day >= 5 || hour < 9 || hour > 15) return "dr";
  return hour === 9 ? "half" : "tr";
}

export function WeekBoard({ serverNow }: { serverNow: number }) {
  const [now, setNow] = useState(serverNow);
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const curRef = useRef<HTMLElement>(null);
  const arrowRef = useRef<SVGSVGElement>(null);
  const noteRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  const clock = etClock(now);
  const nowH = clock.day * 24 + clock.hour + clock.minute / 60;
  const curIndex = Math.floor(nowH);

  useLayoutEffect(() => {
    const cell = curRef.current;
    const arrow = arrowRef.current;
    const note = noteRef.current;
    const box = cell?.closest(".wk");
    if (!cell || !arrow || !note || !box) return;
    const place = () => {
      const a = cell.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      // cells pop in from scale(.6), so anchor on the center and the untransformed height
      const cx = a.left + a.width / 2 - b.left;
      const bottom = a.top + a.height / 2 + cell.offsetHeight / 2 - b.top;
      arrow.style.left = `${cx - 8}px`;
      arrow.style.top = `${bottom + 1}px`;
      note.style.left = `${cx + 52}px`;
      note.style.top = `${bottom + 30}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(box);
    return () => observer.disconnect();
  }, [curIndex]);

  const title =
    hoverDay === null
      ? TITLE
      : hoverDay < 5
        ? `${WEEK_DAYS[hoverDay]} · 6.5 h tradable, 17.5 h drift`
        : `${WEEK_DAYS[hoverDay]} · market closed, 24 h drift`;

  return (
    <>
      <div className="wg">
        <div className="wgh">
          <b aria-live="polite">{title}</b>
          <span className="nowtag">
            <i />
            Now · {clock.label}
          </span>
        </div>
        <div className="wrows">
          {WEEK_DAYS.map((name, day) => (
            <div key={name} className="wr" onPointerEnter={() => setHoverDay(day)} onPointerLeave={() => setHoverDay(null)}>
              <span className="wn">{name}</span>
              <div className="cells">
                {Array.from({ length: 24 }, (_, hour) => {
                  const index = day * 24 + hour;
                  const cur = index === curIndex;
                  const classes = ["c", cellKind(day, hour), index + 1 <= nowH ? "gone" : "", cur ? "cur" : ""].filter(Boolean).join(" ");
                  return <i key={hour} ref={cur ? curRef : undefined} className={classes} style={{ "--x": hour, "--y": day } as CSSProperties} />;
                })}
              </div>
            </div>
          ))}
        </div>
        <div className="wax">
          <span className="wn" />
          <div>
            {AXIS.map((hour) => (
              <span key={hour} style={{ left: `${(hour / 24) * 100}%` }}>
                {hour === 9.5 ? "9:30" : hour}
              </span>
            ))}
            <em>ET</em>
          </div>
        </div>
        <p className="wnote">Regular NYSE hours in ET. Holidays and early closes are not shown.</p>
      </div>
      <svg ref={arrowRef} className="scrib dd-here" viewBox="0 0 70 60" style={{ "--dl": "1300ms" } as CSSProperties} aria-hidden>
        <path pathLength={1} d="M64 50 C 40 56, 12 42, 10 8 M10 8 L 3 19 M10 8 L 18 17" />
      </svg>
      <span ref={noteRef} className="hand dd-here-t" style={{ "--dl": "1800ms" } as CSSProperties} aria-hidden>
        you are here
      </span>
    </>
  );
}
