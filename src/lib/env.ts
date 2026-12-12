import { z } from "zod";

const serverEnvSchema = z.object({
  COINGECKO_API_KEY: z.string().min(1),
  FINNHUB_API_KEY: z.string().min(1),
  JUPITER_API_KEY: z.string().min(1).optional(),
  HELIUS_API_KEY: z.string().min(1).optional(),
  HELIUS_WEBHOOK_SECRET: z.string().min(1).optional(),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let cached: ServerEnv | null = null;

export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverEnvSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    throw new Error(`Missing or invalid server environment variables: ${missing}`);
  }
  cached = parsed.data;
  return cached;
}

const PRIVY_APP_ID_PATTERN = /^[A-Za-z0-9]{10,64}$/;

export function privyAppId(): string | null {
  const value = process.env.NEXT_PUBLIC_PRIVY_APP_ID || process.env.PRIVY_APP_ID || "";
  return PRIVY_APP_ID_PATTERN.test(value) ? value : null;
}

const HELIUS_API_KEY_PATTERN = /^[A-Za-z0-9-]{16,64}$/;
const HELIUS_WEBHOOK_SECRET_PATTERN = /^[A-Za-z0-9_-]{32,256}$/;
export const PUBLIC_SOLANA_RPC_URL = "https://api.mainnet-beta.solana.com";

type Env = Record<string, string | undefined>;

export function heliusApiKey(env: Env = process.env): string | null {
  const value = env.HELIUS_API_KEY?.trim() ?? "";
  return HELIUS_API_KEY_PATTERN.test(value) ? value : null;
}

export function heliusWebhookSecret(env: Env = process.env): string | null {
  const value = env.HELIUS_WEBHOOK_SECRET?.trim() ?? "";
  return HELIUS_WEBHOOK_SECRET_PATTERN.test(value) ? value : null;
}

export function heliusRpcUrl(apiKey: string): string {
  return `https://mainnet.helius-rpc.com/?api-key=${encodeURIComponent(apiKey)}`;
}

export function solanaRpcUrl(env: Env = process.env): string {
  const configured = env.SOLANA_RPC_URL?.trim();
  if (configured) return configured;
  const key = heliusApiKey(env);
  return key ? heliusRpcUrl(key) : PUBLIC_SOLANA_RPC_URL;
}
