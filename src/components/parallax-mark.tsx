export function ParallaxMark({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className={className}>
      <rect x="2" y="6" width="14" height="14" rx="3.5" fill="currentColor" opacity="0.22" />
      <rect x="8" y="2" width="14" height="14" rx="3.5" fill="currentColor" />
    </svg>
  );
}
