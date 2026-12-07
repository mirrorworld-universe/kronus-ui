import { Buffer } from "buffer";
import SolanaWallets from "solana-wallets-vue";
import "solana-wallets-vue/styles.css";
import { NightlyWalletAdapter } from "@solana/wallet-adapter-wallets";

// Wallet adapters and @solana/web3.js expect Node's Buffer as a global in the browser.
(globalThis as typeof globalThis & { Buffer?: typeof Buffer }).Buffer ??= Buffer;

const walletOptions = {
  wallets: [
    new BackpackWalletAdapter(),
    new NightlyWalletAdapter(),
  ],
  autoConnect: true,
};

export default defineNuxtPlugin(async (nuxtApp) => {
  if (import.meta.dev) {
    // ?watch=<address>: view the app as that wallet, read-only (see app/dev/watch-wallet.ts).
    const { WatchOnlyWalletAdapter } = await import("~/dev/watch-wallet");
    WatchOnlyWalletAdapter.selectFromUrl();
    walletOptions.wallets.push(new WatchOnlyWalletAdapter() as any);
  }
  nuxtApp.vueApp.use(SolanaWallets, walletOptions);
});
