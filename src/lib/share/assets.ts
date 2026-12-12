import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { logoMark } from "@/components/app/logo";
import { siteUrl } from "@/lib/site";
import type { CardLogo } from "./content";

type FontWeight = 400 | 500 | 600;
export interface CardFont {
  name: string;
  data: ArrayBuffer;
  weight: FontWeight;
  style: "normal";
}

const FONT_TIMEOUT_MS = 3000;
const LOGO_TIMEOUT_MS = 1500;
const MAX_LOGO_BYTES = 512 * 1024;
const LOGO_TTL_MS = 6 * 60 * 60 * 1000;
const LOGO_CACHE_LIMIT = 300;
const LOGO_TYPES = new Set(["image/png", "image/jpeg", "image/svg+xml", "image/gif"]);
const GOOGLE_FONTS_CSS = "https://fonts.googleapis.com/css2?family=Geist:wght@500;600&family=Geist+Mono:wght@400;500&family=Caveat:wght@600&family=Bricolage+Grotesque:wght@700&family=Instrument+Serif:ital@1";

export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([promise.catch(() => null), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function toArrayBuffer(buffer: Uint8Array): ArrayBuffer {
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

async function bundledGeist(): Promise<CardFont[]> {
  try {
    const data = await readFile(join(process.cwd(), "node_modules/next/dist/compiled/@vercel/og/Geist-Regular.ttf"));
    return [{ name: "Geist", data: toArrayBuffer(data), weight: 400, style: "normal" }];
  } catch {
    return [];
  }
}

async function googleFonts(): Promise<CardFont[]> {
  const signal = AbortSignal.timeout(FONT_TIMEOUT_MS);
  const css = await fetch(GOOGLE_FONTS_CSS, { signal }).then((response) => (response.ok ? response.text() : ""));
  const faces = [...css.matchAll(/font-family:\s*'([^']+)';[^}]*?font-weight:\s*(\d+);[^}]*?src:\s*url\((https:\/\/fonts\.gstatic\.com\/[^)]+\.ttf)\)/g)];
  const loaded = await Promise.all(
    faces.map(async ([, name, weight, url]): Promise<CardFont | null> => {
      const response = await fetch(url, { signal });
      if (!response.ok) return null;
      return { name, data: await response.arrayBuffer(), weight: Number(weight) as FontWeight, style: "normal" };
    }),
  );
  return loaded.filter((font): font is CardFont => font !== null);
}

let fontsPromise: Promise<CardFont[]> | null = null;

export function cardFonts(): Promise<CardFont[]> {
  if (!fontsPromise) {
    const pending = Promise.all([bundledGeist(), withTimeout(googleFonts(), FONT_TIMEOUT_MS + 500)]).then(([base, extra]) => {
      if (!extra || extra.length === 0) fontsPromise = null;
      return [...base, ...(extra ?? [])];
    });
    fontsPromise = pending;
  }
  return fontsPromise;
}

export function hasMonoFont(fonts: readonly CardFont[]): boolean {
  return fonts.some((font) => font.name === "Geist Mono");
}

const LOCAL_LOGO = /^\/logos\/(?:issuers\/)?[a-z0-9-]+\.(svg|png|jpg)$/;
const LOCAL_TYPES: Record<string, string> = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg" };

async function localImage(src: string): Promise<string | null> {
  const match = LOCAL_LOGO.exec(src);
  if (!match) return null;
  const bytes = await readFile(join(process.cwd(), "public", src));
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_LOGO_BYTES) return null;
  return `data:${LOCAL_TYPES[match[1]]};base64,${bytes.toString("base64")}`;
}

async function fetchImage(src: string): Promise<string | null> {
  if (src.startsWith("/logos/")) return localImage(src).catch(() => null);
  if (!src.startsWith("https://")) return null;
  const response = await fetch(src, { signal: AbortSignal.timeout(LOGO_TIMEOUT_MS), redirect: "follow" });
  if (!response.ok) return null;
  const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!LOGO_TYPES.has(type)) return null;
  const length = Number(response.headers.get("content-length") ?? 0);
  if (length > MAX_LOGO_BYTES) return null;
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_LOGO_BYTES) return null;
  return `data:${type};base64,${bytes.toString("base64")}`;
}

const logoCache = new Map<string, { at: number; data: Promise<string | null> }>();

function cachedImage(src: string): Promise<string | null> {
  const now = Date.now();
  const hit = logoCache.get(src);
  if (hit && now - hit.at < LOGO_TTL_MS) return hit.data;
  if (logoCache.size >= LOGO_CACHE_LIMIT) logoCache.clear();
  const data = withTimeout(fetchImage(src), LOGO_TIMEOUT_MS + 200);
  logoCache.set(src, { at: now, data });
  data.then((value) => {
    if (value === null) logoCache.delete(src);
  });
  return data;
}

export function loadImage(src: string): Promise<string | null> {
  return cachedImage(src);
}

export interface ResolvedLogo {
  ticker: string;
  src: string | null;
  bg: string;
  fit: number;
}

export async function resolveLogo(logo: CardLogo): Promise<ResolvedLogo> {
  const mark = logoMark(logo.ticker, logo.image);
  const src = mark.src ? await cachedImage(mark.src) : null;
  return { ticker: logo.ticker, src, bg: src ? mark.bg : "#161616", fit: mark.fit };
}

export function siteHost(): string {
  return new URL(siteUrl()).host;
}
