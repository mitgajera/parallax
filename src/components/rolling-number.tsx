import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

export function RollingNumber({ value, className }: { value: string; className?: string }) {
  const chars = [...value];
  return (
    <span className={cn("num inline-flex whitespace-nowrap", className)}>
      <span className="sr-only">{value}</span>
      <span aria-hidden className="inline-flex">
        {chars.map((char, index) => {
          const place = chars.length - index;
          if (!/\d/.test(char)) {
            return (
              <span key={`s${place}`} className="inline-block">
                {char}
              </span>
            );
          }
          return (
            <span key={`d${place}`} className="roll-digit">
              <span className="roll-strip" style={{ "--digit": Number(char) } as CSSProperties}>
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
