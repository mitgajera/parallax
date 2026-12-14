# Parallax

**The ultimate terminal for stocks on Solana.** The live terminal for tokenized stocks on Solana: each token priced against the real share, every issuer side by side, and an honest answer to "can I actually trade this gap?"

**Live:** https://parallax-v1.vercel.app

Built for the Long Tail hackathon (Coingecko API x Superteam), Trading and Financial Markets track.

---

## The problem

Tokenized stocks trade on Solana 24/7. The real shares trade 6.5 hours a day, five days a week. So the token price keeps drifting away from the real one, and a raw "premium" number is misleading most of the time.

It gets harder at scale. The same company is issued by several issuers (xStocks, Backpack, Ondo, PreStocks, Securitize and more), each at a different price and depth. xStocks are Token-2022 tokens whose per-share value changes with every dividend. And lookalike tokens with the same name sit right next to the real ones.

Parallax turns all of that into one screen you can trust.

## What makes it different

- **Session aware.** A gap is only called *tradable* while the real market is open and both prices are fresh. Nights, weekends, holidays and stale quotes are labelled *drift*, never an opportunity.
- **Priced per real share.** Every token is converted to the value of one underlying share, using each xStock's live scaled UI multiplier (including pending dividend changes) and correcting for USDC drifting from $1.
- **Every issuer, side by side.** One row per company with each issuer's token, gap and liquidity, plus a router that quotes all of them at your trade size to find the cheapest.
- **Proven tokens only.** Every token is checked on Solana: its mint must have been created in a transaction signed by the issuer's own key, or carry the issuer program's attestation. Names and symbols never decide, so lookalikes are never priced.
- **Net of costs.** Opportunities show the gross gap, Jupiter slippage at your size, fees, the net edge and the largest size before the edge is gone.

## Coverage

1,527 companies and 2,082 tokens from 13 issuers, discovered from Coingecko's RWA registry, issuer lists and the Solana chain itself. Thin markets (under $25K liquidity) are shown and tagged, not hidden.

## Features

**See**
- **Markets.** Every tokenized stock, ETF and commodity: real share price, token price per share, the live gap, a 24h token chart, a 72h gap chart and liquidity, grouped by company across issuers.
- **Company pages.** Gap history per issuer (6H to 30D), price candles, the live onchain trade tape, top holders, and the best way to buy at any size.
- **Issuers.** Which issuer tracks the real price best, scored from our own open-market snapshots.
- **Liquidation Radar.** Kamino loans backed by tokenized stocks, and how much debt crosses the liquidation line if Monday opens lower.

**Act**
- **Trade.** Swap USDC for any stock token through Jupiter. Paper mode is the default. In live mode your own wallet signs every transaction, after a full receipt of what it will do.
- **Holdings.** Any wallet's tokenized stocks: token value against real value, the premium you paid, and lookalike detection.
- **Blinks.** Share any gap as a Solana Action that opens a ready trade.

**Get told**
- **Telegram alerts.** Follow companies and get a message when a gap opens past your threshold, only while it is tradable. Plus `/price`, `/gaps`, `/status`, digests and quiet hours.
- **Wallet trade alerts.** Verify your wallet by signing a message, and the bot tells you whenever it buys, sells or receives a tokenized stock.

**Prove**
- **Weekend Signal.** Forecasts Monday's open from weekend token trading, commits each forecast to Solana as a memo before the open, then scores itself against the real open and against an "always up" baseline.

## How it works

```
cron, every minute
  -> recorder: Jupiter token prices (Coingecko onchain as fallback)
             + Finnhub real share prices + market session engine
  -> Postgres snapshots: gap, verdict (tradable, or drift with a reason), liquidity
  -> Markets, company pages, opportunities, alerts, Weekend Signal

Helius webhook   -> wallet trade alerts
Telegram webhook -> bot commands and alert settings
```

Every external API is called on the server only, through typed clients that validate each response with zod, and are cached and rate limited. The browser only talks to Parallax's own routes, and no API key ever reaches it.

