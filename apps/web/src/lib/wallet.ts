// Browser wallets: EIP-6963 discovery with window.ethereum as the fallback, chain switching,
// and a viem wallet client bound to whichever provider the account came from.

import { createWalletClient, custom, numberToHex, type Address, type WalletClient } from "viem";
import { aevumTestnet } from "@unseen/core";

export interface Eip1193 {
  request(args: { method: string; params?: unknown }): Promise<any>;
  on?(event: string, fn: (...a: any[]) => void): void;
  removeListener?(event: string, fn: (...a: any[]) => void): void;
}

export interface WalletOption {
  id: string;
  name: string;
  icon?: string;
  provider: Eip1193;
}

export function discoverWallets(onFound: (w: WalletOption) => void): () => void {
  const seen = new Set<string>();
  const handler = (e: Event) => {
    const d = (e as CustomEvent).detail as { info: { uuid: string; name: string; icon: string; rdns: string }; provider: Eip1193 };
    if (!d?.info || seen.has(d.info.rdns || d.info.uuid)) return;
    seen.add(d.info.rdns || d.info.uuid);
    onFound({ id: d.info.rdns || d.info.uuid, name: d.info.name, icon: d.info.icon, provider: d.provider });
  };
  window.addEventListener("eip6963:announceProvider", handler);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  // Wallets that predate EIP-6963.
  const legacy = (window as any).ethereum as Eip1193 | undefined;
  setTimeout(() => {
    if (seen.size === 0 && legacy) onFound({ id: "injected", name: "Browser wallet", provider: legacy });
  }, 400);
  return () => window.removeEventListener("eip6963:announceProvider", handler);
}

export const CHAIN_ID = aevumTestnet.id;

/** Switch to Aevum testnet, adding it to the wallet first if the wallet does not know it. */
export async function ensureAevum(p: Eip1193): Promise<void> {
  const current = Number(await p.request({ method: "eth_chainId" }));
  if (current === CHAIN_ID) return;
  try {
    await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: numberToHex(CHAIN_ID) }] });
  } catch (e: any) {
    if (e?.code !== 4902 && !/unrecognized|not added|unknown chain/i.test(String(e?.message))) throw e;
    await p.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: numberToHex(CHAIN_ID),
          chainName: "QDay Aevum Testnet",
          nativeCurrency: { name: "tQDAY", symbol: "tQDAY", decimals: 18 },
          rpcUrls: aevumTestnet.rpcUrls.default.http,
          blockExplorerUrls: [aevumTestnet.blockExplorers!.default.url],
        },
      ],
    });
  }
}

export function walletClient(p: Eip1193, account: Address): WalletClient {
  return createWalletClient({ account, chain: aevumTestnet, transport: custom(p) });
}

/** Turn wallet errors into one plain sentence. */
export function walletMessage(e: unknown): string {
  const err = e as { code?: number; shortMessage?: string; message?: string };
  if (err?.code === 4001 || /rejected|denied|cancel/i.test(String(err?.message))) return "You cancelled the request in your wallet.";
  if (err?.code === -32002) return "Your wallet already has a request open. Finish it there first.";
  return err?.shortMessage ?? err?.message ?? String(e);
}
