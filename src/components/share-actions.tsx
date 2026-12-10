import { Download } from "lucide-react";
import { siteUrl } from "@/lib/site";

const ACTION =
  "inline-flex h-9 items-center gap-1.5 rounded-full border-0 bg-card shadow-[0_0_0_1px_var(--border)] px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

function XLogo() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-3.5 fill-current">
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
    </svg>
  );
}

export function ShareActions({ path, text, fileName }: { path: string; text: string; fileName: string }) {
  const url = `${siteUrl()}${path}`;
  const intent = `https://x.com/intent/post?${new URLSearchParams({ text, url }).toString()}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <a href={intent} target="_blank" rel="noopener noreferrer" className={ACTION}>
        <XLogo />
        Share
      </a>
      <a href={`${path}/opengraph-image`} download={`${fileName}.png`} className={ACTION}>
        <Download aria-hidden className="size-3.5" />
        Card
      </a>
    </div>
  );
}
