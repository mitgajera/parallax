"use client";

import { type ReactNode, useState } from "react";
import { cn } from "@/lib/utils";

export function FlashValue({ value, children, className }: { value: number | null; children: ReactNode; className?: string }) {
  const [previous, setPrevious] = useState(value);
  const [flash, setFlash] = useState<{ up: boolean; key: number } | null>(null);
  if (previous !== value) {
    setPrevious(value);
    if (previous !== null && value !== null) setFlash({ up: value > previous, key: (flash?.key ?? 0) + 1 });
  }
  return (
    <span key={flash?.key} className={cn("rounded-lg", flash && (flash.up ? "flash-premium" : "flash-discount"), className)}>
      {children}
    </span>
  );
}
