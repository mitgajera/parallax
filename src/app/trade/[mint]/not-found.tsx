import Link from "next/link";

export default function TradeNotFound() {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col px-4 py-16 sm:px-6">
      <div className="hairline-grid flex flex-col items-start gap-4 rounded-xl border bg-card p-8">
        <p className="num text-xs text-muted-foreground">404</p>
        <h1 className="font-display-wide text-3xl font-bold tracking-tight">Nothing in focus</h1>
        <p className="max-w-md text-sm text-muted-foreground">
          This mint is not in the verified registry. Parallax only trades verified tokenized assets on Solana, never lookalikes.
        </p>
        <Link
          href="/opportunities"
          className="inline-flex h-10 items-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/85 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        >
          See opportunities
        </Link>
      </div>
    </div>
  );
}
