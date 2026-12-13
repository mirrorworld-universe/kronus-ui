// Development only (loaded from plugins/wallet.ts under import.meta.dev, so production builds drop it).
//
// Open any page with ?watch=<address> to see the app as that wallet would: which multisigs it is a
// member of, their transactions and balances. It holds no key and can't sign anything, so the
// approve/execute buttons and label edits fail with an error instead of prompting.
//
// Add &watchDelay=<ms> to make it take that long to connect, the way a browser extension wallet
// reconnects a moment after the page loads.
import type { WalletName } from "@solana/wallet-adapter-base";
import { BaseWalletAdapter, WalletReadyState } from "@solana/wallet-adapter-base";
import { PublicKey } from "@solana/web3.js";

export const WATCH_ONLY_WALLET = "Watch-only (dev)" as WalletName<"Watch-only (dev)">;
const STORAGE_KEY = "kronus:dev:watch";
const DELAY_KEY = "kronus:dev:watch-delay";

export class WatchOnlyWalletAdapter extends BaseWalletAdapter {
  name = WATCH_ONLY_WALLET;
  url = "http://localhost:3000";
  icon = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PGNpcmNsZSBjeD0iMTIiIGN5PSIxMiIgcj0iNCIgZmlsbD0iI2ZhY2MxNSIvPjwvc3ZnPg==";
  readyState = WalletReadyState.Installed;
  supportedTransactionVersions = null;
  connecting = false;
  private _publicKey: PublicKey | null = null;

  get publicKey() {
    return this._publicKey;
  }

  async connect() {
    const address = sessionStorage.getItem(STORAGE_KEY);
    if (!address) throw new Error("Watch-only wallet: open the app with ?watch=<address>.");
    const delay = Number(sessionStorage.getItem(DELAY_KEY) ?? 0);
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    this._publicKey = new PublicKey(address);
    this.emit("connect", this._publicKey);
  }

  async disconnect() {
    this._publicKey = null;
    sessionStorage.removeItem(STORAGE_KEY);
    this.emit("disconnect");
  }

  async sendTransaction(): Promise<never> {
    throw new Error("Watch-only wallet: it holds no key, so it can't sign or send.");
  }

  /** Reads ?watch=<address> (and &watchDelay=<ms>) and makes this the selected wallet, so autoConnect picks it up. */
  static selectFromUrl() {
    const params = new URL(window.location.href).searchParams;
    const address = params.get("watch");
    if (!address) return;
    try {
      new PublicKey(address);
    } catch {
      console.warn("?watch= is not a Solana address");
      return;
    }
    sessionStorage.setItem(STORAGE_KEY, address);
    const delay = Number(params.get("watchDelay"));
    if (delay > 0) sessionStorage.setItem(DELAY_KEY, String(delay));
    else sessionStorage.removeItem(DELAY_KEY);
    localStorage.setItem("walletName", WATCH_ONLY_WALLET); // solana-wallets-vue's default key
  }
}