## How Coingecko API is used

| Endpoint | What it powers |
|---|---|
| `/rwas/list`, `/rwas/{id}` | The registry: every tokenized asset and its Solana mints |
| `/rwas/issuers/list`, `/rwas/issuers/{id}` | Issuer names, logos and coverage |
| `/rwas/{id}/market_chart` | Long-range token price history |
| `/rwas/{id}/tickers` | Per-venue markets for each asset |
| `/onchain/networks/solana/tokens/{mint}` | Token details on company pages |
| `.../tokens/{mint}/ohlcv/{timeframe}` | Price candles, 5 minutes to 1 day |
| `.../tokens/{mint}/trades` | The live trade tape |
| `.../tokens/{mint}/top_holders`, `/holders_chart` | Top holders and holder growth |
| `/onchain/simple/networks/solana/token_price/{mints}` | Price and pool reserves for tokens Jupiter cannot price |
| `/simple/price` | Stablecoin prices, to correct token prices for USDC drift |

Coingecko data is the onchain token market. It is never shown as the real share price, which comes from Finnhub. Prices only Coingecko can see carry no last-trade time, so they are always labelled drift and never trigger an alert.

## How Solana is used

- **Trading.** Jupiter quotes and swaps on mainnet, signed by the user's wallet (Phantom, Solflare, Backpack) or an email or Google wallet through Privy.
- **Token-2022.** Reads each xStock's scaled UI multiplier onchain to price it per real share.
- **Token proof.** Helius reads each issuer's mint creation transactions, so only tokens the issuer actually created are listed.
- **Onchain commitments.** Weekend forecasts are written as Solana memos before the open, so anyone can check they were not changed afterwards.
- **Wallet signatures.** Wallet trade alerts only follow a wallet after its owner signs a one-time message.
- **Helius webhooks.** Watch verified wallets for swaps and transfers of tokenized stocks.
- **Kamino.** Reads lending reserves and obligations directly to build the Liquidation Radar.
- **Solana Actions.** Blinks for sharing a trade.

## Security

- Keys live only on the server and never reach the browser.
- Webhooks (Telegram, Helius) and the cron route require a shared secret.
- Telegram linking needs a signed-in account, a one-time link and a 6-digit code entered on the site. One account maps to one chat.
- The app never signs for you. Paper mode is the default, and live trades show exactly what will be signed first.
- Pricing, session, trading and alert logic got an independent review before each merge, and over 1,100 tests cover it.

## Run it locally

Requirements: Node 22+, pnpm 10, Docker.

```bash
pnpm install
cp .env.example .env.local   # fill in the keys below
pnpm db:up                   # local Postgres in Docker
pnpm db:migrate
pnpm dev                     # http://localhost:3000
```

| Variable | Needed for |
|---|---|
| `COINGECKO_API_KEY` | Registry, token data, candles, trades, holders |
| `FINNHUB_API_KEY` | Real share prices and the market calendar |
| `JUPITER_API_KEY` | Token prices, quotes and swaps |
| `DATABASE_URL` | Postgres |
| `CRON_SECRET` | Protects the snapshot recorder route |
| `HELIUS_API_KEY` | Server RPC, token proof, holdings fallback, wallet webhooks (optional) |
| `NEXT_PUBLIC_PRIVY_APP_ID` | Sign-in with email, Google or wallet (optional) |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_WEBHOOK_SECRET` | Telegram alerts (optional) |

Prices are recorded by calling the recorder once a minute (in production, cron-job.org does this):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/snapshot
```

Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

## Stack

Next.js 16, React 19, TypeScript, Tailwind, Postgres (Neon in production), Vitest and Playwright, deployed on Vercel.

## Disclaimer

Data by Coingecko. Real share prices by Finnhub. Not financial advice. Tokenized stocks are not offered to persons in the United States, United Kingdom, Canada, Australia or sanctioned countries.
