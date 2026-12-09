// The relayer as a Vercel function. Same handler as `pnpm relayer`; contract addresses come
// from the committed deployment record, the key from the RELAYER_PRIVATE_KEY env var.

import type { IncomingMessage, ServerResponse } from "node:http";
import deployment from "../../../contracts/deployments/aevum-testnet.json" with { type: "json" };
import { loadConfig } from "./config.ts";
import { createHandler } from "./server.ts";

let handler: ReturnType<typeof createHandler> | null = null;

function get() {
  if (handler) return handler;
  const env = {
    ANNOUNCER_ADDRESS: deployment.announcer,
    REGISTRY_ADDRESS: deployment.registry,
    UNSEEN_PAY_ADDRESS: deployment.unseenPay,
    TOKEN_ADDRESS: deployment.token,
    IDENTITY_ADDRESS: deployment.identity,
    START_BLOCK: String(deployment.startBlock),
    CHAIN_ID: String(deployment.chainId),
    // A function has about a minute; Aevum blocks land in seconds.
    RECEIPT_TIMEOUT_MS: "40000",
    CORS_ORIGINS: "",
    ...process.env,
  };
  handler = createHandler(loadConfig(env));
  return handler;
}

export default function relayer(req: IncomingMessage, res: ServerResponse) {
  // Vercel routes /v1/<path> here as /api/relayer?path=<path>; restore the original path.
  const url = new URL(req.url ?? "/", "http://x");
  const path = url.searchParams.get("path");
  if (path !== null) {
    url.searchParams.delete("path");
    req.url = `/v1/${path}${url.search}`;
  }
  try {
    return get()(req, res);
  } catch (e) {
    res.writeHead(503, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { code: "RELAYER_NOT_CONFIGURED", message: String((e as Error).message) } }));
  }
}
