import type { CSSProperties } from "react";

function hash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function WalletAvatar({ seed, size = 40 }: { seed: string; size?: number }) {
  const h = hash(seed);
  const a = h % 360;
  const b = (a + 40 + ((h >>> 9) % 120)) % 360;
  const c = (b + 60 + ((h >>> 17) % 100)) % 360;
  const angle = (h >>> 3) % 360;
  const style = {
    width: size,
    height: size,
    background: `radial-gradient(circle at ${20 + ((h >>> 11) % 50)}% ${20 + ((h >>> 13) % 40)}%, hsl(${a} 85% 68%), transparent 62%), linear-gradient(${angle}deg, hsl(${b} 75% 52%), hsl(${c} 80% 42%))`,
  } as CSSProperties;
  return <i className="wav" style={style} aria-hidden />;
}
