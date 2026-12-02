import { z } from "zod";

const serverEnvSchema = z.object({
  COINGECKO_API_KEY: z.string().min(1),
  FINNHUB_API_KEY: z.string().min(1),
  JUPITER_API_KEY: z.string().min(1).optional(),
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
