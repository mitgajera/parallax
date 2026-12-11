export const ACTION_VERSION = "2.4";
export const SOLANA_MAINNET = "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp";

export const ACTION_HEADERS: Readonly<Record<string, string>> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": ACTION_VERSION,
  "X-Blockchain-Ids": SOLANA_MAINNET,
  "Cache-Control": "no-store",
};

export interface ActionParameter {
  type: "number";
  name: string;
  label: string;
  required: boolean;
  min: number;
  max: number;
}

export interface LinkedAction {
  type: "transaction";
  label: string;
  href: string;
  parameters?: ActionParameter[];
}

export interface ActionGetResponse {
  type: "action";
  icon: string;
  title: string;
  description: string;
  label: string;
  disabled?: boolean;
  links: { actions: LinkedAction[] };
  error?: { message: string };
}

export interface ActionTransactionResponse {
  type: "transaction";
  transaction: string;
  message: string;
}

export interface ActionsJson {
  rules: { pathPattern: string; apiPath: string }[];
}

export const ACTIONS_JSON: ActionsJson = {
  rules: [
    { pathPattern: "/trade/*", apiPath: "/api/actions/trade/*" },
    { pathPattern: "/asset/*", apiPath: "/api/actions/trade/*" },
    { pathPattern: "/api/actions/**", apiPath: "/api/actions/**" },
  ],
};

export function actionJson<T>(body: T, status = 200): Response {
  return Response.json(body, { status, headers: ACTION_HEADERS });
}

export function actionError(status: number, message: string): Response {
  return actionJson({ message }, status);
}

export function actionPreflight(): Response {
  return new Response(null, { status: 204, headers: ACTION_HEADERS });
}

export function actionBaseUrl(requestUrl: string, env: Record<string, string | undefined> = process.env): string {
  const configured = env.SITE_URL?.trim() ? URL.parse(env.SITE_URL.trim()) : null;
  if (configured && (configured.protocol === "https:" || configured.hostname === "localhost")) return configured.origin;
  return new URL(requestUrl).origin;
}
