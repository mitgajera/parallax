"use client";

import { type ComponentPropsWithoutRef, type ElementType, useRef } from "react";
import { cn } from "@/lib/utils";
import { useInView } from "./use-in-view";

type RevealProps<T extends ElementType> = { as?: T; threshold?: number } & ComponentPropsWithoutRef<T>;

export function Reveal<T extends ElementType = "div">({ as, threshold, className, ...rest }: RevealProps<T>) {
  const Tag: ElementType = as ?? "div";
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, threshold);
  return <Tag ref={ref} className={cn(className, seen && "seen")} {...rest} />;
}
