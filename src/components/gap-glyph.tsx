import { cn } from "@/lib/utils";

export function GapGlyph({ up, className }: { up: boolean; className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 10 10" className={cn("inline-block size-[0.55em] shrink-0 fill-current", className)}>
      <path d={up ? "M5 1.2 9.2 8.8H.8Z" : "M5 8.8 .8 1.2h8.4Z"} />
    </svg>
  );
}
