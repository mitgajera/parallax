# Parallax

**Every stock, seen twice.** A live terminal for tokenized stocks on Solana. Parallax shows how far each token trades from the real share price, whether that gap is real or just drift while Wall Street is closed, and whether you can capture it after costs.

Live demo: https://parallax-v1.vercel.app

Built for the Long Tail hackathon (CoinGecko API x Superteam), Trading and Financial Markets track.

## What it does

- **Markets.** Every tokenized stock, ETF and commodity on Solana, grouped by company across issuers (xStocks, Backpack, Ondo, PreStocks and more). Real share price, token price per share, the live gap, a 72 hour gap sparkline and liquidity.
- **Session aware.** A gap is only "tradable" while the reference market is open and both prices are fresh. Otherwise it is labelled drift, never an opportunity.
- **Opportunities.** Netted after Jupiter slippage and fees, with max size. While the market is closed, the widest drift with an "alert at open" action.
- **Asset pages.** Gap history (6H to 30D) per issuer, price candles (5m to 1d), live onchain trades and top holders, and a best-issuer router that quotes every token for the same company.
- **Trade.** Swap USDC for a stock token through Jupiter. Your wallet signs every transaction, paper mode is the default, and the full receipt is shown before signing.
- **Weekend Signal.** Forecasts Monday's open from weekend token trading, commits each forecast to Solana as a memo before the open, and scores it afterwards.
- **Liquidation Radar.** Kamino loans backed by tokenized stocks and how much debt crosses the line if the market opens lower.
- **Issuer score.** Which issuer tracks the real price best, from our own open-market snapshots.
- **Holdings.** Paste any wallet: token value vs real value, verified mints only, lookalike detection, and P&L with the premium paid.
- **Alerts.** Personal Telegram alerts for tradable gaps, follows, digests and "buy below real" links. Alerts never trade on their own.
- **Blinks.** Share a "trade this gap" Solana Action.

## How CoinGecko API is used

- `/rwas/list`, `/rwas/{id}`, `/rwas/issuers/*`: the registry of tokenized assets, issuers and verified Solana mints. Only these mints are ever priced, so lookalike tokens are ignored.
- `/rwas/{id}/market_chart` and `/rwas/{id}/tickers`: token history and per-venue markets.
- `/onchain/networks/solana/tokens/{mint}` and `/onchain/.../ohlcv`: token price, liquidity and candles per mint, recorded every minute into our own snapshots.
- `/onchain` trades and top holders: the live trade tape and holder lists on asset pages.
- `/simple/price`: stablecoin prices, so token prices are normalised for USDC deviation from $1.

All calls are server-side through typed, zod-validated clients, cached and rate limited. The browser only talks to our own API routes.

## How Solana is used

- **Execution.** Jupiter swap order and execute on mainnet, signed by the user's own wallet (Phantom, Solflare, Backpack, or an email wallet through Privy).
- **Token-2022.** xStocks prices are converted per underlying share using each token's scaled UI multiplier.
- **Onchain proof.** Each weekend forecast is committed as a Solana memo before the market opens, so anyone can verify it was not changed afterwards.
- **Liquidation Radar.** Reads Kamino lending positions directly from Solana.
- **Holdings.** Reads any wallet's token balances.
- **Blinks.** Solana Actions for sharing a trade.

## Data sources

| Signal | Source |
|---|---|
| Token price, liquidity, trades, holders, history | CoinGecko (RWA and onchain endpoints) |
| Real share price, market calendar, corporate actions | Finnhub |
| Executable price, slippage, swaps | Jupiter |
| Gap history at fine resolution | Parallax snapshots (Postgres) |

## Setup

Requirements: Node 22+, pnpm 10, Docker (for local Postgres).

```bash
pnpm install
cp .env.example .env         # fill in COINGECKO_API_KEY, FINNHUB_API_KEY, DATABASE_URL
docker compose up -d --wait  # local Postgres
pnpm db:migrate
pnpm dev                     # http://localhost:3000
```

Record snapshots locally by calling the protected cron route once a minute:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/snapshot
```

Checks: `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

## Screenshots

**Markets**: every tokenized stock against its real share price, live.

![Markets](screenshots/markets.png)

**Company page**: gap history per issuer and the best way to buy.

![Company page](screenshots/asset.png)

**Trade**: a Jupiter swap your own wallet signs, with paper mode by default.

![Trade](screenshots/trade.png)

**Weekend Signal**: the Monday open forecast from weekend token prices, scored after the open.

![Weekend Signal](screenshots/weekend.png)

Retake them with `pnpm screenshots` (set `SCREENSHOT_BASE_URL` to point at another deployment).

## Disclaimer

Data by CoinGecko. Reference prices by Finnhub. Not financial advice. Tokenized stocks are not offered in the United States, United Kingdom, Canada, Australia or sanctioned countries.
