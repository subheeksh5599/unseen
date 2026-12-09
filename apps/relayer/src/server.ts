// HTTP API. No framework: node:http, JSON in, JSON out.
//
//   GET  /v1/health            chain, block, relayer gas
//   GET  /v1/config            public contract addresses for the web app
//   GET  /v1/agents/:id        ERC-8004 agent -> wallet, card, and its Unseen payment address
//   POST /v1/pay               submit a signed private payment (payer -> one-time address)
//   POST /v1/sweep             submit a signed withdrawal from a one-time address
//   POST /v1/register          register a payment address for a wallet, relayer pays the gas

import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from "node:http";
import { getAddress, recoverTypedDataAddress, type Hex } from "viem";
import { decodeMeta, explorerAddress, explorerTx, hexToBytes, metaAddressOf, registryAbi, resolveAgent } from "@unseen/core";
import type { RelayerConfig } from "./config.ts";
import { Sender } from "./sender.ts";
import { BadRequest, parsePay, parseRegister, parseSweep, registryDomain, registryEntryTypes } from "./validate.ts";

const MAX_BODY = 16 * 1024;

export class RateLimiter {
  private hits = new Map<string, number[]>();
  private perMinute: number;
  constructor(perMinute: number) {
    this.perMinute = perMinute;
  }
  allow(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= this.perMinute) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    return true;
  }
}

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new BadRequest("TOO_LARGE", "Request body is too large.", 413));
        req.destroy();
      } else parts.push(c);
    });
    req.on("end", () => {
      try {
        resolve(parts.length ? JSON.parse(Buffer.concat(parts).toString("utf8")) : {});
      } catch {
        reject(new BadRequest("BAD_JSON", "Request body is not valid JSON."));
      }
    });
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const json = JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers });
  res.end(json);
}

/** The request handler on its own, so a serverless platform can call it directly. */
export function createHandler(cfg: RelayerConfig, sender = new Sender(cfg)): RequestListener {
  const limiter = new RateLimiter(cfg.rateLimitPerMinute);
  const now = () => Math.floor(Date.now() / 1000);
  const ctx = () => ({ chainId: cfg.chainId, token: cfg.token, unseenPay: cfg.unseenPay, maxPayment: cfg.maxPayment, nowSeconds: now() });
  const withLinks = (s: { txHash: string }) => ({ ...s, explorer: explorerTx(cfg, s.txHash) });

  async function route(req: IncomingMessage, res: ServerResponse, cors: Record<string, string>) {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (req.method === "GET" && path === "/v1/health") return send(res, 200, { ok: true, ...(await sender.status()) }, cors);

    if (req.method === "GET" && path === "/v1/config") {
      return send(res, 200, {
        chainId: cfg.chainId,
        rpcUrl: cfg.rpcUrl,
        explorer: cfg.explorer,
        token: cfg.token,
        announcer: cfg.announcer,
        registry: cfg.registry,
        unseenPay: cfg.unseenPay,
        identity: cfg.identity,
        fromBlock: cfg.fromBlock.toString(),
        maxPayment: cfg.maxPayment.toString(),
        relayer: sender.account.address,
      }, cors);
    }

    const agent = path.match(/^\/v1\/agents\/(\d{1,20})$/);
    if (req.method === "GET" && agent) {
      let profile;
      try {
        profile = await resolveAgent(sender.pub, cfg.identity, BigInt(agent[1]));
      } catch {
        throw new BadRequest("NO_SUCH_AGENT", `There is no agent #${agent[1]} on this network.`, 404);
      }
      const meta = await metaAddressOf(sender.pub, cfg.registry, profile.wallet);
      let accepts = false;
      if (meta && meta !== "0x") {
        try {
          decodeMeta(hexToBytes(meta));
          accepts = true;
        } catch {
          accepts = false;
        }
      }
      return send(res, 200, {
        ...profile,
        agentId: profile.agentId.toString(),
        walletExplorer: explorerAddress(cfg, profile.wallet),
        acceptsPrivatePayments: accepts,
        metaAddress: accepts ? meta : null,
      }, cors);
    }

    if (req.method === "POST" && ["/v1/pay", "/v1/sweep", "/v1/register"].includes(path)) {
      const body = await readBody(req);
      if (path === "/v1/pay") return send(res, 200, withLinks(await sender.pay(await parsePay(body, ctx()))), cors);
      if (path === "/v1/sweep") return send(res, 200, withLinks(await sender.sweep(await parseSweep(body, ctx()))), cors);
      const r = parseRegister(body);
      const nonce = await sender.pub.readContract({ address: cfg.registry, abi: registryAbi, functionName: "nonceOf", args: [r.registrant] });
      const signer = await recoverTypedDataAddress({
        domain: registryDomain(cfg.chainId, cfg.registry),
        types: registryEntryTypes,
        primaryType: "Erc6538RegistryEntry",
        message: { schemeId: 3n, stealthMetaAddress: r.metaAddress, nonce },
        signature: r.signature as Hex,
      });
      if (getAddress(signer) !== r.registrant) {
        throw new BadRequest("SIGNATURE_MISMATCH", "The registration was not signed by this wallet (or was signed for an older nonce).");
      }
      return send(res, 200, withLinks(await sender.register(r)), cors);
    }

    throw new BadRequest("NOT_FOUND", "No such endpoint.", 404);
  }

  return async (req, res) => {
    const origin = req.headers.origin ?? "";
    const cors: Record<string, string> =
      cfg.corsOrigins.includes("*") || cfg.corsOrigins.includes(origin)
        ? { "access-control-allow-origin": cfg.corsOrigins.includes("*") ? "*" : origin, vary: "origin" }
        : {};
    if (req.method === "OPTIONS") {
      res.writeHead(204, { ...cors, "access-control-allow-methods": "GET,POST,OPTIONS", "access-control-allow-headers": "content-type", "access-control-max-age": "600" });
      return res.end();
    }
    const ip = String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0].trim();
    if (req.method === "POST" && !limiter.allow(ip)) {
      return send(res, 429, { error: { code: "RATE_LIMITED", message: "Too many requests. Wait a minute and try again." } }, cors);
    }
    try {
      await route(req, res, cors);
    } catch (e) {
      if (e instanceof BadRequest) return send(res, e.status, { error: { code: e.code, message: e.message } }, cors);
      console.error("[relayer] unexpected", e);
      return send(res, 500, { error: { code: "INTERNAL", message: "Something went wrong on the relayer. Nothing was submitted twice; try again." } }, cors);
    }
  };
}

export function createApp(cfg: RelayerConfig, sender = new Sender(cfg)) {
  return createServer(createHandler(cfg, sender));
}
